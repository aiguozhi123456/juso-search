// 搜索核心域（自 lib/gateway.ts 整体移出，行为零变化）：
// search/testKey/getProviderConfig 三个公共 handler + resolver 与错误 helper
//（runProviderSearch/resolveSearchSource/resolveBareProvider/resolveInstance/toSearchError/withKeylessRateLimitHint）。
import type { ProviderId, SearchOptions } from '../providers/types';
import { ProviderError } from '../providers/types';
import type { ProviderConfigReply, SearchReply, SearchRequest, TestKeyReply } from '../messaging';
import { isProviderId, type SourceId } from '../sources';
import { isProviderInstanceId, PROVIDERS_WITH_INSTANCE_OPTIONS, type ProviderInstanceId } from '../provider-instances';
import { getAdapter, isProviderKeyless } from '../providers/registry';
import {
  ensureDefaultInstance,
  getActiveProviderId,
  getCachedSearch,
  getConfiguredProviderIds,
  getKey,
  getProviderConfigSnapshot,
  getProviderInstances,
  getProviderMaxResults,
  saveCachedSearch,
} from '@/lib/storage';
import { t, MSG } from '../i18n';
import { isAggregateCacheEntry } from '../search-cache';
import { getSchemaReady } from './shared';

type SearchErrorReply = Extract<SearchReply, { ok: false }>;

/** 搜索：优先复用本地缓存；forceRefresh 时 worker 读 key → 调激活 provider → 写缓存。
 *  providerId 绑定 UI 视图（避免跨标签 active 漂移导致搜/缓存到错误 provider）。
 *  providerId 可能承载实例 id（SourceId 边界）：在网关边界解析为 base provider + options，
 *  此后只有 ProviderId 流入 getAdapter/getKey（KTD2/R8）。 */
export async function handleSearch(request: SearchRequest, signal?: AbortSignal): Promise<SearchReply> {
  await getSchemaReady();
  try {
    const query = request.query.trim();
    const resolution = await resolveSearchSource(request.providerId);
    if (!resolution) {
      if (request.providerId && !isProviderInstanceId(request.providerId)) {
        const adapter = getAdapter(request.providerId);
        return { ok: false, error: { kind: 'keyMissing', message: t(MSG.error_key_missing_provider, t(adapter.label)) } };
      }
      return { ok: false, error: { kind: 'keyMissing', message: t(MSG.error_no_provider_key) } };
    }
    // 必须 await 再返回：直接 `return runProviderSearch(...)` 会让 adapter 的 rejection
    // 绕过本函数 try/catch（return 不吞 promise rejection），导致错误逃逸到消息层。
    const reply = await runProviderSearch(query, resolution, request.forceRefresh, signal);
    return reply;
  } catch (e) {
    return toSearchError(e);
  }
}

/** 设置页"测试 key"：最小查询验证连通性与鉴权。免 key provider 无 key 时测试匿名层连通性。 */
export async function handleTestKey(providerId: ProviderId): Promise<TestKeyReply> {
  await getSchemaReady();
  try {
    const adapter = getAdapter(providerId);
    const key = await getKey(providerId);
    if (!key && !isProviderKeyless(adapter.id)) {
      return { ok: false, error: { kind: 'keyMissing', message: t(MSG.error_key_missing_provider, t(adapter.label)) } };
    }
    try {
      await adapter.search('test', { maxResults: 1 }, key ?? '');
    } catch (e) {
      throw withKeylessRateLimitHint(e, !!key);
    }
    return { ok: true };
  } catch (e) {
    const reply = toSearchError(e);
    return {
      ok: false,
      error: {
        kind: 'providerError',
        message: reply.error.message,
      },
    };
  }
}

export async function handleGetProviderConfig(): Promise<ProviderConfigReply> {
  await getSchemaReady();
  const snapshot = await getProviderConfigSnapshot();
  // 懒补齐（backfill）：实例功能上线前就已配置 key 的老用户（exa/doubao）可能没有任何实例，
  // 破坏「支持实例选项的 provider 永远 ≥1 个实例」。所有 UI 面（搜索页/options/SERP bar）
  // 都经本消息拉配置——在这里 worker 侧补齐一次即可自愈全部 UI；configuredProviderIds 来自
  // key 存在性判断，仅发生在 worker 上下文，符合 BYOK 边界（页面代码绝不读 key）。
  // ensureDefaultInstance 在 source+实例双队列内原子读-判-建（已有实例即 no-op），因此本逻辑幂等，
  // 重复触发零副作用；稳态下 missing 为空，零额外存储读，热路径无成本。
  // best-effort：补齐失败不影响配置返回。
  const missing = [...PROVIDERS_WITH_INSTANCE_OPTIONS]
    .filter((providerId) => snapshot.configuredProviderIds.includes(providerId))
    .filter((providerId) => !snapshot.providerInstances.some((instance) => instance.baseProviderId === providerId));
  if (missing.length === 0) return snapshot;
  for (const providerId of missing) {
    try {
      await ensureDefaultInstance(providerId, t(getAdapter(providerId).label));
    } catch {
      // 忽略——配置读取是主操作，补齐是附带动作
    }
  }
  // 补齐后重取快照，本次响应直接反映新实例（UI 无需等下一次消息）
  return getProviderConfigSnapshot();
}

/** 执行一次已解析 provider 的搜索：缓存 → key → options（maxResults/providerSettings 均由
 *  worker 从 storage 读并注入 SearchOptions，消息不携带——per-provider-config-worker-injection 先例）。 */
