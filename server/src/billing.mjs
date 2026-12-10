import {modelPackName} from './model-packs.mjs';
import {transferNotices} from './bank-transfers.mjs';
import {personalBillingRecordRoutes} from './personal-billing-records.mjs';
import {readRefundQuotes,refundQuoteCTEs,creditBalanceSQL} from './refund-read.mjs';
import { HttpError,id } from './core.mjs';
import { assertNoCompanyWallet } from './company-identity.mjs';
import { isManager } from './organizations.mjs';
import { REFUND_POLICY_ZH, INVOICE_POLICY_ZH } from './list-credit.mjs';

function disabled(account,entries,scope,totalRecharged,channels=[]){
 return {
  scope,currency:'CNY',
  // Panel default: list-price credit. Cash paid is for bills/invoices only.
  list_credit_fen:String(Math.round(Number(account?.list_credit_fen||0))),
  cash_balance_fen:String(account?.cash_balance_fen||0),
  total_spent_fen:String(account?.total_spent_fen||0),
  total_recharged_fen:String(totalRecharged||0),
  list_credit_exact_fen:String(account?.list_credit_fen||0),
  entries,usage_by_model:[],
  recharge:{enabled:channels.length>0,minimum_fen:500,maximum_fen:5000000,channels},
  refund:{enabled:true,fee_percent:0,policy:REFUND_POLICY_ZH},
  invoice:{policy:INVOICE_POLICY_ZH},
  payments_enabled:channels.length>0
 };
}

// Aggregate all batches with decimal precision, excluding frozen refunds and expired gifts.
export async function readCreditScopes(pool,accountId){
 const credit=creditBalanceSQL();
 return (await pool.query(`SELECT model_id,
   sum(${credit.paid})::text paid_fen,
   sum(${credit.paid})::text paid_credit_fen,
   sum(${credit.gift})::text gift_fen,
   sum(${credit.remaining})::text list_credit_exact_fen,
   sum(CASE WHEN o.discount_snapshot->>'gift_code'='true' THEN ${credit.gift} ELSE 0 END)::text gift_code_fen,
   min(gift_expires_at) FILTER (WHERE ${credit.eligible} AND ${credit.rawGift}>0) AS next_gift_expires_at
   FROM credit_packs p LEFT JOIN payment_orders o ON p.source_kind='payment' AND o.id=p.source_id
   WHERE p.account_id=$1 AND p.refund_id IS NULL
   GROUP BY model_id ORDER BY model_id NULLS FIRST`,[accountId])).rows.map(row=>({...row,name:row.model_id?modelPackName(row.model_id):'通用额度'}));
}

// Sum all packs before rounding; legacy *_fen stays integral, *_exact_fen preserves credit precision.
export async function readCreditSplit(pool,accountId){
 if(!accountId)return Object.fromEntries(['face_fen','paid_fen','red_fen','green_fen','spent_red_fen','remaining_fen','refundable_fen','non_refundable_fen','gift_fen','gift_code_fen','expired_gift_fen','max_face_fen','red_exact_fen','green_exact_fen','remaining_exact_fen','gift_code_exact_fen','expired_gift_exact_fen'].map(key=>[key,'0']));
 const credit=creditBalanceSQL('q');
 return (await pool.query(`WITH ${refundQuoteCTEs('p.account_id=$1')}, active AS (
  SELECT q.*,${credit.rawGift} AS gift,
   ${credit.expired} AS expired,
   EXISTS(SELECT 1 FROM credit_refund_requests r WHERE r.pack_id=q.id AND r.status IN ('requested','processing')) AS requested
  FROM refund_quotes q WHERE refund_id IS NULL
 ), totals AS (
  SELECT coalesce(sum(face_fen),0) AS face,coalesce(sum(cash_fen),0) AS paid,
   coalesce(sum(red_exact_fen::numeric),0) AS red,coalesce(sum(consumed_cash_fen),0) AS spent,
   coalesce(sum(gift) FILTER (WHERE NOT expired),0) AS green,
   coalesce(sum(gift) FILTER (WHERE NOT expired AND discount_snapshot->>'gift_code'='true'),0) AS gift_code,
   coalesce(sum(gift) FILTER (WHERE expired),0) AS expired_gift,
   coalesce(sum(non_refundable_fen),0) AS restricted,
   coalesce(sum(refundable_fen) FILTER (WHERE blocked IS NULL AND NOT requested),0) AS refundable
  FROM active
 ) SELECT face::text AS face_fen,paid::text AS paid_fen,round(red)::text AS red_fen,
  round(green)::text AS green_fen,spent::text AS spent_red_fen,
  round(red+green)::text AS remaining_fen,refundable::text AS refundable_fen,
  restricted::text AS non_refundable_fen,(face-paid)::text AS gift_fen,
  round(gift_code)::text AS gift_code_fen,round(expired_gift)::text AS expired_gift_fen,face::text AS max_face_fen,
  red::text AS red_exact_fen,green::text AS green_exact_fen,(red+green)::text AS remaining_exact_fen,
  gift_code::text AS gift_code_exact_fen,expired_gift::text AS expired_gift_exact_fen
 FROM totals`,[accountId])).rows[0];
}

