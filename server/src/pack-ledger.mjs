import {prepareCredit,allocateCredit,fenUnits,fenText,cleanExpiredCredit} from './credit-pack-balances.mjs';
import {createHash} from 'node:crypto';
import {quoteCW,consumeCW} from './cw-ledger.mjs';
import {quoteSellPoolPromo} from './sell-pools.mjs';
import {HttpError,transaction} from './core.mjs';
import {assertNoCompanyWallet} from './company-identity.mjs';
// Exact credit and cumulative integer cash stay separate so sub-cent calls do not overcharge.
export const GIFT_TTL_DAYS = 180;
export async function addPack(db,{accountId,sourceKind,sourceId,faceFen,cashFen,modelPack=null}){
 return (await db.query(`INSERT INTO credit_packs(account_id,source_kind,source_id,face_fen,cash_fen,remaining_fen,gift_expires_at,model_id,model_settlement_bps,model_cost_bps) VALUES($1,$2,$3,$4::bigint,$5,$4::numeric,now()+make_interval(days=>$6),$7,$8,$9) ON CONFLICT(source_kind,source_id) DO NOTHING RETURNING id`,[accountId,sourceKind,sourceId,faceFen,cashFen,GIFT_TTL_DAYS,modelPack?.id??null,modelPack?.settlement_bps??null,modelPack?.cost_bps??null])).rows[0];
}
export async function accountFor(db,userId,orgId,{create=false}={}){
 // Provisioning or touching a personal wallet is closed to company accounts (running keys keep authenticating).
 if(create&&!orgId)await assertNoCompanyWallet(db,userId);
 if(orgId){const m=(await db.query("SELECT role FROM memberships WHERE organization_id=$1 AND user_id=$2 AND status='active'",[orgId,userId])).rows[0];if(!m||!['owner','admin','billing'].includes(m.role))throw new HttpError(403,'仅企业管理者可以操作企业付费额度');}
 else if((await db.query("SELECT 1 FROM account_upgrade_requests WHERE user_id=$1 AND status='approved'",[userId])).rowCount)throw new HttpError(403,'账户已升级，请使用企业工作台');
 const col=orgId?'organization_id':'owner_id',value=orgId||userId;
 if(create)await db.query(`INSERT INTO billing_accounts(${col}) VALUES($1) ON CONFLICT(${col}) WHERE ${col} IS NOT NULL DO NOTHING`,[value]);
 return (await db.query(`SELECT * FROM billing_accounts WHERE ${col}=$1`,[value])).rows[0];
}
export async function quotePack(db,account,faceFen,promo='',options={}){
 if(!Number.isSafeInteger(faceFen)||faceFen<500||faceFen>5000000)throw new HttpError(400,'额度包面额须为 ¥5 至 ¥50,000');
 promo=String(promo||'').normalize('NFKC').trim().toUpperCase();if(!/^(?:[A-Z0-9_-]{0,40}|\p{Script=Han}{8})$/u.test(promo))throw new HttpError(400,'促销码格式不正确');
 const cw=await quoteCW(db,account,faceFen,promo,options);if(cw)return cw;
 // Recharge is 1:1 by default: charge N yuan, receive N yuan of credit. A discount applies
 // only when the customer supplies a valid code. The old no-code VIP auto-50% rule was removed
 // (owner decision 2026-12-01): VIP status no longer silently halves the price.
 const cashInput=options.cashFen??null;
 const cashSnapshot=cashInput===null?{}:{requested_cash_fen:cashInput};
 // Gateway sell-pool promo codes (model allowlist + Key TTL) are separate from commerce discount codes.
 if(promo){
  const sell=await quoteSellPoolPromo(db,promo,faceFen,cashInput);
  if(sell)return sell;
 }
 const grants=(await db.query(`SELECT d.* FROM discount_grants d LEFT JOIN customers c ON c.id=d.customer_id
 WHERE d.status='active' AND now()>=d.starts_at AND now()<d.ends_at AND d.model_id IS NULL
 AND (($3='' AND d.promo_code IS NULL) OR ($3<>'' AND upper(d.promo_code)=$3)) AND
 (d.audience='all' OR d.audience='customer' AND (c.user_id=$1 OR c.organization_id=$2) OR d.audience='tag' AND EXISTS(SELECT 1 FROM customers t WHERE (t.user_id=$1 OR t.organization_id=$2) AND d.tag=ANY(t.tags)))
 ORDER BY d.customer_price_percent,d.id FOR UPDATE OF d`,[account.owner_id,account.organization_id,promo])).rows;
 if(promo&&!grants.some(g=>g.promo_code?.toUpperCase()===promo))throw new HttpError(400,'促销码无效、未生效或不适用于当前账户');
 let exceedsLimit=false;
 for(const g of grants){
  const face=cashInput===null?faceFen:Math.floor(cashInput*100/g.customer_price_percent);
  if(face>5000000){exceedsLimit=true;continue;}
  const cash=cashInput??Math.ceil(face*g.customer_price_percent/100),saving=face-cash;
  if(cash<Number(g.min_cash_fen||0))throw new HttpError(400,`本优惠要求单笔实付至少 ¥${(Number(g.min_cash_fen)/100).toFixed(2)}`);
  const refundPolicy={version:1,non_refundable:g.non_refundable,minimum_cash_fen:String(g.min_cash_fen),reason:g.non_refundable?'本次特殊优惠充值不可自助退款；特殊情况请提交工单，由管理员处理。':''};
  const policyKey=createHash('sha256').update(JSON.stringify([g.id,refundPolicy])).digest('hex');
  // Pending orders reserve discount budget too. Expiry alone cannot release it: a delayed paid notification may still arrive.
  const used=(await db.query(`SELECT coalesce(sum(face_fen-amount_fen),0) AS n FROM payment_orders WHERE discount_snapshot->>'grant_id'=$1 AND status IN ('pending','paid')`,[g.id])).rows[0].n;
  if(g.cap_fen!==null&&BigInt(used)+BigInt(saving)>BigInt(g.cap_fen))continue;
  const gift=face>cash;
  return {face_fen:face,amount_fen:cash,discount_snapshot:{grant_id:g.id,name:g.name,percent:g.customer_price_percent,promo_code:g.promo_code||null,gift_code:gift,promo_kind:gift?'gift':undefined,refund_policy:refundPolicy,refund_policy_key:policyKey,...(g.business_line==='direct'?{business_line:'direct',owner_subject:g.created_by}:{}),...cashSnapshot}};
 }
 if(cashInput!==null&&promo)throw new HttpError(400,exceedsLimit?'到账额度超过 ¥50,000，请减少实付金额':'此促销码没有剩余优惠额度，请调整实付金额或移除促销码');
 const amount=cashInput??faceFen;
 return {face_fen:amount,amount_fen:amount,discount_snapshot:{percent:100,...cashSnapshot}};
}
export async function settlePaidCall(pool,callId,amount,usage,source,requestId,latency){
 return transaction(pool,async db=>{
  const ref=(await db.query('SELECT account_id FROM customer_calls WHERE id=$1',[callId])).rows[0];
  if(!ref)return;
  await db.query('SELECT id FROM billing_accounts WHERE id=$1 FOR UPDATE',[ref.account_id]);
  const state=await prepareCredit(db,ref.account_id);
  const call=state.calls.find(c=>c.id===callId);
  if(!call)return; // Terminal calls are immutable; retrying never books a second charge.
  const keyRemaining=(await db.query(`SELECT greatest(0,k.limit_yuan-coalesce((SELECT sum(coalesce(c.charged_yuan,CASE WHEN c.status IN ('pending','awaiting_bill') THEN c.hold_yuan END)) FROM customer_calls c WHERE c.key_id=k.id AND c.id<>$2),0))*100 AS n FROM customer_api_keys k WHERE k.id=$1`,[call.key_id,callId])).rows[0].n;
  const target=(await db.query('SELECT greatest(0,least($1::numeric*100,$2::numeric))::text AS n',[amount,keyRemaining])).rows[0].n;
  const plan=allocateCredit(state,call.model_id,fenUnits(target),call.price_snapshot?.shared_wallet_price_bps,{callId});
  const charge=fenText(plan.charge);
  let cash=0n;
  // One merged consumption per pack, whether it supplied held and/or free credit.
  for(const [packId,allocation] of plan.allocations){
   if(allocation.paid+allocation.gift===0n)continue;
   const pack=state.packs.find(p=>p.id===packId),debit=fenText(allocation.paid+allocation.gift);
   const part=(await db.query(`UPDATE credit_packs SET remaining_fen=remaining_fen-$2::numeric,
    consumed_paid_fen=consumed_paid_fen+$3::numeric,
    consumed_cash_fen=greatest(consumed_cash_fen,least(cash_fen-refunded_cash_fen,floor(consumed_paid_fen+$3::numeric)))::bigint
    WHERE id=$1 RETURNING consumed_cash_fen-$4::bigint AS cash,model_cost_bps`,[packId,debit,fenText(allocation.paid),pack.consumed_cash_fen])).rows[0];
   await db.query('INSERT INTO credit_consumptions(call_id,pack_id,face_fen,cash_fen,estimated_cost_fen) VALUES($1,$2,$3,$4,$3::numeric*$5::integer/10000)',[callId,packId,debit,part.cash,part.model_cost_bps]);
   await consumeCW(db,packId,callId);
   cash+=BigInt(part.cash);
  }
  const account=(await db.query(`UPDATE billing_accounts SET
   list_credit_fen=list_credit_fen-(SELECT coalesce(sum(face_fen),0) FROM credit_consumptions WHERE call_id=$3),
   cash_balance_fen=cash_balance_fen-$2,total_spent_fen=total_spent_fen+$2
   WHERE id=$1 RETURNING cash_balance_fen`,[call.account_id,cash.toString(),callId])).rows[0];
  if(cash>0n)await db.query("INSERT INTO billing_ledger(account_id,kind,amount_fen,balance_after_fen,reference_kind,reference_id) VALUES($1,'usage',$2,$3,'usage',$4)",[call.account_id,(-cash).toString(),account.cash_balance_fen,callId]);
  await db.query(`UPDATE customer_calls SET status='settled',actual_yuan=$2,charged_yuan=$3::numeric/100,settlement_source=$4,upstream_request_id=coalesce($5,upstream_request_id),input_tokens=$6,cached_input_tokens=$7,output_tokens=$8,latency_ms=coalesce($9,latency_ms),finished_at=coalesce(finished_at,now()),settled_at=now() WHERE id=$1`,[callId,amount,charge,source,requestId,usage?.input??null,usage?.cached??null,usage?.output??null,latency??null]);
 });
}
// Forfeit only free expired gift; durable per-pack reservations remain protected.
// Exact principal, not rounded booked cash, determines the paid/gift split.
export async function expirePackGifts(pool){
 const accounts=(await pool.query(`SELECT DISTINCT account_id FROM credit_packs WHERE gift_expires_at<now() AND remaining_fen>0 AND refund_id IS NULL`)).rows;
 for(const {account_id} of accounts)await transaction(pool,async db=>{
  // Same lock order as consumption and refunds; an overlapping cleanup is harmless.
  await db.query('SELECT id FROM billing_accounts WHERE id=$1 FOR UPDATE',[account_id]);
  await cleanExpiredCredit(db,await prepareCredit(db,account_id));
 });
}
// Red/green refund quote (owner decision 2026-11-21):
//   red left  = cash_fen - consumed_cash_fen  -> refunded in full, no fee
//   green     = remaining_fen - red left      -> forfeited in full when refunding
// The gift exists only because the customer paid; refund the cash and the gift goes with it.
export {readRefundQuote as refundQuote} from './refund-read.mjs';
