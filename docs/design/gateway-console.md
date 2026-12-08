# 技术后台 · 一壳四区

> 状态：**唯一**技术后台主壳（`#console/technical` → 网关帧）。旧 Lab 能力并入四区或收进「上游 Key → 工具」；不再维护第二套「技术运维」侧栏。  
> 本地预览：`npm run preview:gateway` → `http://127.0.0.1:4190/api/staff/gateway/console`

## 产品原则

**Both：观察 + 操作**，不是三列数字看板。

- 左侧进四区，右侧同一区里看指标、下动作。
- 视觉语言：奶油橙（Zapier 向）· 细线整框 · 见 [tech-console-visual.md](./tech-console-visual.md)。先技术台，全站统一待验证。
- **能一页就一页，否则纵向滚动，不要翻页。**
- 低频重能力（验真 / 对比 / Agent / 矩阵）挂在 **上游 Key → 工具**，不再叠在供应商顶栏。

## 四区（侧栏顺序）

### 1. 供应商管理（默认入口）

点击侧栏**直接进入厂商 Tab + Dashboard**。`#suppliers` 自动落到首个有 Key 的厂商；`#supplier/<uuid>` 指定厂商。

| 负责 | 不再负责 |
|---|---|
| 厂商列表、登记 sk、同步目录、挂载、厂商级用量摘要、Key 卡「测延迟 / 停用过期」 | 验真 / 对比 / 深测一级入口（避免与上游区重复） |

口径：同步窗口 ≠ 官网整账户账单；探针 ≠ 账单。

### 2. 上游 Key（健康看板）

跨厂商主健康看板：每 Key × 每型号最近探针延迟 / 成败、目录漂移、用量总览。

子 Tab：

| Tab | Hash | 说明 |
|---|---|---|
| 看板 | `#upstream` | 延迟矩阵 + 全量 Key 表 |
| 监测 | `#upstream/monitor` | 定时轻探针 / 巡检事件 |
| 对账 | `#upstream/billing` | 上游同步用量 vs 本台记录 |
| 工具 | `#upstream/tools[/labTab]` | 验真 · 对比 · Agent · 矩阵 · 评测 Key… |

旧 `#suppliers/identity|compare|deep` 自动迁到 `#upstream/tools/…`。

### 3. 能力池 · 上海阿里云

**观察**：上海站服务器采样、公司总闸与席位、在途 TPM（本进程）、网关实例心跳。  
子 Tab：服务器 / 容量 / 路由 / 定价 / 深测 → `#pool/servers` 等。

### 4. 下游售卖 Pool

**官网默认池** = 跨多家上游已挂通型号拼成的客户可见目录。客户 Key **运行时跟随池**。

| Pool kind | 谁用 | 本轮 |
|---|---|---|
| `customer_default` | 官网登录充值用户 | 可管理、可观察 |
| `campaign` | 促销推广码充值用户 | 次要 |
| `employee` | 公司员工 | **不在本轮**（职级套餐后续） |

## 验真 / 对比 / Agent（定义）

| 能力 | 回答的问题 | 不是 |
|---|---|---|
| **身份检测（验真）** | 卖给我们的是不是官方满血（分词指纹最硬） | 不是延迟探针 |
| **型号对比** | 同题两型号谁答得好 | 不是身份证明 |
| **Agent 对比** | 真实 Agent 任务下，我们线路 vs 官方/自带，谁更好 | 最重、最贵 |

与 Key 卡「测延迟」不是一类：后者是 **连通 + 延迟**；前者是 **真伪 / 质量**。

## 三档探针

| 档 | 节奏 | 做什么 | Token |
|---|---|---|---|
| **目录心跳** | 约每 6h / 手动「同步目录」 | `GET /models`；库有上游无 → `catalog_stale_at`，可一键停用残留 | 几乎免费 |
| **轻延迟探针** | 约 6–12h 巡检 / 手动「测延迟」 | 每挂载型号极小 chat；记 `last_check_models`（ok/ms） | 小 |
| **重评测** | 人工或每周 | 身份指纹 / 能力小测 / Agent | 贵；不进高频循环 |

