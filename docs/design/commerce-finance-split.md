# 商务工作台 / 财务工作台拆分

> 原「老板工作台」拆为两个顶栏入口。旧 `#console/owner/…` 仍可打开：资金页进财务，其余进商务。

## 入口

| 顶栏 | Hash | 职责 |
|---|---|---|
| 商务工作台 | `#console/commerce/…` | 客户、支持、推广/VIP、产品与促销、决策 |
| 财务工作台 | `#console/finance/…` | 预售留存、实际使用、上游收费、支付宝/微信进退、收款退款、对公、发票、损益 |
| 员工工作台 | `#console/business/…` | 不变 |
| 技术后台 | `#console/technical/…` | 不变 |

权限：商务与财务均要求有效老板身份（`platform_admin`）。`access.commerce` / `access.finance`；`access.owner` 保留兼容。

## 财务首页口径

- **客户预售留存**：`billing_accounts` 现金余额合计（负债）
- **本月实际使用**：已确认现金收入（ledger usage）
- **本月上游收费**：销售调用成本 + 无客户归属的上游账单
- **本月净现金流**：收款 − 退款 − 付上游 − 渠道费
- **支付宝 / 微信留存**：各渠道累计实收 − 实退（渠道费另列）；非商户提现备付金

## iframe

`/api/staff/workspace/view?surface=commerce|finance` — 同一 `workspace.js`，按 surface 换导航与首页。
