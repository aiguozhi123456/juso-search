---
title: gateway.ts 按域拆分 - Plan
type: refactor
date: 2026-11-07
topic: gateway-domain-split
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: ce-brainstorm
execution: code
---

# gateway.ts 按域拆分 - Plan

## Goal Capsule

- **目标:** 把 `lib/gateway.ts`（1005 行、52 个导出符号）按自然域拆为 `lib/gateway/` 域子模块 + `lib/gateway/index.ts` 薄壳 barrel（storage 同款几何，`lib/gateway.ts` 文件删除）；增量提取，每个域一步、每步四门禁全绿；行为零变化，storage 先例的守卫组合与 docs/solutions 判定更新同步落地。
- **产品权威:** 用户（项目所有者）——拆分范围（全面按域）、方案（A 薄壳 barrel）与四条成功信号均已在头脑风暴对话中拍板；产品范围遵循 `STRATEGY.md`，本次为纯结构重构，不触任何产品行为。
- **停止条件:** 任一门禁在纯移动步骤后转红且无法用零行为修正恢复 → 停下报告，不引入行为修复；跨域接缝调和发现语义漂移 → 停下确认，不静默"顺手修"。
- **执行画像:** 纯结构迁移，增量可回退；每单元一个原子 commit；由 `ce-work` 或 `/goal` 执行，PR 评审由用户负责。
- **未决阻塞:** 无。

---

## Product Contract

Product Contract 变更：R1（barrel 几何落点改为 `lib/gateway/index.ts`——eslint 守卫自反修复，消费者 `'@/lib/gateway'` 导入面不变；交互评审 2026-11-07 裁决）；其余 R-ID、边界与来源原样保留。原 Deferred-to-Planning 四问已在规划中解决，归入 Planning Contract。

### Summary

把 gateway.ts 的实现按域迁入 `lib/gateway/` 目录：搜索核心、agent bridge 集群、聚合（机器+rerank+聚合 CRUD）、key 与实体 CRUD+prefs、cache 与 config-IO 五个域模块，barrel 落 `lib/gateway/index.ts`（storage 同款几何，`lib/gateway.ts` 删除）。background.ts 与全部测试零改动；复制 storage 拆分的 eslint 深层导入禁令与导出面快照测试；补一篇 docs/solutions 更新 2026-08-14「gateway 不值得拆」的过期判定。

### Problem Frame

gateway.ts 在 2026-08-14 被 `docs/solutions/architecture-patterns/storage-barrel-split-preserving-queue-invariants.md` 的 control list 判为「薄委托包装……拆出去只增加一层间接，无域边界可循」。该判定的前提此后失效：聚合扇出机器（限流、成员分型、rerank 排序，约 270 行）已是真域逻辑，「几行委托」如今集中在 CRUD/prefs 簇——而那本身就是一个独立域。

今天的痛点：agent bridge 的脱敏 handler 集群与核心搜索处理器交错在同文件里，相关改动需要大范围上下横跳；「绝不返回 key」的脱敏边界只存在于注释约定，不体现在模块结构上。按同一份文档的三条判据衡量——多自然域边界、宽公共面、领域逻辑与基建混杂——gateway 今天三条全中。此前 `lib/download-filename-guard.ts` 的整体外移已经验证过一次低风险搬迁路径。

### Requirements

**域拆分（结构）**

- R1. barrel 落 `lib/gateway/index.ts`（storage 同款几何：消费者 `'@/lib/gateway'` 解析到 index.ts，与 `'@/lib/storage'` → `lib/storage/index.ts` 同构），自身不含业务逻辑；全部 handler 实现迁至 `lib/gateway/` 目录的域模块，`lib/gateway.ts` 文件删除。
- R2. 域模块按五个自然域划分：搜索核心（search/testKey/getProviderConfig + resolver 与 error helpers）、agent bridge 集群（全部 agent 入口 handler：脱敏清单 ×5、searchInstance、searchSiteInstance、searchAggregate、相关 MSG 常量）、聚合域（handleAggregateSearch 及扇出/限流/成员分型机器 + rerank 配置 + 聚合实例 CRUD）、key 与实体 CRUD+prefs 域（provider key、maxResults、站点实例/自定义引擎/实例 CRUD、偏好 setter）、cache 与 config-IO 域（搜索缓存四 handler、导出/导入/预览、skill 打包）；单域单文件、单一主题。
- R3. 域间依赖单向分层：搜索核心是最底层；聚合域与 agent bridge 域可依赖搜索核心；agent bridge 域可依赖聚合域（searchAggregate 委托 handleAggregateSearch）；其余域间依赖由规划阶段依实际调用图确认，不得新增反向依赖。

