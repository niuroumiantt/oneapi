# OneAPI 项目长期约定

## 计费与退款口径（2026-11-21 用户提出 redesign 方向，仅设计讨论，未改代码）
- 目标：客户随时退、0 退款手续费；客户始终按官价额度/官价价格看到余额。
- 红绿模型：官价 F、实付 C → 绿（赠送）= F−C 在左，红（实付）= C 在右。
- 扣减：按官价实际消耗，先扣红、红完再扣绿；与现有 pack-ledger.mjs:47 的「按比例核销」不同，必须改。
- 退款（用户定稿）：可退红剩余 R = C − 已核销实付；绿整条收回 + 关包（不是按比例回收）。红用完（绿还在）则不可退。
- 多包：按购买时间先进先扣红，前端聚合为一条总进度条。
- 边界：在线支付自助原路退；对公转账人工；已开发票先红冲；在途调用先冻结或等结算。
- 前端落点：dashboard hero（web/identity.js:325-334）加红绿条 + 可退金额入口；充值页（identity.js:706-719，报价在 858-859）付款前内联预览替代 confirm；账单页加退款入口。
- 后台落点：改 pack-ledger.mjs:47 与 refundQuote(57-64)；新增自助退款接口 + payment_refunds 绿回收字段；下线 15% 手续费（list-credit.mjs、payments.mjs:243 的 refund-fee: 流水、migration 062 waiver、workspace.js:375-384）；新 migration + billing.mjs 返回 credit_split。
- 状态：2026-11-21 已按「退款退红+绿整条收回+关包」口径实现并全量测试通过（109/109）。红优先核销已落地。旧 review 发现的资金流水「手续费显示成模型使用」bug 已顺手修复（加 refund-fee: 特判）。
- 退款是服务端按红剩余算金额，客户自助接口 POST /api/customer-credit/packs/:pack/refund（幂等键必传）；财务接口也不再收 amount_fen/fee_percent。绿额度 numeric 有小数，返回前端前需 round 到整分，避免 BigInt(字符串小数) 抛 SyntaxError。

## 发票与退款统一政策（2026-11-21 负责人定稿）
- 核心：开票和退款是同一笔实付的两端，互斥不重叠。注意最初「只对用过的开票」理解是错的，已被用户纠正：充值即可按实付全额开票。
- 三条客户规则：①充值即可开票、发票按实付价格、开票后不可退款；②未开票时可退红条实付剩余，已消耗的那部分实付仍可开票；③没退款即使用完，付款后 30 天内都能开票。
- 可开票金额公式 = 累计实付 − 已退款 − 已申请/已开票（红冲/作废后额度恢复）。billing_accounts.total_spent_fen 是「已用实付」但开票基数不用它，用的是 billing_ledger recharge 汇总（invoiceLimit in business-console.mjs）。
- 实现落点：invoiceable/invoiceLimit 在 business-console.mjs；refundQuote 拦截状态从 issued 扩到 requested+issued（pack-ledger.mjs）；政策文案 REFUND_POLICY_ZH + 新增 INVOICE_POLICY_ZH（list-credit.mjs，billing.mjs 下发 data.invoice.policy）；前端发票页 identity.js:762-765、帮助中心 docs.js。
- 30 天只是文案承诺，代码未做硬过期校验（无 DB 时间戳拦截）。
- 全量测试 110/110 通过。新增测试：开票锁定退款/红冲解锁（打包的 class）、退款后已用实付仍可开票。

## 部署与 SSH 约定（2026-11-24 定稿）
- 上海生产机：`ssh shanghai` → `root@47.101.153.99`（ECS i-uf6b0ral8kav1la89x8h，4C16G，Ubuntu 26.04.1，包年包月到期 2027-11-23）。发布走 `scripts/publish_shanghai.sh`。
- 青岛备案站：`ssh qingdao` → `deploy@47.104.143.95`（与上海是两台机器，登录名 deploy vs root，别混）。
- 别名规范：`aliyun`/`mainland`/`cn` 旧名已删除（2026-11-24），一律用 `qingdao`/`shanghai`。SSH 别名声源在 infra 仓库 `scripts/mac_tools.py`，改后每台 Mac 重跑 `bootstrap_mac.sh --ssh-only`。
- git 推拉需禁用代理：`git -c http.proxy= -c https.proxy= push/pull`（sandbox-c 代理拦截 github/SSH）。
- 部署流程：本地改 → 提交到 codex/skills-public（或直接 main）→ ff 合并到 main → 推 origin/main → 跑 `scripts/publish_shanghai.sh`。
