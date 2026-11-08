---
title: "Organizing a flat heterogeneous components/ directory by natural import-graph boundaries — flat-vs-folders is a homogeneity question, and the lib barrel geometry stays out of UI"
date: 2026-11-08
category: architecture-patterns
module: components
problem_type: architecture_pattern
component: tooling
severity: low
applies_when:
  - "Organizing a flat directory of mixed UI components (managers + toggles + primitives + hooks + utils) into subdirectories"
  - "Deciding flat vs folders by homogeneity (same-kind files) rather than file count"
  - "Finding split boundaries in the existing import graph instead of inventing a taxonomy"
  - "Deciding whether a UI directory needs the lib barrel/lint-guard geometry (usually not)"
  - "Moving alias-imported files (git mv + mechanical specifier updates) without breaking eslint glob-scoped rules"
related_components:
  - AGENTS.md
  - docs/solutions/architecture-patterns/storage-barrel-split-preserving-queue-invariants.md
  - docs/solutions/architecture-patterns/gateway-barrel-domain-split.md
  - eslint.config.mjs
  - tests/eslint-page-storage-boundary.test.ts
tags: [directory-organization, components, import-graph, homogeneity, flat-vs-folders, no-barrel, git-mv]
---

# components/ 平铺 → 四子目录：按导入图自然边界组织异质组件——平铺与否是同质性问题，barrel 几何不进 UI

## Context

`components/` 原本平铺 30 个文件（约 6000 行），异质混放：五个 364–781 行的管理器（ProviderInstanceManager 781、AggregateSearchManager 750、SiteInstanceManager 647、SourceGroupEditor 639、CustomEngineManager 364）、35–123 行的开关小件（StyleToggle/FlatLayoutToggle/AiAutoEnterToggle/SelectionSearchToggle/ThemeToggle/LocaleToggle 各 35–54 行）、基础件（icons 216 行、Wordmark、KeyInput 234 行）、一个 hook（useSlidingIndicator.ts 126 行）和一个工具函数（relativeTime.ts 14 行）全部在同一层。「乱」的感受来自这里。

对照仓库已有的拆分判据（`storage-barrel-split-preserving-queue-invariants.md` 的 When to Apply），本次组织工作的前提要先澄清三件事：

1. **平铺与否是同质性问题，不是文件数问题。** 全仓清点：`lib/engines/`（26 文件）与 `lib/providers/`（16 文件）平铺，因为每个文件就是同一类东西（一文件一适配器，目录即域）；`lib/` 根 36 个平铺文件同为顶层同质工具；`tests/` 91 个平铺测试。`components/` 的 30 个文件在仓库里体量居中，但它是**平铺异质**——这才是唯一的乱源。
2. **仓库有两份已记录的拆分先例，但它们都不能直接套用。** storage 拆分的判据三条件（文件内多自然域边界、宽公共面统一经模块根消费、模块级并发原语）针对的是单文件 → 目录的拆分，且其「不适用」清单明确写了「React 页面组件——按子组件提取，不按域拆文件」；gateway 拆分把 barrel 几何（index.ts barrel + eslint no-restricted-imports 双块守卫 + 导出面快照测试）固化为信任边界（BYOK key 红线）与 worker 消息域的机制。
3. **组件目录的归类是另一种操作**：目录已经存在、文件已经是边界完整的单元，要做的只是把异质的集合分成同质的子集合——folder taxonomy，不是 file split。本文补上的正是 barrel 先例们声明不适用的那块范围。

## Guidance

### 第一步：判定同质性，而不是数文件

先全仓清点各目录的文件数与组织方式，问「这个目录里的文件是不是同一类东西」：engines/providers 平铺是对的（同质），components 平铺是错的（异质）。30 个文件不构成拆分理由，36 个同质平铺文件也不构成「平铺没问题」的证据——两个方向都要看内容。

### 第二步：边界从导入图里找，不发明分类学

把「哪些组件被哪些宿主引用」逐一核实（grep 全部 `@/components/*` 导入点），让已有的引用结构直接给出分组。本次落成的四簇：

```
components/
├─ search/    搜索页（10）：SearchBox · ResultList · ResultCard · AnswerCard ·
│             AggregateResultView · SearchCachePanel · States · relativeTime.ts ·
│             HistoryButton · SettingsButton
├─ settings/  options 设置页（13）：ProviderInstanceManager · AggregateSearchManager ·
│             SiteInstanceManager · SourceGroupEditor · CustomEngineManager · KeyInput ·
│             ConfigExportImport · AgentBridgeSettings · BarPositionToggle ·
│             StyleToggle · FlatLayoutToggle · AiAutoEnterToggle · SelectionSearchToggle
├─ overlay/   注入第三方页的浮层（2）：SourceSwitcher · SelectionSearchPopup
└─ shared/    跨宿主复用（5）：icons · Wordmark · ThemeToggle · LocaleToggle ·
              useSlidingIndicator.ts
```

两个归类细节值得固化：

- **双宿主组件按本性归类，不按「多数宿主」**。SourceSwitcher 同时挂在 serp-bar content script 与搜索页 App 上，按宿主分会无解；它两处挂载的本质都是「注入第三方页的来源切换浮层」，归 `overlay/`。
- **shared 只收真正跨宿主的**。五个文件逐一核对过：ThemeToggle/LocaleToggle/Wordmark 被 search、options、onboarding 三处用，icons 与 useSlidingIndicator 被 ≥2 簇用。其余组件严格单一宿主——如果 shared 开始收「觉得以后会复用」的组件，分类学就在取代导入图。

### 第三步：明确不引入 barrel 几何

