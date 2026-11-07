import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

// 明文 key 面红线符号单源清单（KTD 口径：即「key 读取路径」的符号面，U3 一次性 grep
// 验证页面侧零消费后锁定）：页面信任域块与 agent-sources R8 块的 importNames 都从这里
// 展开，tests/eslint-page-storage-boundary.test.ts 与 tests/eslint-gateway-boundary.test.ts
// 也经具名导入引用同一份（导出仅为测试单源；ESLint 加载本文件只用 default flat config，
// 类型面由 eslint.config.d.mts 垫片承诺）。
export const KEY_FACE_SYMBOLS = [
  'getKey',
  'setKey',
  'clearKey',
  'KEYS_KEY',
  'RERANK_CONFIG_KEY',
  'getRerankConfig',
  'setRerankConfig',
  'buildAggregateProjection',
];

// lib/storage 深层导入禁令（全仓消费者）：所有消费者必须经 @/lib/storage barrel 导入，
// 保证 mutation 队列单一实例与稳定公共 API 面。页面信任域块复用同一常量——flat config 中
// 后匹配块的规则选项整体胜出，页面块必须把深层导入模式一并带上，否则覆盖后页面文件将
// 失去该禁令。
const STORAGE_BARREL_ONLY_PATTERNS = [
  {
    // **/lib/storage/* 同时覆盖别名形式（@/lib/storage/x）与相对形式
    // （../lib/storage/x、./lib/storage/x）；barrel 本身（@/lib/storage）不带
    // 尾部路径，不受影响。'**/storage/*' 补裸相对深层形式（../../storage/x、
    // ../../../storage/x……任意深度）：'../storage/*' 只匹配单层 ../，更深层目录的
    // 裸相对深层导入（如 lib/engines/extractors/ → '../../storage/x'）原本逃逸。
    // 匹配走 ESLint 的 ignore 包（gitignore 语义，'**' 吞任意前缀段）；仓库内仅
    // lib/storage 一个 storage 目录，裸相对说明符只可能指向它，无误伤面。
    group: ['@/lib/storage/*', '**/lib/storage/*', '../storage/*', './storage/*', '**/storage/*'],
    message: '深层导入 lib/storage/ 子模块被禁止：所有消费者必须经 @/lib/storage barrel 导入，保证 mutation 队列单一实例与稳定公共 API 面。',
  },
];

// 页面信任域红线（AGENTS.md 安全规则的机器强制）：entrypoints 下 UI 页与 content
// script、components 只经 messaging 拿脱敏快照，禁止直接导入 barrel 的明文 key 面符号。
// 清单逐个 grep 验证页面侧零消费后列入（getKey/setKey/clearKey、KEYS_KEY、
// RERANK_CONFIG_KEY、getRerankConfig/setRerankConfig、buildAggregateProjection 的
// 消费者全在 lib/ 与 tests/ 下）；脱敏 API（getConfiguredProviderIds /
// getProviderConfigSnapshot，只回 id / hasApiKey 布尔）不在其列。
// regex 覆盖别名与任意深度相对路径变体（页面文件深度不同：../lib/storage、
// ../../lib/storage…），ESLint 10 的 paths 条目不支持 regex，故走 patterns。
const STORAGE_PAGE_REDLINE_PATTERNS = [
  {
    regex: '^(@\\/|\\.\\.?\\/)*lib\\/storage$',
    importNames: [...KEY_FACE_SYMBOLS],
    message: '页面代码禁止导入 lib/storage 的 worker 信任域符号（明文 key 面）：entrypoints UI 页 / content script / components 绝不读明文 key 或 providerKeys map。需要配置状态时经 messaging 向 worker 获取脱敏快照（getProviderConfigSnapshot / getConfiguredProviderIds）。',
  },
];

// no-restricted-imports 只查静态 import/export：补动态 import()/require() 的
// 字符串字面量兜底（no-restricted-syntax）。ImportExpression 是 typescript-eslint
// 的动态 import 节点形态，CallExpression[callee.type='Import'] 是 espree（js 文件）
// 的形态，两个都挂。模板字符串拼路径的动态导入无法静态匹配，是已知残余绕过口，
// 依赖评审兜底。
const STORAGE_DYNAMIC_SUBMODULE_SELECTORS = [
  {
    selector: "ImportExpression > Literal[value=/(^|\\/)lib\\/storage\\//]",
    message: '动态 import lib/storage/ 子模块同样被禁止：所有消费者必须经 @/lib/storage barrel 导入，保证 mutation 队列单一实例。',
  },
  {
    selector: "CallExpression[callee.type='Import'] > Literal[value=/(^|\\/)lib\\/storage\\//]",
    message: '动态 import lib/storage/ 子模块同样被禁止：所有消费者必须经 @/lib/storage barrel 导入，保证 mutation 队列单一实例。',
  },
  {
    selector: "CallExpression[callee.name='require'] > Literal[value=/(^|\\/)lib\\/storage\\//]",
    message: 'require lib/storage/ 子模块同样被禁止：所有消费者必须经 @/lib/storage barrel 导入，保证 mutation 队列单一实例。',
  },
];