**行为与兼容**

- R4. 纯结构迁移，行为零变化：业务逻辑、错误分型与文案、i18n key、脱敏语义一律不动。
- R5. 消费者零改动：`entrypoints/background.ts` 与 5 个直接导入的测试文件的导入语句保持 `@/lib/gateway` 不变；`tests/background-handlers.test.ts` 的全量 mock 策略不变（合计 6 套相关测试）。
- R6. barrel 公共导出面与拆分前符号等价，以 export surface 快照测试锁定（同 `tests/storage-surface.test.ts` 模式）。

**守卫与演进**

- R7. 复制 storage 先例守卫：eslint `no-restricted-imports` 禁止 `lib/gateway/` 域模块的深层导入，所有消费者必须经 barrel。
- R8. agent bridge 域模块不 import 任何 key 读取路径——脱敏边界由模块结构承载，不依赖注释约定。
- R9. 新增 handler 的工作流：打开对应域文件实现、barrel 增加一行导出；不设域注册表。
- R10. 补一篇 docs/solutions 架构记录：更新 2026-08-14 对 gateway 的「不值得拆」判定（陈述前提失效与新判据映射），沉淀本次判据与守卫为下一个可复制先例。

模块结构与依赖方向：

```mermaid
flowchart TB
    CONSUMERS["background.ts + 5 个测试文件"] --> BARREL["@/lib/gateway（薄壳 barrel）"]
    BARREL --> SHARED["shared（getSchemaReady · errorMessage）"]
    BARREL --> SEARCH["搜索核心"]
    BARREL --> BRIDGE["agent-sources（agent bridge 集群）"]
    BARREL --> AGG["聚合域"]
    BARREL --> CRUD["entity-crud"]
    BARREL --> IO["cache-config-io"]
    BRIDGE --> AGG
    AGG --> SEARCH
    BRIDGE --> SEARCH
    SEARCH --> SHARED
    AGG --> SHARED
    BRIDGE --> SHARED
    CRUD --> SHARED
    IO --> SHARED
```

### Key Decisions

- **薄壳 barrel 优于无壳直连。** 消费者（background.ts 49 个导入符号 + 5 个测试文件）零改动，mock 重写风险归零；代价是一层间接与 barrel 每新增 handler 一行导出的维护成本——与 storage 先例完全一致。
- **聚合机器、rerank 配置、聚合 CRUD 归同一域文件。** 三者同源同域，扇出语义在一个文件里完整可读；它是最大的域文件，接受。
- **agent bridge 集群 = 全部 agent 入口 handler。** 用户痛点的直接解：脱敏 handler（含现居于搜索 section 的 discovery handler）聚成独立域后，bridge 域文件不出现 key 读取路径即为边界可辨。
- **否决无壳直连（B）与域注册表（C）。** B 的终态更干净但风险集中在 background-handlers.test.ts 全量 mock 重写；C 的注册收敛对 ~46 行平铺注册量级不痛，且越过本次题面。
- **守卫组合照抄 storage 先例。** eslint `no-restricted-imports` + 导出面快照测试是已验证组合，不发明新模式。

### Scope Boundaries

- 不做域注册表、不收敛 background.ts 的平铺注册层。
- 不做测试域迁移：测试继续经 barrel 导入，断言零改。
- 不动页面信任域的 eslint 红线块（`entrypoints/**`、`components/**` 豁免 background）。
- 不顺带任何行为优化：迁移中发现的可疑逻辑只记录不修改。
- 不限制域目录内部的相互导入（storage 先例同样只约束消费者，不约束 intra-directory 导入）。

### Dependencies / Assumptions

