import {availableForModel} from './model-packs.mjs';
import {prepareCredit,allocateCredit,saveReservation,fenUnits,visibleCredit} from './credit-pack-balances.mjs';
import {performance} from 'node:perf_hooks';
import {HttpError,hash,id,text,token,transaction,audit} from './core.mjs';
import {employeeRoutes,holdYuan,officialFromLog,usageFrom} from './employee-credit.mjs';
import {accountFor,settlePaidCall,refundQuote} from './pack-ledger.mjs';
import {guardedModels} from './output-guard.mjs';
import {GATEWAY_INSTANCE} from './gateway-instance.mjs';
import {fenToYuan,yuanToFen} from './alipay.mjs';
import {filterModelsForPool,keyExpiresAt,resolveCustomerMintPool} from './sell-pools.mjs';
// Customer keys with sell_pool_id follow the pool live at /v1 (see effectiveModelIds in employee-credit).
const pattern=/^Bearer (sf_paid_[A-Za-z0-9_-]{43})$/;
export const paidEnabled=cfg=>Boolean(cfg.customerPaid?.enabled&&cfg.customerPaid?.models?.length&&process.env.SUPPLIER_LAB_SECRET);
export const paidRoutes=async(pool,cfg)=>{const [routes,blocked]=await Promise.all([employeeRoutes(pool,cfg),guardedModels(pool)]);return routes.filter(r=>cfg.customerPaid?.models?.includes(r.model.id)&&!blocked.has(r.model.id)&&!blocked.has(r.model.upstreamModel));};
function customerCatalogModelIds(cfg,personal){
 const models=cfg.customerPaid?.models||[];
 const catalog=cfg.customerPaid?.personalCatalogModels;
 return personal&&Array.isArray(catalog)&&catalog.length?models.filter(id=>catalog.includes(id)):models;
}
export function customerUsagePrices(routes,cfg,{personal=false}={}){
 const visible=customerCatalogModelIds(cfg,personal);
 return routes.filter(({model})=>visible.includes(model.id)).map(({model})=>{const credit=Number(model.creditMultiplier);return {id:model.id,name:model.name,price_bps:cfg.customerPaid.usagePrices?.[model.id]??10000,credit_multiplier:Number.isFinite(credit)&&credit>0?credit:1};}).sort((a,b)=>a.price_bps-b.price_bps);
}
export function paidBackend(pool,cfg){return {
 matches:req=>pattern.test(req.get('authorization')||''),table:'customer_calls',routes:()=>paidRoutes(pool,cfg),
 async authenticate(req){
  if(!paidEnabled(cfg))throw new HttpError(503,'客户付费调用尚未开放');
  const k=(await pool.query(`SELECT k.id AS key_id,k.*,a.organization_id,a.owner_id AS account_owner FROM customer_api_keys k JOIN billing_accounts a ON a.id=k.account_id JOIN "user" u ON u.id=k.owner_id
   WHERE k.secret_hash=$1 AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at>now()) AND (u."emailVerified" OR u."phoneOnly") AND NOT coalesce(u.disabled,false)`,[hash(pattern.exec(req.get('authorization'))[1])])).rows[0];
  if(!k)throw new HttpError(401,'平台 Key 无效或已停用');
  // Revalidate membership on every request; a key never carries permanent company authority.
  if(!(await accountFor(pool,k.owner_id,k.organization_id))?.id||(!k.organization_id&&k.account_owner!==k.owner_id))throw new HttpError(401,'账户权限已失效');
  return k;
 },
 async reserve({key,model,route,hold,origin}){
  const result=await transaction(pool,async db=>{
   const a=(await db.query('SELECT * FROM billing_accounts WHERE id=$1 FOR UPDATE',[key.account_id])).rows[0];
   const state=await prepareCredit(db,a.id);
   // Commit the one-time historical snapshot even when an old overbooking blocks admission.
   if(state.shortfalls.length)return {shortfalls:state.shortfalls};
   const n=(await db.query(`SELECT count(*) FILTER(WHERE status='pending')::int AS active FROM customer_calls WHERE account_id=$1 AND status IN ('pending','awaiting_bill')`,[a.id])).rows[0];
   if(n.active>=10)throw new HttpError(429,'当前付费账户同时最多 10 个请求','concurrency_limit_exceeded');
   const prices=cfg.customerPaid.usagePrices;
   const walletPrice=!key.organization_id&&Object.keys(prices||{}).length?(prices[model.id]??10000):null;
   const available=await availableForModel(db,a.id,model.id,null,walletPrice,state);
   const enough=(await db.query('SELECT $1::numeric >= $2::numeric*100 AS ok',[available,hold])).rows[0].ok;
   if(!enough)throw new HttpError(402,'该模型可用额度不足，请充值或调小 max_tokens');
   const spent=(await db.query("SELECT coalesce(sum(coalesce(charged_yuan,CASE WHEN status IN ('pending','awaiting_bill') THEN hold_yuan END)),0) AS n FROM customer_calls WHERE key_id=$1",[key.key_id])).rows[0].n;
   if(!(await db.query('SELECT $1::numeric+$2::numeric <= $3::numeric AS ok',[spent,hold,key.limit_yuan])).rows[0].ok)throw new HttpError(402,'这把 Key 的消费上限不足','key_limit_reached');
   const callId=(await db.query(`INSERT INTO customer_calls(account_id,key_id,owner_id,model_id,credential_id,price_snapshot,status,hold_yuan,client,gateway_instance) VALUES($1,$2,$3,$4,$5,$6,'pending',$7,$8,$9) RETURNING id`,[a.id,key.key_id,key.owner_id,model.id,route.credentialId,{...model.rates,multiplier:model.multiplier,credit_multiplier:model.creditMultiplier??1,shared_wallet_price_bps:walletPrice},hold,origin.client,GATEWAY_INSTANCE])).rows[0].id;
   const target=(await db.query('SELECT ($1::numeric*100)::text AS fen',[hold])).rows[0].fen;
   const plan=allocateCredit(state,model.id,fenUnits(target),walletPrice);
   if(plan.shortfall!==0n)throw Error('CREDIT_RESERVE_CONSERVATION');
   await saveReservation(db,state,callId,plan);
   return callId;
  });
  if(result?.shortfalls)throw new HttpError(409,'历史调用预占不足：'+JSON.stringify(result.shortfalls),'credit_reservation_shortfall');
  return result;
 },
 async answered(call,requestId,usage,started){
  const latency=Math.round(performance.now()-started);
  if(!usage){await pool.query("UPDATE customer_calls SET status='awaiting_bill',upstream_request_id=$2,latency_ms=$3,finished_at=now() WHERE id=$1 AND status='pending'",[call.id,requestId,latency]);return;}
  await settlePaidCall(pool,call.id,holdYuan(call.rates,usage,call.multiplier),usage,'official_price',requestId,latency);
 }
};}
export async function settleCustomerCalls(pool){
 await pool.query("UPDATE customer_api_keys SET revoked_at=now() WHERE purpose='compare' AND revoked_at IS NULL AND expires_at<=now()");
 // No estimated charges for customer calls without usable usage evidence. Release after 24h.
 await pool.query(`UPDATE customer_calls c SET status=CASE WHEN upstream_request_id IS NULL THEN 'failed' ELSE 'awaiting_bill' END,error_code='GATEWAY_INTERRUPTED',finished_at=now() WHERE status='pending' AND
 (created_at<now()-interval '20 minutes' OR gateway_instance<>$1 AND NOT EXISTS(SELECT 1 FROM gateway_instances g WHERE g.id=c.gateway_instance AND stopped_at IS NULL AND seen_at>now()-interval '30 seconds'))`,[GATEWAY_INSTANCE]);
 const rows=(await pool.query(`SELECT c.id,c.price_snapshot,r.evidence FROM customer_calls c JOIN supplier_usage_records r ON r.credential_id=c.credential_id AND r.request_id=c.upstream_request_id WHERE c.status='awaiting_bill' ORDER BY c.created_at LIMIT 500`)).rows;
 for(const r of rows){const amount=officialFromLog(r.price_snapshot,r.evidence);if(amount!==null)await settlePaidCall(pool,r.id,amount,{input:r.evidence.input_tokens,cached:r.evidence.cached_input_tokens||0,output:r.evidence.output_tokens},'supplier_tokens',null,null);}
 await pool.query("UPDATE customer_calls SET status='failed',error_code='USAGE_UNVERIFIED',finished_at=coalesce(finished_at,now()) WHERE status='awaiting_bill' AND created_at<now()-interval '24 hours'");
}
async function paidKeyAllocation(db,accountId){
 // Each key's limit is its own spending ceiling, not a slice of the account wallet. Every key may be
 // set to the full remaining account balance; the sums may exceed it because all keys share one pool
 // (the pool is consumed on call and stops everyone once exhausted).
 await db.query('SELECT id FROM billing_accounts WHERE id=$1 FOR UPDATE',[accountId]);
 return visibleCredit(await prepareCredit(db,accountId));
}
export const MAX_PAID_KEYS=10;