// 页面信任域与 agent-sources R8 块追加：动态 import()/require() barrel 本身也禁止
// （含相对路径变体），静态 import 禁不掉的红线符号不能换个形态从后门进。
const STORAGE_PAGE_BARREL_DYNAMIC_SELECTORS = [
  {
    selector: "ImportExpression > Literal[value=/(^|\\/)lib\\/storage$/]",
    message: '禁止动态 import lib/storage barrel（明文 key 面）：页面代码需要配置状态时经 messaging 向 worker 获取脱敏快照（getProviderConfigSnapshot / getConfiguredProviderIds）；agent bridge 域文件不读任何 key 读取路径（R8）。',
  },
  {
    selector: "CallExpression[callee.type='Import'] > Literal[value=/(^|\\/)lib\\/storage$/]",
    message: '禁止动态 import lib/storage barrel（明文 key 面）：页面代码需要配置状态时经 messaging 向 worker 获取脱敏快照（getProviderConfigSnapshot / getConfiguredProviderIds）；agent bridge 域文件不读任何 key 读取路径（R8）。',
  },
  {
    selector: "CallExpression[callee.name='require'] > Literal[value=/(^|\\/)lib\\/storage$/]",
    message: '禁止 require lib/storage barrel（明文 key 面）：页面代码需要配置状态时经 messaging 向 worker 获取脱敏快照（getProviderConfigSnapshot / getConfiguredProviderIds）；agent bridge 域文件不读任何 key 读取路径（R8）。',
  },
];

// lib/gateway 深层导入禁令（全仓消费者，R7 复制 storage 先例）：所有消费者必须经
// @/lib/gateway barrel 导入，保证 gateway 消息处理入口的稳定公共 API 面（R6 以
// tests/gateway-surface.test.ts 快照锁定）。页面信任域块与 agent-sources R8 块复用
// 同一常量——flat config 中后匹配块的规则选项整体胜出，两者必须把深层导入模式一并
// 带上，否则覆盖后相应文件将失去该禁令。
const GATEWAY_BARREL_ONLY_PATTERNS = [
  {
    // **/lib/gateway/* 同时覆盖别名形式（@/lib/gateway/x）与相对形式
    // （../lib/gateway/x、./gateway/x）；barrel 本身（@/lib/gateway）不带尾部路径，
    // 不受影响。'**/gateway/*' 补裸相对深层形式（../../gateway/x、../../../gateway/x
    // ……任意深度）：'../gateway/*' 只匹配单层 ../，更深层目录的裸相对深层导入（如
    // lib/engines/extractors/ → '../../gateway/x'）原本逃逸。匹配走 ESLint 的 ignore
    // 包（gitignore 语义，'**' 吞任意前缀段）；仓库内仅 lib/gateway 一个 gateway
    // 目录，裸相对说明符只可能指向它，无误伤面。豁免 barrel 靠的是 index.ts 几何而非
    // 模式尾缀（KTD5/R1）：文件形 barrel 的 re-export 说明符（'./gateway/<name>'）会
    // 命中 './gateway/*' 自撞守卫，而 index.ts 的内部说明符（'./search-core'、
    // './shared' 等）不带 gateway/ 前缀，天然不命中。
    group: ['@/lib/gateway/*', '**/lib/gateway/*', '../gateway/*', './gateway/*', '**/gateway/*'],
    message: '深层导入 lib/gateway/ 子模块被禁止：所有消费者必须经 @/lib/gateway barrel 导入，保证 gateway 消息处理入口的稳定公共 API 面。',
  },
];

// no-restricted-imports 只查静态 import/export：gateway 深层导入的动态 import()/
// require() 字符串字面量兜底（形态与 storage 同款，残余绕过口注释见上）。
const GATEWAY_DYNAMIC_SUBMODULE_SELECTORS = [
  {
    selector: "ImportExpression > Literal[value=/(^|\\/)lib\\/gateway\\//]",
    message: '动态 import lib/gateway/ 子模块同样被禁止：所有消费者必须经 @/lib/gateway barrel 导入，保证 gateway 消息处理入口的稳定公共 API 面。',
  },
  {
    selector: "CallExpression[callee.type='Import'] > Literal[value=/(^|\\/)lib\\/gateway\\//]",
    message: '动态 import lib/gateway/ 子模块同样被禁止：所有消费者必须经 @/lib/gateway barrel 导入，保证 gateway 消息处理入口的稳定公共 API 面。',
  },
  {
    selector: "CallExpression[callee.name='require'] > Literal[value=/(^|\\/)lib\\/gateway\\//]",
    message: 'require lib/gateway/ 子模块同样被禁止：所有消费者必须经 @/lib/gateway barrel 导入，保证 gateway 消息处理入口的稳定公共 API 面。',
  },
];