- 零改动方案的前提是消费面窄：唯一非测试运行时消费者是 `entrypoints/background.ts`（49 个导入符号，含 46 个 handler、`getSchemaReady`、`MSG_AGENT_ENGINE_SEARCH_DISABLED`、`installDownloadFilenameGuard`），其余 5 个直接导入的测试文件 + `tests/background-handlers.test.ts`（仅 vi.mock、无直接导入），合计 6 套相关测试——已全量验证。
- 假设：barrel-only 守卫照抄 storage 的全仓模式（含测试文件）；规划阶段已确认这是 storage 配置的实际形态（repo-wide 块无 ignores，测试同样被禁深层导入）。
- 依赖：storage 先例文档的守卫组合与快照测试模式可直接复制。

### Sources / Research

- `docs/solutions/architecture-patterns/storage-barrel-split-preserving-queue-invariants.md` — 拆分三判据、守卫模式、2026-08-14 旧判定原文（两处：control list 与 When to Apply 非适用清单；本次待更新）。
- `eslint.config.mjs:9-17` — `STORAGE_BARREL_ONLY_PATTERNS` barrel-only 守卫模式（repo-wide 块 :119-127 与页面块 :131-141 双处接线；`:11-13` 注释解释四种路径形态为何都要覆盖）。
- `tests/storage-surface.test.ts:15` — 导出面快照测试先例（101 个运行时导出；类型不进运行时命名空间，由 typecheck 覆盖）。
- `lib/gateway.ts:238,330,604` — 三个既有 `===` section 标记（域边界的现成线索）。
- `entrypoints/background.ts:94-176` — 平铺注册层（本次不动）。
- `lib/download-filename-guard.ts` — 此前从 gateway 整体外移的先例（`b06be57`，单 commit 纯移动，1010→974 行）。
- `tests/background-handlers.test.ts:17` — 全量 mock 消费方（零改动策略的约束来源）。
- `docs/solutions/architecture-patterns/per-provider-config-worker-injection.md` — BYOK 注入边界与 maxResults 清缓存顺序的防护注释。
- `docs/solutions/architecture-patterns/agent-bridge-source-instance-exposure.md` — 脱敏清单不变量与 eligible 同源判定。
- `docs/solutions/architecture-patterns/provider-instance-multi-config-model.md` — 并行单元接缝 bug 与默认参数漂移的前车之鉴。

---

## Planning Contract

### Key Technical Decisions

