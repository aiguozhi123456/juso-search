import { describe, expect, it, vi } from 'vitest';
import * as gateway from '@/lib/gateway';

// gateway 经 lib/skill-variant 引用构建期 define（__SKILL_VARIANT__），vitest 不应用
// wxt 的构建期 vite.define，需显式钉住（同 tests/aggregate-gateway.test.ts 先例）。
vi.mock('@/lib/skill-variant', () => ({ SKILL_VARIANT: 'prod' }));

/**
 * lib/gateway barrel 公共导出面快照（运行时键快照）。
 *
 * 52 项全部为运行时值；gateway 零类型导出，类型由 typecheck 覆盖。计数口径：
 * 4 search-core（barrel 命名 re-export）+ 1 shared（getSchemaReady）+ 8 aggregate
 * （export *）+ 9 agent-sources（export *）+ 21 entity-crud（export *）
 * + 8 cache-config-io（export *）+ 1 installDownloadFilenameGuard = 52
 * （来自拆分时的导出全量盘点）。新增公共导出必须显式更新本清单（这是守卫，不是
 * 文档）——防止未来用 `export *` 静默泄漏跨域内部 helper（search-core 的
 * runProviderSearch/resolveBareProvider/toSearchError 与 shared 的 errorMessage
 * 靠 barrel 精确命名 re-export 排除，KTD3）。
 */
describe('gateway barrel export surface', () => {
  it('exposes exactly the 52 runtime exports (alphabetical snapshot)', () => {
    expect(Object.keys(gateway).sort()).toEqual([
      // 聚合域 tunables（2）+ agent 域消息常量（1）
      'AGGREGATE_ENGINE_MEMBER_CONCURRENCY',
      'AGGREGATE_ENGINE_MEMBER_TIMEOUT_MS',
      'MSG_AGENT_ENGINE_SEARCH_DISABLED',
      // 函数（49）
      'getSchemaReady',
      'handleAggregateSearch',
      'handleAiInjectAllowed',
      'handleClearProviderMaxResults',
      'handleClearSearchCache',
      'handleCreateAggregateInstance',
      'handleCreateCustomEngine',
      'handleCreateProviderInstance',
      'handleCreateSiteInstance',
      'handleDeleteAggregateInstance',
      'handleDeleteCachedSearch',
      'handleDeleteCustomEngine',
      'handleDeleteProviderInstance',
      'handleDeleteProviderKey',
      'handleDeleteSiteInstance',
      'handleExportConfig',
      'handleGetCachedSearchEntry',
      'handleGetProviderConfig',
      'handleGetSearchCacheSummaries',
      'handleImportConfig',
      'handleListAgentAggregates',
      'handleListAgentEngines',
      'handleListAgentInstances',
      'handleListAgentProviders',
      'handleListAgentSites',
      'handlePackageAgentSkill',
      'handlePreviewImport',
      'handleSaveProviderKey',
      'handleSearch',
      'handleSearchAggregate',
      'handleSearchInstance',
      'handleSearchSiteInstance',
      'handleSetActiveSource',
      'handleSetAiAutoEnter',
      'handleSetFlatLayoutFewSources',
      'handleSetGroupConfig',
      'handleSetProviderMaxResults',
      'handleSetRerankConfig',
      'handleSetSelectionSearchEnabled',
      'handleSetSelectionSearchSource',
      'handleSetSourceHidden',
      'handleTestKey',
      'handleTestRerank',
      'handleUpdateAggregateInstance',
      'handleUpdateCustomEngine',
      'handleUpdateProviderInstance',
      'handleUpdateSiteInstance',
      'installDownloadFilenameGuard',
      'resolveInstance',
    ]);
    expect(Object.keys(gateway)).toHaveLength(52);
  });
});
