---
title: "Splitting lib/gateway.ts into a domain directory behind an index.ts barrel — barrel geometry is part of the pattern, not an implementation detail"
date: 2026-11-07
last_updated: 2026-11-07
category: architecture-patterns
module: lib/gateway
problem_type: architecture_pattern
component: tooling
severity: medium
applies_when:
  - "Splitting a large worker-handler module (one file, many message domains) into a directory without changing any caller imports"
  - "Re-validating a previous 'not worth splitting' verdict whose premise may have lapsed (thin-delegation judgments carry a date, not a permanence)"
  - "Landing a barrel that must survive its own no-restricted-imports guard (why a file-shaped barrel self-collides and index.ts geometry is mandatory)"
  - "Enforcing barrel-only imports via eslint double-block wiring (repo-wide block + page/redline blocks re-spread — flat config last-block-wins) with a dynamic-import fallback"
  - "Locking a barrel's public export surface with an alphabetical runtime-key snapshot test plus a lint-rule-effectiveness test"
related_components:
  - lib/gateway/index.ts
  - lib/gateway/search-core.ts
  - lib/gateway/shared.ts
  - lib/gateway/aggregate.ts
  - lib/gateway/agent-sources.ts
  - lib/gateway/entity-crud.ts
  - lib/gateway/cache-config-io.ts
  - lib/download-filename-guard.ts
  - eslint.config.mjs
  - tests/gateway-surface.test.ts
  - tests/eslint-gateway-boundary.test.ts
tags: [module-split, barrel-exports, esm-single-instance, no-restricted-imports, snapshot-test, byok, flat-config, desensitized-boundary]
---

# lib/gateway.ts → lib/gateway/：worker 处理器按域拆分——barrel 几何是模式的一部分，守卫组合让它不回退

## Context

`lib/gateway.ts` 是这个 WXT + React + TypeScript Chrome MV3 扩展的 worker 消息网关：拆分前 1005 行、52 个导出符号，全部经 `@/lib/gateway` 消费。它长期承载三类本质不同的东西：

- **领域 handler 簇**：搜索核心（`handleSearch` / `handleTestKey` / `handleGetProviderConfig` + resolver 链 + 错误映射）、聚合（扇出机器 + rerank 配置/测试 + 聚合实例 CRUD）、agent bridge 集群（5 个脱敏清单 + 实例/站点/聚合搜索）、key 与实体 CRUD + prefs（provider key、maxResults、site/custom/provider instance、source 图 prefs）、cache 与 config-IO（缓存四 handler + 导出/打包/预览/导入）；
- **横切基建**：`getSchemaReady` 双版本 schema 启动护栏、下载文件名守卫子系统（后来整体移出为 `lib/download-filename-guard.ts`）；
- **信任边界**：BYOK——key 仅 worker 读；agent 桥接面只出脱敏清单。

在 2026-08-14 的 storage 拆分全库扫描中，gateway 被判为**不值得拆**，对照清单原文：「`lib/gateway.ts` 的薄委托包装：大是因为 handler 多，但每个 handler 是几行委托，拆出去只增加一层间接，无域边界可循」。**该判定的前提在 2026-11 已失效**：聚合搜索落地后，gateway 不再是"几行委托"——

1. **多自然域边界**：聚合扇出机器约 270 行是真域逻辑（engine 成员信号量限流、KTD15 门控豁免、成员错误分型不折叠、rerank 同分稳定保持候选序），而"几行委托"的部分（key 与实体 CRUD + prefs 簇）自身聚成独立域。原文件里三个 `===` section 标记（搜索/CRUD/缓存簇）就是现成的域边界线索——边界不是人为切的；
2. **宽公共面**：52 个导出被 background 与全部测试统一经 `@/lib/gateway` 消费，barrel 原样保面，零调用方改动；
3. **领域与基建混杂**：`getSchemaReady` 启动护栏、下载守卫子系统与领域 handler 平铺同一层。