- **KTD1 域文件命名。** `lib/gateway/` 下六个模块：`search-core.ts`、`aggregate.ts`、`agent-sources.ts`、`entity-crud.ts`、`cache-config-io.ts`、`shared.ts`。`agent-sources` 有意避开既有 `lib/agent-bridge.ts`（loopback 协议模块）的同名混淆；`cache-config-io` 避开既有 `lib/config-io.ts`。
- **KTD2 横切叶子独立成 `shared.ts`。** `getSchemaReady`（懒加载 memoized，gateway 的单实例不变量：唯一一个模块级 `let`，懒初始化保证测试 import 无副作用——注释块 :81-89 原样随迁）与 `errorMessage`（聚合/bridge/config-IO 三方使用、搜索核心反而不用的纯 helper）都放叶子模块；三个搜索链路域与两个 CRUD/IO 域一律向它取用，不做"塞进搜索核心"的伪归属。
- **KTD3 barrel 用混合 re-export 风格。** 与 storage 先例同款：全部导出皆公共的模块（`aggregate`、`agent-sources`、`entity-crud`、`cache-config-io`）用 `export *`；含跨域内部 API 的模块用命名清单——`search-core` 只对外放 4 个公共名（handleSearch/handleTestKey/handleGetProviderConfig/resolveInstance），`shared` 只放 getSchemaReady。这样 barrel 不会把跨域内部 helper（runProviderSearch/resolveBareProvider/toSearchError/errorMessage 等）泄漏进公共面，也不需要 52 行命名清单；52 键快照测试兜底。
- **KTD4 依赖方向依调用图定死（已验证无环）。** 调用矩阵结论：`agent-sources → aggregate` 仅经 handleAggregateSearch 委托；`agent-sources → search-core` 经 runProviderSearch/resolveInstance/errorMessage；`aggregate → search-core` 经 runProviderSearch/resolveInstance/resolveBareProvider/toSearchError/errorMessage；`entity-crud` 与 `cache-config-io` 只依赖 `shared`。搜索核心不引用任何聚合/agent 符号（handleSearch 用到的 `isAggregateCacheEntry` 来自 `@/lib/search-cache`，是外部 lib 导入，非聚合域）。
- **KTD5 守卫连动态导入兜底一起抄，且两块都要铺；barrel 几何是抄模式清单的前提。** flat config 后块的规则选项整体胜出：`GATEWAY_BARREL_ONLY_PATTERNS`（`['@/lib/gateway/*', '**/lib/gateway/*', '../gateway/*', './gateway/*']`）除了加进 repo-wide 块，必须重铺进页面信任域块；`no-restricted-imports` 看不见 `import()`，动态导入兜底选择器一并镜像。豁免 barrel 靠的是 index.ts 几何而非模式尾缀——`no-restricted-imports` 同样拦截 `export ... from`，文件形 barrel（`lib/gateway.ts`）对域模块的 re-export 说明符（`./gateway/<name>`）会命中 `./gateway/*` 自撞守卫，storage 幸免仅因其 barrel 是 `lib/storage/index.ts`、内部说明符不带前缀；故 barrel 必须落 `lib/gateway/index.ts`（R1）。gateway 无明文 key 符号，但 R8 需要 scoped key-symbol 红线（见 U6）。
- **KTD6 防护注释逐字迁移是验收项，不是风格偏好。** 三处历史上防过真退化的注释必须原样到达新位置：`handleSetProviderMaxResults` 的 clear-on-set 顺序注释（worker-injection 文档 :256 记载其存在就是为了拦住未来的"优化"）、聚合 engine 成员不走 engineSearchEnabled 门控的决策注释（:486-490，含判据文档索引）、`getSchemaReady` 懒加载副作用注释（:81-89）。接缝调和审计逐条核对。
- **KTD7 跨域接缝调和审计收尾。** search-core↔cache 是本仓库历史上出过并行单元接缝 bug 的位置（provider-instance-multi-config-model.md Cautionary 1/2）：`cacheKeyId` 线程（resolveInstance→runProviderSearch→getCachedSearch/saveCachedSearch）跨本次新建的搜索核心/域边界，全部提取完成后按清单逐项核对（见 U5）。

### High-Level Technical Design

模块拓扑与依赖方向见 Product Contract 的 mermaid 图（KTD4 的调用矩阵是其依据）。barrel 形态（KTD3）：

```mermaid
flowchart LR
    subgraph BARREL["lib/gateway/index.ts（薄壳）"]
        N1["命名：search-core 4 名 + shared 1 名"]
        N2["export *：aggregate / agent-sources / entity-crud / cache-config-io"]
        N3["installDownloadFilenameGuard 原样 re-export"]
    end
    subgraph DIR["lib/gateway/"]
        M1[shared.ts] --> M2[search-core.ts]
        M2 --> M3[aggregate.ts]
        M3 --> M4[agent-sources.ts]
        M1 --> M5[entity-crud.ts]
        M1 --> M6[cache-config-io.ts]
    end
    N1 --> M2
    N1 --> M1
    N2 --> M3
```

提取顺序 = 依赖序：shared 叶子 → search-core → aggregate → agent-sources → 两个独立域 → 守卫 → 文档。每步之后 barrel 面不变、六套相关测试全绿。

### Implementation Constraints

- `tests/background-handlers.test.ts:17` 的 `vi.mock('@/lib/gateway', factory)` 整模块替换只在 barrel 导入路径生效——任何深导入都会绕过 mock 静默走真实现；这就是 R5 不可协商的原因。factory 的"缺键容忍"形状（部分 background 导入无 stub）依赖 background.ts 不改导入来源、gateway 不新增模块级副作用。
- ESM 单实例：域目录内相对导入与外部 barrel 导入解析到同一模块实例（storage 先例已验证的保证），`shared.ts` 的单 `let` 因此安全。
- 迁移中的 gateway.ts 始终保持可绿：每单元 = 移动 + re-export，不做"先删后补"。

