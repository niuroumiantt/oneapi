import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {billingRoutes,readCreditSplit,readCreditScopes} from '../src/billing.mjs';
import {refundQuote} from '../src/pack-ledger.mjs';
import {readRefundQuotes,formatRefundQuote} from '../src/refund-read.mjs';

const url=process.env.TEST_DATABASE_URL,skip=!url;
async function fixture(fn){
 assert.ok(new URL(url).pathname.endsWith('_test'));
 const db=new pg.Client({connectionString:url});await db.connect();await db.query('BEGIN');
 try{
  // Transaction-local tables only: no migrations, truncation or persistent fixtures.
  await db.query(`
   CREATE TEMP TABLE billing_accounts(id uuid PRIMARY KEY,owner_id text,organization_id uuid,cash_balance_fen bigint DEFAULT 0,list_credit_fen numeric(30,10) DEFAULT 0,total_spent_fen bigint DEFAULT 0);
   CREATE TEMP TABLE credit_packs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),account_id uuid,source_kind text DEFAULT 'payment',source_id uuid DEFAULT gen_random_uuid(),face_fen bigint DEFAULT 200,cash_fen bigint DEFAULT 100,consumed_cash_fen bigint DEFAULT 0,consumed_paid_fen numeric(30,10) DEFAULT 0,refunded_cash_fen bigint DEFAULT 0,remaining_fen numeric(30,10) DEFAULT 200,removed_face_fen numeric(30,10) DEFAULT 0,gift_expires_at timestamptz,refund_id uuid,created_at timestamptz DEFAULT now(),model_id text,model_cost_bps integer DEFAULT 3500,model_settlement_bps integer DEFAULT 4500);
   CREATE TEMP TABLE payment_orders(id uuid PRIMARY KEY,discount_snapshot jsonb DEFAULT '{}',provider text DEFAULT 'wechat_native',paid_at timestamptz);
   CREATE TEMP TABLE vip_activation_payments(pack_id uuid,amount_fen bigint);
   CREATE TEMP TABLE invoice_pack_allocations(invoice_id uuid,pack_id uuid,amount_fen bigint);
   CREATE TEMP TABLE tax_invoices(id uuid PRIMARY KEY,customer_id uuid,direction text DEFAULT 'output',status text DEFAULT 'requested',amount_fen bigint);
   CREATE TEMP TABLE customers(id uuid PRIMARY KEY,user_id text,organization_id uuid);
   CREATE TEMP TABLE customer_calls(account_id uuid,status text,model_id text,input_tokens bigint,output_tokens bigint,charged_yuan numeric);
   CREATE TEMP TABLE credit_refund_requests(pack_id uuid,status text,created_at timestamptz DEFAULT now());
   CREATE TEMP TABLE payment_refunds(id uuid,order_id uuid,pack_id uuid,status text,amount_fen bigint,created_at timestamptz DEFAULT now(),processing_at timestamptz,completed_at timestamptz);
   CREATE TEMP TABLE billing_ledger(id bigint,account_id uuid,kind text,amount_fen bigint,balance_after_fen bigint,reference_id text,created_at timestamptz);
   CREATE TEMP TABLE memberships(organization_id uuid,user_id text,role text,status text);
   CREATE TEMP TABLE bank_transfer_notices(id uuid,payer_name text,cash_fen bigint,paid_on date,payer_reference text,note text,receiving_account jsonb,created_at timestamptz,status text,review_note text,entry_id uuid,organization_id uuid);
   CREATE TEMP TABLE bank_transfer_entries(id uuid,status text,decision_note text,cash_fen bigint,face_fen bigint,decided_at timestamptz);
  `);
  const mine=randomUUID(),other=randomUUID(),org=randomUUID();
  await db.query("INSERT INTO billing_accounts(id,owner_id) VALUES($1,'mine'),($2,'other');",[mine,other]);
  await db.query('INSERT INTO billing_accounts(id,organization_id) VALUES($1,$1)',[org]);
  await db.query("INSERT INTO memberships VALUES($1,'mine','owner','active')",[org]);
  await fn(db,{mine,other,org});
 }finally{await db.query('ROLLBACK');await db.end();}
}
async function pack(db,account,{cash='100',face='200',remaining=face,spent='0',paidSpent=spent,refunded='0',kind='payment',snapshot={},expires=null,refund=null,model=null}={}){
 const id=randomUUID(),source=randomUUID();
 await db.query('INSERT INTO payment_orders(id,discount_snapshot) VALUES($1,$2)',[source,snapshot]);
 await db.query(`INSERT INTO credit_packs(id,account_id,source_id,cash_fen,face_fen,remaining_fen,consumed_cash_fen,refunded_cash_fen,source_kind,gift_expires_at,refund_id,consumed_paid_fen,model_id)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[id,account,source,cash,face,remaining,spent,refunded,kind,expires,refund,paidSpent,model]);
 return id;
}
function routes(db){
 const handlers=new Map(),queries=[];
 const counted={query:(sql,params)=>{queries.push(sql);return db.query(sql,params);}};
 billingRoutes({get:(path,...fns)=>handlers.set(path,fns.at(-1))},counted,()=>{},{},null);
 return {queries,async view(query={},user='mine',org=null){
  queries.length=0;let result;
  await handlers.get(org?'/api/billing/organizations/:org':'/api/billing/personal')({customer:{id:user},query,params:{org}},{json:value=>{result=value;}});
  return result;
 },async batches(model,page='0'){
  queries.length=0;let result;
  await handlers.get('/api/billing/personal/model-packs')({customer:{id:'mine'},query:{model,page}},{json:value=>{result=value;}});
  return result;
 }};
}

test('account totals include >100 older balances; detail pages are bounded, stable and constant-query',{skip},async()=>fixture(async(db,{mine,other,org})=>{
 await db.query(`INSERT INTO credit_packs(account_id,created_at) SELECT $1,now()-interval '1 day' FROM generate_series(1,105);
 `,[mine]);
 await db.query(`INSERT INTO credit_packs(account_id,created_at,remaining_fen,consumed_cash_fen,consumed_paid_fen) SELECT $1,now(),0,100,100 FROM generate_series(1,100)`,[mine]);
 await pack(db,other,{cash:'900000',face:'900000'});await pack(db,org,{cash:'700',face:'700'});
 const api=routes(db),first=await api.view(),queryCount=api.queries.length;
 assert.equal(first.packs.length,100);assert.equal(first.page,0);assert.equal(first.page_size,100);assert.equal(first.has_more,true);
 assert.ok(first.packs.every(p=>p.remaining_fen==='0.0000000000'));
 assert.equal(first.credit_split.red_fen,'10500');assert.equal(first.credit_split.green_fen,'10500');
 assert.equal(first.credit_split.refundable_fen,'10500');assert.equal(first.credit_split.spent_red_fen,'10000');
 assert.equal(first.credit_split.face_fen,'41000');assert.equal(first.credit_split.paid_fen,'20500');
 assert.equal(first.credit_split.max_face_fen,'41000');assert.equal(first.credit_split.remaining_fen,'21000');
 assert.equal(first.list_credit_exact_fen,'21000.0000000000');assert.equal(first.credit_scopes[0].list_credit_exact_fen,first.list_credit_exact_fen);
 assert.ok(!JSON.stringify(first).includes('cost_bps'));assert.ok(!JSON.stringify(first).includes('settlement_bps'));
 const second=await api.view({page:'1'}),last=await api.view({page:'2'});
 assert.equal(second.packs.length,100);assert.equal(second.has_more,true);assert.equal(last.packs.length,5);assert.equal(last.has_more,false);
 assert.equal(new Set([...first.packs,...second.packs,...last.packs].map(p=>p.id)).size,205);
 assert.deepEqual(second.credit_split,first.credit_split);assert.deepEqual(last.credit_split,first.credit_split);
 const small=await api.view({page_size:'1'});
 assert.equal(api.queries.length,queryCount);assert.equal(queryCount,9);assert.equal(small.packs.length,1);
 const empty=await api.view({page:'999999'});assert.equal(empty.has_more,false);assert.deepEqual(empty.packs,[]);assert.deepEqual(empty.credit_split,first.credit_split);
 const foreign=await api.view({},'other');assert.equal(foreign.credit_split.red_fen,'900000');assert.equal(foreign.packs.length,1);
 const enterprise=await api.view({page_size:'1'},'mine',org);assert.equal(enterprise.credit_split.red_fen,'700');assert.equal(enterprise.packs.length,1);
 await assert.rejects(api.view({},'other',org),{status:403});
 const absent=await api.view({},'missing');assert.deepEqual(absent.packs,[]);assert.equal(absent.credit_split.remaining_exact_fen,'0');assert.equal(absent.has_more,false);
}));

test('decimal gift aggregation rounds only after summing and excludes expired and frozen gifts',{skip},async()=>fixture(async(db,{mine,other})=>{
 await pack(db,mine,{cash:'100',remaining:'100.4000000001',snapshot:{gift_code:true}});
 await pack(db,mine,{cash:'100',remaining:'100.4000000001',snapshot:{gift_code:true}});
 await pack(db,mine,{cash:'100',remaining:'100.0000000001',expires:'2000-01-01'});
 await pack(db,mine,{cash:'999',face:'2000',remaining:'1500.25',refund:randomUUID()});
 await pack(db,other,{remaining:'100.1234567890'});
 const split=await readCreditSplit(db,mine);
 assert.equal(split.red_fen,'300');assert.equal(split.green_exact_fen,'0.8000000002');assert.equal(split.green_fen,'1');
 assert.equal(split.remaining_exact_fen,'300.8000000002');assert.equal(split.remaining_fen,'301');
 assert.equal(split.gift_code_exact_fen,'0.8000000002');assert.equal(split.gift_code_fen,'1');
 assert.equal(split.expired_gift_exact_fen,'0.0000000001');assert.equal(split.expired_gift_fen,'0');
 assert.equal(split.face_fen,'600');assert.equal(split.refundable_fen,'300');
 const scopes=await readCreditScopes(db,mine);assert.equal(scopes[0].gift_fen,split.green_exact_fen);
 const large=await pack(db,mine,{cash:'9007199254740993',face:'9007199254740993'});
 assert.equal((await refundQuote(db,large)).refundable_fen,'9007199254740993');
 assert.equal((await readCreditSplit(db,mine)).red_fen,'9007199254741293');
}));

test('exact principal is not booked cash; expiry and frozen balances agree across all billing views',{skip},async()=>fixture(async(db,{mine})=>{
 const model='deepseek-flash';
 const active=await pack(db,mine,{model,cash:'100',face:'120',spent:'1',paidSpent:'0.1234567891',remaining:'119.8765432109',snapshot:{gift_code:true}});
 const expired=await pack(db,mine,{model,cash:'100',face:'120',spent:'1',paidSpent:'0.2345678901',remaining:'119.7654321099'});
 // now() is transaction-stable: equality must already exclude unused gifts.
 await db.query('UPDATE credit_packs SET gift_expires_at=now() WHERE id=$1',[expired]);
 const frozen=await pack(db,mine,{model,cash:'100',face:'120',spent:'1',paidSpent:'0.3456789012',remaining:'119.6543210988',refund:randomUUID()});
 await db.query('UPDATE billing_accounts SET list_credit_fen=359.2962964196 WHERE id=$1',[mine]);
 const api=routes(db),view=await api.view(),split=view.credit_split;
 assert.equal(api.queries.length,9);
 assert.equal(split.red_exact_fen,'199.6419753208');assert.equal(split.green_exact_fen,'20.0000000000');
 assert.equal(split.remaining_exact_fen,'219.6419753208');assert.equal(split.expired_gift_exact_fen,'20.0000000000');
 assert.equal(split.gift_code_exact_fen,'20.0000000000');assert.equal(split.refundable_fen,'198');
 assert.equal(view.list_credit_exact_fen,split.remaining_exact_fen);assert.equal(view.list_credit_fen,'220');
 for(const row of [view.credit_scopes[0],view.model_balances[0]]){
  assert.equal(row.paid_fen,split.red_exact_fen);assert.equal(row.gift_fen,split.green_exact_fen);
  assert.equal(row.list_credit_exact_fen,split.remaining_exact_fen);
 }
 for(const [key,value] of Object.entries(split))if(!key.includes('_exact_'))assert.doesNotThrow(()=>BigInt(value),key);
 const a=view.packs.find(p=>p.id===active),e=view.packs.find(p=>p.id===expired),f=view.packs.find(p=>p.id===frozen);
 assert.equal(a.red_exact_fen,'99.8765432109');assert.equal(a.bonus_fen,'20');assert.equal(a.refundable_fen,'99');
 assert.equal(e.gift_expired,true);assert.equal(e.bonus_fen,'0');assert.equal(e.list_credit_exact_fen,'99.7654321099');
 assert.equal(Number(f.list_credit_exact_fen),0);assert.equal(f.red_fen,'0');assert.equal(f.bonus_fen,'0');
 const quote=(await readRefundQuotes(db,[active])).get(active);
 assert.equal(quote.red_fen,'99');assert.equal(quote.refundable_fen,'99');assert.notEqual(quote.red_fen,quote.red_exact_fen);
 const batches=await api.batches(model);assert.equal(api.queries.length,2);
 assert.equal(batches.subtotal.list_credit_exact_fen,split.remaining_exact_fen);
 assert.equal(batches.subtotal.paid_left_fen,split.red_exact_fen);assert.equal(batches.subtotal.gift_left_fen,split.green_exact_fen);
 for(const item of batches.items){
  const detail=view.packs.find(p=>p.id===item.id);
  assert.equal(item.list_credit_exact_fen,detail.list_credit_exact_fen);assert.equal(item.paid_left_fen,detail.red_exact_fen);
  assert.equal(item.gift_left_fen,detail.green_exact_fen);
 }
 // Clamp principal to actual remaining credit, not to the booked refund balance.
 await pack(db,mine,{cash:'100',face:'100',remaining:'0.0000000001',paidSpent:'99.9999999998',spent:'100'});
 const capped=await readCreditSplit(db,mine);assert.equal(capped.red_exact_fen,'199.6419753209');
 assert.equal(capped.green_exact_fen,'20.0000000000');assert.equal(capped.refundable_fen,'198');
}));

test('single and batch quotes share activation, invoice, special, historical and manual-bank rules',{skip},async()=>fixture(async(db,{mine,other})=>{
 const customer=randomUUID(),invoice=randomUUID();
 await db.query("INSERT INTO customers(id,user_id) VALUES($1,'mine')",[customer]);
 const ordinary=await pack(db,mine,{cash:'1000',face:'2000',remaining:'1750.125',spent:'200',refunded:'50'});
 const restricted=await pack(db,mine,{cash:'1000',face:'2000',remaining:'1900',spent:'100'});
 await db.query('INSERT INTO vip_activation_payments VALUES($1,500)',[restricted]);
 await db.query('INSERT INTO tax_invoices(id,customer_id,amount_fen) VALUES($1,$2,300)',[invoice,customer]);
 await db.query('INSERT INTO invoice_pack_allocations VALUES($1,$2,300)',[invoice,restricted]);
 const special=await pack(db,mine,{snapshot:{refund_policy:{non_refundable:true}}});
 const legacy=await pack(db,mine,{snapshot:{grant_id:randomUUID(),percent:50}});
 const bank=await pack(db,mine,{kind:'bank'});
 const spent=await pack(db,mine,{cash:'100',remaining:'0',spent:'100'});
 const foreign=await pack(db,other);
 const ids=[ordinary,restricted,special,legacy,bank,spent];
 let count=0;const counted={query:(...args)=>{count++;return db.query(...args);}};
 const batch=await readRefundQuotes(counted,[...ids,foreign],{accountId:mine});assert.equal(count,1);assert.equal(batch.has(foreign),false);
 for(const id of ids)assert.deepEqual(batch.get(id),await refundQuote(db,id));
 assert.equal(batch.get(ordinary).refundable_fen,'750');assert.equal(batch.get(ordinary).bonus_fen,'1000');
 const q=batch.get(restricted);assert.equal(q.red_fen,'900');assert.equal(q.non_refundable_fen,'400');assert.equal(q.refundable_fen,'500');
 assert.deepEqual(q.restrictions.map(r=>[r.kind,r.amount_fen]),[['vip_activation','400'],['invoice','200']]);
 assert.equal(q.blocked,null);assert.equal(q.manual_only,true);
 const overridden=await refundQuote(db,restricted,{override:true});assert.equal(overridden.refundable_fen,'700');assert.equal(overridden.retained_fen,'200');assert.equal(overridden.non_refundable_fen,'400');
 assert.equal(batch.get(special).refundable_fen,'0');assert.match(batch.get(special).blocked,/不支持自助/);
 assert.equal((await refundQuote(db,special,{override:true})).refundable_fen,'100');
 assert.equal(batch.get(legacy).refundable_fen,'100');assert.match(batch.get(bank).blocked,/对公退款/);assert.equal(batch.get(bank).manual_only,false);
 // A historical batch may outlive its order; the left join must not drop it.
 await db.query('DELETE FROM payment_orders WHERE id=(SELECT source_id FROM credit_packs WHERE id=$1)',[legacy]);
 assert.equal((await refundQuote(db,legacy)).refundable_fen,'100');
 assert.match(batch.get(spent).blocked,/实付已用完/);
 let split=await readCreditSplit(db,mine);assert.equal(split.refundable_fen,'1350');assert.equal(split.non_refundable_fen,'500');
 await db.query("UPDATE tax_invoices SET status='issued' WHERE id=$1",[invoice]);assert.equal((await refundQuote(db,restricted)).refundable_fen,'500');
 await db.query("UPDATE tax_invoices SET status='voided' WHERE id=$1",[invoice]);assert.equal((await refundQuote(db,restricted,{override:true})).refundable_fen,'900');
 // Invoices covering already consumed cash do not restrict a later recharge.
 await db.query('UPDATE invoice_pack_allocations SET pack_id=$2,amount_fen=100 WHERE invoice_id=$1',[invoice,spent]);
 await db.query("UPDATE tax_invoices SET status='issued',amount_fen=100 WHERE id=$1",[invoice]);
 assert.equal((await refundQuote(db,spent)).non_refundable_fen,'0');assert.equal((await refundQuote(db,legacy)).blocked,null);
 await assert.rejects(refundQuote(db,randomUUID()),{status:404});
 assert.equal((await readRefundQuotes(counted,[])).size,0);assert.equal(count,1);
}));

test('pending requests and frozen refunds, account-wide invoice gaps and unsettled calls retain blocking precedence',{skip},async()=>fixture(async(db,{mine,other,org})=>{
 const a=await pack(db,mine),b=await pack(db,mine),frozen=await pack(db,mine,{refund:randomUUID()}),bank=await pack(db,mine,{kind:'bank'});
 await pack(db,other);
 await db.query("INSERT INTO credit_refund_requests(pack_id,status) VALUES($1,'requested'),($2,'processing')",[a,b]);
 let split=await readCreditSplit(db,mine);assert.equal(split.red_fen,'300');assert.equal(split.refundable_fen,'0');
 const view=await routes(db).view();assert.equal(view.packs.find(p=>p.id===a).refund_request_status,'requested');
 assert.equal(view.packs.find(p=>p.id===b).refund_request_status,'processing');assert.match((await refundQuote(db,frozen)).blocked,/已申请退款/);
 await db.query("UPDATE credit_refund_requests SET status='rejected'");assert.equal((await readCreditSplit(db,mine)).refundable_fen,'200');
 for(const status of ['pending','awaiting_bill']){
  await db.query('INSERT INTO customer_calls(account_id,status) VALUES($1,$2)',[mine,status]);
  assert.match((await refundQuote(db,a)).blocked,/待结算/);assert.equal((await readCreditSplit(db,mine)).refundable_fen,'0');
  assert.equal((await readCreditSplit(db,other)).refundable_fen,'100');
  await db.query('DELETE FROM customer_calls');
 }
 const c=randomUUID(),i=randomUUID();await db.query("INSERT INTO customers(id,user_id) VALUES($1,'mine')",[c]);
 await db.query('INSERT INTO tax_invoices(id,customer_id,amount_fen) VALUES($1,$2,1)',[i,c]);
 await db.query("INSERT INTO customer_calls(account_id,status) VALUES($1,'pending')",[mine]);
 assert.match((await refundQuote(db,a,{override:true})).blocked,/尚未关联原单/);assert.match((await refundQuote(db,bank)).blocked,/对公退款/);
 assert.equal((await readCreditSplit(db,mine)).refundable_fen,'0');assert.equal((await readCreditSplit(db,other)).refundable_fen,'100');
 await db.query('DELETE FROM customer_calls');
 for(const status of ['rejected','voided','reversed']){
  await db.query('UPDATE tax_invoices SET status=$2 WHERE id=$1',[i,status]);assert.equal((await readCreditSplit(db,mine)).refundable_fen,'200');
 }
 const orgPack=await pack(db,org);await db.query('UPDATE customers SET user_id=NULL,organization_id=$2 WHERE id=$1',[c,org]);
 await db.query("UPDATE tax_invoices SET status='issued' WHERE id=$1",[i]);
 assert.match((await refundQuote(db,orgPack)).blocked,/尚未关联原单/);assert.equal((await readCreditSplit(db,mine)).refundable_fen,'200');
}));

test('invalid pack pagination is rejected without executing detail queries',async()=>{
 const api=routes({query:async()=>({rows:[]})});
 for(const query of [{page:'-1'},{page:'1.5'},{page:'1000000'},{page:['1']},{page_size:'0'},{page_size:'101'},{page_size:'2.5'},{page_size:['1']},{page_size:''}]){
  await assert.rejects(api.view(query),{status:400});assert.equal(api.queries.length,2,'company-wallet guard plus the account read only');
 }
});

test('pure quote formatting keeps cash integer strings and strips internal facts',()=>{
 const quote=formatRefundQuote({id:'fixture',refundable_fen:'9007199254740993',non_refundable_fen:'10',_activation:'10',_invoice:'4',_special:'0',_invoice_gap:false,_busy:false});
 assert.equal(quote.net_fen,'9007199254740993');assert.equal(quote.manual_only,true);assert.equal(quote.fee_fen,'0');
 assert.deepEqual(quote.restrictions.map(r=>r.amount_fen),['10','4']);assert.equal('_busy' in quote,false);
});
