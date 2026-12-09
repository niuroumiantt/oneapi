-- Seed published usage FAQ for customer 「支持 → 常见问题」.
-- Idempotent by question text; uses any active platform admin as author.
DO $$
DECLARE author text;
BEGIN
 SELECT subject INTO author FROM staff_members
  WHERE status='active' AND role='platform_admin'
  ORDER BY created_at LIMIT 1;
 IF author IS NULL THEN
  SELECT subject INTO author FROM staff_members WHERE status='active' ORDER BY created_at LIMIT 1;
 END IF;
 IF author IS NULL THEN
  RAISE NOTICE '109_support_faq_seed: no staff_members yet, skip FAQ seed';
  RETURN;
 END IF;

 INSERT INTO support_answers(category,question,answer,published,created_by)
 SELECT v.category,v.question,v.answer,true,author
 FROM (VALUES
  ('question','如何创建 API Key 并开始调用？','1. 打开「我的模型」确认要用的型号。2. 在「管理 Key」创建通用 Key 或按模型创建专属 Key。3. 创建时只会完整显示一次密钥，请立即复制保存。4. 接入地址见概览页；请求头使用 Bearer + 你的 Key。不要把 Key 发给他人或写进公开仓库。'),
  ('question','我的模型和 Key 是什么关系？','模型决定「能调哪些型号」；Key 是调用凭证。一把通用 Key 可覆盖你已开放的模型；专属 Key 只绑一个型号。所有 Key 共用账户可用额度，但每把 Key 可单独设消费上限，到达上限后该 Key 停止计费调用。'),
  ('billing','充值后额度多久到账？看不到怎么办？','在线支付成功后，实付与赠送额度通常立即入账，可在「充值与账单」和概览余额核对。若页面仍显示旧余额：先刷新；确认支付渠道已扣款；再到「充值与账单 → 资金记录」核对对应订单。仍未到账，请在「支持」提交工单，写明支付时间、金额和订单号（不要填写 Key）。'),
  ('billing','费用怎么算？实付和赠送有什么区别？','调用按官网价 × 模型倍率计量。额度分实付（红色）与赠送（绿色）：用量优先扣实付，扣完再扣赠送。费用统计里的「费用」一般只计已结算的实付消耗；赠送消耗不计入该项。待结算调用会在结算后更新。'),
  ('billing','如何查看用量和调用明细？','打开「API 密钥用量」：顶部看调用次数、Token、费用和资金/推广码来源；「按模型」「按 Key」看分组汇总；「调用明细」按条查看时间、模型、Key、来源、倍率与费用。可用时间范围筛选；从某把 Key 的详情可跳到只看该 Key 的明细。'),
  ('question','促销码 / 推广码怎么用？','充值页若支持填码，付款前输入有效促销码即可按活动价或赠送规则到账。VIP 推广码由合作方发给终端客户；客户打开充值链接或填写码后完成支付。码的收支、提成在 VIP 工作台「促销码」明细中核对，与客户自己的用量页相互独立。'),
  ('question','VIP 工作台是做什么的？客户经理在哪？','VIP 面向推广合作：生成促销码、看客户付费与提成、申请提现与合同资料。你的客户经理（负责员工）显示在账户设置 → VIP 资料，以及支持页顶部提示；也可在 VIP 工作台查看。普通使用问题可提交工单；商务合作优先联系你的客户经理。'),
  ('invoice','发票怎么开？','在「充值与账单」打开发票相关入口，按实付金额申请（不是官价额度）。填写抬头、税号（企业必填）、金额和收票邮箱。已开票部分一般不可自助退款；付款后请在约定时限内申请。财务开具后发送到收票邮箱，进度可在发票记录里查看。'),
  ('billing','退款规则是什么？','自助退款通常只退剩余实付部分，不收手续费；赠送额度会按规则收回。已申请或已开具发票的部分往往不能自助退，需先处理发票。对公转账走人工核对。具体以充值页退款说明和当下账户状态为准；拿不准时提交「充值与扣费」工单。'),
  ('bug','调用报错或一直失败怎么办？','先核对：Key 是否有效且未超消费上限、账户是否有可用额度、模型 ID 是否在该 Key 可调用范围内、请求是否指向正确接入地址。查看「API 密钥用量 → 调用明细」里失败记录与状态。仍无法定位时，提交工单并写明时间、模型、HTTP 状态码和报错摘要（不要粘贴完整 Key）。')
 ) AS v(category,question,answer)
 WHERE NOT EXISTS (
  SELECT 1 FROM support_answers a
  WHERE a.question=v.question AND a.archived_at IS NULL
 );
END $$;
