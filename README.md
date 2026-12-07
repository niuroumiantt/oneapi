# OneAPI / Semifly

OneAPI 是 Semifly 的模型 API、用户工作台和运营后台。中国区入口是 [semifly.cn](https://semifly.cn/)。个人和企业可通过已开放的渠道充值和调用模型。员工额度与客户钱包分账。运营后台管理模型、支付对账、退款、发票和 VIP 推广。

**Day 1 基线 · 2026-12-02（北京时间）**。以本页和下方文档为当前入口。源码是行为的依据，生产版本和开关分别查 [前端版本](https://semifly.cn/release.json) 和 [API 状态](https://semifly.cn/api/status)。历史交接用于追溯当时的决定、交易证据和操作，不作为现行规则。

| 当前文档 | 内容 |
| --- | --- |
| [系统架构](docs/06-technical-architecture.md) | 部署、模块、数据流和故障恢复 |
| [业务规则](docs/day1/business-rules.md) | 钱包、价格、Key、退款和发票 |
| [开发和验收指南](docs/day1/guide.md) | 本地验证、变更规则和公网检查 |
| [上海发布](docs/deployment/shanghai.md) | 备份、迁移、版本对齐和回滚 |
| [Day 1 交接](docs/handoff/day1-20261202.md) | 本次改动及验收证据 |
| [网关技术台设计](docs/design/gateway-console.md) | 技术后台主入口 · 三区观察与操作；旧 Lab 并存 |

本地运行需要 Node.js ≥ 22.18 和 PostgreSQL。安装锁定的依赖后，为开发库设置 `DATABASE_URL`、`BETTER_AUTH_SECRET` 和对应环境配置，运行 `npm run migrate`、`npm start`。测试数据库配置见开发指南。网关技术台：`/#console/technical/upstream`；免登录预览 `npm run preview:gateway`。