### Sources / Research

- eslint 守卫双块接线与覆盖形态、调用矩阵、52 导出全量清单（零类型导出）、storage barrel 混合风格与快照机制、`b06be57` 外移先例、vitest/tsconfig 接线（新测试文件无需配置变更）——来自 patterns 研究（`file:line` 证据已录入上文各节）。
- 旧判定第二处位置、schemaReadyPromise 单实例不变量、双台账导出核算、vi.mock 工厂只在 barrel 路径生效、接缝 bug 前车之鉴、三份文档路径漂移清单——来自 learnings 研究。

---

## Implementation Units

### U1. 目录骨架 + shared 叶子 + 搜索核心域

- **Goal:** 建立 `lib/gateway/`，迁入横切叶子与搜索核心；barrel 首次变为部分 re-export。
- **Requirements:** R1, R2, R3, R4, R5, R8
- **Dependencies:** 无（首个单元）。
- **Files:** 新建 `lib/gateway/shared.ts`、`lib/gateway/search-core.ts`；修改 `lib/gateway.ts`。
- **Approach:** `shared.ts` 承载 `getSchemaReady`（:81-97 注释与实现逐字随迁，文件头加 provenance 注释，同 `lib/download-filename-guard.ts:1` 先例）与 `errorMessage`（:887）；`errorMessage` 从 shared.ts 导出、仅供域内（intra-directory）取用、不进 barrel 公共面（KTD3：shared 的命名 re-export 只含 getSchemaReady）；`getSchemaReady` 导出。`search-core.ts` 承载 handleSearch/handleTestKey/handleGetProviderConfig + runProviderSearch/resolveSearchSource/resolveBareProvider/resolveInstance/toSearchError/withKeylessRateLimitHint + `SearchErrorReply` 类型（类型保持不导出）；对聚合/bridge 需要的 runProviderSearch/resolveBareProvider/toSearchError/resolveInstance 以导出形式作为 intra-directory API。barrel 对两者用命名 re-export（KTD3）。
- **Patterns to follow:** `lib/download-filename-guard.ts` 的 provenance 头注释；storage barrel 命名 re-export 防泄漏风格。
- **Test scenarios:** `tests/gateway.test.ts` 全套零改动通过（import 副作用行为不变——懒加载注释原样保留是前提）；其余五套相关测试不回归；逐函数对比审查：签名、函数体、注释零漂移（storage 文档 fixed checklist 的 per-function comparison，特别盯 async→sync 的"顺手简化"——该文档记载此处抓到过真实漂移）。
- **Verification:** `npm run typecheck`、`npm run lint`、`npm test`、`npm run build` 全绿；`lib/gateway.ts` 已不含这批符号的实现体。

### U2. 聚合域

- **Goal:** 聚合机器、rerank 配置与聚合实例 CRUD 单文件成域。
- **Requirements:** R1, R2, R3, R4, R5
- **Dependencies:** U1。
- **Files:** 新建 `lib/gateway/aggregate.ts`；修改 `lib/gateway.ts`。
- **Approach:** 迁移 `=== 聚合搜索 ===`（:330）至聚合实例 CRUD 结束（:631）整段：两个导出 tunables、limiter、AggregateMemberContext/Outcome、handleAggregateSearch、runAggregateMember、runEngineAggregateMember、resolveAggregateMemberSource、applyRerankOrdering、toAggregateSearchError、handleSetRerankConfig、handleTestRerank、三个 CRUD handler、`MSG_AGGREGATE_*` 常量。:486-490 门控决策注释逐字随迁。对 search-core/shared 的依赖走相对导入；模块导出面 = 现有 8 个公共导出（6 个 handler + 2 个 tunables；tunables 虽无外部消费者，R6 面等价要求保持导出），其余（limiter、AggregateMemberContext/Outcome、内部 helper、MSG_AGGREGATE_* 常量）保持模块私有。barrel 对本模块用 `export *`。
- **Patterns to follow:** U1 建立的 provenance 头注释与 intra-directory 导入方式。
- **Test scenarios:** `tests/aggregate-gateway.test.ts`、`tests/aggregate-source-graph.test.ts` 零改动通过；`tests/gateway.test.ts` 聚合相关用例不回归；逐函数对比审查（重点：限流器信号量语义、成员错误分型不折叠、rerank 同分稳定保持候选序——KTD6 防护注释在场）。
- **Verification:** 四门禁绿；gateway.ts 不含 :330-:631 段实现。

