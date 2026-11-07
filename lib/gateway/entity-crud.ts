// key 与实体 CRUD + prefs 域（自 lib/gateway.ts 整体移出，行为零变化）：
// provider key 保存/清除、per-provider maxResults（clear-on-set 缓存失效）、激活源切换、site instance / custom engine / provider instance 三类实体 CRUD 与 prefs setter——21 个 handler 全部公共导出（KTD3：barrel 用 export *）。
import type { ProviderId } from '../providers/types';
import type { SourceId } from '../sources';
import type { GroupConfig } from '../source-groups';
import { isSiteInstanceId, type SiteInstanceDefinition, type SiteInstanceEngineId, type SiteInstanceId, type SiteInstanceOptions } from '../site-instances';
import { isCustomEngineId, type CustomEngineDefinition, type CustomEngineId } from '../custom-engines';
import { isProviderInstanceId, PROVIDERS_WITH_INSTANCE_OPTIONS, type ProviderInstance, type ProviderInstanceId } from '../provider-instances';
import { getAdapter } from '../providers/registry';
import { isRegisteredAiEngineId } from '../ai-engines/registry';
import {
  clearKey,
  clearProviderMaxResults,
  clearSearchCache,
  createCustomEngineDefinition,
  createProviderInstance,
  createSiteInstanceDefinition,
  deleteCustomEngineDefinition,
  deleteProviderInstance,
  deleteSiteInstanceDefinition,
  ensureDefaultInstance,
  getProviderInstances,
  getSourceHidden,
  selectActiveSourceId,
  setAiAutoEnter,
  setFlatLayoutFewSources,
  setGroupConfig,
  setKey,
  setProviderMaxResults,
  setSelectionSearchEnabled,
  setSelectionSearchSource,
  setSourceHidden,
  updateCustomEngineDefinition,
  updateProviderInstance,
  updateSiteInstanceDefinition,
} from '../storage';
import { t } from '../i18n';
import { getSchemaReady } from './shared';

export async function handleSaveProviderKey(providerId: ProviderId, key: string): Promise<void> {
  await getSchemaReady();
  await setKey(providerId, key);
  // 统一实例模型（KTD5）：带 per-instance options 的 provider 配置 key 时自动创建默认实例，
  // 保证「有实例的 provider 永远 ≥1 个实例」（不出现裸 pill）。ensureDefaultInstance 在实例变更
  // 队列内完成读-判-建，天然串行——并发 save key 不会双双读到空列表而重复创建（BUG-3）；
  // 用户清 key 后重配时已有实例则 no-op。best-effort：失败不影响 key 保存（主操作）。
  if (PROVIDERS_WITH_INSTANCE_OPTIONS.has(providerId)) {
    try {
      await ensureDefaultInstance(providerId, t(getAdapter(providerId).label));
    } catch {
      // ignore — key save is the primary operation
    }
  }
}

export async function handleDeleteProviderKey(providerId: ProviderId): Promise<void> {
  await getSchemaReady();
  await clearKey(providerId);
}

export async function handleSetProviderMaxResults(providerId: ProviderId, maxResults: number): Promise<void> {
  await getSchemaReady();
  await setProviderMaxResults(providerId, maxResults);
  // maxResults 变更后，旧缓存条目的结果条数已过时（cache key 不含 maxResults），
  // 清空缓存避免命中返回错误条数的旧响应。
  await clearSearchCache();
}

export async function handleClearProviderMaxResults(providerId: ProviderId): Promise<void> {
  await getSchemaReady();
  await clearProviderMaxResults(providerId);
  await clearSearchCache();
}

export async function handleSetActiveSource(sourceId: SourceId): Promise<void> {
  await getSchemaReady();
  await selectActiveSourceId(sourceId);
}

// options 经 store 侧 normalizeSiteInstanceDefinition 白名单兜底（KTD5）；
// UI 建侧总是写显式 mode（KTD4），worker 不再补默认。
export async function handleCreateSiteInstance(data: { name: string; target: string; engineId: SiteInstanceEngineId; options?: SiteInstanceOptions }): Promise<SiteInstanceDefinition> {
  await getSchemaReady();
  return createSiteInstanceDefinition({ ...data, id: `site:${crypto.randomUUID()}` });
}

export async function handleUpdateSiteInstance(data: { id: SiteInstanceId; name: string; target: string; engineId: SiteInstanceEngineId; options?: SiteInstanceOptions }): Promise<SiteInstanceDefinition> {
  await getSchemaReady();
  return updateSiteInstanceDefinition(data.id, data);
}