function packPagination(query={}){
 const page=query.page??'0',size=query.page_size??'100';
 if(!/^\d{1,6}$/.test(String(page))||!/^\d{1,3}$/.test(String(size))||Array.isArray(page)||Array.isArray(size)||Number(size)<1||Number(size)>100)throw new HttpError(400,'请选择有效的额度包分页');
 return {page:Number(page),page_size:Number(size)};
}

export function billingRoutes(app,pool,requireCustomer,cfg,payments){
 personalBillingRecordRoutes(app,pool,requireCustomer);
 app.get('/api/billing/personal/model-packs',requireCustomer,async(req,res)=>{
  const offset=Number(req.query.page??0);
  const model=typeof req.query.model==='string'?req.query.model:null;
  if(!Number.isSafeInteger(offset)||offset<0||offset>100000)throw new HttpError(400,'分页格式不正确');
  const selectBatches=`FROM credit_packs p JOIN billing_accounts a ON a.id=p.account_id
   WHERE a.owner_id=$1 AND a.organization_id IS NULL AND p.model_id=$2`;
  const credit=creditBalanceSQL(),paidLeft=credit.paid,remaining=credit.remaining;
  const [batches,totals]=await Promise.all([
   pool.query(`SELECT p.id,p.model_id,p.created_at,p.face_fen,p.cash_fen,p.consumed_cash_fen,p.consumed_paid_fen,p.refunded_cash_fen,
    (${remaining})::text remaining_fen,(${remaining})::text list_credit_exact_fen,(${paidLeft})::text paid_left_fen,
    (${credit.gift})::text gift_left_fen,
    round(p.face_fen-p.removed_face_fen-p.remaining_fen)::text used_face_fen
    ${selectBatches} ORDER BY p.created_at DESC,p.id DESC LIMIT 4 OFFSET $3`,[req.customer.id,model,offset*3]),
   pool.query(`SELECT count(*)::int AS purchases,coalesce(sum(p.cash_fen),0)::text cash_fen,
    coalesce(sum(p.face_fen),0)::text face_fen,coalesce(sum(round(p.face_fen-p.removed_face_fen-p.remaining_fen)),0)::text used_face_fen,
    coalesce(sum(${remaining}),0)::text remaining_fen,coalesce(sum(${remaining}),0)::text list_credit_exact_fen,
    coalesce(sum(${paidLeft}),0)::text paid_left_fen,coalesce(sum(${credit.gift}),0)::text gift_left_fen ${selectBatches}`,[req.customer.id,model]),
  ]);
  res.json({items:batches.rows.slice(0,3),has_more:batches.rows.length>3,subtotal:totals.rows[0]});
 });
 async function view(account,scope,res,bankTransfer,channels=[],pagination=packPagination()){
  const [entries,totalRecharged]=account?await Promise.all([
   pool.query('SELECT id,kind,amount_fen,balance_after_fen,reference_id,created_at FROM billing_ledger WHERE account_id=$1 ORDER BY id DESC LIMIT 50',[account.id]),
   pool.query("SELECT COALESCE(SUM(amount_fen),0) AS total_recharged_fen FROM billing_ledger WHERE account_id=$1 AND kind='recharge'",[account.id])
  ]):[{rows:[]},{rows:[{total_recharged_fen:0}]}];
  const packs=account?(await pool.query(`SELECT p.*,o.provider AS payment_provider,o.paid_at,o.discount_snapshot->>'gift_code' AS gift_code,
   r.status AS refund_request_status,r.created_at AS refund_request_at,
   coalesce(f.status,failed.status) AS refund_status,
   coalesce(f.amount_fen,failed.amount_fen)::text AS refund_amount_fen,
   coalesce(f.created_at,failed.created_at) AS refund_submitted_at,
   coalesce(f.processing_at,failed.processing_at) AS refund_processing_at,
   coalesce(f.completed_at,failed.completed_at) AS refund_completed_at
   FROM credit_packs p
   LEFT JOIN payment_orders o ON p.source_kind='payment' AND o.id=p.source_id
   LEFT JOIN credit_refund_requests r ON r.pack_id=p.id AND r.status IN ('requested','processing')
   LEFT JOIN payment_refunds f ON f.id=p.refund_id
   LEFT JOIN LATERAL (
    SELECT status,amount_fen,created_at,processing_at,completed_at FROM payment_refunds
    WHERE p.refund_id IS NULL AND order_id=o.id AND pack_id=p.id AND status IN ('failed','succeeded')
    ORDER BY created_at DESC,id DESC LIMIT 1
   ) failed ON true
   WHERE p.account_id=$1 ORDER BY p.created_at DESC,p.id DESC LIMIT $2 OFFSET $3`,[account.id,pagination.page_size+1,pagination.page*pagination.page_size])).rows:[];
  const pagePacks=packs.slice(0,pagination.page_size);
  const [quotes,creditSplit]=await Promise.all([
   readRefundQuotes(pool,pagePacks.map(p=>p.id),{accountId:account?.id}),
   readCreditSplit(pool,account?.id)
  ]);
  const packViews=[];
  for(const p of pagePacks){
   const q=quotes.get(p.id);
   const {model_cost_bps,model_settlement_bps,...publicPack}=p;
   packViews.push({...publicPack,model_name:p.model_id?modelPackName(p.model_id):null,
    remaining_fen:q.remaining_exact_fen,list_credit_exact_fen:q.remaining_exact_fen,list_credit_fen:q.list_credit_fen,
    red_fen:q.credit_red_fen,red_exact_fen:q.red_exact_fen,green_exact_fen:q.green_exact_fen,bonus_fen:q.credit_green_fen,
    net_fen:q.refundable_fen,refundable_fen:q.refundable_fen,non_refundable_fen:q.non_refundable_fen,retained_fen:q.retained_fen,
    refund_restrictions:q.restrictions,manual_only:q.manual_only,fee_fen:'0',refund_blocked:q.blocked,
    gift_expires_at:p.gift_expires_at,gift_expired:q.gift_expired});
  }
  const usage=account?(await pool.query(`SELECT model_id,count(*)::int AS calls,coalesce(sum(input_tokens),0) AS input_tokens,coalesce(sum(output_tokens),0) AS output_tokens,coalesce(sum(charged_yuan),0) AS charged_yuan FROM customer_calls WHERE account_id=$1 GROUP BY model_id`,[account.id])).rows:[];
  const credit=creditBalanceSQL();
  const modelBalances=scope==='personal'&&account?(await pool.query(`SELECT model_id,
   sum(${credit.paid})::text paid_fen,sum(${credit.gift})::text gift_fen,
   sum(${credit.remaining})::text list_credit_exact_fen
   FROM credit_packs p WHERE account_id=$1 AND model_id IS NOT NULL GROUP BY model_id ORDER BY model_id`,[account.id])).rows.map(row=>({...row,name:modelPackName(row.model_id)})):[];
  const creditScopes=scope==='personal'&&account?await readCreditScopes(pool,account.id):[];
  const summary=disabled(account,entries.rows,scope,totalRecharged.rows[0].total_recharged_fen,channels);
  summary.list_credit_fen=creditSplit.remaining_fen;
  summary.list_credit_exact_fen=creditSplit.remaining_exact_fen;
  summary.recharge.channel_status=Object.fromEntries([['alipay_f2f',cfg.alipay],['wechat_native',cfg.wechat]].map(([key,config])=>[key,channels.includes(key)?'available':config?.enabled?'restricted':'unavailable']));
  res.json({...summary,packs:packViews,...pagination,has_more:packs.length>pagination.page_size,model_balances:modelBalances,credit_scopes:creditScopes,credit_split:creditSplit,usage_by_model:usage,...(bankTransfer?{bank_transfer:bankTransfer}:{})});
 }
 app.get('/api/billing/personal',requireCustomer,async(req,res)=>{
  await assertNoCompanyWallet(pool,req.customer.id);
  const account=(await pool.query('SELECT id,cash_balance_fen,list_credit_fen,total_spent_fen FROM billing_accounts WHERE owner_id=$1',[req.customer.id])).rows[0];
  await view(account,'personal',res,undefined,payments?.channelsFor(req.customer)||[],packPagination(req.query));
 });
 app.get('/api/billing/organizations/:org',requireCustomer,async(req,res)=>{
  const org=id(req.params.org),membership=(await pool.query("SELECT role FROM memberships WHERE organization_id=$1 AND user_id=$2 AND status='active'",[org,req.customer.id])).rows[0];
  if(!membership||!isManager(membership.role))throw new HttpError(403,'仅企业管理者可以查看企业资金');
  const account=(await pool.query('SELECT id,cash_balance_fen,list_credit_fen,total_spent_fen FROM billing_accounts WHERE organization_id=$1',[org])).rows[0];
  const bank=cfg.bankTransfer||{enabled:false};
  const bankTransfer=bank.enabled?{enabled:true,account_name:bank.accountName,bank_name:bank.bankName,account_number:bank.accountNumber}:{enabled:false};
  bankTransfer.notices=await transferNotices(pool,org);
  await view(account,'organization',res,bankTransfer,payments?.channelsFor(req.customer)||[],packPagination(req.query));
 });
}
