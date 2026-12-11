import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import express from 'express';
import {createApp} from '../src/app.mjs';
import {paidBackend} from '../src/customer-credit.mjs';
import {generateNextVipStatement} from '../src/vip-statements.mjs';
import {config,HttpError} from '../src/core.mjs';
import {migrate} from '../src/migrate.mjs';
import {businessConsoleRoutes,customerBusinessRoutes,requireFinance} from '../src/business-console.mjs';
import {cwRoutes} from '../src/cw-partners.mjs';
import {billingRoutes} from '../src/billing.mjs';
import {paymentRoutes,staffPaymentRoutes,creditPaidOrder,finishRefund,refundRecovery} from '../src/payments.mjs';
import {refundQuote,settlePaidCall,expirePackGifts} from '../src/pack-ledger.mjs';
import {vipActivationProgress} from '../src/vip-recharges.mjs';
const url=process.env.TEST_REFUND_POLICY_DATABASE_URL,skip=!url;
let pool,server,origin,cfg,auth;let refundMode='SUCCESS',refundCalls=0;
before(async()=>{
 if(skip)return;assert.match(new URL(url).pathname,/_test$/);
 pool=new pg.Pool({connectionString:url});cfg=config({DATABASE_URL:url,APP_ORIGIN:'http://127.0.0.1:4180',BETTER_AUTH_SECRET:'policy-fixture-secret-12345678901234567890',CW_ENABLED:'true',CUSTOMER_PAID_ENABLED:'true',CUSTOMER_PAID_MODELS:'deepseek-flash,glm-5.3,glm-5.3-flash'});
 auth=createApp(pool,cfg,{sendMail:async()=>({}),verify:async()=>true}).auth;await migrate(pool,auth);await pool.query('TRUNCATE "user",staff_members,model_pack_offers CASCADE');
 for(const [subject,role]of [['admin','platform_admin'],['sales','operations'],['finance','finance']])await pool.query('INSERT INTO staff_members(subject,email,name,role,status) VALUES($1,$2,$1,$3,\'active\')',[subject,subject+'@test.invalid',role]);
 const app=express();app.use(express.json());
 const customer=(req,res,next)=>{if(!req.headers['x-user'])throw new HttpError(401,'login');req.customer={id:req.headers['x-user'],email:req.headers['x-user']+'@test.invalid'};req.actor={kind:'customer',id:req.customer.id};next();};
 const staff=(req,res,next)=>{const subject=req.headers['x-staff'];if(!['admin','sales','finance'].includes(subject))throw new HttpError(401,'staff');req.staff={subject,role:{admin:'platform_admin',sales:'operations',finance:'finance'}[subject],status:'active',finance_access:subject!=='sales'};req.actor={kind:'staff',id:subject};next();};
 const clients={wechat:{mchId:'test',appId:'test',native:async()=>({status:200,data:{code_url:'weixin://test-only'}}),refund:async r=>{refundCalls++;return refundMode==='REJECTED'?{status:400,data:{code:'PARAM_ERROR'}}:{status:200,data:{status:refundMode,out_refund_no:r.outRefundNo,out_trade_no:r.outTradeNo,amount:{refund:Number(r.amountFen),total:Number(r.totalFen)}}};}}};
 paymentRoutes(app,pool,customer,cfg,clients);staffPaymentRoutes(app,pool,staff,requireFinance,cfg,clients);businessConsoleRoutes(app,pool,staff,cfg);customerBusinessRoutes(app,pool,customer);cwRoutes(app,pool,customer,staff,cfg);billingRoutes(app,pool,customer,cfg,{channelsFor:()=>['wechat_native']});
 app.use((e,req,res,next)=>res.status(e.status||500).json({error:e.message}));server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));origin='http://127.0.0.1:'+server.address().port;
});
after(async()=>{server?.closeAllConnections();server?.close();await pool?.end();});
async function api(path,body,{user,staff}={}){const r=await fetch(origin+path,{headers:{'Content-Type':'application/json',...(user?{'x-user':user}:{}),...(staff?{'x-staff':staff}:{})},...(body?{method:'POST',body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};}
async function person({vip=false,state='confirmed'}={}){
 const user=randomUUID();await pool.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt",disabled,"phoneOnly") VALUES($1,$1,$2,true,now(),now(),false,false)',[user,user+'@test.invalid']);
 const account=(await pool.query('INSERT INTO billing_accounts(owner_id) VALUES($1) RETURNING *',[user])).rows[0];let partner;
 if(vip)partner=(await pool.query("INSERT INTO cw_partners(user_id,public_code,legal_name,contact_cipher,consent_version,owner_subject,status) VALUES($1,$2,'test','encrypted','v1','sales',$3) RETURNING id",[user,Array.from({length:8},()=> 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random()*24)]).join(''),state])).rows[0].id;
 return {user,account,partner};
}
async function paid(who,cash=10000,face=cash,snapshot={}){
 const order=(await pool.query("INSERT INTO payment_orders(out_trade_no,account_id,created_by,provider,amount_fen,face_fen,discount_snapshot,idempotency_key,expires_at) VALUES($1,$2,$3,'wechat_native',$4,$5,$6,$7,now()+interval '15 minutes') RETURNING *",['T'+randomUUID(),who.account.id,who.user,cash,face,snapshot,randomUUID()])).rows[0];
 await creditPaidOrder(pool,order.out_trade_no,{provider:'wechat_native',tradeNo:randomUUID(),totalFen:cash},'test-only');
 const pack=(await pool.query("SELECT * FROM credit_packs WHERE source_kind='payment' AND source_id=$1",[order.id])).rows[0];return {order,pack};
}
async function activate(who){return api('/api/staff/cw/'+who.partner+'/activate',{}, {staff:'sales'});}
async function ticket(who){return (await pool.query("INSERT INTO support_tickets(user_id,subject,body,category) VALUES($1,'退款诉求','请按原单核对','billing') RETURNING id",[who.user])).rows[0].id;}
async function consume(who,amount,walletPrice=null){
 const key=(await pool.query("INSERT INTO customer_api_keys(account_id,owner_id,label,secret_hash,key_hint,model_ids,limit_yuan) VALUES($1,$2,'test',$3,'test',ARRAY['deepseek-flash'],100000) RETURNING id",[who.account.id,who.user,randomUUID()])).rows[0].id;
 const call=(await pool.query("INSERT INTO customer_calls(account_id,key_id,owner_id,model_id,price_snapshot,status,hold_yuan) VALUES($1,$2,$3,'deepseek-flash',$5,'pending',$4) RETURNING id",[who.account.id,key,who.user,amount,{shared_wallet_price_bps:walletPrice}])).rows[0].id;
 await settlePaidCall(pool,call,String(amount),{},'fixture',null,1);
}
async function invoice(who,amount){const v=await api('/api/billing/personal/invoices',{invoice_type:'general',title:'Test',amount_yuan:String(amount),email:'invoice@test.invalid'},{user:who.user});assert.equal(v.status,201,JSON.stringify(v.data));return v.data.id;}
async function selfRefund(who,pack,amount,key=randomUUID()){return api('/api/customer-credit/packs/'+pack.id+'/refund',{reason:'test refund',expected_amount_fen:amount,idempotency_key:key},{user:who.user});}

test('multiple ordinary recharges reach exactly 100; credit/failed/pending payments are not money',{skip},async()=>{
 const w=await person({vip:true});await paid(w,5000,10000);let progress=await vipActivationProgress(pool,w.partner);assert.equal(progress.total_fen,'5000');assert.equal(progress.eligible,false);assert.equal((await activate(w)).status,409);
 await paid(w,5000,10000);progress=await vipActivationProgress(pool,w.partner);assert.equal(progress.total_fen,'10000');assert.equal(progress.eligible,true);
 const a=await activate(w);assert.equal(a.status,200,JSON.stringify(a));assert.equal(a.data.payment.orders.length,2);
 const rs=(await pool.query('SELECT amount_fen FROM vip_activation_payments WHERE partner_id=$1',[w.partner])).rows;assert.deepEqual(rs.map(x=>x.amount_fen),['5000','5000']);
 assert.equal((await pool.query('SELECT list_credit_fen::text FROM billing_accounts WHERE id=$1',[w.account.id])).rows[0].list_credit_fen,'20000.0000000000');
 assert.equal((await activate(w)).status,409);
});

test('partial refund preserves activation money; metering consumes it without freezing later topups',{skip},async()=>{
 const w=await person({vip:true}),p=await paid(w,30000,60000);assert.equal((await activate(w)).status,200);
 let q=await refundQuote(pool,p.pack.id);assert.equal(q.red_fen,'30000');assert.equal(q.refundable_fen,'20000');assert.equal(q.retained_fen,'10000');
 const key=randomUUID(),r=await selfRefund(w,p.pack,20000,key);assert.equal(r.status,201,JSON.stringify(r));assert.equal(r.data.status,'succeeded');assert.equal(r.data.amount_fen,'20000');
 const replay=await selfRefund(w,p.pack,20000,key);assert.equal(replay.status,200);assert.equal(replay.data.amount_fen,'20000');
 q=await refundQuote(pool,p.pack.id);assert.equal(q.red_fen,'10000');assert.equal(q.refundable_fen,'0');assert.equal(Number(q.remaining_fen),10000);assert.equal(q.bonus_fen,'0');
 await consume(w,30);q=await refundQuote(pool,p.pack.id);assert.equal(q.red_fen,'7000');assert.equal(q.non_refundable_fen,'7000');
 const next=await paid(w,5000);assert.equal((await refundQuote(pool,next.pack.id)).refundable_fen,'5000');
 const view=await api('/api/billing/personal',undefined,{user:w.user});assert.equal(view.status,200);assert.equal(view.data.credit_split.red_fen,'12000');assert.equal(view.data.credit_split.refundable_fen,'5000');
});

test('restricted refund requires administrator and same-account open billing ticket; customer cannot opt in',{skip},async()=>{
 const w=await person({vip:true}),p=await paid(w,10000,20000);await activate(w);const t=await ticket(w),other=await person(),foreign=await ticket(other);
 const spoof=await api('/api/customer-credit/packs/'+p.pack.id+'/refund',{reason:'spoof',policy_ticket_id:t,expected_amount_fen:10000,idempotency_key:randomUUID()},{user:w.user});assert.equal(spoof.status,409);
 const body={reason:'管理员核对客户工单，特批原路退款',policy_ticket_id:t,expected_amount_fen:10000,idempotency_key:randomUUID()};
 assert.equal((await api('/api/staff/payments/orders/'+p.order.id+'/refunds',body,{staff:'finance'})).status,403);
 assert.equal((await api('/api/staff/payments/orders/'+p.order.id+'/refunds',{...body,policy_ticket_id:foreign},{staff:'admin'})).status,409);
 const r=await api('/api/staff/payments/orders/'+p.order.id+'/refunds',body,{staff:'admin'});assert.equal(r.status,201,JSON.stringify(r));assert.equal(r.data.status,'succeeded');
 const row=(await pool.query('SELECT policy_ticket_id,policy_override FROM payment_refunds WHERE id=$1',[r.data.refund_id])).rows[0];assert.equal(row.policy_ticket_id,t);assert.equal(row.policy_override,true);
});

test('invoice and activation restrictions overlap once; unbilled cash remains refundable',{skip},async()=>{
 const w=await person({vip:true}),p=await paid(w,30000);await activate(w);const iid=await invoice(w,80);
 let q=await refundQuote(pool,p.pack.id);assert.equal(q.non_refundable_fen,'10000');assert.equal(q.refundable_fen,'20000');assert.equal(q.invoice_fen,'8000');
 const r=await selfRefund(w,p.pack,20000);assert.equal(r.data.status,'succeeded',JSON.stringify(r));
 q=await refundQuote(pool,p.pack.id,{override:true});assert.equal(q.refundable_fen,'2000');assert.equal(q.retained_fen,'8000');
 const reject=await api('/api/staff/business/invoices/'+iid+'/reject',{note:'客户撤回开票申请'},{staff:'admin'});assert.equal(reject.status,200);
 q=await refundQuote(pool,p.pack.id,{override:true});assert.equal(q.refundable_fen,'10000');
});

test('invoice of consumed cash does not block later unrelated recharge',{skip},async()=>{
 const w=await person();await paid(w,10000);await consume(w,100);const newer=await paid(w,20000);await invoice(w,100);
 const q=await refundQuote(pool,newer.pack.id);assert.equal(q.invoice_fen,'0');assert.equal(q.refundable_fen,'20000');assert.equal(q.blocked,null);
});

test('channel rejection reverses held cash and face exactly; retry is idempotent',{skip},async()=>{
 const w=await person({vip:true}),p=await paid(w,30000,60000);await activate(w);refundMode='REJECTED';
 const r=await selfRefund(w,p.pack,20000);assert.equal(r.data.status,'failed',JSON.stringify(r));refundMode='SUCCESS';
 let q=await refundQuote(pool,p.pack.id);assert.equal(q.refunded_cash_fen,'0');assert.equal(Number(q.remaining_fen),60000);assert.equal(q.refundable_fen,'20000');
 await finishRefund(pool,r.data.refund_id,{outcome:'rejected',code:'PARAM_ERROR'},'duplicate');q=await refundQuote(pool,p.pack.id);assert.equal(Number(q.remaining_fen),60000);
 assert.equal((await selfRefund(w,p.pack,20000)).data.status,'succeeded');
});

test('pending/refunded orders do not satisfy activation and cannot race activation protection',{skip},async()=>{
 const w=await person({vip:true}),p=await paid(w,10000);refundMode='PROCESSING';const rr=await selfRefund(w,p.pack,10000);assert.equal(rr.data.status,'pending',JSON.stringify(rr));assert.equal((await activate(w)).status,409);
 await finishRefund(pool,rr.data.refund_id,{outcome:'succeeded'},'fixture');assert.equal((await vipActivationProgress(pool,w.partner)).total_fen,'0');refundMode='SUCCESS';
 const w2=await person({vip:true}),p2=await paid(w2,10000);const [a,b]=await Promise.all([activate(w2),selfRefund(w2,p2.pack,10000)]);assert.ok(!(a.status===200&&b.data.status==='succeeded'),JSON.stringify([a,b]));assert.ok([a.status,b.status].includes(409));
});

test('special discount minimum, admin approval, payment acceptance and immutable order terms',{skip},async()=>{
 const w=await person();const created=await api('/api/staff/business/discounts',{business_line:'direct',audience:'all',name:'一次一万三折',promo_code:'SPECIALX',customer_price_percent:30,non_refundable:true,min_cash_yuan:'10000',starts_at:new Date(Date.now()-1000).toISOString(),ends_at:new Date(Date.now()+86400000).toISOString(),reason:'特殊优惠约定'},{staff:'sales'});assert.equal(created.status,201,JSON.stringify(created));assert.equal(created.data.status,'pending');
 assert.equal((await api('/api/staff/business/discounts/'+created.data.id+'/approve',{note:'test'},{staff:'finance'})).status,403);
 assert.equal(created.data.promo_code,null);
 assert.equal((await api('/api/staff/business/discounts/'+created.data.id+'/approve',{note:'test'},{staff:'sales'})).status,403);
 const approved=await api('/api/staff/business/discounts/'+created.data.id+'/approve',{note:'同意门槛和不退款条款'},{staff:'admin'});assert.equal(approved.status,200,JSON.stringify(approved));
 const promo_code=approved.data.promo_code;assert.match(promo_code,/^G[A-Z]{7}$/);assert.notEqual(promo_code,'SPECIALX');
 assert.equal((await api('/api/billing/quote',{cash_fen:1000000,promo_code:'SPECIALX'},{user:w.user})).status,400,'caller-selected text was never issued');
 const below=await api('/api/billing/quote',{cash_fen:999900,promo_code},{user:w.user});assert.equal(below.status,400);assert.match(below.data.error,/单笔实付至少/);
 const quote=await api('/api/billing/quote',{cash_fen:1000000,promo_code},{user:w.user});assert.equal(quote.status,200,JSON.stringify(quote));assert.equal(quote.data.amount_fen,1000000);assert.equal(quote.data.face_fen,3333333);assert.equal(quote.data.discount_snapshot.refund_policy.non_refundable,true);
 assert.equal(quote.data.discount_snapshot.refund_policy.minimum_cash_fen,'1000000');
 const body={cash_fen:1000000,promo_code,expected_cash_fen:1000000,expected_face_fen:quote.data.face_fen,idempotency_key:randomUUID()};
 assert.equal((await api('/api/billing/personal/wechat-orders',body,{user:w.user})).status,409);
 const checkout=await api('/api/billing/personal/wechat-orders',{...body,accepted_refund_policy:quote.data.discount_snapshot.refund_policy_key},{user:w.user});assert.equal(checkout.status,201,JSON.stringify(checkout));
 const order=(await pool.query('SELECT * FROM payment_orders WHERE id=$1',[checkout.data.order.id])).rows[0];await creditPaidOrder(pool,order.out_trade_no,{provider:'wechat_native',tradeNo:randomUUID(),totalFen:1000000},'test');
 await pool.query('UPDATE discount_grants SET non_refundable=false,min_cash_fen=0 WHERE id=$1',[created.data.id]);
 const pack=(await pool.query('SELECT id FROM credit_packs WHERE source_id=$1',[order.id])).rows[0];assert.equal((await refundQuote(pool,pack.id)).refundable_fen,'0');
 const old=await paid(w,5000,10000,{grant_id:created.data.id,percent:50});assert.equal((await refundQuote(pool,old.pack.id)).refundable_fen,'5000');
});

test('historical backfill is capped at actual paid cash and migration reruns preserve partial refunds',{skip},async()=>{
 const w=await person({vip:true,state:'active'}),p=await paid(w,5000,10000);const newer=await person({vip:true}),p2=await paid(newer,30000,60000);await activate(newer);await selfRefund(newer,p2.pack,20000);await consume(newer,20);
 const before=(await pool.query('SELECT consumed_cash_fen,refunded_cash_fen,remaining_fen,removed_face_fen FROM credit_packs WHERE id=$1',[p2.pack.id])).rows[0];
 await migrate(pool,auth);await migrate(pool,auth);
 const after=(await pool.query('SELECT consumed_cash_fen,refunded_cash_fen,remaining_fen,removed_face_fen FROM credit_packs WHERE id=$1',[p2.pack.id])).rows[0];assert.deepEqual(after,before);
 const hold=(await pool.query('SELECT sum(amount_fen)::text n FROM vip_activation_payments WHERE partner_id=$1',[w.partner])).rows[0];assert.equal(hold.n,'5000');
 const count=(await pool.query("SELECT count(*)::int n FROM audit_events WHERE subject_id=$1 AND action='cw.activation_policy_backfilled'",[w.partner])).rows[0].n;assert.equal(count,1);
 assert.equal(Number((await refundQuote(pool,p.pack.id)).remaining_fen),10000);
});


test('partial refunds cancel only corresponding commission; retained cash still unlocks commission once',{skip},async()=>{
 const seller=await person({vip:true,state:'active'}),buyer=await person({vip:true});
 const code=(await pool.query("INSERT INTO cw_codes(partner_id,code,name,status,starts_at,ends_at) VALUES($1,'QWERTYUP','fixture','active',now(),now()+interval '1 day') RETURNING id",[seller.partner])).rows[0];
 const p=await paid(buyer,30000,60000,{cw:{partner_id:seller.partner,code_id:code.id,rate_bps:1000,percent:50,is_self_code:false}});await activate(buyer);
 const first=await selfRefund(buyer,p.pack,20000);assert.equal(first.data.status,'succeeded');
 let c=(await pool.query('SELECT expected_fen,unlocked_fen FROM cw_commissions WHERE order_id=$1',[p.order.id])).rows[0];assert.equal(c.expected_fen,'1000');assert.equal(c.unlocked_fen,'0');
 await consume(buyer,30);c=(await pool.query('SELECT expected_fen,unlocked_fen FROM cw_commissions WHERE order_id=$1',[p.order.id])).rows[0];assert.equal(c.unlocked_fen,'300');
 const ti=await ticket(buyer);const r=await api('/api/staff/payments/orders/'+p.order.id+'/refunds',{reason:'测试客户工单，退回尚未消费的激活款',policy_ticket_id:ti,expected_amount_fen:7000,idempotency_key:randomUUID()},{staff:'admin'});assert.equal(r.data.status,'succeeded',JSON.stringify(r));
 await finishRefund(pool,r.data.refund_id,{outcome:'succeeded'},'duplicate');
 c=(await pool.query('SELECT expected_fen,unlocked_fen FROM cw_commissions WHERE order_id=$1',[p.order.id])).rows[0];assert.equal(c.expected_fen,'300');assert.equal(c.unlocked_fen,'300');
 assert.equal((await pool.query("SELECT count(*)::int n FROM cw_commission_events WHERE order_id=$1 AND kind='refund'",[p.order.id])).rows[0].n,2);
});

test('gift expiry cannot turn into cash consumption, and closed tickets cannot authorize refund',{skip},async()=>{
 const w=await person({vip:true}),p=await paid(w,20000,40000);await activate(w);
 await pool.query("UPDATE credit_packs SET gift_expires_at=now()-interval '1 day' WHERE id=$1",[p.pack.id]);
 await Promise.all([expirePackGifts(pool),expirePackGifts(pool)]);await consume(w,20);
 const q=await refundQuote(pool,p.pack.id);assert.equal(q.red_fen,'18000');assert.equal(q.refundable_fen,'10000');assert.equal(q.non_refundable_fen,'8000');assert.equal(q.bonus_fen,'0');
 const t=await ticket(w);await pool.query("UPDATE support_tickets SET status='closed' WHERE id=$1",[t]);
 assert.equal((await api('/api/staff/payments/orders/'+p.order.id+'/refunds',{reason:'closed ticket',policy_ticket_id:t,expected_amount_fen:18000,idempotency_key:randomUUID()},{staff:'admin'})).status,409);
 assert.equal((await selfRefund(w,p.pack,9999)).status,409,'stale confirmed amount cannot refund');
});

test('retired model sale entries reject explicitly while general promotion codes remain usable',{skip},async()=>{
 const vip=await person({vip:true,state:'active'}),buyer=await person();
 await pool.query("UPDATE cw_partners SET promotion_trial_until=now()+interval '7 days' WHERE id=$1",[vip.partner]);
 const settings={model_id:'deepseek-flash',min_price_bps:5000,cost_bps:3500};
 for(const body of [null,settings]){
  assert.equal((await api('/api/staff/cw/model-pack-offers',body,{user:vip.user})).status,401);
  assert.equal((await api('/api/staff/cw/model-pack-offers',body,{staff:'sales'})).status,403);
  const rejected=await api('/api/staff/cw/model-pack-offers',body,{staff:'admin'});
  assert.equal(rejected.status,409,JSON.stringify(rejected.data));assert.match(rejected.data.error,/模型专属优惠已停用/);
 }
 for(const body of [{model_id:'deepseek-flash',model_price_bps:5000},{model_price_bps:5000}]){
  const rejected=await api('/api/cw/codes',body,{user:vip.user});
  assert.equal(rejected.status,409);assert.match(rejected.data.error,/模型专属优惠已停用/);
 }
 // Existing active model codes must not open a new-sale path, including forged confirmations.
 const legacy=(await pool.query(`INSERT INTO cw_codes(partner_id,code,name,customer_price_percent,commission_bps,status,starts_at,ends_at,model_id,model_price_bps)
  VALUES($1,'RETDTEST','retired fixture',50,1000,'active',now()-interval '1 day',now()+interval '7 days','deepseek-flash',5000) RETURNING code`,[vip.partner])).rows[0];
 const request={cash_fen:5000,promo_code:legacy.code,expected_cash_fen:5000,expected_face_fen:10000,model_pack_confirmation:'stale-confirmation',idempotency_key:randomUUID()};
 for(const path of ['/api/billing/quote','/api/billing/personal/wechat-orders']){
  const rejected=await api(path,request,{user:buyer.user});
  assert.equal(rejected.status,409,JSON.stringify(rejected.data));assert.match(rejected.data.error,/模型专属优惠已停用/);
 }
 assert.equal((await pool.query('SELECT count(*)::int n FROM payment_orders WHERE created_by=$1',[buyer.user])).rows[0].n,0);
 const made=await api('/api/cw/codes',{}, {user:vip.user});
 assert.equal(made.status,201,JSON.stringify(made.data));assert.equal(made.data.model_id,null);
 assert.equal(made.data.customer_price_percent,50);assert.equal(made.data.commission_bps,1000);
 const quote=await api('/api/billing/quote',{cash_fen:5000,promo_code:made.data.code},{user:buyer.user});
 assert.equal(quote.status,200);assert.equal(quote.data.amount_fen,5000);assert.equal(quote.data.face_fen,10000);
 assert.equal(quote.data.discount_snapshot.model_pack,undefined);assert.equal(quote.data.discount_snapshot.model_pack_confirmation,undefined);
 const checkout=await api('/api/billing/personal/wechat-orders',{cash_fen:5000,promo_code:made.data.code,expected_cash_fen:5000,expected_face_fen:10000,idempotency_key:randomUUID()},{user:buyer.user});
 assert.equal(checkout.status,201,JSON.stringify(checkout.data));
 const order=(await pool.query('SELECT * FROM payment_orders WHERE id=$1',[checkout.data.order.id])).rows[0];
 await creditPaidOrder(pool,order.out_trade_no,{provider:'wechat_native',tradeNo:randomUUID(),totalFen:5000},'test-only');
 assert.equal((await pool.query('SELECT model_id FROM credit_packs WHERE source_id=$1',[order.id])).rows[0].model_id,null);
});

test('historical model snapshots retain payment replay, isolated metering, refunds, fixed commission and monthly statements',{skip},async()=>{
 try {
  const vip=await person({vip:true,state:'active'}),buyer=await person(),buyer2=await person();
  await pool.query(`INSERT INTO model_pack_offers(model_id,min_price_bps,settlement_bps)
   VALUES ('deepseek-flash',5000,4000),('glm-5.3',7000,5800),('glm-5.3-flash',8000,6500)`);
  const backend=paidBackend(pool,cfg);
  const {id:keyId}= (await pool.query(`INSERT INTO customer_api_keys(account_id,owner_id,label,secret_hash,key_hint,model_ids,limit_yuan)
   VALUES($1,$2,'test',$3,'test',$4,1000) RETURNING id`,[buyer.account.id,buyer.user,randomUUID(),cfg.customerPaid.models])).rows[0];
  const reserve=(model,amount)=>backend.reserve({key:{account_id:buyer.account.id,key_id:keyId,owner_id:buyer.user,limit_yuan:'1000'},
   model:{id:model,rates:{},multiplier:1},route:{credentialId:null},hold:String(amount),origin:{client:'fixture'}});
  const examples=[
   ['deepseek-flash',5000,5000,20,1000,4000,4000,100],
   ['deepseek-flash',6500,6500,20,1300,5200,2800,130],
   ['glm-5.3',7000,7000,30,2100,4900,2100,210],
   ['glm-5.3-flash',8000,8000,40,3200,4800,1200,320],
  ];
  const orders=[];
  for(const [model,rate,cash] of examples){
   // Seed an already issued code and pending order, never sell a new model pack.
   const code=(await pool.query(`INSERT INTO cw_codes(partner_id,code,name,customer_price_percent,commission_bps,status,starts_at,ends_at,model_id,model_price_bps)
    VALUES($1,$2,'historical rate', $3,1000,'active',now()-interval '1 day',now()+interval '7 days',$4,$5) RETURNING *`,
    [vip.partner,'HSTRATE'+String.fromCharCode(65+orders.length),rate/100,model,rate])).rows[0];
   const offer=(await pool.query('SELECT id,cost_bps FROM model_pack_offers WHERE model_id=$1 AND enabled',[model])).rows[0];
   const confirmation=randomUUID(),request={cash_fen:cash,promo_code:code.code,expected_cash_fen:cash,expected_face_fen:10000,model_pack_confirmation:confirmation,idempotency_key:randomUUID()};
   const snapshot={percent:rate/100,promo_code:code.code,requested_code:code.code,requested_cash_fen:cash,model_pack_confirmation:confirmation,
    model_pack:{id:model,offer_id:offer.id,price_bps:rate,cost_bps:offer.cost_bps,commission_basis:'consumed_cash_v1',commission_bps:1000},
    cw:{partner_id:vip.partner,code_id:code.id,is_self_code:false,rate_bps:1000,basis:'consumed_cash_v1'}};
   const order=(await pool.query(`INSERT INTO payment_orders(out_trade_no,account_id,created_by,provider,amount_fen,face_fen,discount_snapshot,idempotency_key,expires_at)
    VALUES($1,$2,$3,'wechat_native',$4,10000,$5,$6,now()+interval '15 minutes') RETURNING *`,
    ['T'+randomUUID(),buyer.account.id,buyer.user,cash,snapshot,request.idempotency_key])).rows[0];
   const replay=await api('/api/billing/personal/wechat-orders',request,{user:buyer.user});
   assert.equal(replay.status,200,JSON.stringify(replay.data));assert.equal(replay.data.order.id,order.id);
   assert.equal(replay.data.order.discount.model_pack.price_bps,rate);
   assert.equal(replay.data.order.discount.model_pack.cost_bps,undefined);
   for(const patch of [{model_pack_confirmation:undefined},{model_pack_confirmation:'changed'},{expected_cash_fen:cash+1},{expected_face_fen:10001}])
    assert.equal((await api('/api/billing/personal/wechat-orders',{...request,...patch},{user:buyer.user})).status,409);
   const receipt={provider:'wechat_native',tradeNo:randomUUID(),totalFen:cash};
   const results=await Promise.all(Array.from({length:2},()=>creditPaidOrder(pool,order.out_trade_no,receipt,'local-fixture')));
   assert.equal(results.filter(x=>x.credited).length,1);
   const {id:packId}=(await pool.query("SELECT id FROM credit_packs WHERE source_kind='payment' AND source_id=$1",[order.id])).rows[0];
   assert.equal((await pool.query('SELECT unlocked_fen FROM cw_commissions WHERE order_id=$1',[order.id])).rows[0].unlocked_fen,'0');
   orders.push({order,packId});
  }
  const foreign=(await api('/api/billing/personal/model-packs?model=deepseek-flash',undefined,{user:buyer2.user})).data;
  assert.deepEqual(foreign.items,[]);
  await assert.rejects(reserve('deepseek-v4-pro',1),{status:402});
  const held=await reserve('glm-5.3',90);
  await assert.rejects(reserve('glm-5.3',11),{status:402});
  await pool.query("UPDATE customer_calls SET status='failed' WHERE id=$1",[held]);
  // A model policy change after payment must not reprice this order.
  await pool.query("UPDATE model_pack_offers SET enabled=false WHERE model_id='deepseek-flash'");
  await pool.query("INSERT INTO model_pack_offers(model_id,min_price_bps,settlement_bps) VALUES('deepseek-flash',6000,5500)");
  for(let i=0;i<examples.length;i++){
   const [model,,cash,used,spent,refund,gift,commission]=examples[i],{order,packId}=orders[i];
   const call=await reserve(model,used);
   await Promise.all([1,2].map(()=>settlePaidCall(pool,call,String(used),{input:1,output:1},'fixture',null,1)));
   let quote=await refundQuote(pool,packId);
   assert.deepEqual([quote.consumed_cash_fen,quote.refundable_fen,quote.bonus_fen],[String(spent),String(refund),String(gift)]);
   if(i===0){
    await migrate(pool,auth);
    assert.equal((await refundQuote(pool,packId)).consumed_cash_fen,String(spent));
   }
   assert.equal((await selfRefund(buyer2,{id:packId},refund)).status,404);
   if(i===0){
    refundMode='REJECTED';
    const failure=await selfRefund(buyer,{id:packId},refund);
    refundMode='SUCCESS';
    assert.equal(failure.data.status,'failed',JSON.stringify(failure.data));
    quote=await refundQuote(pool,packId);
    assert.equal(quote.refundable_fen,String(refund));
   }
   const refundKey=randomUUID();
   const result=await selfRefund(buyer,{id:packId},refund,refundKey);
   assert.equal(result.data.status,'succeeded',JSON.stringify(result.data));
   assert.equal((await selfRefund(buyer,{id:packId},refund,refundKey)).data.refund_id,result.data.refund_id);
   assert.deepEqual((await pool.query('SELECT used_cash_fen,unlocked_fen,expected_fen FROM cw_commissions WHERE order_id=$1',[order.id])).rows[0],
    {used_cash_fen:String(spent),unlocked_fen:String(commission),expected_fen:String(commission)});
   assert.equal((await pool.query('SELECT refunded_fen FROM payment_orders WHERE id=$1',[order.id])).rows[0].refunded_fen,String(cash-spent));
  }
  const vipView=await api('/api/cw/me',undefined,{user:vip.user});
  assert.equal(vipView.status,200,JSON.stringify(vipView.data));
  assert.deepEqual(vipView.data.activity.promotion,{paid_fen:'26500',used_fen:'7600',used_quota_fen:'11000',refunded_fen:'18900',commission_fen:'760',net_paid_fen:'7600'});
  assert.equal(vipView.data.activity.personal.paid_fen,'0');
  const account=(await pool.query('SELECT cash_balance_fen,list_credit_fen,total_spent_fen FROM billing_accounts WHERE id=$1',[buyer.account.id])).rows[0];
  assert.deepEqual(account,{cash_balance_fen:'0',list_credit_fen:'0.0000000000',total_spent_fen:'7600'});
  const now=new Date((await pool.query("SELECT date_trunc('month',now())+interval '1 month 2 days' AS ts")).rows[0].ts);
  while(await generateNextVipStatement(pool,{now})){}
  const {rows:[statement]}=await pool.query(`SELECT v.snapshot,substring(v.pdf for 4) AS header FROM cw_vip_statement_versions v
   JOIN cw_vip_statements s ON s.id=v.statement_id WHERE partner_id=$1 ORDER BY s.month DESC LIMIT 1`,[vip.partner]);
  assert.equal(statement.header.toString(),'%PDF');
  assert.equal(statement.snapshot.totals.commission_fen,'760');
  assert.ok(statement.snapshot.entries.some(e=>e.model==='GLM-5.3'&&e.kind==='used'&&Number(e.face_fen)===3000));
  assert.ok(!JSON.stringify(statement.snapshot).includes(buyer.user));
  await migrate(pool,auth);
  assert.equal((await pool.query('SELECT consumed_cash_fen FROM credit_packs WHERE id=$1',[orders[0].packId])).rows[0].consumed_cash_fen,'1000');
  // Historical 35% procurement snapshots retain fixed 10% cash commission for every model.
  const fixedVip=await person({vip:true,state:'active'});
  for(const [index,model] of cfg.customerPaid.models.entries()){
   const code=(await pool.query(`INSERT INTO cw_codes(partner_id,code,name,customer_price_percent,commission_bps,status,starts_at,ends_at,model_id,model_price_bps)
    VALUES($1,$2,'historical fixed ten',50,1000,'active',now()-interval '1 day',now()+interval '7 days',$3,5000) RETURNING id`,
    [fixedVip.partner,'HSTCASH'+String.fromCharCode(65+index),model])).rows[0];
   const buyer=await person();
   const {order,pack}=await paid(buyer,5000,10000,{
    model_pack:{id:model,price_bps:5000,cost_bps:3500,commission_basis:'consumed_cash_v1',commission_bps:1000},
    cw:{partner_id:fixedVip.partner,code_id:code.id,is_self_code:false,rate_bps:1000,basis:'consumed_cash_v1'}});
   // Current code/offer changes cannot reprice a historical paid order or its procurement cost.
   await pool.query('UPDATE cw_codes SET model_price_bps=6000,customer_price_percent=60,commission_bps=2000 WHERE id=$1',[code.id]);
   await pool.query('UPDATE model_pack_offers SET min_price_bps=9000,cost_bps=4000 WHERE model_id=$1 AND enabled',[model]);
   assert.equal(order.discount_snapshot.model_pack.price_bps,5000);
   assert.equal(order.discount_snapshot.model_pack.cost_bps,3500);
   assert.equal(pack.model_cost_bps,3500);
   const view=await api('/api/billing/payment-orders/'+order.id,undefined,{user:buyer.user});
   assert.equal(view.status,200);assert.equal(view.data.order.discount.model_pack.price_bps,5000);
   assert.equal(view.data.order.discount.cw.rate_bps,1000);assert.equal(view.data.order.discount.cw.basis,'consumed_cash_v1');
   assert.equal(JSON.stringify(view.data).includes('cost_bps'),false);
   assert.equal(JSON.stringify((await api('/api/billing/personal',undefined,{user:buyer.user})).data).includes('cost_bps'),false);
   assert.equal(JSON.stringify((await api('/api/billing/personal/records?kind=recharge',undefined,{user:buyer.user})).data).includes('cost_bps'),false);
   assert.equal((await pool.query('SELECT unlocked_fen FROM cw_commissions WHERE order_id=$1',[order.id])).rows[0].unlocked_fen,'0');
   const key=(await pool.query("INSERT INTO customer_api_keys(account_id,owner_id,label,secret_hash,key_hint,model_ids,limit_yuan) VALUES($1,$2,'test',$3,'test',$4,1000) RETURNING id",[buyer.account.id,buyer.user,randomUUID(),[model]])).rows[0].id;
   const call=(await pool.query("INSERT INTO customer_calls(account_id,key_id,owner_id,model_id,price_snapshot,status,hold_yuan) VALUES($1,$2,$3,$4,'{}','pending',40) RETURNING id",[buyer.account.id,key,buyer.user,model])).rows[0].id;
   await settlePaidCall(pool,call,'40',{},'fixture',null,1);
   const metrics=(await pool.query(`SELECT p.consumed_cash_fen,c.unlocked_fen,x.estimated_cost_fen FROM credit_packs p JOIN cw_commissions c ON c.pack_id=p.id JOIN credit_consumptions x ON x.pack_id=p.id WHERE p.id=$1`,[pack.id])).rows[0];
   assert.equal(metrics.consumed_cash_fen,'2000');assert.equal(metrics.unlocked_fen,'200');assert.equal(Number(metrics.estimated_cost_fen),1400);
   assert.equal(Number(metrics.consumed_cash_fen)-Number(metrics.unlocked_fen)-Number(metrics.estimated_cost_fen),400);
   const refund=await selfRefund(buyer,pack,3000);assert.equal(refund.data.status,'succeeded');
   const remaining=await refundQuote(pool,pack.id);assert.equal(Number(remaining.remaining_fen),0);assert.equal(remaining.refunded_cash_fen,'3000');
   assert.equal((await pool.query('SELECT bonus_fen FROM payment_refunds WHERE id=$1',[refund.data.refund_id])).rows[0].bonus_fen,'3000.0000000000');
   assert.equal((await pool.query('SELECT unlocked_fen FROM cw_commissions WHERE order_id=$1',[order.id])).rows[0].unlocked_fen,'200');
  }
  const view=(await api('/api/cw/me',undefined,{user:fixedVip.user})).data;
  assert.equal(JSON.stringify(view).includes('cost_bps'),false);
  assert.equal(view.activity.promotion.used_fen,'6000');assert.equal(view.activity.promotion.commission_fen,'600');
 } finally {refundMode='SUCCESS';}
});

test('sub-cent calls, zero use, fully used and legacy spread orders retain exact lifetime outcomes',{skip},async()=>{
 const vip=await person({vip:true,state:'active'});
 const code=(await pool.query("INSERT INTO cw_codes(partner_id,code,name,customer_price_percent,commission_bps,status,ends_at,model_id,model_price_bps) VALUES($1,$2,'rounding',50,1000,'active',now()+interval '7 days','deepseek-flash',5000) RETURNING id",[vip.partner,'ABCDEFGH'])).rows[0];
 const fixed={model_pack:{id:'deepseek-flash',price_bps:5000,cost_bps:3500,commission_basis:'consumed_cash_v1',commission_bps:1000},cw:{partner_id:vip.partner,code_id:code.id,is_self_code:false,rate_bps:1000,basis:'consumed_cash_v1'}};
 // A minimum-size order is consumed through forty half-cent calls.
 const small=await person(),a=await paid(small,500,1000,fixed);
 for(let i=0;i<40;i++)await consume(small,'0.005');
 const c=(await pool.query('SELECT unlocked_fen,used_cash_fen FROM cw_commissions WHERE order_id=$1',[a.order.id])).rows[0];
 assert.deepEqual(c,{unlocked_fen:'1',used_cash_fen:'10'});
 assert.equal((await refundQuote(pool,a.pack.id)).refundable_fen,'490');
 const full=await person(),f=await paid(full,5000,10000,fixed);await consume(full,100);
 assert.equal((await pool.query('SELECT unlocked_fen FROM cw_commissions WHERE order_id=$1',[f.order.id])).rows[0].unlocked_fen,'500');
 const unused=await person(),u=await paid(unused,5000,10000,fixed);assert.equal((await selfRefund(unused,u.pack,5000)).data.status,'succeeded');
 assert.equal((await pool.query('SELECT unlocked_fen FROM cw_commissions WHERE order_id=$1',[u.order.id])).rows[0].unlocked_fen,'0');
 // An already purchased old spread snapshot keeps its original rule after migration.
 const legacy=await person(),l=await paid(legacy,6500,10000,{model_pack:{id:'deepseek-flash',price_bps:6500,settlement_bps:4500},cw:{partner_id:vip.partner,code_id:code.id,is_self_code:false,rate_bps:0}});
 await consume(legacy,40);await migrate(pool,auth);
 assert.equal((await pool.query('SELECT unlocked_fen FROM cw_commissions WHERE order_id=$1',[l.order.id])).rows[0].unlocked_fen,'800');
 assert.equal((await pool.query('SELECT unlocked_fen FROM cw_commissions WHERE order_id=$1',[f.order.id])).rows[0].unlocked_fen,'500');
});

test('shared recharge uses the model rate and spends one recharge at a time, paid then gift',{skip},async()=>{
 const who=await person();
 const first=await paid(who,10000,12000);
 await paid(who,3000,3000);
 await consume(who,135,8000);
 let firstQuote=await refundQuote(pool,first.pack.id);
 assert.equal(firstQuote.red_fen,'0');
 assert.equal(firstQuote.bonus_fen,'1200','the older recharge is used up, paid then gift, before the newer one is touched');
 const wallet=async()=>(await pool.query('SELECT list_credit_fen,cash_balance_fen,total_spent_fen FROM billing_accounts WHERE id=$1',[who.account.id])).rows[0];
 assert.deepEqual(await wallet(),{list_credit_fen:'4200.0000000000',cash_balance_fen:'3000',total_spent_fen:'10000'});
 await consume(who,30,8000);
 firstQuote=await refundQuote(pool,first.pack.id);
 assert.equal(firstQuote.bonus_fen,'0');
 assert.deepEqual(await wallet(),{list_credit_fen:'1800.0000000000',cash_balance_fen:'1800',total_spent_fen:'11200'});
});


test('discounted in-flight calls reserve shared credit in wallet units',{skip},async()=>{
 const buyer=await person();
 await paid(buyer,1000);
 const key=(await pool.query(`INSERT INTO customer_api_keys(account_id,owner_id,label,secret_hash,key_hint,model_ids,limit_yuan)
  VALUES($1,$2,'day1', $3,'fixture',ARRAY['deepseek-flash'],100) RETURNING id`,[buyer.account.id,buyer.user,randomUUID()])).rows[0].id;
 const backend=paidBackend(pool,{customerPaid:{usagePrices:{'deepseek-flash':5000}}});
 const reserve=()=>backend.reserve({key:{account_id:buyer.account.id,key_id:key,owner_id:buyer.user,limit_yuan:'100'},
  model:{id:'deepseek-flash',rates:{},multiplier:1},route:{credentialId:null},hold:'10',origin:{client:'fixture'}});
 const ids=await Promise.all([reserve(),reserve()]);
 await assert.rejects(reserve(),e=>e.status===402);
 for(const id of ids)await settlePaidCall(pool,id,'10',{},'fixture',null,1);
 const {list_credit_fen:balance}=(await pool.query('SELECT list_credit_fen FROM billing_accounts WHERE id=$1',[buyer.account.id])).rows[0];
 assert.equal(Number(balance),0);
});

test('recovery resumes a persisted refund by merchant reference and posts success once',{skip},async()=>{
 const buyer=await person();
 const {pack,order}=await paid(buyer);
 refundMode='PROCESSING';
 let pending;
 try{pending=await selfRefund(buyer,pack,10000);}finally{refundMode='SUCCESS';}
 assert.equal(pending.data.status,'pending');
 const refundId=pending.data.refund_id;
 await pool.query("UPDATE payment_refunds SET next_attempt_at=now() WHERE id=$1",[refundId]);
 const ref=(await pool.query('SELECT out_request_no FROM payment_refunds WHERE id=$1',[refundId])).rows[0].out_request_no;
 let queries=0;
 const recover=refundRecovery(cfg,pool,{wechat:{
  queryRefund:async outRefundNo=>{
   if(outRefundNo!==ref)return {status:200,data:{out_refund_no:outRefundNo,status:'PROCESSING'}};
   queries++;
   return {status:200,data:{out_refund_no:ref,out_trade_no:order.out_trade_no,status:'SUCCESS'}};
  },
  refund:async()=>assert.fail('the channel already knows the reference')
 }});
 await Promise.all([recover(),recover()]);
 assert.equal(queries,1);
 assert.equal((await pool.query('SELECT status FROM payment_refunds WHERE id=$1',[refundId])).rows[0].status,'succeeded');
});
