# CODING_STANDARDS.md

本仓库的代码规则：写码时必须避免的缺陷类别，评审（人工与 ce-code-review）逐条对照。规则来自本仓库自己的修复历史与 docs/solutions 记录；已被 lint/typecheck/CI 完全强制的规则不在此重复（此处只保留检查覆盖不到的"作者义务"面）。子目录可另设补充文件（当前无）。

## 跨端契约与单源

- 同一内容（脚本副本、协议形状、版本号、能力清单、文案宣称）不得以手工副本形式存在于第二个端或产物：必须单源生成，或以 drift-lock 测试锁副本与源一致；新增一对"源↔副本"时同批加上对应的锁。
  详见 [skill-mcp-vocabulary-decoupling](docs/solutions/architecture-patterns/skill-mcp-vocabulary-decoupling.md)、[single-source-product-versioning](docs/solutions/best-practices/single-source-product-versioning.md)。
- 需要某类成员的全集（provider/engine id 集合、能力层、可视字段）时，从对应 registry 运行时派生或运行时发现，不得在类型、常量或文档里维护平行清单；确需手工维护的集合，在最近的沉淀记录里写明原因。
  详见 [derive-provider-id-set-from-registry](docs/solutions/architecture-patterns/derive-provider-id-set-from-registry.md)。

## 并发与异步状态

- UI 状态来自异步存储/worker 且用户可快速连续操作（切换 provider/语言/来源）时：active 写必须序列化；订阅刷新不得以"结果值是否变化"为条件；导航必须用最新配置重新解析目标。
  详见 [provider-switch-current-query-and-async-state](docs/solutions/ui-bugs/provider-switch-current-query-and-async-state.md)、[locale-preference-subscription-state](docs/solutions/ui-bugs/locale-preference-subscription-state.md)。
- 跨存储队列的写遵守既有锁序；新队列加入前先落锁序测试。
  详见 [instance-crud-cross-queue-lock-order](docs/solutions/logic-errors/instance-crud-cross-queue-lock-order.md)。

## 注入第三方页面的 UI

- 注入 UI 一律 shadow root 双向隔离；定位样式写在 shadow 内层元素上，不依赖 host 内联样式（注入框架会重置它）；主题适配同样在 shadow 内解决。
  详见 [wxt-shadow-root-inline-style-clobber](docs/solutions/ui-bugs/wxt-shadow-root-inline-style-clobber.md)、[serp-bar-douyin-fixed-dark-theme](docs/solutions/ui-bugs/serp-bar-douyin-fixed-dark-theme.md)。
- 目标页是 SPA 时，注入必须带 MutationObserver 重挂载预算，锚点升级只作最后手段；选择器/锚点必须在真实页面实测，不得只信声明式候选。
  详见 [serp-bar-spa-remount-and-last-resort-upgrade](docs/solutions/ui-bugs/serp-bar-spa-remount-and-last-resort-upgrade.md)、[duckduckgo-react-serp-anchors-and-real-device-probing](docs/solutions/ui-bugs/duckduckgo-react-serp-anchors-and-real-device-probing.md)。
- 修改第三方页面提取器时先对真实 SERP 探针校准；fixture 只是回归照片，不是真值来源。
  详见 [calibrate-extractor-dom-against-live-serp](docs/solutions/best-practices/calibrate-extractor-dom-against-live-serp.md)、[douyin-caption-whitespace-regression](docs/solutions/integration-issues/douyin-caption-whitespace-regression.md)。

## 真浏览器验证（jsdom 边界）

- 缺陷域涉及真实浏览器行为（selection 事件、shadow DOM、SPA 重建、平台差异）时，jsdom/单测全绿不构成通过依据，须真机或 CDP 验证后再合并。
  方法见 [cdp-programmatic-ui-verification](docs/solutions/developer-experience/cdp-programmatic-ui-verification.md)。

## 持久化与数据完整性

- 偏好语义或持久化实体变更走 schema 迁移（或可推导的惰性默认）；配置导入校验接受连续版本区间，且不得覆盖 local-only 数据。
  详见 [pref-value-redefinition-migration](docs/solutions/architecture-patterns/pref-value-redefinition-migration.md)、[config-import-schema-version-range](docs/solutions/conventions/config-import-schema-version-range.md)。
- draft↔settings 转换保证全部枚举与字段 round-trip；编辑模式禁改会连带重置选项的身份字段。
  详见 [enum-timerange-silently-dropped-in-draft-conversion](docs/solutions/logic-errors/enum-timerange-silently-dropped-in-draft-conversion.md)、[edit-mode-base-provider-switch-silently-wipes-options](docs/solutions/ui-bugs/edit-mode-base-provider-switch-silently-wipes-options.md)。