export async function runProviderSearch(
  query: string,
  resolution: { providerId: ProviderId; providerSettings?: Record<string, unknown>; cacheKeyId: string },
  forceRefresh: boolean | undefined,
  signal?: AbortSignal,
): Promise<SearchReply> {
  const { providerId, providerSettings, cacheKeyId } = resolution;
  if (!forceRefresh) {
    const cached = await getCachedSearch(cacheKeyId, query);
    // 哨兵判别（键空间不相交：agg: 前缀永不等于 provider/inst: 键）——防御性收窄到 solo 形状。
    if (cached && !isAggregateCacheEntry(cached)) {
      return {
        ok: true,
        response: cached.response,
        cache: { hit: true, entryId: cached.id, createdAt: cached.createdAt },
      };
    }
  }
  const adapter = getAdapter(providerId);
  const key = await getKey(providerId);
  // key 可选（免 key 免费层）：keyOptional provider 无 key 时放行，以空串调用 adapter
  //（adapter 端约定空串 = 省略认证头/改发 keyless 头）；其余 provider 维持 keyMissing 门。
  if (!key && !isProviderKeyless(adapter.id)) {
    return { ok: false, error: { kind: 'keyMissing', message: t(MSG.error_key_missing_provider, t(adapter.label)) } };
  }
  const maxResults = await getProviderMaxResults(providerId);
  const options: SearchOptions = {
    signal,
    ...(maxResults !== null ? { maxResults } : {}),
    ...(providerSettings !== undefined ? { providerSettings } : {}),
  };
  let response;
  try {
    response = await adapter.search(query, options, key ?? '');
  } catch (e) {
    throw withKeylessRateLimitHint(e, !!key);
  }
  if (signal?.aborted) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }
  const cached = await saveCachedSearch(response, cacheKeyId).catch(() => null);
  return { ok: true, response, cache: { hit: false, entryId: cached?.id, createdAt: cached?.createdAt } };
}

/**
 * 实例解析边界（KTD2/R8）：`ProviderInstanceId → { baseProviderId, options }`。
 * 此后只有 ProviderId 流入 getAdapter/getKey——实例 id 绝不进入 BYOK 路径。
 * - 实例 id：查实例定义，命中返回 base provider + per-instance options；未知返回 null；
 * - 裸 provider id：返回 `{ providerId }`（无 options；默认实例路由在 resolveSearchSource）；
 * - undefined / 未知来源：null。
 */
export async function resolveInstance(sourceId: SourceId | undefined): Promise<{
  providerId: ProviderId;
  providerSettings?: Record<string, unknown>;
  cacheKeyId: string;
} | null> {
  if (!sourceId) return null;
  if (isProviderInstanceId(sourceId)) {
    const instances = await getProviderInstances();
    const instance = instances.find((item) => item.id === sourceId);
    if (!instance) return null;
    return { providerId: instance.baseProviderId, providerSettings: instance.options, cacheKeyId: sourceId };
  }
  return isProviderId(sourceId) ? { providerId: sourceId, cacheKeyId: sourceId } : null;
}

/** 解析搜索所用 provider：UI 显式传入（可为实例 id，SourceId 边界）且已配置则采用，
 *  否则回退到 worker active 态。裸 provider id 有实例时路由到第一个（默认实例，KTD5）并注入其 options（R4）。 */
async function resolveSearchSource(requested: ProviderId | ProviderInstanceId | undefined): Promise<{
  providerId: ProviderId;
  providerSettings?: Record<string, unknown>;
  cacheKeyId: string;
} | null> {
  if (requested) {
    if (isProviderInstanceId(requested)) return resolveInstance(requested);
    const configured = await getConfiguredProviderIds();
    if (!configured.includes(requested)) return null;
    return resolveBareProvider(requested);
  }
  const active = await getActiveProviderId();
  if (!active) return null;
  return resolveBareProvider(active);
}

/** 裸 provider：若该 provider 有实例，则返回第一个实例的 options（默认实例 = 隐式第一个，KTD5）。
 *  cacheKeyId 用默认实例 id（使 v1 search 与 v2 search-instance 命中同一缓存条目）；无实例时用 provider id。 */
export async function resolveBareProvider(providerId: ProviderId): Promise<{ providerId: ProviderId; providerSettings?: Record<string, unknown>; cacheKeyId: string }> {
  const instances = await getProviderInstances();
  const defaultInstance = instances.find((instance) => instance.baseProviderId === providerId);
  return defaultInstance
    ? { providerId, providerSettings: defaultInstance.options, cacheKeyId: defaultInstance.id }
    : { providerId, cacheKeyId: providerId };
}

export function toSearchError(e: unknown): SearchErrorReply {
  if (e instanceof ProviderError) {
    return {
      ok: false,
      error: { kind: 'providerError', message: e.message, providerErrorKind: e.kind },
    };
  }
  // 不把原始异常信息透传到页面（避免未来 provider 错误体回显敏感数据）。
  return { ok: false, error: { kind: 'unknown', message: t(MSG.error_service_unavailable) } };
}

/** 免 key 免费层触顶提示：免 key 路径（无存储 key）撞限速时追加「配 key 提额」引导。
 *  UI 只见 configuredProviderIds（可用语义），无法区分有无 key（BYOK 边界），提示只能在 worker 合成。 */
function withKeylessRateLimitHint(e: unknown, hasKey: boolean): unknown {
  if (!hasKey && e instanceof ProviderError && e.kind === 'rateLimit') {
    return new ProviderError('rateLimit', `${e.message} ${t(MSG.error_keyless_rate_limit_hint)}`, e.status);
  }
  return e;
}