一句话：**"薄委托包装"不是文件的永久属性，是某个时间点的快照——判定要带日期戳，域长出来就要重判**。拆分的收益依然来自"把已有的域边界变成模块边界"，storage 先例的三条判据原样适用，2026-11 的 gateway 三条全中。

## Guidance

### 域映射：一簇 handler 一个域模块，横切叶子单独成文件

7 个文件的职责划分（`lib/gateway.ts` → `lib/gateway/`；`lib/gateway.ts` 删除）：

```
lib/gateway/
├── search-core.ts     # handleSearch / handleTestKey / handleGetProviderConfig + resolver 链
│                      #（resolveInstance/resolveSearchSource/resolveBareProvider）+ runProviderSearch
│                      # + toSearchError/withKeylessRateLimitHint —— 4 个名经 barrel 命名 re-export
├── shared.ts          # getSchemaReady（懒加载 memoized 启动护栏）+ errorMessage（纯文案 helper）——
│                      # 横切叶子，barrel 只 re-export getSchemaReady 这一个公共名（KTD3）
├── aggregate.ts       # 聚合扇出机器（信号量限流、KTD15② 豁免决策）+ rerank 配置/测试 + 聚合实例
│                      # CRUD —— 9 个公共导出（6 handler + 2 tunables + 1 脱敏 eligibility 布尔
│                      # helper isRerankConfiguredForEligibility），barrel 用 export *
├── agent-sources.ts   # agent bridge 集群：5 个脱敏清单 + handleSearchInstance/ handleSearchSiteInstance
│                      # / handleSearchAggregate —— 9 个公共导出，export *；本文件零 key 读取路径（R8：
│                      # eligibility 的 rerank 维度经 aggregate.ts 的脱敏布尔 helper 进入）
├── entity-crud.ts     # provider key 保存/清除 + maxResults（clear-on-set 失效）+ 三类实体 CRUD
│                      # + prefs setter —— 21 个 handler 全部公共，export *
├── cache-config-io.ts # 缓存四 handler + handleExportConfig / handlePackageAgentSkill /
│                      # handlePreviewImport / handleImportConfig —— 8 个 handler，export *；
│                      # buildExportFilename 模块私有
└── index.ts           # barrel：provenance 头注释 + 命名 re-export（search-core 4 名、shared 1 名）
                       # + export * ×4 + download guard re-export，零实现代码
```

两条映射规则：

- **信任边界优先于功能聚类**。`agent-sources.ts` 单独成域不是因为功能最近（它也调搜索），而是因为 R8 脱敏边界要落为**文件边界**：该文件不 import 任何 key 读取路径，边界由模块结构承载，lint 红线（见下）才有了明确的落点。
- **跨域 helper 留在本域、靠 barrel 命名清单挡在公共面外**。`runProviderSearch` / `resolveBareProvider` / `toSearchError`（search-core）与 `errorMessage`（shared）被兄弟域经目录内相对导入复用，但不出 barrel——`export *` 会把它们静默提升为公共 API，KTD3 用精确命名 re-export 排除。

### barrel 几何前提：文件形 barrel 会自撞自家守卫（本次走查裁决的教训）

`no-restricted-imports` 同样拦截 `export ... from`。如果照抄"一个模块一个目录"却把 barrel 做成文件形（`lib/gateway.ts` 对域模块 `export ... from './gateway/aggregate'`），re-export 说明符 `'./gateway/aggregate'` 会命中 `'./gateway/*'` 模式——**barrel 第一行就 lint 全红**。storage 幸免仅因其 barrel 是 `lib/storage/index.ts`、内部说明符（`'./keys'`、`'./source-graph-store'`）不带 `storage/` 前缀，天然不命中模式。

所以抄 storage 模式清单时必须**一并抄几何**：barrel 落 `lib/gateway/index.ts`（R1），消费者 `'@/lib/gateway'` 解析到 index.ts，豁免靠的是 index.ts 几何而非模式尾缀。这是"抄守卫清单"的隐含前提，漏抄就不是守卫失效，而是守卫把合法代码全部拦死。

