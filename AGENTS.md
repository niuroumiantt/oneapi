# OneAPI 项目说明

- 从 README 和 `docs/day1/` 了解当前业务与操作。遇到冲突，核对当前源码、数据库迁移和运行证据。此前的设计与交接仅用于查证历史。
- 涉及计费、资金、身份或模型范围的改动时，同步检查 API、数据库、客户页面及指南。保留已成交订单的价格和政策快照。
- 集成测试只用独立的 `*_test` PostgreSQL 数据库。上海发布及验收按 `docs/deployment/shanghai.md` 和 `docs/day1/guide.md` 执行。