export function customerCreditRoutes(app,pool,cfg,requireCustomer){
 const account=async req=>accountFor(pool,req.customer.id,req.query.org? id(req.query.org):null,{create:true});
 app.get('/api/customer-credit/status',requireCustomer,async(req,res)=>{
  const a=await account(req),routes=paidEnabled(cfg)?await paidRoutes(pool,cfg):[];
  const keys=(await pool.query(`SELECT k.id,k.label,k.key_hint,k.model_ids,trim(to_char(k.limit_yuan,'FM9999999990.00')) AS limit_yuan,k.created_at,k.revoked_at,k.expires_at,k.sell_pool_id,
    coalesce((SELECT sum(coalesce(c.charged_yuan,CASE WHEN c.status IN ('pending','awaiting_bill') THEN c.hold_yuan END)) FROM customer_calls c WHERE c.key_id=k.id),0)::numeric AS used_yuan,
    (SELECT count(*)::int FROM customer_calls c WHERE c.key_id=k.id) AS calls
    FROM customer_api_keys k WHERE k.account_id=$1 AND k.purpose='api' ORDER BY k.created_at DESC`,[a.id])).rows;
  const calls=(await pool.query('SELECT id,model_id,status,charged_yuan,input_tokens,cached_input_tokens,output_tokens,latency_ms,error_code,created_at FROM customer_calls WHERE account_id=$1 ORDER BY created_at DESC LIMIT 100',[a.id])).rows;
  const allocation=await transaction(pool,db=>paidKeyAllocation(db,a.id));
  const held=allocation.held_fen;
  const personal=!a.organization_id;
  const configured=cfg.customerPaid?.models?.length?customerCatalogModelIds(cfg,personal):undefined;
  const mint=await transaction(pool,db=>resolveCustomerMintPool(db,a.id));
  const routeIds=new Set(routes.map(r=>r.model.id));
  // Majority path: website users see the curated default (or promo) pool, live — not a frozen env list alone.
  const poolModels=mint.pool?.model_ids?.length?mint.pool.model_ids.filter(m=>routeIds.has(m)):null;
  const priced=customerUsagePrices(routes,cfg,{personal});
  const models=poolModels?priced.filter(m=>poolModels.includes(m.id)):priced;
  res.json({
   enabled:paidEnabled(cfg),account_id:a.id,base_url:cfg.origin+'/v1',models,configured_model_ids:configured,
   key_limit:MAX_PAID_KEYS,keys,calls,list_credit_fen:allocation.list_credit_fen,held_fen:held,
   unallocated_fen:allocation.unallocated_fen,reservation_shortfalls:allocation.reservation_shortfalls,
   sell_pool:mint.pool?{id:mint.pool.id,name:mint.pool.name,kind:mint.pool.kind,model_ids:mint.pool.model_ids||[],follows_pool:true}:null,
   sell_pool_entitlement:mint.entitlement?{pool_id:mint.entitlement.pool_id,expires_at:mint.entitlement.expires_at,pool_name:mint.entitlement.pool_name}:null
  });
 });
 app.post('/api/customer-credit/keys',requireCustomer,async(req,res)=>{
  if(!paidEnabled(cfg))throw new HttpError(503,'客户付费调用尚未开放');
  const a=await account(req),b=req.body||{},routes=await paidRoutes(pool,cfg),requested=[...new Set(Array.isArray(b.models)?b.models:[])];
  if(!requested.length||requested.some(m=>!routes.some(r=>r.model.id===m)))throw new HttpError(400,'请选择已开放模型');
  const automatic=b.limit_yuan===undefined||b.limit_yuan==='';
  if(!automatic&&(typeof b.limit_yuan!=='string'||!/^\d{1,6}(\.\d{1,2})?$/.test(b.limit_yuan)||Number(b.limit_yuan)<=0))
   throw new HttpError(400,'请输入大于零且最多两位小数的消费上限');
  const expected=b.expected_unallocated_fen;
  if(automatic&&expected!==undefined&&(typeof expected!=='string'||!/^\d{1,24}$/.test(expected)))
   throw new HttpError(400,'请刷新后重新确认可分配额度');
  const secret='sf_paid_'+token();
  const key=await transaction(pool,async db=>{
   await db.query('SELECT id FROM billing_accounts WHERE id=$1 FOR UPDATE',[a.id]);
   const {pool:sellPool,entitlement}=await resolveCustomerMintPool(db,a.id);
   const legacy=routes.map(r=>r.model.id);
   const models=filterModelsForPool(requested,sellPool,legacy);
   const allocation=await paidKeyAllocation(db,a.id);
   if(Number(allocation.list_credit_fen)<=0)throw new HttpError(402,'请先购买额度包');
   if((await db.query("SELECT 1 FROM customer_api_keys WHERE account_id=$1 AND purpose='api' AND revoked_at IS NULL",[a.id])).rowCount>=MAX_PAID_KEYS)throw new HttpError(409,`每个付费账户最多保留 ${MAX_PAID_KEYS} 把有效 Key，请先停用一把再创建`);
   const available=BigInt(allocation.unallocated_fen);
   if(automatic&&expected!==undefined&&BigInt(expected)!==available)
    throw new HttpError(409,'账户剩余额度已变化，请查看更新后的金额，再生成 Key');
   const limit=automatic?available:yuanToFen(b.limit_yuan);
   if(limit<=0n||limit>available)
    throw new HttpError(409,`单把 Key 的消费上限不能超过账户剩余额度 ¥${fenToYuan(available)}，请调小或充值`);
   const expires=keyExpiresAt(sellPool,entitlement);
   const k=(await db.query('INSERT INTO customer_api_keys(account_id,owner_id,label,secret_hash,key_hint,model_ids,limit_yuan,sell_pool_id,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,label,key_hint,model_ids,limit_yuan,sell_pool_id,expires_at',[a.id,req.customer.id,text(b.label,'名称',50),hash(secret),secret.slice(-6),models,fenToYuan(limit),sellPool?.id||null,expires])).rows[0];
   await audit(db,req.actor,'customer.key_created',a.organization_id,k.id,{models,sell_pool_id:sellPool?.id||null});return k;
  });res.status(201).json({key,secret,base_url:cfg.origin+'/v1'});
 });
 app.post('/api/customer-credit/keys/:key/revoke',requireCustomer,async(req,res)=>{const a=await account(req);const r=await pool.query('UPDATE customer_api_keys SET revoked_at=coalesce(revoked_at,now()) WHERE id=$1 AND account_id=$2 RETURNING id',[id(req.params.key),a.id]);if(!r.rowCount)throw new HttpError(404,'Key 不存在');await audit(pool,req.actor,'customer.key_revoked',a.organization_id,req.params.key);res.json({ok:true});});
 app.post('/api/customer-credit/keys/:key/label',requireCustomer,async(req,res)=>{const a=await account(req),label=text(req.body?.label,'名称',50);const r=await pool.query('UPDATE customer_api_keys SET label=$2 WHERE id=$1 AND account_id=$3 RETURNING id,label',[id(req.params.key),label,a.id]);if(!r.rowCount)throw new HttpError(404,'Key 不存在');await audit(pool,req.actor,'customer.key_label_updated',a.organization_id,req.params.key,{label});res.json({ok:true,label});});
 app.post('/api/customer-credit/keys/:key/limit',requireCustomer,async(req,res)=>{
  const a=await account(req),b=req.body||{};
  const delta=typeof b.delta_yuan==='string'&&/^-?\d{1,6}(\.\d{1,2})?$/.test(b.delta_yuan)?b.delta_yuan:null;
  if(delta===null&&(typeof b.limit_yuan!=='string'||!/^\d{1,6}(\.\d{1,2})?$/.test(b.limit_yuan)||Number(b.limit_yuan)<=0))throw new HttpError(400,'请输入新的额度消费上限');
  const kid=id(req.params.key);let nextLimit;
  const r=await transaction(pool,async db=>{
   const allocation=await paidKeyAllocation(db,a.id);
   const k=(await db.query('SELECT id,limit_yuan FROM customer_api_keys WHERE id=$1 AND account_id=$2 FOR UPDATE',[kid,a.id])).rows[0];if(!k)throw new HttpError(404,'Key 不存在');
   const used=Number((await db.query("SELECT coalesce(sum(coalesce(charged_yuan,CASE WHEN status IN ('pending','awaiting_bill') THEN hold_yuan END)),0) AS n FROM customer_calls WHERE key_id=$1",[kid])).rows[0].n);
   const current=Number(k.limit_yuan),remaining=Number(allocation.available_fen)/100;
   if(delta!==null){
    const change=Number(delta);
    if(change>remaining+0.0001)throw new HttpError(409,`最多可增加 ¥${remaining.toFixed(2)}（当前个人可用额度）`);
    if(current+change<used-0.0001)throw new HttpError(409,`最多可减少 ¥${Math.max(0,current-used).toFixed(2)}（不能低于已用额度）`);
    nextLimit=Number((current+change).toFixed(2));
   }else{
    nextLimit=Number(b.limit_yuan);
    if(nextLimit<used-0.0001)throw new HttpError(409,'上限不能低于已用额度');
    if(nextLimit>remaining+0.0001)throw new HttpError(409,`单把 Key 的消费上限不能超过账户剩余额度 ¥${remaining.toFixed(2)}；各 Key 上限共享同一额度池`);
   }
   return await db.query('UPDATE customer_api_keys SET limit_yuan=$2 WHERE id=$1 RETURNING id',[kid,String(nextLimit)]);
  });
  if(!r.rowCount)throw new HttpError(404,'Key 不存在');
  await audit(pool,req.actor,'customer.key_limit_updated',a.organization_id,req.params.key,delta!==null?{delta_yuan:delta,limit_yuan:String(nextLimit)}:{limit_yuan:b.limit_yuan});
  res.json({ok:true});
 });
 app.post('/api/customer-credit/packs/:pack/refund-request',requireCustomer,async(req,res)=>{
  const a=await account(req),q=await refundQuote(pool,id(req.params.pack));if(q.account_id!==a.id)throw new HttpError(404,'额度包不存在');if(q.blocked)throw new HttpError(409,q.blocked);
  await pool.query(`INSERT INTO credit_refund_requests(pack_id,requested_by,reason) VALUES($1,$2,$3) ON CONFLICT(pack_id) WHERE status IN ('requested','processing') DO NOTHING`,[q.id,req.customer.id,text(req.body?.reason,'退款原因',200)]);
  res.json({status:'requested',net_fen:q.net_fen,fee_fen:q.fee_fen});
 });
}