### 守卫组合：双块接线 + 动态导入兜底 + scoped 红线 + 两个测试

- **eslint 双块接线**：`GATEWAY_BARREL_ONLY_PATTERNS`（`['@/lib/gateway/*', '**/lib/gateway/*', '../gateway/*', './gateway/*']`，regex 别名与任意深度相对路径全形态）进 repo-wide 块（`**/*.{ts,tsx,js,mjs,cjs}`），并且**必须重铺进页面信任域块**（`entrypoints/**` + `components/**`，`background.ts` 豁免）——flat config 中同文件多块命中时**后块的规则选项整体胜出**，页面块只写自己的红线而不重铺深层导入模式，页面文件就会在覆盖中静默失去 barrel-only 禁令。
- **动态导入兜底**：`no-restricted-imports` 只查静态 import/export，动态 `import()` / `require()` 是其已知盲区，由 `no-restricted-syntax` 的字符串字面量选择器兜底（`GATEWAY_DYNAMIC_SUBMODULE_SELECTORS`；`ImportExpression` 与 `CallExpression[callee.type='Import']` 两形态都挂）。模板字符串拼路径的动态导入无法静态匹配，是已知残余绕过口，靠评审兜底。
- **R8 scoped key-symbol 红线**：`lib/gateway/agent-sources.ts` 专用块——`importNames` 与 storage 页面红线清单逐字一致（`getKey` / `setKey` / `clearKey` / `KEYS_KEY` / `RERANK_CONFIG_KEY` / `getRerankConfig` / `setRerankConfig` / `buildAggregateProjection`），经 `'@/lib/storage'`（别名）或 `'../storage'`（裸相对 barrel）导入任一即报 error；脱敏 API（`getProviderConfigSnapshot` / `getConfiguredProviderIds`，只回 id / 布尔）不在其列、正常放行。该守卫块同样重铺 storage + gateway 的 barrel-only 模式与两条动态选择器——镜像页面块的处理，否则 agent-sources.ts 会在后块覆盖中丢失全仓深层导入禁令。
- **`tests/eslint-gateway-boundary.test.ts` 四探针**（用 ESLint API 直接 lint 探针源码）：① 页面侧深层导入报错（页面块重铺后禁令不丢失）；② 测试文件深层导入静态与动态形态均报错；③ barrel 导入放行；④ agent-sources 导入每个 key 面符号报错（R8 回归钉，别名与 `'../storage'` 裸相对双形式——后者曾是旧 regex 的逃逸口，见下）且该守卫块重铺了既有禁令。它锁的是 `eslint.config.mjs` 守卫块本身的有效性——未来改配置把接线改静默失效时会被抓，而不是等到下一次深层导入真的发生。
- **`tests/gateway-surface.test.ts` 53 键快照**：字母序锁死 barrel 的公共导出面。口径 = **运行时键**（`Object.keys`）——gateway 零类型导出，类型面由 typecheck 覆盖。计数：4 search-core（命名 re-export）+ 1 shared（getSchemaReady）+ 9 aggregate + 9 agent-sources + 21 entity-crud + 8 cache-config-io + 1 installDownloadFilenameGuard = 53；52 项来自拆分前导出全量盘点逐键对账，+1 为脱敏重构新增的 `isRerankConfiguredForEligibility`（agent-sources 的 eligibility 输入脱敏为布尔，经快照显式记账）。任何人给子模块加公共导出，这条测试强制他显式更新快照——公共面的扩张从"静默"变成"显式审查点"。

### 防护注释逐字迁移是验收项，不是风格偏好

三处历史上防过真退化的注释逐字随迁（KTD6），改写措辞就是在制造未来的漂移：

