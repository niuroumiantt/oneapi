# 开发、发布和验收 · Day 1

1. **确定基线。** 在隔离工作树从远程主分支开始。读 README、[当前业务规则](business-rules.md) 和 [系统架构](../06-technical-architecture.md)。检查生产 `/release.json` 与 `/api/status` 的提交、支付及推理状态。
2. **同步规则。** 改动价格、限额、资金或身份时，沿 API、数据库、页面和操作规则逐项核对。配置与订单历史分别处理，价格快照和既有迁移保留可重放。对外只承诺源码实际提供且验收通过的能力。
3. **运行回归。** 使用独立且名称以 `_test` 结尾的 PostgreSQL 数据库。主测试库先应用迁移。设置 `TEST_DATABASE_URL`，并为退款、推广、VIP 月结、活动、员工权限和销售模块分别设置 `TEST_REFUND_POLICY_DATABASE_URL`、`TEST_CW_DATABASE_URL`、`TEST_VIP_STATEMENT_DATABASE_URL`、`TEST_CODE_ACTIVITY_DATABASE_URL`、`STAFF_SCOPE_TEST_DATABASE_URL`、`EMPLOYEE_SALES_TEST_DATABASE_URL`。运行 `npm test`（串行），确保集成测试不与清库互相影响。
4. **构建和发布。** 从已提交源码执行 `python3 scripts/build_static.py --domain semifly.cn --out /tmp/oneapi-web.tgz`。按 [上海发布指南](../deployment/shanghai.md) 备份、迁移和部署。同一提交验证 API 与网页版本一致。
5. **公网走查。** 先运行 `python3 scripts/check_day1_public.py <已发布提交 SHA>`，再在浏览器查看首页、模型目录和接入文档。用真实登录态逐项核对个人和企业权限、充值报价、Key、同步和流式调用、用量、退款和发票。涉及实际支付或退款时使用专门验收账户和可核对的原单，记录到账、网关用量、退款状态及次日渠道账单。明确区分公开页面检查、隔离交易验证与真实交易证据。
6. **记录交接。** 维护本页和 README 的当前入口。过去的蓝图、手册与交接是历史资料，所在目录为 `docs/phase-1/`、`docs/design/`、`docs/handoff/` 等。遇到过时指南，先把仍依赖的条款迁入当前文档，再从当前入口移除。保留合同、交易证据、迁移和 Git 历史。

日常看待结算调用数、退款待处理总数与最老记录、渠道对账异常以及各后台任务的最后成功时间。发生退款结果不明时先按原商户退款单查询渠道，避免另建退款单。确认备份和回滚路径后再发布。

## 网关技术台

技术后台主入口为网关技术台：`/#console/technical/upstream`（或 `/api/staff/gateway/console`）。三区为上游 Key、上海能力池、下游发出 Key。深度探测 / 压测 / 验收仍走旧 Lab（`/#console/technical/lab`）。设计说明见 [gateway-console.md](../design/gateway-console.md)。本地免 OIDC 预览：`npm run preview:gateway`。

## 管理 Key

在个人工作台打开「管理 Key」，按名称或尾号查找。点「详情」查看完整模型范围、创建时间和用量，可改名、调整消费上限或停用。点击「查看这把 Key 的用量」按该 Key 筛选调用明细，历史记录也可从「已停用的 Key」访问。已用额度含尚未结算请求的预占，各 Key 共用顶部的账户可用额度。员工 Key 改名与上限调整相互独立，不会把页面缓存的旧名称或旧上限写回。账户汇总覆盖全部批次，不受明细分页限制。