### U3. agent bridge 集群域

- **Goal:** 全部 agent 入口 handler 聚成独立域，脱敏边界落为文件边界。
- **Requirements:** R1, R2, R3, R4, R5, R8
- **Dependencies:** U2（searchAggregate 委托 handleAggregateSearch）。
- **Files:** 新建 `lib/gateway/agent-sources.ts`；修改 `lib/gateway.ts`。
- **Approach:** 迁移 :185-:328 段：5 个脱敏清单 handler、handleSearchInstance、handleSearchSiteInstance、handleSearchAggregate、`MSG_AGENT_SITE_INSTANCE_UNKNOWN`（私有）与 `MSG_AGENT_ENGINE_SEARCH_DISABLED`（公共导出）。依赖 search-core（runProviderSearch/resolveInstance/errorMessage 经 shared）与 aggregate（handleAggregateSearch）。barrel 对本模块用 `export *`。
- **Patterns to follow:** `docs/solutions/architecture-patterns/agent-bridge-source-instance-exposure.md` 的脱敏不变量（eligible 与执行器同源判定）——迁移不改变任何判定逻辑。
- **Test scenarios:** `tests/agent-sources-gateway.test.ts`、`tests/agent-bridge-gating.test.ts` 零改动通过；逐函数对比审查（重点：脱敏字段投影不变、错误信封不变）；本文件 `grep` 验证：无任何 key 读取路径导入（R8 的机械核对）。
- **Verification:** 四门禁绿；gateway.ts 不含 agent 段实现。

### U4. key 与实体 CRUD + prefs 域

- **Goal:** 存储写入型 handler 集中成域（provider key、maxResults、active source、三类实体 CRUD、偏好 setter）。
- **Requirements:** R1, R2, R3, R4, R5
- **Dependencies:** U1。
- **Files:** 新建 `lib/gateway/entity-crud.ts`；修改 `lib/gateway.ts`。
- **Approach:** 迁移 :633-:778 段全部 handler（handleSetSelectionSearchSource 函数体止于 :778）。依赖仅 shared（getSchemaReady）与 `@/lib/storage` barrel。`handleSetProviderMaxResults` 的 clear-on-set 顺序防护注释逐字随迁（KTD6）。模块全部导出皆公共，barrel 用 `export *`。
- **Patterns to follow:** U1 建立的迁移方式；`lib/storage/shared-key-write.ts` 的注释先例（共享键写者必须走原语——本域不新增写者，仅搬迁）。
- **Test scenarios:** `tests/gateway.test.ts` CRUD/prefs 用例零改动通过；逐函数对比审查（重点：maxResults 清缓存与读取的先后顺序注释在场且未被"简化"）。
- **Verification:** 四门禁绿；gateway.ts 不含 :633-:778 段实现。

### U5. cache 与 config-IO 域 + barrel 收敛 + 接缝调和审计