- **clear-on-set 顺序注释**（`lib/gateway/entity-crud.ts` `handleSetProviderMaxResults`）：「maxResults 变更后，旧缓存条目的结果条数已过时（cache key 不含 maxResults），清空缓存避免命中返回错误条数的旧响应。」——per-provider-config-worker-injection 文档记载其存在就是为了拦住未来的"优化"删掉 `clearSearchCache()`；
- **KTD15② 门控豁免决策注释**（`lib/gateway/aggregate.ts` `runEngineAggregateMember` 上方）：「聚合的 engine 成员**不走** engineSearchEnabled 门控……判据全文与三条件索引：docs/solutions/architecture-patterns/engine-extraction-for-user-initiated-aggregate.md」——含判据文档索引，是决策记录的代码锚点；
- **懒加载 memoization 副作用注释**（`lib/gateway/shared.ts` `getSchemaReady`）：「懒加载 memoized：首次调用才触发 ensure（而非模块 import 即触发），避免测试 import gateway 时副作用运行。多次调用返回同一 promise。」——防有人把它"优化"成 import 即触发。

**接缝调和审计结论**（跨域接缝逐项核对）：`cacheKeyId` 线程完整——`resolveInstance` → `runProviderSearch` → `getCachedSearch` / `saveCachedSearch` 的 per-instance 键控跨 search-core 与 cache 两侧边界不被拆散（这是 provider-instance-multi-config-model 记载的 IU4/IU6 接缝 bug 的同一位置）；`getSchemaReady` 的 `let schemaReadyPromise` 是单 `let` 全仓唯一（grep 验证）；52 键公共面与拆分前逐键等价。

### ESM 单实例：域内相对导入与外部 barrel 解析到同一模块

拆分后 `aggregate.ts` 内部 `import { resolveInstance } from './search-core'`，外部调用方经 barrel 间接触达同一批函数。ESM 的模块标识是**解析后的路径**：`./search-core` 从 barrel 侧和从兄弟模块侧解析到同一个文件，就是同一个模块实例，`schemaReadyPromise` 只初始化一次——"目录内部相对导入 + 外部统一 barrel"结构安全的规范基础与 storage 拆分完全相同。深层导入（`@/lib/gateway/search-core`）的三层危险也因此相同：绕过 barrel 命名清单、绕过 `vi.mock('@/lib/gateway')` 边界、诱导复制第二份实现。规范保障（单实例）+ 机制化禁令（lint）合在一起，不变量才闭环。

### 新 handler 工作流：打开对应域文件实现 + barrel 一行导出，不设域注册表

新增消息 handler 时：打开对应域文件实现，barrel 增加一行导出（R9）。`export *` 域（aggregate / agent-sources / entity-crud / cache-config-io）的新导出自动纳入公共面——但 53 键快照会立即拦下，强制显式记账；search-core / shared 走 barrel 命名清单，新公共名要改命名 re-export 行。不建 handler 注册表——消息分发在 `background.ts` 按名显式接线，拆分不改这个形态。

## Why This Matters

### 脱敏边界从注释约定升级为文件边界 + 机器强制

拆分前"agent 桥接面不碰 key"靠评审与注释维系；拆分后 `agent-sources.ts` 是一个物理文件，其中没有任何 key 读取路径，eslint 专用块把"该文件不得导入 key 面符号"变成机器强制（R8）。**信任边界落为文件边界是拆分能买到的独特收益**——单文件时代不存在"这个文件不 import 什么"这种可执行命题。

配套教训（脱敏收尾时补课）：守卫 regex 的覆盖声明必须对照**文件里的真实说明符形态**校验。R8 红线初版照抄 storage 页面红线的 regex（`^(?:@\/|\.\.?\/)*lib\/storage$`），而 gateway 域文件导入兄弟 lib 模块的惯例是裸相对 `'../storage'`（无 `lib/` 段）——`agent-sources.ts` 恰以此形态导入 `getRerankConfig` 供 agent 清单 eligibility，红线从未命中，"零 key 读取路径"声明与机器守卫双双失真。收尾分两步闭环：① **输入脱敏**——eligibility 的 rerank 维度经 aggregate.ts 的 `isRerankConfiguredForEligibility()` 以布尔进入（RerankConfig 对象不出聚合域），`agent-sources.ts` 不再需要任何 key 面符号；② **regex 拓宽**——`'^(?:@\/lib\/storage|\.\.\/storage)$'` 覆盖别名与裸相对双形式，边界测试加相对形式回归钉。两步缺一不可：只脱敏则守卫对同形态的回归无牙，只拓宽则存量导入直接报错（重构无法落地）。