Key 卡展开：**左 = 用量拆分（同步）**；**右 = 最近探针（绿点 + ms）**。点测延迟才刷新探针列。

## 旧 Lab 十二组：留 / 并 / 弃

| 旧 Lab | 处置 | 落到 |
|---|---|---|
| 上游接入 / Key / 型号登记 | 并入 | 区1 供应商管理 |
| 总览 / 供应商总览 | 并入 | 区1 Dashboard + 区2 健康看板 |
| 对比评测·身份检测 | 保留并迁入 | 区2「工具 · 验真」 |
| 对比评测·型号对比 | 保留并迁入 | 区2「工具 · 对比」 |
| 验收 / Agent / 功能 / 矩阵 / 压测 | 收进工具 | 区2「工具」 |
| 运行观测 / 持续监测 | 并入 | 区2「监测」 |
| 路由与放行 | 并入 | 区3「路由」 |
| 计量对账 / 上游记录 | 并入 | 区2「对账」 |
| 服务器 / 云成本与容量 | 并入 | 区3 |
| 官方定价 / 模型目录 / 广场 | 并入或藏 | 区3「定价」 |
| 评测 Key | 保留 | 区2 工具配置 |

## 入口与重定向

| 入口 | 去向 |
|---|---|
| `#console/technical` / `suppliers` / `upstream` / `pool` / `downstream` | 网关四区 |
| `#console/technical/identity` 等旧 Lab section | **映射**进 `upstream/tools/…` |
| `#suppliers/identity\|compare\|deep` | **迁**到 `upstream/tools/…` |
| `/api/staff/login?next=gateway` | 技术后台 |
| `/api/staff/lab/view` 直链 | 仍可打开；从壳内点出时按区/工具重定向 |

## 已知约束

- 在途 / 窗口 TPM 读本进程 `createGate()`；多实例共享限流尚未落地。
- 实例存活与 `GONE_AFTER`（30s）一致。
- 工具页仍复用 Lab 资源，以 `?embed=1` 去壳嵌入。
- 自动抓取上游官网 HTML Dashboard **非目标**（继续用 sk 同步 API）。

## 技术 / 商务确认

每把上游 Key（`supplier_lab_credentials`）可人工勾选：

| 字段 | 含义 |
|---|---|
| `tech_ok` | IT 已审连通 / 运维可跟 |
| `business_ok` | 商务已签收 |

落库于 credentials 表；`POST /api/staff/gateway/credentials/:id/confirm` 写库并 `audit_events`（`gateway.credential_confirm`）。供应商 Key 卡操作；上游健康看板只观察。确认**不是**路由门禁。

## 供应商 Dashboard 双边对照

| 带 | 数据从哪来 | 现在 |
|---|---|---|
| **上游用量**（暖橙底） | 已登记 sk 同步官方用量窗口 | `supplier_usage_*` + Key 额度 |
| **连通探测**（冷蓝底） | Lab / 轻探针 | 无样本时收成一行；有样本显示成功率与延迟 |
| **我们对齐账**（待做） | 本厂经 Key 结算 | 选定对齐起点后再并排 |

已挂型号数 = **去重 model_id**。完整目录在 Key 卡折叠区（用量 | 探针分栏）；Dashboard「用量拆分」只列 24h 有调用的型号。

## 视觉与分区

- 上游 / 供应商 / 能力池 / 下游：**外层 panel 去框**（`panel bare`）；内层用 `vendor-block` / `band` / Key 卡保留细线。
- 目录漂移：手动「同步目录」与定时 **key-watch（约 30 分钟）** 都会写 `catalog_stale_at`；可一键停用残留。

## 下一步

1. 员工职级套餐（下游 employee 池）  
2. 多实例限流协调  
3. 对齐起点 T0 + 本厂经 Key 结算并排上游同步消耗  
