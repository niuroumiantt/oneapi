# 网关技术台 · 整包重做

> 状态：已切为技术后台主入口（`#console/technical/upstream`）。旧 Lab 仍可通过「旧技术台 · Lab」进入。  
> 本地预览：`npm run preview:gateway` → `http://127.0.0.1:4190/api/staff/gateway/console`

## 产品原则

**Both：观察 + 操作**，不是三列数字看板。

- 左侧进工作区，右侧同一区里看指标、下动作。
- 视觉语言对齐现网技术台（终端绿），便于与 Lab 并存切换。
- 旧 lab 深度能力（探测、压测、验收）保留；有用入口从本台挂出。

## 四区（侧栏顺序）

### 1. 供应商管理（默认入口）

点击侧栏**直接进入厂商 Tab + Dashboard**。`#suppliers` 自动落到首个有 Key 的厂商；`#supplier/<uuid>` 指定厂商。本页供应商锁死当前 Tab（无跨厂下拉）。

- **厂商 Tab**：切换各上游原厂。
- **Dashboard**：对方同步（调用 / Token / 消耗 / 模型 / 额度）对照我方探测（成功率 / 延迟 / 费用）。
- **登记向导**：别名 + URL + sk- → `POST /credentials` → `POST .../discover` → 勾选型号（默认全选）→ `POST .../attach-models`。原厂指纹只登记一次。
- **操作台**：同步对方用量、再探测型号（可追加挂载）、停用；**已停用默认折叠**。无技术/商务确认勾选。

口径：同步窗口 ≠ 官网整账户账单；探测 ≠ 账单。按模型发给客户请到「下游 Key」（本轮不改下游发 Key UI）。

### 2. 上游 Key（全量看板）

跨厂商只读总览：有效 Key、24h 调用 / Token / 消耗、按厂商卡片、全量 Key 表。点 Key / 厂商卡片进入供应商管理；本页不登记、不停用。

### 3. 能力池 · 上海阿里云

**观察**：上海站服务器采样、公司总闸与席位、在途 TPM（本进程）、网关实例心跳（30s 超时）、今日自有 429。  
**操作**：调整总闸、容量模型、服务器页（旧 Lab）。

### 4. 下游售卖 Pool

按 **售卖 Pool**（非明文 Key 批发）管理下游：

| Pool kind | 谁发 Key | 模型从哪来 |
|---|---|---|
| `employee` | 公司员工在员工面板自助生成 | 本池白名单 ∩ 可路由型号 |
| `customer_default` | 官网用户无促销码时自助生成 | 本池白名单 ∩ 付费开放型号 |
| `campaign` | 用户用**推广码**充值获得权益后自助生成 | 促销池白名单；Key 可带 TTL |

**观察**：按 Pool Tab 看有效 Key、24h Token / 调用 / 记账费用、活跃榜。  
**操作**：勾选并保存模型白名单；促销池生成/复制/停用推广码（卖码不卖明文 API secret）；逐笔对账仍走旧 Lab。  
迁移 `102_sell_pools.sql` seed 三池并回填旧 Key 的 `sell_pool_id`。

## 入口

| 入口 | 去向 |
|---|---|
| `#console/technical` / `suppliers` / `upstream` / `pool` / `downstream` | 网关技术台（默认 suppliers） |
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
