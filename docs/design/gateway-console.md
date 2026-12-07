# 网关技术台 · 整包重做

> 状态：已切为技术后台主入口（`#console/technical/upstream`）。旧 Lab 仍可通过「旧技术台 · Lab」进入。  
> 本地预览：`npm run preview:gateway` → `http://127.0.0.1:4190/api/staff/gateway/console`

## 产品原则

**Both：观察 + 操作**，不是三列数字看板。

- 左侧进工作区，右侧同一区里看指标、下动作。
- 视觉语言对齐现网技术台（终端绿），便于与 Lab 并存切换。
- 旧 lab 深度能力（探测、压测、验收）保留；有用入口从本台挂出。

## 三区

### 1. 上游 Key

**登记**：本台表单调用 `POST /api/staff/lab/credentials`（供应商、别名、base_url、sk-）；不存 kerapi.cn 网站账密。  
**观察**：延迟（7 日 avg / p95）、探测次数、成功率、探测费用；24h 调用/Token/金额与按模型占比（`supplier_usage_records`）；Key 额度快照（`/api/usage/token` → `last_token_usage`）。  
**操作**：技术/商务确认（暂本进程内存）、行内同步用量、探测型号、停用、「刷新上游」批量 sync（`POST /api/staff/gateway/upstream/refresh`）。深度压测仍走旧 Lab。

### 2. 能力池 · 上海阿里云

**观察**：上海站服务器采样、公司总闸与席位、在途 TPM（本进程）、网关实例心跳（30s 超时）、今日自有 429。  
**操作**：调整总闸、容量模型、服务器页（旧 Lab）。

### 3. 下游发出的 Key

**观察（分内部 / 外部）**：有效数、24h Token、调用/在途、本台记账费用、按 Key 活跃榜。  
**操作**：逐笔对账、上游原始日志（旧 Lab）。

## 入口

| 入口 | 去向 |
|---|---|
| `#console/technical` / `upstream` / `pool` / `downstream` | 网关技术台 |
| `#console/technical/lab` 及 keys/routing/… | 旧 Lab |
| `/api/staff/login?next=gateway` | 网关技术台 |
| `/api/staff/login?next=lab` | 旧 Lab |

## 已知约束

- 在途 / 窗口 TPM 读本进程 `createGate()`；多实例共享限流尚未落地。
- 实例存活与 `GONE_AFTER`（30s）一致。
- 确认状态尚未持久化 / 审计。

## 下一步

1. 确认状态持久化 + 审计  
2. 上游定时探测迁入本台（批量探测已有刷新路径）  
3. 下游差额与 Key 级操作  
4. 厂商专页 IA；账户级余额（需 Access Token，不用网站密码）  
5. 多实例限流协调、迁移版本台账