- 新增 source 类型必须穿透全部 source-graph mutation 路径；变更某投影（如隐藏）时，所有宿主（注入栏/搜索页/设置页）同批消费。
  详见 [source-graph-new-type-threading-data-loss](docs/solutions/logic-errors/source-graph-new-type-threading-data-loss.md)、[hidden-source-still-active-across-hosts](docs/solutions/ui-bugs/hidden-source-still-active-across-hosts.md)。
- 新实体/新能力的接入按端到端触点清单单趟完成（registry/extractor/scopes/schema/i18n/manifest/导入导出/agent 面与 skill-MCP 传播）。
  清单见 [adding-search-engine](docs/solutions/architecture-patterns/adding-search-engine.md)。

## 安全（BYOK 密钥纪律）

- API key 仅存本地、仅 background worker 读取；key 读函数只在 worker 调用；绝不提交 key。
- 页面/内容脚本代码绝不读明文 key 或密钥 map；需要配置状态时经 worker message 返回脱敏投影（如已配置 id 列表）；provider 实例不持密钥。
  （静态导入面已由 eslint 强制；此处约束的是动态路径与 messaging 面。）
- 打开外部 URL 的入口做 scheme 白名单校验。
  详见 [content-script-url-open-sanitization](docs/solutions/security-issues/content-script-url-open-sanitization.md)。

## 商店合规（CWS）

- 会静默加载/提取第三方页面的能力必须默认关闭，挂独立子开关（按能力而非 action 名 gating），用户显式 opt-in；新增此类能力同批加 gating 测试。
  详见 [default-off-capability-gating-for-cws-compliance](docs/solutions/architecture-patterns/default-off-capability-gating-for-cws-compliance.md)。
- release 新增引擎/能力时，商店文案、隐私文档、README 宣称同批更新，宣称以 registry 为准。README/开发文档已有 drift 测试；商店文案无自动 gate，靠本条约束。
  详见 [cws-store-docs-must-sync-with-release-features](docs/solutions/workflow-issues/cws-store-docs-must-sync-with-release-features.md)。

## 模块边界与拆分

- 拆分大模块：调用方导入路径经 barrel 保持不变；模块级队列/单例保持单一实例；同批落边界 lint 规则 + 导出面快照测试（既有 storage/gateway 拆分为先例）。
  详见 [gateway-barrel-domain-split](docs/solutions/architecture-patterns/gateway-barrel-domain-split.md)。
- `components/` 按宿主分子目录（判据：同质性 × 导入图边界），平铺直导入、不设 barrel。
- 已知 lint 残差：模板字符串/非字面量动态导入躲过静态边界规则——评审兜底，见 [residual-review-findings](docs/residual-review-findings/a2746fe.md)。

## 错误分类与边界校验

- 失败原因可区分（用户关 tab / 超时 / 提取失败）时返回最小充分分类的错误码，不坍缩成单一 timeout。
  详见 [engine-search-orchestration-errors-and-baidu-url-extraction](docs/solutions/logic-errors/engine-search-orchestration-errors-and-baidu-url-extraction.md)。
- 外部输入（超时数值、扩展 ID、URL）在边界做有限集/形态校验。
  详见 [agent-bridge-list-claims-reject-timeoutms](docs/solutions/integration-issues/agent-bridge-list-claims-reject-timeoutms.md)。

## 平台兼容

- 子进程与控制台输出显式设编码（Windows GBK 偏差）；新脚本走跨平台 launcher，不裸调 python。
  详见 [cross-platform-python-launcher-and-ci-matrix](docs/solutions/tooling-decisions/cross-platform-python-launcher-and-ci-matrix.md)。

## 框架用法与测试约定

- 用 `browser`（已类型化）不用 `chrome`；defineBackground/browser/defineContentScript/React hooks 由 WXT 自动导入，不手写。
- 走 @webext-core/messaging，消息为 ok/error 判别联合。
- 适配器测试 mock fetch/MCP 端点；storage 用内存版 browser.storage.local；组件测试 mock `@/lib/messaging` 与 `@/lib/storage`。
- 触及真实浏览器行为域时，测试结论受「真浏览器验证」节约束。

## Maintaining this file

一条规则进入本文件，仅当：(1) 它出现在一次被修复的评审 finding、修复提交、全库清理或 docs/solutions 记录中；(2) 没有现成检查完全覆盖该作者义务。表述为条件句，不引用易变的数字或符号。一次变更确立或废止规则时，同批更新本文件。