export async function handleDeleteSiteInstance(siteId: SiteInstanceId): Promise<void> {
  await getSchemaReady();
  if (!isSiteInstanceId(siteId)) throw new Error('invalid_site_instance');
  await deleteSiteInstanceDefinition(siteId);
}

export async function handleCreateCustomEngine(data: { name: string; urlTemplate: string }): Promise<CustomEngineDefinition> {
  await getSchemaReady();
  return createCustomEngineDefinition({ ...data, id: `custom:${crypto.randomUUID()}` });
}

export async function handleUpdateCustomEngine(data: { id: CustomEngineId; name: string; urlTemplate: string }): Promise<CustomEngineDefinition> {
  await getSchemaReady();
  if (!isCustomEngineId(data.id)) throw new Error('invalid_custom_engine');
  return updateCustomEngineDefinition(data.id, data);
}

export async function handleDeleteCustomEngine(id: CustomEngineId): Promise<void> {
  await getSchemaReady();
  if (!isCustomEngineId(id)) throw new Error('invalid_custom_engine');
  await deleteCustomEngineDefinition(id);
}

export async function handleCreateProviderInstance(data: { baseProviderId: ProviderId; name: string; options: Record<string, unknown> }): Promise<ProviderInstance> {
  await getSchemaReady();
  return createProviderInstance(data.baseProviderId, data.name, data.options);
}

export async function handleUpdateProviderInstance(data: { id: ProviderInstanceId; patch: { name?: string; options?: Record<string, unknown> } }): Promise<ProviderInstance | null> {
  await getSchemaReady();
  // 缓存键不含实例 options（cache key 不随 options 变化），options 实际变更才会让旧条目过时
  // ——镜像 handleUpdateAggregateInstance 的精确失效判定：name-only 改名不清缓存。
  const before = (await getProviderInstances()).find((candidate) => candidate.id === data.id);
  const updated = await updateProviderInstance(data.id, data.patch);
  if (updated && before && JSON.stringify(before.options) !== JSON.stringify(updated.options)) {
    // 实例 options 变更后，旧缓存条目的结果已过时——保守清空整个缓存池（可重生），
    // 与 delete 先例一致，且避免索引扫描的复杂度（per-provider-config-worker-injection 先例）。
    await clearSearchCache();
  }
  return updated;
}

export async function handleDeleteProviderInstance(id: ProviderInstanceId): Promise<void> {
  await getSchemaReady();
  if (!isProviderInstanceId(id)) throw new Error('invalid_provider_instance');
  await deleteProviderInstance(id);
  // 缓存现已按 instanceId 键控（IU6），可精确清理该实例条目；但保守清空整个缓存池
  // （可重生）与 maxResults/delete 先例一致，且避免索引扫描的复杂度。
  await clearSearchCache();
}

export async function handleSetSourceHidden(sourceHidden: SourceId[]): Promise<void> {
  await getSchemaReady();
  await setSourceHidden(sourceHidden);
}

/** AI 注入可见性门控：仅当该 AI engine 已注册且未被 sourceHidden 收录时允许注入。
 *  只读 source 图配置（getSourceHidden 读 4 键归一化；不碰 BYOK key）。
 *  content script 在 fillAndSubmit 前调用。 */
export async function handleAiInjectAllowed(engineId: SourceId): Promise<boolean> {
  await getSchemaReady();
  if (!isRegisteredAiEngineId(engineId)) return false;
  const hidden = await getSourceHidden();
  return !hidden.includes(engineId);
}

export async function handleSetGroupConfig(config: GroupConfig): Promise<void> {
  await getSchemaReady();
  await setGroupConfig(config);
}

/** 设置 AI engine 自动回车开关（默认 true）。 */
export async function handleSetAiAutoEnter(value: boolean): Promise<void> {
  await getSchemaReady();
  await setAiAutoEnter(value);
}

/** 设置「少量来源自动平铺」开关（默认 true）。 */
export async function handleSetFlatLayoutFewSources(value: boolean): Promise<void> {
  await getSchemaReady();
  await setFlatLayoutFewSources(value);
}

/** 设置划词搜索开关（默认 true）。 */
export async function handleSetSelectionSearchEnabled(value: boolean): Promise<void> {
  await getSchemaReady();
  await setSelectionSearchEnabled(value);
}

/** 设置划词搜索固定源（null = 跟随激活源）。 */
export async function handleSetSelectionSearchSource(sourceId: string | null): Promise<void> {
  await getSchemaReady();
  await setSelectionSearchSource(sourceId);
}
