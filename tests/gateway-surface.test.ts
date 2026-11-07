import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as gateway from '@/lib/gateway';

// gateway 经 lib/skill-variant 引用构建期 define（__SKILL_VARIANT__），vitest 不应用
// wxt 的构建期 vite.define，需显式钉住（同 tests/aggregate-gateway.test.ts 先例）。
vi.mock('@/lib/skill-variant', () => ({ SKILL_VARIANT: 'prod' }));

/**
 * lib/gateway barrel 公共导出面快照（运行时键快照）。
 *
 * 53 项全部为运行时值；gateway 零类型导出，类型由 typecheck 覆盖。计数口径：
 * 4 search-core（barrel 命名 re-export）+ 1 shared（getSchemaReady）+ 9 aggregate
 * （export *，含脱敏 eligibility 布尔 helper isRerankConfiguredForEligibility）
 * + 9 agent-sources（export *）+ 21 entity-crud（export *）
 * + 8 cache-config-io（export *）+ 1 installDownloadFilenameGuard = 53
 * （来自拆分时的导出全量盘点）。新增公共导出必须显式更新本清单（这是守卫，不是
 * 文档）——防止未来用 `export *` 静默泄漏跨域内部 helper（search-core 的
 * runProviderSearch/resolveBareProvider/toSearchError 与 shared 的 errorMessage
 * 靠 barrel 精确命名 re-export 排除，KTD3）。
 */
describe('gateway barrel export surface', () => {
  it('exposes exactly the 53 runtime exports (alphabetical snapshot)', () => {
    expect(Object.keys(gateway).sort()).toEqual([
      // 聚合域 tunables（2）+ agent 域消息常量（1）
      'AGGREGATE_ENGINE_MEMBER_CONCURRENCY',
      'AGGREGATE_ENGINE_MEMBER_TIMEOUT_MS',
      'MSG_AGENT_ENGINE_SEARCH_DISABLED',
      // 函数（50）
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
      'isRerankConfiguredForEligibility',
      'resolveInstance',
    ]);
    expect(Object.keys(gateway)).toHaveLength(53);
  });

  it('export * 域模块不得与 barrel 命名 re-export 同名（同名 star 导出会被静默遮蔽）', () => {
    // 机制说明：eslint 的 gateway barrel-only 守卫连测试文件也禁深层导入（'@/lib/gateway/aggregate'
    // 是深层导入、必报错），无法在测试里 namespace-import 四个域模块做运行时键断言，故走
    // fs 文本扫描：读四个 export * 域模块的源码，断言顶层导出位置不出现 barrel 的五个具名。
    // 动机：barrel 的命名 re-export（index.ts 的 search-core 4 名 + getSchemaReady）在 ESM
    // 语义下静默优先于 star 导出——某域模块若出现同名顶层导出，会被具名遮蔽且键快照看不见
    // （Object.keys 只反映具名胜出后的最终面）。路径解析依赖仓库测试以仓库根为 cwd 的约定
    // （同 tests/eslint-gateway-boundary.test.ts 先例）。
    const reservedNames = ['handleSearch', 'handleTestKey', 'handleGetProviderConfig', 'resolveInstance', 'getSchemaReady'];
    const starModules = ['aggregate', 'agent-sources', 'entity-crud', 'cache-config-io'];
    const violations: string[] = [];
    for (const moduleName of starModules) {
      const source = readFileSync(join('lib', 'gateway', `${moduleName}.ts`), 'utf8');
      for (const name of reservedNames) {
        // 两种顶层导出形态：`export (async )?(const|function|class) <name>`；`export { … <name> … }`
        // 且 <name> 不是 `as 别名` 的源绑定形态（`export { x as <name> }` 才是遮蔽形态，照样命中；
        // `export { <name> as 别名 }` 导出的公共名是别名，不遮蔽，须放行）。
        if (
          new RegExp(`export\\s+(?:async\\s+)?(?:const|function|class)\\s+${name}\\b`).test(source)
          || new RegExp(`export\\s*\\{[^}]*\\b${name}\\b(?!\\s*as\\b)`).test(source)
        ) {
          violations.push(`${moduleName}.ts: ${name}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
