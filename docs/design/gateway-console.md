# 技术后台 · 一壳四区

> 状态：**唯一**技术后台主壳（`#console/technical` → 网关帧）。旧 Lab 十二组已并入四区或收进「深测工具」；不再维护第二套「技术运维」侧栏。  
> 本地预览：`npm run preview:gateway` → `http://127.0.0.1:4190/api/staff/gateway/console`

## 产品原则

**Both：观察 + 操作**，不是三列数字看板。

- 左侧进四区，右侧同一区里看指标、下动作。
- 视觉语言：奶油橙（Zapier 向）· 细线整框 · 见 [tech-console-visual.md](./tech-console-visual.md)。先技术台，全站统一待验证。
- 验真 / 对比挂在供应商区；Agent / 压测 / 矩阵等低频能力进「深测工具」嵌入页。

## 四区（侧栏顺序）

### 1. 供应商管理（默认入口）

点击侧栏**直接进入厂商 Tab + Dashboard**。`#suppliers` 自动落到首个有 Key 的厂商；`#supplier/<uuid>` 指定厂商。

子 Tab：

| Tab | Hash | 说明 |
|---|---|---|
| 看板 | `#supplier/<uuid>` / `#suppliers` | 登记→探测→挂型号；操作台同步 / 停用 |
| 验真 | `#suppliers/identity` | 身份检测：证明上游型号是否官方满血 |
| 对比 | `#suppliers/compare` | 同题官方 vs 我们 |
| 深测 | `#suppliers/deep[/labTab]` | 验收、压测、Agent、矩阵、评测 Key… |

口径：同步窗口 ≠ 官网整账户账单；探测 ≠ 账单。

### 2. 上游 Key（全量看板）

跨厂商只读总览。子入口：`#upstream/monitor`（监测）、`#upstream/billing`（对账）、`#upstream/deep/…`。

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

## 旧 Lab 十二组：留 / 并 / 弃

| 旧 Lab | 处置 | 落到 |
|---|---|---|
| 上游接入 / Key / 型号登记 | 并入 | 区1 供应商管理 |
| 总览 / 供应商总览 | 并入 | 区1 Dashboard + 区2 全量看板 |
| 对比评测·身份检测 | 保留并迁入 | 区1「验真」 |
| 对比评测·型号对比 | 保留并迁入 | 区1「对比」 |
| 验收 / Agent / 功能 / 矩阵 / 压测 | 收进深测 | 区1「深测工具」 |
| 运行观测 / 持续监测 | 并入 | 区2「监测」 |
| 路由与放行 | 并入 | 区3「路由」 |
| 计量对账 / 上游记录 | 并入 | 区2「对账」/ 深测 |
| 服务器 / 云成本与容量 | 并入 | 区3 |
| 官方定价 / 模型目录 / 广场 | 并入或藏 | 区3「定价」；目录与挂型号重复不单列 |
| 评测 Key | 保留 | 深测配置，不进主四区文案 |

## 入口与重定向

| 入口 | 去向 |
|---|---|
| `#console/technical` / `suppliers` / `upstream` / `pool` / `downstream` | 网关四区 |
| `#console/technical/identity` 等旧 Lab section | **映射**进对应区 + 工具（如 `suppliers/identity`），不再开第二帧 |
| `/api/staff/login?next=gateway` | 技术后台 |
| `/api/staff/lab/view` 直链 | 仍可打开；从壳内点出时按区/工具重定向 |

顶栏不再出现「旧技术台 · Lab」分叉。

## 已知约束

- 在途 / 窗口 TPM 读本进程 `createGate()`；多实例共享限流尚未落地。
- 实例存活与 `GONE_AFTER`（30s）一致。
- 确认状态尚未持久化 / 审计。
- 深测页仍复用 Lab 资源，以 `?embed=1` 去壳嵌入。

## 下一步

1. 确认状态持久化 + 审计  
2. 上游定时探测迁入本台  
3. 员工职级套餐（下游 employee 池）  
4. 多实例限流协调  