- **Goal:** 最后一个实现域迁入；gateway.ts 收敛为纯 barrel；跨域接缝逐项核对。
- **Requirements:** R1, R2, R3, R4, R5, R6（快照基线就绪态）, R9
- **Dependencies:** U1–U4。
- **Files:** 新建 `lib/gateway/cache-config-io.ts`；新建 `lib/gateway/index.ts`（barrel 终态）；删除 `lib/gateway.ts`。
- **Approach:** 迁移 :780-:886 段（缓存四 handler、export/package/preview/import、`buildExportFilename` 私有 helper）；`triggerDownload` 改由本域模块直接从 `@/lib/download-filename-guard` 导入，barrel 保留 `installDownloadFilenameGuard` 原样 re-export（:21-24 接缝注释语义不变）。U5 收敛时 barrel 换几何（KTD5）：剩余实现迁入域模块后，把 re-export 落到新建的 `lib/gateway/index.ts` 并删除 `lib/gateway.ts`——index.ts 终态：provenance 头注释 + 命名 re-export（search-core 4 名、shared 1 名）+ `export *` ×4 + download guard re-export，零实现代码；消费者 `'@/lib/gateway'` 解析到 index.ts，`vi.mock('@/lib/gateway')` 按说明符匹配不受影响，U1-U4 期间 gateway.ts 作为过渡载体持有的 re-export 全部随之搬迁。随后执行接缝调和审计（KTD7 清单）：cacheKeyId 线程完整（resolveInstance→runProviderSearch→getCachedSearch/saveCachedSearch 的 per-instance 键控不被拆散）；getSchemaReady 单 `let` 全仓唯一（`grep` 验证）；三处 KTD6 防护注释逐字在场；storage 文档 fixed checklist 其余项（`git status` 确认新目录已 add、typecheck/lint/build/test 与迁移前对账）。
- **Patterns to follow:** `docs/solutions/architecture-patterns/provider-instance-multi-config-model.md` Cautionary 1/2 的教训清单。
- **Test scenarios:** 六套相关测试（gateway / aggregate-gateway / agent-sources-gateway / agent-bridge-gating / aggregate-source-graph / background-handlers）零改动全绿；逐函数对比审查收尾；`npm run build` 确认 WXT 打包无新增副作用差异。
- **Verification:** 四门禁绿；`lib/gateway.ts` 已删除，`grep` 确认 `lib/gateway/index.ts` 无 handler 实现体残留；接缝审计清单逐项勾掉。

### U6. eslint 守卫 + 导出面快照 + 边界测试探针

- **Goal:** 拆分结果被机器锁住：深层导入禁令、52 键快照、flat-config 覆盖语义的回归钉。
- **Requirements:** R6, R7
- **Dependencies:** U5。
- **Files:** 修改 `eslint.config.mjs`；新建 `tests/gateway-surface.test.ts`、`tests/eslint-gateway-boundary.test.ts`。
- **Approach:** `eslint.config.mjs`：新增 `GATEWAY_BARREL_ONLY_PATTERNS` 与 gateway 动态导入选择器常量（镜像 `STORAGE_BARREL_ONLY_PATTERNS` :9-17 与 `STORAGE_DYNAMIC_SUBMODULE_SELECTORS` :49-62 的形态），同时接入 repo-wide 块（:119-127）与页面信任域块（:131-141，规则选项整体胜出语义要求重铺，KTD5）。另加 scoped key-symbol 红线（files 限定 agent-sources 域文件，importNames 采用 storage 红线同款 key 路径符号清单——getKey/setKey/clearKey/getRerankConfig/setRerankConfig——并按 KTD5 机制镜像动态导入选择器），把 R8 从一次性 grep 升级为与 R7 同级的持久机器守卫；importNames 同时把「key 读取路径」的符号口径定义下来，U3 的一次性 grep 保留为迁移时核对。`tests/gateway-surface.test.ts`：`import * as gateway from '@/lib/gateway'`，52 名按字母序快照 + `toHaveLength(52)`，头注释写明计数口径（运行时键；gateway 零类型导出，类型由 typecheck 覆盖——52 名清单来自已验证的导出全量盘点）。`tests/eslint-gateway-boundary.test.ts`：镜像 `tests/eslint-page-storage-boundary.test.ts` 的机制，断言深层导入在页面/测试文件报错、barrel 导入通过、页面块重铺后 barrel-only 禁令未丢失，并增加第四探针：agent-sources 域文件内 key 路径符号导入被拒（R8 守卫的回归钉）。
- **Patterns to follow:** `tests/storage-surface.test.ts`、`tests/eslint-page-storage-boundary.test.ts` 逐结构镜像。
- **Test scenarios:** 快照测试先红后绿路径自验（临时加一个导出→测试红→撤回）；边界测试三断言各覆盖一个探针文件形态（页面、测试、worker）；`npm run lint` 在故意深导入的探针上报错、撤销后恢复。
- **Verification:** 四门禁绿；故意制造一次深导入与一次多余导出，分别被 lint 与快照测试拦截（守卫真的在工作的阴性对照）。

