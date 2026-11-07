// 下载文件名守卫子系统（纯移动拆分）：triggerDownload 供本文件导出/打包 handler 使用；
// installDownloadFilenameGuard 原样 re-export，background.ts 等消费方零改动。
import { triggerDownload } from './download-filename-guard';
export { installDownloadFilenameGuard } from './download-filename-guard';
import {
  clearSearchCache,
  deleteCachedSearch,
  getCachedSearchEntry,
  getSearchCacheSummaries,
} from './storage';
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

// key 与实体 CRUD + prefs 域已迁至 lib/gateway/entity-crud.ts；全部导出皆公共，barrel 用 export *（KTD3）。
export * from './gateway/entity-crud';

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
