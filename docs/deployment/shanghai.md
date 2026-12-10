# OneAPI 上海生产发布

OneAPI 的生产站点是 [semifly.cn](https://semifly.cn/)。GitHub 的 `niuroumiantt/oneapi` 主分支维护应用源码，`niuroumiantt/infra` 维护主机和路由登记。开发与验收使用本地工作树。发布从已经提交并核对的源码执行。

| 项目 | 当前入口 |
| --- | --- |
| 上海 ECS | 华东 2 上海 A，`47.101.153.99`，4 vCPU / 16 GiB |
| Compose | `/srv/oneapi-data/oneapi-cutover-q72dymap/production/compose.yml` |
| 应用、数据库、入口 | `oneapi-sh-api`、`oneapi-sh-db`、`oneapi-sh-edge` |
| 后端版本和健康 | `https://semifly.cn/api/status` |
| 前端版本和健康 | `https://semifly.cn/release.json`、`/healthz` |
| 旧域兼容 | 青岛共享 Caddy 转发 API 和签名支付回调，网页跳转到 `semifly.cn` |

## 发布

在 **[m5、m4 或有上海 SSH 权限的运维机]** 的 OneAPI 干净工作树执行 `scripts/publish_shanghai.sh`。使用标准 SSH 主机校验。需要经 m4 中转时，将 `ONEAPI_SHANGHAI_SSH` 指向支持标准 SSH 参数和 stdin 的本地包装器。SSH 凭据及临时连接路径不存入 Git。

发布器只面向上海 ECS。它从同一个提交打包前后端，按 1 MiB 分块上传并逐块校验 SHA-256（链路中断自动重传该块），合并后再校验整包，更新前先生成数据库备份，按 Compose 运行迁移，只替换 API 容器。通过后先发布前端静态资源，再替换页面和版本回执。失败时恢复前一个 API 镜像、Compose 和前端文件。数据库迁移采用与上一版兼容的加法变更。每次发布的备份副本与源码包留在上海运行目录中的 `releases/`。

验收对照两个版本端点，检查客户登录、账户及 API 请求，确认旧域支付通知仍抵达上海的签名校验。生产余额与订单只由上海数据库写入。青岛中文官网、其他应用和独立的 `api.glocalstorage.cn` 仍走各自发布入口。

## 边缘缓存

上海 Caddyfile（`/srv/oneapi-data/oneapi-cutover-q72dymap/production/Caddyfile`）不在发布器范围内，需手工维护。`semifly.cn` 站点块里，页面与回执保持 `no-store`，带内容哈希的静态资源（`name.<12 位十六进制>.css|js|svg|png|webp|woff2`）缓存一年：

```
@hashed path_regexp hashed \.[0-9a-f]{12}\.(css|js|svg|png|webp|woff2)$
header @hashed Cache-Control "public, max-age=31536000, immutable"
```

修改前先备份，用 `docker exec oneapi-sh-edge caddy validate --config /etc/caddy/Caddyfile` 校验，再 `caddy reload`。

## 账号登录

短信登录使用阿里云号码认证 PNVS。上海用 `PNVS_ECS_ROLE_NAME` 从 IMDSv2 获取临时凭据。为 ECS 启用仅加固模式的元数据访问。RAM 角色只需 `dypns:SendSmsVerifyCode` 和 `dypns:CheckSmsVerifyCode` 权限。已有的 `PNVS_ACCESS_KEY_ID` 与 `PNVS_ACCESS_KEY_SECRET` 配置也受支持。

启用需要 `PNVS_SIGN_NAME`、登录用的 `PNVS_TEMPLATE_CODE`、至少 32 字符的稳定 `SMS_PHONE_HASH_SECRET` 和 `SMS_LOGIN_ENABLED=true`。可用 `PNVS_BIND_TEMPLATE_CODE` 指定绑定手机号的模板，`PNVS_SCHEME_NAME` 可选。`SMS_DAILY_SEND_LIMIT` 限制首条付费尝试起 24 小时内的发送尝试数，默认 50。站内验收时设置 `SMS_PILOT_IP` 为测试人员的公网 IP，只向该 IP 提供短信入口和 API，验收通过后清空该配置。客户登录邮箱账号后可绑定中国大陆手机号。号码散列密钥变更会使既有手机号绑定失效。

[阿里云号码认证接入指引](https://help.aliyun.com/zh/pnvs/developer-reference/the-server-integration-1) · [上海切换记录](../handoff/semifly-cn-shanghai-cutover-20261123.md)

## 维护任务

上海的监控、备份和 Skills 使用 [systemd 单元](../../scripts/shanghai/systemd/) 中的 `oneapi-sh-*`。监控采集器由 [上海监控安装脚本](../../scripts/install-oneapi-monitor.sh) 安装。备份在上海数据盘 `/srv/oneapi-data/backups`，每日执行且在应用发布前额外执行。历史生成回执和恢复验证记录按数据盘原路径保留。[Skills 维护说明](../../scripts/skills-deploy/README.md)

## WorkBuddy 本地助理试用

腾讯应用的回调地址登记为 `https://semifly.cn/api/integrations/workbuddy/oauth/callback`。
在上海 API 容器的服务端配置中设置 `WORKBUDDY_CLIENT_ID` 和
`WORKBUDDY_CLIENT_SECRET` 后，从 `/api/integrations/workbuddy/oauth/start`
以有效的平台管理员会话发起用户授权。只申请本地助理读取和执行权限。
服务端令牌仅用于当前管理员会话中的在线状态、读取消息和发送消息，最长保留一小时。
启用前检查边缘和应用访问日志会省略回调查询字符串。