### U7. docs/solutions 记录与判定更新

- **Goal:** 新记录沉淀先例；旧判定两处更新；三份相关文档路径引用随拆分修正。
- **Requirements:** R10
- **Dependencies:** U5（记录的是已落地事实）；与 U6 无依赖。
- **Files:** 新建 `docs/solutions/architecture-patterns/gateway-barrel-domain-split.md`；修改 `docs/solutions/architecture-patterns/storage-barrel-split-preserving-queue-invariants.md`、`docs/solutions/architecture-patterns/per-provider-config-worker-injection.md`、`docs/solutions/architecture-patterns/agent-bridge-source-instance-exposure.md`、`docs/solutions/architecture-patterns/instantiated-aggregate-search-architecture.md`、`docs/solutions/architecture-patterns/provider-instance-multi-config-model.md`、`docs/solutions/architecture-patterns/agent-skill-distribution-pipeline.md`、`docs/solutions/architecture-patterns/default-off-capability-gating-for-cws-compliance.md`、`AGENTS.md`、`docs/DEVELOPMENT.md`、`docs/DEVELOPMENT.en.md`。
- **Approach:** 新记录按 storage 文档同款 frontmatter（`module: lib/gateway`、`problem_type: architecture_pattern`、tags 含 module-split/barrel-exports/no-restricted-imports/snapshot-test），内容：判据三条件映射、守卫双块接线与动态导入兜底、快照口径、KTD6 防护注释清单、接缝调和审计结果、ESM 单实例依据。storage 文档两处判定（control list ~:47、When to Apply 非适用清单 ~:200）改写为指向新记录的"前提失效"陈述，不保留过期结论。会漂移的 `lib/gateway.ts:<行>` 引用改为域模块路径（storage 文档 Related 段的既有惯例）。`AGENTS.md` 架构节的 `lib/gateway.ts` 条目更新为 `lib/gateway/` 域模块 + index.ts barrel 描述。扫描规则前置：活文档（`docs/solutions/**`、`docs/DEVELOPMENT.md`/`.en.md`、`AGENTS.md`）一律改写；`docs/plans/**` 属冻结历史，豁免。全仓 `grep lib/gateway.ts` 按此规则兜底扫描其余文档/注释漂移。
- **Patterns to follow:** storage 文档自身（结构、Related 段惯例、一句话 doctrine 风格）。
- **Test scenarios:** `npm run gen-skills -- --check` 不受影响（skill 模板与 gateway 内部结构无耦合）；文档引用的路径逐一存在性核对。
- **Verification:** 两处旧判定不再陈述过期结论；Files 清单内文档无失效路径引用；活文档扫描规则已执行且 `docs/plans/**` 未被改动；新记录可从 storage 文档 Related 段到达。

---

## Verification Contract

| 门禁 | 命令 | 通过信号 |
|---|---|---|
| 类型 | `npm run typecheck` | 双 project 零错误（新增测试文件由 tsconfig.node.json 覆盖） |
| 静态守卫 | `npm run lint` | 零错误；gateway 深层导入禁令在两块均生效 |
| 单元/组件测试 | `npm test` | 全绿；六套既有 gateway 相关套件断言零改动通过；新增快照与边界测试通过 |
| 构建 | `npm run build` | WXT 打包成功，无新增模块级副作用差异 |

行为等价的专项证明：每个提取单元的逐函数对比审查（签名/函数体/注释零漂移）；U5 的接缝调和审计清单；U6 的阴性对照（故意违规被拦截）。导出面等价 = 快照 52 键与迁移前盘点一致。

---

## Definition of Done

**全局**

- 四门禁全绿；52 键导出面与迁移前等价。
- R1–R10 全部满足；`tests/background-handlers.test.ts` 未修改。
- 三处 KTD6 防护注释在新位置逐字在场；接缝调和审计全项通过。

**清理**

- `lib/gateway.ts` 已删除；`lib/gateway/index.ts` 无实现代码残留、无未使用导入；无实验性中间产物；新目录全部 `git add`（storage 先例的教训：untracked 差点造成静默半提交）。
- 放弃的尝试代码从 diff 中移除，不以注释形式留存。