### flat config 的后块胜出是双刃剑

页面信任域块与 agent-sources 红线块都必须排在 repo-wide 块之后，且各自重铺全部既有禁令。接线正确时这是表达信任分层的唯一方式；接线遗漏时它静默吞掉禁令。这正是四探针测试存在的理由：守卫配置自身也要有回归钉。

### 零调用方改动的价值（与 storage 先例一致）

background.ts 与全部测试原本就统一走 `@/lib/gateway`，拆分 diff 纯结构性；`vi.mock('@/lib/gateway')` 按说明符匹配，barrel 换几何不受影响。

## When to Apply

适用——三条同时满足再动手：

- 文件内存在**多个自然域边界**（handler 簇 + 各自专属的 helper/常量，或已有 `===` section 标记可辨），拆分是把已有边界变成模块边界；
- **宽公共面且消费方统一经模块根导入**，barrel 能原样保面、零调用方改动；
- 文件混有**横切基建**（启动护栏、守卫子系统）或存在需要**文件化的信任边界**（脱敏面、key 面），拆分能让边界可执行。

另有一条前置：**上一轮"不值得拆"的判定必须按当前文件重验**。判定带日期戳——前提（如"每个 handler 都是几行委托"）被后续功能推翻时，旧结论作废。

再一条边界提醒：**文件级红线保护的是文件，不是 agent 面**。agent 入口 handler 天然可以住在 key 合法的模块里（`handleSearch` 是 agent 桥接面的一部分，合法居于读 key 的 search-core.ts）——把 agent 面扩到 `agent-sources.ts` 之外的新模块时，R8 红线的 `files:` 作用域要跟着重审，别默认"守卫在守护就等于面被守护"。

不适用：

- **真正的薄委托层**——逐簇核对后确实每一项都是几行委托、无专属 helper、无域簇可辨（核对动作不能省，旧结论不能复用）；
- React 页面组件——按子组件提取，不按域拆文件；
- CSS / 样式文件——低价值高风险；
- 导出数本来就少的内聚模块（如 `config-io.ts`）——拆开反而分离了校验与被校验形状。

## Examples

### Before / After

Before（单文件，2026-11 拆分前）：

```
lib/gateway.ts（1005 行 / 52 exports）
├── 搜索核心 handler + resolver 链 + BYOK 路径
├── 聚合扇出机器（~270 行：信号量限流 / 错误分型 / rerank 排序）+ 聚合 CRUD
├── agent bridge 脱敏清单 + 站点/聚合搜索（与 key 路径同层——边界只靠注释）
├── key 与实体 CRUD + prefs（21 个几行委托 handler）
├── 缓存四 handler + 导出/打包/导入
└── getSchemaReady 启动护栏 + 下载守卫子系统（横切基建平铺）
```

After：见 Guidance 第一节的目录树。7 文件、barrel 零实现代码，消费者与测试零改动。

### 守卫接线（eslint.config.mjs 摘要）

```ts
// repo-wide 块（**/*.{ts,tsx,js,mjs,cjs}）
'no-restricted-imports': ['error', { patterns: [...STORAGE_BARREL_ONLY_PATTERNS, ...GATEWAY_BARREL_ONLY_PATTERNS] }],
'no-restricted-syntax': ['error', ...STORAGE_DYNAMIC_SUBMODULE_SELECTORS, ...GATEWAY_DYNAMIC_SUBMODULE_SELECTORS],

// 页面信任域块：后块整体胜出，必须重铺 STORAGE_ + GATEWAY_ 的模式与选择器，再加页面红线
// agent-sources 块：镜像页面块的重铺处理，再加 GATEWAY_AGENT_SOURCES_REDLINE_PATTERNS（R8）
```

### 导出面快照（53 项运行时键）