// R8 脱敏边界持久守卫：agent bridge 域文件不 import 任何 key 读取路径——边界由模块
// 结构承载（U3 起落为文件边界），不依赖注释约定。importNames 与页面红线块同源展开
// （KEY_FACE_SYMBOLS，即「key 读取路径」的符号口径，U3 的一次性 grep 保留为迁移时
// 核对）。regex 与 storage 红线同款，残留亦同款：lib/gateway/ 内以 '../storage'
// 裸相对形式（无 lib/ 段）导入 barrel 不被 regex 覆盖，走别名 '@/lib/storage' 的
// key 面导入才命中（仓库惯例跨目录一律走 @/ 别名）。
const GATEWAY_AGENT_SOURCES_REDLINE_PATTERNS = [
  {
    regex: '^(@\\/|\\.\\.?\\/)*lib\\/storage$',
    importNames: [...KEY_FACE_SYMBOLS],
    message: 'agent bridge 域文件禁止导入 lib/storage 的明文 key 面符号（R8 脱敏边界）：lib/gateway/agent-sources.ts 不读任何 key 读取路径，脱敏边界由模块结构承载、不依赖注释约定。',
  },
];

export default tseslint.config(
  {
    ignores: [
      'node_modules/**',
      '.output/**',
      '.wxt/**',
      'dist/**',
      '**/.venv/**',
      '**/*.config.{js,mjs,cjs,ts}',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  // React 专项：rules-of-hooks（条件/嵌套 hook 调用，error）与 exhaustive-deps
  // （stale closure / 缺失清理，warn）。source-switcher 点击固定与 serp-bar 滚动隐藏的
  // cancelClose/卸载清理类 bug 正是该规则针对的失败模式，靠评审兜底不可持续。
  // 编译器系规则分工（v7 插件，2026-10 接入，显式列出不用 recommended-latest——
  // preset 规则面随插件版本漂移）：set-state-in-effect（effect 内同步 setState，
  // 渲染期调整模式替代）、refs（渲染期读写 ref，commit 期同步替代）、purity
  // （渲染期不纯）。合法 effect setState 场景（fetch-on-open 等）显式 eslint-disable
  // 并附理由，不静默放行。
  {
    files: ['**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react-hooks/set-state-in-effect': 'error',
      'react-hooks/refs': 'error',
      'react-hooks/purity': 'error',
    },
  },
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
    },
  },
  {
    files: ['**/*.{ts,tsx,js,mjs,cjs}'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [...STORAGE_BARREL_ONLY_PATTERNS, ...GATEWAY_BARREL_ONLY_PATTERNS],
      }],
      'no-restricted-syntax': ['error', ...STORAGE_DYNAMIC_SUBMODULE_SELECTORS, ...GATEWAY_DYNAMIC_SUBMODULE_SELECTORS],
    },
  },
  // 页面信任域边界（KTD：页面代码不碰 key）。必须排在上一块之后：同文件多块命中时
  // 后块的规则选项整体胜出，页面块因此要自带深层导入模式 + 动态导入兜底，只写红线
  // 会把页面文件上的 barrel-only 禁令覆盖掉。
  {
    files: ['entrypoints/**/*.{ts,tsx}', 'components/**/*.{ts,tsx}'],
    // background 是 worker 上下文（key 的唯一合法读者），豁免页面红线。
    ignores: ['entrypoints/background.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [...STORAGE_BARREL_ONLY_PATTERNS, ...STORAGE_PAGE_REDLINE_PATTERNS, ...GATEWAY_BARREL_ONLY_PATTERNS],
      }],
      'no-restricted-syntax': ['error', ...STORAGE_DYNAMIC_SUBMODULE_SELECTORS, ...GATEWAY_DYNAMIC_SUBMODULE_SELECTORS, ...STORAGE_PAGE_BARREL_DYNAMIC_SELECTORS],
    },
  },
  // R8 脱敏边界持久守卫（见 GATEWAY_AGENT_SOURCES_REDLINE_PATTERNS 注释）。必须排在
  // 页面块之后：同文件多块命中时后块的规则选项整体胜出，本块因此要重铺 storage +
  // gateway barrel-only 模式与全部动态导入选择器（含页面块专属的 storage barrel 动态
  // 禁令——动态 import barrel 换个形态不能绕过 R8），否则 agent-sources.ts 会失去
  // 全仓深层导入禁令与 barrel 动态禁令（镜像页面块的重铺处理）。域内相对导入
  // （'./shared'、'./search-core'）不带 gateway/ 前缀，不受 barrel-only 模式影响。
  {
    files: ['lib/gateway/agent-sources.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          ...STORAGE_BARREL_ONLY_PATTERNS,
          ...GATEWAY_BARREL_ONLY_PATTERNS,
          ...GATEWAY_AGENT_SOURCES_REDLINE_PATTERNS,
        ],
      }],
      'no-restricted-syntax': ['error', ...STORAGE_DYNAMIC_SUBMODULE_SELECTORS, ...GATEWAY_DYNAMIC_SUBMODULE_SELECTORS, ...STORAGE_PAGE_BARREL_DYNAMIC_SELECTORS],
    },
  },
);
