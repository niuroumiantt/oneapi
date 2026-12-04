import {HttpError} from './core.mjs';

// Decimal credit differs from booked cash; alias/at must be trusted internal SQL.
export function creditBalanceSQL(alias='p',at='now()'){
 const principal=`least(${alias}.remaining_fen,greatest(0,${alias}.cash_fen-${alias}.refunded_cash_fen-${alias}.consumed_paid_fen))`;
 const rawGift=`(${alias}.remaining_fen-(${principal}))`;
 const eligible=`(${alias}.gift_expires_at IS NULL OR ${alias}.gift_expires_at>${at})`;
 const expired=`(${alias}.gift_expires_at IS NOT NULL AND ${alias}.gift_expires_at<=${at})`;
 const paid=`CASE WHEN ${alias}.refund_id IS NULL THEN ${principal} ELSE 0 END`;
 const gift=`CASE WHEN ${alias}.refund_id IS NULL AND ${eligible} THEN ${rawGift} ELSE 0 END`;
 return {principal,rawGift,eligible,expired,paid,gift,remaining:`((${paid})+(${gift}))`};
}

// Trusted SQL only; snapshot truthiness preserves historical orders, including string-valued flags.
export function refundQuoteCTEs(selector,overrideSql='false'){
 const credit=creditBalanceSQL();
 return `selected_packs AS MATERIALIZED (
  SELECT p.*,o.discount_snapshot FROM credit_packs p
  LEFT JOIN payment_orders o ON p.source_kind='payment' AND o.id=p.source_id
  WHERE ${selector}
 ), refund_accounts AS MATERIALIZED (
  SELECT a.id,
   EXISTS(SELECT 1 FROM tax_invoices i JOIN customers c ON c.id=i.customer_id
    WHERE (a.owner_id=c.user_id OR a.organization_id=c.organization_id)
     AND i.direction='output' AND i.status IN ('requested','issued')
     AND i.amount_fen>(SELECT coalesce(sum(z.amount_fen),0) FROM invoice_pack_allocations z WHERE z.invoice_id=i.id)) AS _invoice_gap,
   EXISTS(SELECT 1 FROM customer_calls c WHERE c.account_id=a.id AND c.status IN ('pending','awaiting_bill')) AS _busy
  FROM billing_accounts a WHERE a.id IN (SELECT account_id FROM selected_packs)
 ), activation_totals AS (
  SELECT v.pack_id,sum(v.amount_fen)::bigint AS amount_fen FROM vip_activation_payments v
  JOIN selected_packs p ON p.id=v.pack_id GROUP BY v.pack_id
 ), invoice_totals AS (
  SELECT z.pack_id,sum(z.amount_fen)::bigint AS amount_fen FROM invoice_pack_allocations z
  JOIN selected_packs p ON p.id=z.pack_id JOIN tax_invoices i ON i.id=z.invoice_id
  WHERE i.status IN ('requested','issued') GROUP BY z.pack_id
 ), refund_inputs AS (
  SELECT p.*,a._invoice_gap,a._busy,
   (${credit.paid})::text AS red_exact_fen,(${credit.gift})::text AS green_exact_fen,
   ${credit.remaining}::text AS remaining_exact_fen,${credit.expired} AS gift_expired,
   round(${credit.paid})::text AS credit_red_fen,round(${credit.gift})::text AS credit_green_fen,
   round(${credit.remaining})::text AS list_credit_fen,
   greatest(0,p.cash_fen-p.consumed_cash_fen-p.refunded_cash_fen)::bigint AS red_fen,
   greatest(0,round(p.remaining_fen-(p.cash_fen-p.consumed_cash_fen-p.refunded_cash_fen)))::bigint AS bonus_fen,
   coalesce(v.amount_fen,0)::bigint AS activation_fen,coalesce(i.amount_fen,0)::bigint AS invoice_fen
  FROM selected_packs p JOIN refund_accounts a ON a.id=p.account_id
  LEFT JOIN activation_totals v ON v.pack_id=p.id LEFT JOIN invoice_totals i ON i.pack_id=p.id
 ), refund_protection AS (
  SELECT *,least(red_fen,greatest(0,activation_fen-consumed_cash_fen)) AS _activation,
   least(red_fen,greatest(0,invoice_fen-consumed_cash_fen)) AS _invoice,
   CASE WHEN discount_snapshot->'refund_policy'->'non_refundable' IS NOT NULL
    AND discount_snapshot->'refund_policy'->'non_refundable' NOT IN ('null'::jsonb,'false'::jsonb,'0'::jsonb,'""'::jsonb)
    THEN red_fen ELSE 0 END AS _special
  FROM refund_inputs
 ), refund_limits AS (
  SELECT *,greatest(_activation,_invoice,_special) AS non_refundable_fen,
   CASE WHEN ${overrideSql} THEN _invoice ELSE greatest(_activation,_invoice,_special) END AS retained_fen
  FROM refund_protection
 ), refund_amounts AS (
  SELECT *,red_fen-retained_fen AS refundable_fen FROM refund_limits
 ), refund_quotes AS (
  SELECT *,CASE WHEN source_kind='bank' THEN '对公退款请提交工单，由管理员核对'
   WHEN _invoice_gap THEN '存在尚未关联原单的发票，请提交工单核对'
   WHEN _busy THEN '仍有调用或用量待结算，请结算后退款'
   WHEN refund_id IS NOT NULL THEN '该包已申请退款'
   WHEN refundable_fen<=0 THEN CASE WHEN _invoice>0 THEN '该部分已申请或已开具发票，请提交工单处理'
    WHEN non_refundable_fen>0 THEN '该部分不支持自助退款，请提交工单由管理员处理'
    ELSE '实付已用完，无可退金额' END ELSE NULL END AS blocked
  FROM refund_amounts
 )`;
}

// Cash stays integer strings to avoid losing precision beyond Number.MAX_SAFE_INTEGER.
export function formatRefundQuote(row){
 const {_invoice_gap,_busy,_activation,_invoice,_special,...p}=row;
 const restrictions=[];
 for(const [kind,amount,label] of [
  ['vip_activation',_activation,'首次 VIP 激活款'],
  ['invoice',_invoice,'已申请或已开具发票'],
  ['promotion',_special,'约定不可自助退款的优惠']
 ])if(BigInt(amount)>0n)restrictions.push({kind,amount_fen:String(amount),label});
 return {...p,net_fen:p.refundable_fen,fee_fen:'0',restrictions,manual_only:BigInt(p.non_refundable_fen)>0n};
}

export async function readRefundQuotes(db,packIds,{accountId=null,override=false}={}){
 if(!packIds.length)return new Map();
 const rows=(await db.query(`WITH ${refundQuoteCTEs('p.id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR p.account_id=$2)','$3::boolean')}
  SELECT * FROM refund_quotes`,[packIds,accountId,override])).rows;
 return new Map(rows.map(row=>[row.id,formatRefundQuote(row)]));
}

export async function readRefundQuote(db,packId,options={}){
 const quote=(await readRefundQuotes(db,[packId],options)).get(packId);
 if(!quote)throw new HttpError(404,'额度包不存在');
 return quote;
}