```ts
// tests/gateway-surface.test.ts
it('exposes exactly the 53 runtime exports (alphabetical snapshot)', () => {
  expect(Object.keys(gateway).sort()).toEqual([ /* 全列表 */ ]);
  expect(Object.keys(gateway)).toHaveLength(53);
});
```

文件头注释写明计数口径（4+1+9+9+21+8+1）与守卫意图：防止未来用 `export *` 静默泄漏跨域内部 helper——`runProviderSearch` / `resolveBareProvider` / `toSearchError` 与 `errorMessage` 靠 barrel 精确命名 re-export 排除。

## Prevention

- **导出面快照测试**（`tests/gateway-surface.test.ts`）：字母序锁定全部 53 项运行时导出 + `toHaveLength(53)`，注释写明"零类型导出、计数口径"；另有一条 fs 文本扫描断言四个 `export *` 域模块的顶层导出不得与 barrel 五个命名 re-export 同名（同名会被具名静默遮蔽，键快照看不见）。
- **lint 规则有效性测试**（`tests/eslint-gateway-boundary.test.ts`）：四探针锁守卫块接线，防配置改动静默失效。
- **`no-restricted-imports` + `no-restricted-syntax` 兜底**（`eslint.config.mjs`）：静态深层导入与动态 `import()` / `require()` 都报 error，message 写明"稳定公共 API 面"理由；页面块与 agent-sources 块重铺全部既有模式。
- **`no-restricted-imports` 的 group 模式走 gitignore 语义，不是 minimatch**（评审轮实证教训）：模式匹配用的是 `ignore` 包——字面量 `'../gateway/*'` 只命中恰好一层的相对导入，`'../../gateway/x'` 直接漏过；深度容忍要靠 `'**/gateway/*'`（本仓库最终形态），且它不命中 barrel 内部说明符（`'./search-core'` 无 `gateway/` 段）。给守卫加模式时用真实 ESLint 探针双向验证（绕过方向 + 误伤方向），不要凭 glob 直觉。
- **barrel 几何检查**：新拆分的 barrel 必须是目录 `index.ts`——文件形 barrel 的 re-export 说明符会自撞 `no-restricted-imports`。
- **拆分类重构的固定检查项**（storage 先例清单原样适用）：防护注释逐字迁移作为验收项（KTD6）；跨域接缝调和审计（cacheKeyId 线程、单 `let`、导出面逐键对账）；grep 旧路径清理文档与注释引用；确认新目录已被 git 跟踪；全量 `npm run typecheck` + `npm run lint` + `npm test` 对账。

## Related

- `docs/solutions/architecture-patterns/storage-barrel-split-preserving-queue-invariants.md` — 本模式的先例（判据三条件、barrel 保面、守卫组合的原始出处）；其 2026-08-14 对照清单对 `lib/gateway.ts`「薄委托包装、无域边界可循」的判定前提已失效，由本文接续。
- `docs/solutions/architecture-patterns/per-provider-config-worker-injection.md` — worker 注入先例；`handleSetProviderMaxResults` 的 clear-on-set 防护注释在本次拆分中逐字迁移，就是该文档记载的"拦住未来优化"契约。
- `docs/solutions/architecture-patterns/agent-bridge-source-instance-exposure.md` — agent 桥接脱敏 handler 的端到端配方；R8 文件边界 + scoped 红线守护其"清单绝不带 key"不变量。
- `docs/solutions/architecture-patterns/instantiated-aggregate-search-architecture.md` — 聚合扇出机器（本次拆分中最大的真域逻辑簇，推翻旧判定的直接证据）的架构记录。
- `docs/solutions/architecture-patterns/agent-aggregate-engine-member-gating.md` — KTD15② 决策注释的判据全文；该注释在拆分中逐字随迁至 `lib/gateway/aggregate.ts`。
- `docs/solutions/architecture-patterns/provider-instance-multi-config-model.md` — `resolveInstance` 边界与 `cacheKeyId` 线程（接缝调和审计的核对对象，IU4/IU6 接缝 bug 的同一位置）。
