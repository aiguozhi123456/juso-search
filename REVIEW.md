# REVIEW.md

本文件承载本仓库的评审政策：严重级别口径、不标事项、finding 证据标准。代码规则在 CODING_STANDARDS.md。

@CODING_STANDARDS.md

## 严重级别

历史把以下类别当紧急，其余默认 comment 级：

- **Critical**：跨端契约漂移实际发布（skill/MCP 与扩展行为不一致）；密钥面泄露（页面读到明文 key）。
  ← [agent-bridge-skill-contract-drift](docs/solutions/integration-issues/agent-bridge-skill-contract-drift.md)（critical 级先例）
- **High**：静默数据丢失（schema 迁移覆盖用户数据、round-trip 丢字段）；注入 UI 定位/主题被宿主页面破坏。
  ← [wxt-shadow-root-inline-style-clobber](docs/solutions/ui-bugs/wxt-shadow-root-inline-style-clobber.md)（high 级先例）

## 不标（declined with evidence）

- 已在 [residual-review-findings](docs/residual-review-findings/a2746fe.md) 立档的已知残余（模板字符串动态导入豁免 lint、脱敏边界正则的混合相对形态、config 文件全局豁免、surface 快照只锁名字与数量）：重复提出视为噪音，除非同时给出比立档时更强的证据。
- 纯放置/分类偏好：除非能在当前树上给出失败的分类测试，否则不标（2026-11 gateway 拆分轮 adversarial #9 被 validator 实证否决的先例）。
- lint/typecheck/CI 已覆盖的问题：指向对应命令，不作为评审 finding。

## finding 证据标准

- 主张必须给代码级实证（复现路径 / 失败测试 / validator 输出）；"理论上可能"不构成 finding。
- jsdom/fixture 全绿不得用于反驳真实浏览器行为域的缺陷主张；反之，主张真实浏览器行为缺陷也须有真机/CDP 观察。

（注：本仓库评审主要走本地 ce-code-review 轮而非 PR 评论；"不标"证据来自 residual 档案单一评审轮——含 7 路评审 + 8 条 validator 实证。历史未支撑更多严重级别分层。）