不建 index.ts、不加 lint 守卫。barrel + no-restricted-imports 双块 + 导出面快照那套组合是为 lib 的信任边界与并发不变量（storage mutation 队列单实例、gateway key 红线）设计的机制；React 组件目录三项判据全不占——没有模块级单实例状态、没有 key/信任面、没有要冻结的宽公共 API。组件保持平铺直导入。**唯一要核实的守卫问题是 eslint glob 覆盖**：页面信任域块的 `files` glob 是 `components/**/*.{ts,tsx}`（eslint.config.mjs 页面信任域块），子目录天然匹配——移动前核实这一点，eslint/tsconfig/vitest 配置就零改动。

### 第四步：机械迁移 + 验证链

- `git mv` 移动（保留 rename 历史，git status 全程显示 R/RM）；
- 消费方全部走 `@/` 别名（指向仓库根），更新是纯说明符替换：约 50 处（7 个 entrypoint 文件、14 个测试文件、16 处组件内部跨簇导入）；**同簇相对导入不动**（`./ResultCard`、`./relativeTime` 原样），跨簇改为 `../shared/icons` 或 `@/components/shared/X`；
- 范围纪律：用户只要求整理 components，`tests/` 的 91 个平铺文件不动，只改其中的导入说明符；
- AGENTS.md 架构行同步一句（子目录名 + 「平铺直导入，无 barrel」），防止下一个人把 barrel 模式 cargo-cult 进 UI；
- 验证链：双 project typecheck → eslint → vitest（91 文件 / 1859 用例）→ wxt build。

## Why This Matters

- **同质平铺不是债，异质平铺才是。** 把「文件多」当整理动机会产出发明出来的分类学（按行数均分、按词性分组），比不整理更难维护；把「engines 也是 26 个文件平铺着」当不动手的理由，则错过了 components 真正的乱源。
- **导入图是唯一不会说谎的边界来源。** 本次会话中用户两次纠偏（「看看其他文件数」「engine 这些为什么是平铺」）指向的都是同一点：先读仓库自己记录的判据与现状，再动手。最终方案与最初直觉方案的差异（shared 收哪些、SourceSwitcher 归哪）全部来自导入图证据。
- **知道何时不复制先例，和知道先例同样重要。** barrel 几何 + lint 守卫是这套仓库里被反复验证的模式，容易顺手复制到 UI 目录；但它服务的是「明文 key 不可达页面」这类红线，UI 组件目录没有对应不变量，加了只会多一层间接与一套要维护的快照测试。

## When to Apply

- 整理平铺的异质 UI 组件集合（管理器 + 开关 + 基础件 + hook + 工具混放）时；
- 在有已记录拆分判据的仓库里决定「平铺 vs 分目录」时——先对照判据，再问同质性；
- 迁移别名导入的文件时（`git mv` + 说明符批量替换 + 同簇相对导入保留）；
- 移动文件前核实 eslint/glob 类规则的覆盖形态，让配置零改动成为目标而不是运气。

## Examples

**Before / After**：见 Guidance 第二节的目录树（拆分前为 30 文件全平铺的 `components/`）。

**shared 成员的导入图证据**（分类的依据，不是分类后编的）：

```
ThemeToggle   ← entrypoints/search/App.tsx、entrypoints/options/App.tsx、entrypoints/onboarding/App.tsx
icons         ← options App、onboarding 两个 Demo、search 簇 6 个组件、settings 簇 2 个组件
useSlidingIndicator ← settings 簇 6 个开关 + overlay/SourceSwitcher
```

**导入路径更新的两种形态**：

```ts
// 同簇相对导入——不动（search/ResultList.tsx）
import { ResultCard } from './ResultCard';
// 跨簇——改相对或别名（search/ResultList.tsx、settings/BarPositionToggle.tsx）
import { BrandMark } from '../shared/icons';
import { useSlidingIndicator } from '@/components/shared/useSlidingIndicator';
```

**守卫覆盖核实**（移动前做，配置零改动的根据）：eslint.config.mjs 页面信任域块 `files: ['entrypoints/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}']`——`components/**` 递归匹配，子目录自动在红线管辖内；`tests/eslint-page-storage-boundary.test.ts` 的探针路径随之同步为 `components/settings/KeyInput.tsx`（说明符替换顺带更新），迁移后 1859 用例全过，证明红线探针与新布局一致、无规则逃逸；探针里的 `components/__probe.tsx` 是合成文件名，不是真实路径，不受移动影响。

**验证结果**：typecheck（双 project）零错误、eslint 干净、vitest 91 文件 1859 用例全过、wxt build 1.4s 通过；git status 51 项变更全部为 R/RM rename + 说明符替换。

## Related

- [storage-barrel-split-preserving-queue-invariants.md](../architecture-patterns/storage-barrel-split-preserving-queue-invariants.md) — 本学习的边界来源：其 When to Apply 的「不适用：React 页面组件」条款正是本文填补的范围；「把已有的域边界变成模块边界」哲学在目录层复用为导入图聚类。
- [gateway-barrel-domain-split.md](../architecture-patterns/gateway-barrel-domain-split.md) — barrel 几何先例，本文明确不复制：该模式的守卫组合（index.ts 几何、双块 lint 接线、导出面快照）各自绑定 lib 的 ESM 单实例/BYOK 文件边界不变量，组件目录无对应不变量。
- [options-tabbed-sidebar-and-shared-page-atmosphere.md](../design-patterns/options-tabbed-sidebar-and-shared-page-atmosphere.md) — `shared/` 簇中 Wordmark/icons 的样式复用背景（其 frontmatter 组件路径已随本次迁移更新）。
