# OneAPI 当前架构 · Day 1

上海 Caddy 提供 HTTPS、静态页面和 API 转发。前端为 HTML/CSS/JavaScript，客户工作台按个人或企业上下文展示。Express 承接认证、网关、资金和后台 API，PostgreSQL 记录业务状态。客户使用 Better Auth，员工使用独立 OIDC 会话和后台岗位授权。发布器使用同一个提交构建前后端。

```mermaid
flowchart TD
  C[客户和企业工作台] --> API[Express 业务 API]
  U[API 客户端] --> G[模型网关]
  S[员工运营后台] --> API
  API --> DB[(PostgreSQL)]
  G --> DB
  G --> M[供应商模型和备用线路]
  API --> P[支付宝和微信支付]
  P --> API
  W[后台任务] --> DB
  W --> P
  W --> M
```

| 模块 | 源码入口 | 数据职责 |
| --- | --- | --- |
| 身份、组织及权限 | `app.mjs`、`auth.mjs`、`staff.mjs`、`organizations.mjs` | 会话、成员身份、岗位与审计 |
| 模型与网关 | `model-catalog.mjs`、`employee-credit.mjs`、`gateway-limits.mjs` | 可用线路、Key 范围、价格快照、并发和用量 |
| 钱包和结算 | `customer-credit.mjs`、`model-packs.mjs`、`pack-ledger.mjs` | 客户钱包、额度批次、流水和调用 |
| 支付和账单 | `payments.mjs`、`alipay-bills.mjs`、`wechat-bills.mjs` | 订单、渠道凭证、退款和渠道差异 |
| 发票、VIP 与运营 | `business-console.mjs`、`cw-partners.mjs`、`vip-statements.mjs` | 发票、推广资格、佣金、对公单和月结 |

网关先验证身份、模型和限额，再锁账户预占，选定线路后发请求。使用该线路的模型配置冻结价格。真实用量与账本结算关联。缺少可信用量时留待对账，客户调用满 24 小时无证据则释放预占。余额约束由 PostgreSQL 行锁保护。全站及账户组的并发与 TPM 计数在单个网关进程内，企业按组织分组，个人按钱包账户分组。扩容之前需要在实例间共享这些计数。

邮件、用量同步、账单同步、退款恢复、供应监测和月结现由 API 进程调度。退款由数据库持久保存状态及下次处理时间，原商户退款号贯穿通知、查单和重试。发布与重启后可继续恢复。渠道明确拒绝才撤销冻结，结果未知继续等待。账单对账另外记录差异。

技术后台唯一主壳为「供应商 / 上游 / 能力池 / 下游」网关台（`/api/staff/gateway/console`，设计见 [gateway-console.md](design/gateway-console.md)）；验真与深测以嵌入方式挂在对应区内。

部署、验证与日常维护从 [Day 1 指南](day1/guide.md) 开始。
