import type { ProviderId } from './providers/types';
import type { SourceId } from './sources';
import type { GroupConfig } from './source-groups';
import { isSiteInstanceId, type SiteInstanceDefinition, type SiteInstanceEngineId, type SiteInstanceId, type SiteInstanceOptions } from './site-instances';
import { isCustomEngineId, type CustomEngineDefinition, type CustomEngineId } from './custom-engines';
import { isProviderInstanceId, PROVIDERS_WITH_INSTANCE_OPTIONS, type ProviderInstance, type ProviderInstanceId } from './provider-instances';
import { getAdapter } from './providers/registry';
import { isRegisteredAiEngineId } from './ai-engines/registry';
// 下载文件名守卫子系统（纯移动拆分）：triggerDownload 供本文件导出/打包 handler 使用；
// installDownloadFilenameGuard 原样 re-export，background.ts 等消费方零改动。
import { triggerDownload } from './download-filename-guard';
export { installDownloadFilenameGuard } from './download-filename-guard';
import {
  clearKey,
  clearProviderMaxResults,
  clearSearchCache,
  deleteCachedSearch,
  getCachedSearchEntry,
  getProviderInstances,
  getSearchCacheSummaries,
  getSourceHidden,
  selectActiveSourceId,
  setKey,
  setProviderMaxResults,
  setSourceHidden,
  setGroupConfig,
  setAiAutoEnter,
  setFlatLayoutFewSources,
  setSelectionSearchEnabled,
  setSelectionSearchSource,
  createSiteInstanceDefinition,
  updateSiteInstanceDefinition,
  deleteSiteInstanceDefinition,
  createCustomEngineDefinition,
  updateCustomEngineDefinition,
  deleteCustomEngineDefinition,
  createProviderInstance,
  updateProviderInstance,
  deleteProviderInstance,
  ensureDefaultInstance,
} from './storage';
import { t } from './i18n';
import type { SearchCacheEntry, SearchCacheSummary } from './search-cache';
import { buildExportPayload, parseImportPayload, previewImport, mergeImport, type ConfigExport, type ImportReport } from './config-io';
import { packageAgentSkill } from './agent-skill-packager';
import { SKILL_VARIANT } from './skill-variant';
import { errorMessage, getSchemaReady } from './gateway/shared';

// getSchemaReady 已迁至 lib/gateway/shared.ts（懒加载 memoization 注释随迁）；
// 此处命名 re-export 保持 barrel 公共面不变（KTD3：shared 只放 getSchemaReady）。
export { getSchemaReady } from './gateway/shared';

// 搜索核心已迁至 lib/gateway/search-core.ts；4 个公共名以命名 re-export 保持 barrel 面
// 不变（KTD3）。
export { handleSearch, handleTestKey, handleGetProviderConfig, resolveInstance } from './gateway/search-core';

// 聚合域已迁至 lib/gateway/aggregate.ts；全部导出皆公共，barrel 用 export *（KTD3）。
export * from './gateway/aggregate';

// agent 桥接域已迁至 lib/gateway/agent-sources.ts；全部导出皆公共，barrel 用 export *（KTD3）。
export * from './gateway/agent-sources';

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

export async function handleGetSearchCacheSummaries(): Promise<SearchCacheSummary[]> {
  await getSchemaReady();
  return getSearchCacheSummaries();
}

export async function handleGetCachedSearchEntry(id: string): Promise<SearchCacheEntry | null> {
  await getSchemaReady();
  return getCachedSearchEntry(id);
}

export async function handleDeleteCachedSearch(id: string): Promise<void> {
  await getSchemaReady();
  await deleteCachedSearch(id);
}

export async function handleClearSearchCache(): Promise<void> {
  await getSchemaReady();
  await clearSearchCache();
}

/**
 * 导出配置：worker 组装 payload（含明文 key）→ 转 data URL → browser.downloads.download 触发下载。
 * key 明文从不进入页面内存（R7 保全）：worker 是 key 的唯一读者，下载由 worker 直接发起。
 */
export async function handleExportConfig(
  onDownload: (url: string, filename: string) => Promise<void> = triggerDownload,
): Promise<{ ok: true; filename: string } | { ok: false; error: { kind: 'invalid' | 'download_failed'; message: string } }> {
  await getSchemaReady();
  let payload;
  try {
    payload = await buildExportPayload();
  } catch (e) {
    // storage 读取失败 ≠ 下载失败：单独归类为 invalid，避免误导用户以为是下载被阻断。
    return { ok: false, error: { kind: 'invalid', message: errorMessage(e) } };
  }
  try {
    const json = JSON.stringify(payload, null, 2);
    const dataUrl = `data:application/json;charset=utf-8,${encodeURIComponent(json)}`;
    const filename = buildExportFilename(payload.exportedAt);
    await onDownload(dataUrl, filename);
    return { ok: true, filename };
  } catch (e) {
    return { ok: false, error: { kind: 'download_failed', message: errorMessage(e) } };
  }
}

/**
 * 打包 Agent Skill：worker 抓取随包模板 → stamp 当前扩展 runtime id → STORE zip →
 * 转 data URL → browser.downloads.download 直接发起下载。key 与打包产物均不进页面内存（R7 同理），
 * 页面只收到 ok/err 状态。
 */
export async function handlePackageAgentSkill(
  onDownload: (url: string, filename: string) => Promise<void> = triggerDownload,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { dataUrl, filename } = await packageAgentSkill(SKILL_VARIANT);
    await onDownload(dataUrl, filename);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

/** 预览导入效果（dry-run）：校验 payload → 返回 diff（填空 key + prefs 变更），不写 storage。 */
export async function handlePreviewImport(
  payload: ConfigExport,
): Promise<{ ok: true; preview: Awaited<ReturnType<typeof previewImport>> } | { ok: false; error: { kind: 'invalid'; message: string } }> {
  await getSchemaReady();
  const parsed = parseImportPayload(payload);
  if (!parsed.ok) {
    return { ok: false, error: { kind: 'invalid', message: parsed.error } };
  }
  try {
    const preview = await previewImport(parsed.value);
    return { ok: true, preview };
  } catch (e) {
    return { ok: false, error: { kind: 'invalid', message: errorMessage(e) } };
  }
}

/** 导入配置：校验 payload → 合并写回（仅填空 key + 可选覆盖 prefs）。 */
export async function handleImportConfig(
  data: { payload: ConfigExport; applyPrefs: boolean },
): Promise<{ ok: true; report: ImportReport } | { ok: false; error: { kind: 'invalid'; message: string } }> {
  await getSchemaReady();
  const parsed = parseImportPayload(data.payload);
  if (!parsed.ok) {
    return { ok: false, error: { kind: 'invalid', message: parsed.error } };
  }
  try {
    const report = await mergeImport(parsed.value, { applyPrefs: data.applyPrefs });
    return { ok: true, report };
  } catch (e) {
    return { ok: false, error: { kind: 'invalid', message: errorMessage(e) } };
  }
}

function buildExportFilename(ts: number): string {
  const d = new Date(ts);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const HH = String(d.getHours()).padStart(2, '0');
  const MM = String(d.getMinutes()).padStart(2, '0');
  return `juso-config-${yyyy}${mm}${dd}-${HH}${MM}.json`;
}
