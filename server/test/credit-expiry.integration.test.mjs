import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import express from 'express';
import {customerAuth} from '../src/auth.mjs';
import {migrate} from '../src/migrate.mjs';
import {transaction} from '../src/core.mjs';
import {paidBackend,customerCreditRoutes} from '../src/customer-credit.mjs';
import {settlePaidCall,expirePackGifts} from '../src/pack-ledger.mjs';
import {prepareCredit,visibleCredit} from '../src/credit-pack-balances.mjs';
import {readRefundQuote} from '../src/refund-read.mjs';

const url=process.env.TEST_CREDIT_EXPIRY_DATABASE_URL;
test('durable per-pack expiry protection on PostgreSQL',{skip:!url},async t=>{
 assert.match(new URL(url).pathname,/_test$/);
 const pool=new pg.Pool({connectionString:url,max:8});
 t.after(()=>pool.end());
 const cfg={origin:'http://127.0.0.1',secret:'expiry-integration-auth-secret-123456789',production:false,customerPaid:{enabled:true,models:['a','b'],usagePrices:{a:5000,b:10000}}};
 await migrate(pool,customerAuth(pool,cfg,{queue:async()=>{}}));
 const backend=paidBackend(pool,cfg);
 const query=async(sql,args=[])=>(await pool.query(sql,args)).rows;
 async function fixture(){
  const owner='expiry-'+randomUUID();
  await query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt",disabled,"phoneOnly") VALUES($1,$1,$2,true,now(),now(),false,false)',[owner,owner+'@example.test']);
  const [a]=await query('INSERT INTO billing_accounts(owner_id) VALUES($1) RETURNING id',[owner]);
  const [k]=await query("INSERT INTO customer_api_keys(account_id,owner_id,label,secret_hash,key_hint,model_ids,limit_yuan) VALUES($1,$2,'Expiry',$3,'expiry',ARRAY['a','b'],100000) RETURNING id",[a.id,owner,randomUUID()]);
  return {account:a.id,owner,key:{account_id:a.id,key_id:k.id,owner_id:owner,organization_id:null,limit_yuan:'100000'}};
 }
 async function pack(f,{face=200,cash=100,remaining=face,paid=0,booked=0,model=null,created='-2 days',expires='2 days'}={}){
  const [p]=await query(`INSERT INTO credit_packs(account_id,source_kind,source_id,face_fen,cash_fen,remaining_fen,consumed_paid_fen,consumed_cash_fen,model_id,model_cost_bps,created_at,gift_expires_at)
   VALUES($1,'bank',$2,$3,$4,$5,$6,$7,$8,3500,clock_timestamp()+$9::interval,clock_timestamp()+$10::interval) RETURNING id`,[f.account,randomUUID(),face,cash,remaining,paid,booked,model,created,expires]);
  await query('UPDATE billing_accounts SET list_credit_fen=list_credit_fen+$2::numeric,cash_balance_fen=cash_balance_fen+$3::bigint WHERE id=$1',[f.account,remaining,String(BigInt(cash)-BigInt(booked))]);
  return p.id;
 }
 const reserve=(f,hold,model='b')=>backend.reserve({key:f.key,model:{id:model,rates:{},multiplier:1},route:{credentialId:null},hold,origin:{client:'expiry-test'}});
 const settle=(id,amount)=>settlePaidCall(pool,id,amount,{input:1,cached:0,output:1},'official_price',null,1);
 const expire=id=>query("UPDATE credit_packs SET gift_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[id]);
 const balance=id=>query('SELECT remaining_fen::text,consumed_paid_fen::text,consumed_cash_fen::text,removed_face_fen::text FROM credit_packs WHERE id=$1',[id]).then(r=>r[0]);
 const call=id=>query('SELECT * FROM customer_calls WHERE id=$1',[id]).then(r=>r[0]);
 const visible=f=>transaction(pool,async db=>{await db.query('SELECT id FROM billing_accounts WHERE id=$1 FOR UPDATE',[f.account]);return visibleCredit(await prepareCredit(db,f.account));});
 async function legacy(f,hold,{model='b',created='-1 day',snapshot={}}={}){
  return (await query(`INSERT INTO customer_calls(account_id,key_id,owner_id,model_id,price_snapshot,status,hold_yuan,created_at)
   VALUES($1,$2,$3,$4,$5,'pending',$6,clock_timestamp()+$7::interval) RETURNING id`,[f.account,f.key.key_id,f.owner,model,snapshot,hold,created]))[0].id;
 }
 await t.test('100 backfills exact principal idempotently without rewriting booked cash',async()=>{
  const f=await fixture(),shared=await pack(f,{face:100,cash:50,remaining:'99.4',paid:0,booked:0}),model=await pack(f,{face:100,cash:50,remaining:'98.2',paid:0,booked:1,model:'a'});
  await query('ALTER TABLE credit_packs ALTER COLUMN consumed_paid_fen DROP NOT NULL');
  await query('UPDATE credit_packs SET consumed_paid_fen=NULL WHERE id=ANY($1::uuid[])',[[shared,model]]);
  const migration=await readFile(new URL('../migrations/100_credit_pack_reservations.sql',import.meta.url),'utf8');
  await query(migration);
  assert.equal((await balance(shared)).consumed_paid_fen,'0.6000000000');
  assert.equal((await balance(model)).consumed_paid_fen,'0.9000000000');
  assert.equal((await balance(model)).consumed_cash_fen,'1');
  await query(migration);
  assert.equal((await balance(model)).consumed_paid_fen,'0.9000000000');
  assert.equal((await balance(model)).consumed_cash_fen,'1');
 });
 await t.test('model-pack backfill preserves principal-only usage after gift expiry',async()=>{
  const f=await fixture(),p=await pack(f,{face:200,cash:100,remaining:30,paid:0,booked:70,model:'a',expires:'-1 day'});
  await query('ALTER TABLE credit_packs ALTER COLUMN consumed_paid_fen DROP NOT NULL');
  await query('UPDATE credit_packs SET removed_face_fen=50,consumed_paid_fen=NULL WHERE id=$1',[p]);
  await query('UPDATE billing_accounts SET total_spent_fen=70 WHERE id=$1',[f.account]);
  await query(await readFile(new URL('../migrations/100_credit_pack_reservations.sql',import.meta.url),'utf8'));
  assert.equal((await balance(p)).consumed_paid_fen,'70.0000000000');assert.equal((await balance(p)).consumed_cash_fen,'70');
  const id=await reserve(f,'0.3','a');await settle(id,'0.3');
  const exhausted=await balance(p);
  assert.equal(exhausted.remaining_fen,'0.0000000000');assert.equal(exhausted.consumed_paid_fen,'100.0000000000');assert.equal(exhausted.consumed_cash_fen,'100');
  assert.equal((await readRefundQuote(pool,p)).refundable_fen,'0');
  const [account]=await query('SELECT cash_balance_fen::text,total_spent_fen::text FROM billing_accounts WHERE id=$1',[f.account]);
  assert.deepEqual(account,{cash_balance_fen:'0',total_spent_fen:'100'});
  await migrate(pool,customerAuth(pool,cfg,{queue:async()=>{}}));assert.deepEqual(await balance(p),exhausted);
 });
 await t.test('expired free gifts reject immediately without cleanup; status does not show raw list balance',async()=>{
  const f=await fixture();await pack(f,{remaining:100,paid:100,booked:100,expires:'-1 second'});
  await assert.rejects(reserve(f,'0.01'),e=>e.status===402);
  assert.equal((await visible(f)).list_credit_fen,'0.0000000000');
  assert.equal((await query('SELECT list_credit_fen::text AS n FROM billing_accounts WHERE id=$1',[f.account]))[0].n,'100.0000000000');
  const app=express();customerCreditRoutes(app,pool,{origin:'http://local'},(req,_res,next)=>{req.customer={id:f.owner};next();});
  const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  try{const response=await fetch(`http://127.0.0.1:${server.address().port}/api/customer-credit/status`);assert.equal(response.status,200);const body=await response.json();assert.equal(body.list_credit_fen,'0.0000000000');assert.equal(body.unallocated_fen,'0');}
  finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
 });
 for(const [amount,charged,left] of [['0.5','0.500000000000','50.0000000000'],['1','1.000000000000','0.0000000000'],['1.5','1.000000000000','0.0000000000']])await t.test('reserved gift survives expiry, actual '+amount,async()=>{
  const f=await fixture(),p=await pack(f,{remaining:100,paid:100,booked:100});const id=await reserve(f,'1');
  await expire(p);await expirePackGifts(pool);assert.equal((await balance(p)).remaining_fen,'100.0000000000');
  await settle(id,amount);assert.equal((await call(id)).charged_yuan,charged);assert.equal((await balance(p)).remaining_fen,left);
  const before=await balance(p);await settle(id,amount);assert.deepEqual(await balance(p),before);
  await expirePackGifts(pool);assert.equal((await balance(p)).remaining_fen,'0.0000000000');
 });
 await t.test('actual beyond hold can use fresh principal, never free expired gift; merges each pack once',async()=>{
  const f=await fixture(),p=await pack(f);const id=await reserve(f,'1.5');await expire(p);
  await pack(f,{face:10,cash:10});await settle(id,'2');
  assert.equal((await call(id)).charged_yuan,'1.600000000000');
  assert.equal((await balance(p)).remaining_fen,'50.0000000000');
  assert.equal((await query('SELECT count(*)::int AS n FROM credit_consumptions WHERE call_id=$1 AND pack_id=$2',[id,p]))[0].n,1);
 });
 await t.test('legacy open calls backfill in time/id order, protect only original eligible packs, and block oversubscribed reserve',async()=>{
  const f=await fixture(),p=await pack(f,{remaining:100,paid:100,booked:100,expires:'-1 hour'});
  const first=await legacy(f,'0.6',{created:'-2 hours'}),second=await legacy(f,'0.6',{created:'-90 minutes'});
  const future=await pack(f,{face:100,cash:100,created:'-30 minutes'});
  await assert.rejects(reserve(f,'0.01'),e=>e.code==='credit_reservation_shortfall'||e.message.includes('历史调用预占不足'));
  assert.equal((await call(first)).pack_reservation_version,1);
  assert.equal((await call(second)).reservation_shortfall_fen,'20.0000000000');
  assert.equal((await query('SELECT count(*)::int AS n FROM customer_call_pack_reservations WHERE pack_id=$1',[future]))[0].n,0);
  assert.equal((await query('SELECT sum(gift_fen)::text AS n FROM customer_call_pack_reservations WHERE pack_id=$1',[p]))[0].n,'100.0000000000');
  await expirePackGifts(pool);assert.equal((await balance(p)).remaining_fen,'100.0000000000');
  await settle(first,'0.6');await query("UPDATE customer_calls SET status='failed' WHERE id=$1",[second]);
  await reserve(f,'0.1');
 });
 await t.test('legacy call after gift expiration cannot acquire expired gift',async()=>{
  const f=await fixture();await pack(f,{remaining:100,paid:100,booked:100,expires:'-2 hours'});
  const id=await legacy(f,'1',{created:'-1 hour'});const view=await visible(f);
  assert.equal(view.reservation_shortfalls[0].call_id,id);assert.equal(view.held_fen,'0.0000000000');
  await settle(id,'1');assert.equal((await call(id)).charged_yuan,'0.000000000000');
 });
 await t.test('different model prices reserve concurrently and settle out of order with frozen wallet rates',async()=>{
  const f=await fixture(),p=await pack(f,{face:150,cash:150});
  const [a,b]=await Promise.all([reserve(f,'1','a'),reserve(f,'1','b')]);
  const holds=await query('SELECT call_id,(paid_fen+gift_fen)::text AS n FROM customer_call_pack_reservations WHERE pack_id=$1',[p]);
  assert.equal(holds.find(h=>h.call_id===a).n,'50.0000000000');assert.equal(holds.find(h=>h.call_id===b).n,'100.0000000000');
  const view=await visible(f);assert.equal(view.list_credit_fen,'150.0000000000');assert.equal(view.held_fen,'150.0000000000');assert.equal(view.unallocated_fen,'0');
  await assert.rejects(reserve(f,'0.01'),e=>e.status===402);
  cfg.customerPaid.usagePrices.a=9000;cfg.customerPaid.usagePrices.b=3000;
  try{await settle(b,'2');await settle(a,'1');}finally{cfg.customerPaid.usagePrices.a=5000;cfg.customerPaid.usagePrices.b=10000;}
  assert.equal((await call(b)).charged_yuan,'1.000000000000');assert.equal((await call(a)).charged_yuan,'1.000000000000');
  assert.equal((await balance(p)).consumed_cash_fen,'150');assert.equal((await balance(p)).remaining_fen,'0.0000000000');
  assert.equal((await query('SELECT sum(face_fen)::text AS n FROM credit_consumptions WHERE pack_id=$1',[p]))[0].n,'150.0000000000');
 });
 await t.test('shared allocation spends one recharge at a time, paid then gift; gift held by one call is protected from cleanup only',async()=>{
  const f=await fixture(),old=await pack(f,{face:200,cash:100}),young=await pack(f,{face:200,cash:100,created:'-1 day'});
  const id=await reserve(f,'2.5');
  const rows=await query('SELECT pack_id,paid_fen::text,gift_fen::text FROM customer_call_pack_reservations WHERE call_id=$1',[id]);
  assert.equal(rows.find(r=>r.pack_id===old).gift_fen,'100.0000000000');assert.equal(rows.find(r=>r.pack_id===young).paid_fen,'50.0000000000');
  await expire(old);await expire(young);await query("UPDATE customer_calls SET status='awaiting_bill' WHERE id=$1",[id]);
  await expirePackGifts(pool);assert.equal((await balance(old)).remaining_fen,'200.0000000000');assert.equal((await balance(young)).remaining_fen,'100.0000000000');
  await query("UPDATE customer_calls SET status='failed' WHERE id=$1",[id]);
  assert.equal((await visible(f)).list_credit_fen,'200.0000000000');
  await expirePackGifts(pool);const snapshot=await balance(old);await expirePackGifts(pool);assert.deepEqual(await balance(old),snapshot);
  assert.equal(snapshot.remaining_fen,'100.0000000000');assert.equal(snapshot.removed_face_fen,'100.0000000000');
  assert.equal((await query('SELECT list_credit_fen::text AS n FROM billing_accounts WHERE id=$1',[f.account]))[0].n,'200.0000000000');
 });
 for(const historical of [true,false])await t.test(`no-wallet snapshot retains FIFO paid/gift packs (${historical?'historical':'new'} reservation)`,async()=>{
  const f=await fixture(),old=await pack(f,{face:100,cash:25,created:'-3 days'}),young=await pack(f,{face:200,cash:100,created:'-2 days'});
  let id;
  if(historical){id=await legacy(f,'1.501');await visible(f);}
  else{const prices=cfg.customerPaid.usagePrices;try{cfg.customerPaid.usagePrices={};id=await reserve(f,'1.501');}finally{cfg.customerPaid.usagePrices=prices;}}
  const rows=await query('SELECT pack_id,paid_fen::text,gift_fen::text FROM customer_call_pack_reservations WHERE call_id=$1',[id]);
  assert.deepEqual(rows.find(r=>r.pack_id===old),{pack_id:old,paid_fen:'25.0000000000',gift_fen:'75.0000000000'});
  assert.deepEqual(rows.find(r=>r.pack_id===young),{pack_id:young,paid_fen:'50.1000000000',gift_fen:'0.0000000000'});
  await expire(old);await expirePackGifts(pool);await settle(id,'1.501');
  assert.equal((await balance(old)).remaining_fen,'0.0000000000');assert.equal((await balance(old)).consumed_cash_fen,'25');
  assert.equal((await balance(young)).remaining_fen,'149.9000000000');assert.equal((await balance(young)).consumed_cash_fen,'50');
  assert.equal((await call(id)).charged_yuan,'1.501000000000');
 });
 await t.test('sub-fen principal is exact and integer cash recognises only cumulative floor',async()=>{
  const f=await fixture(),p=await pack(f,{face:2,cash:1});
  for(let i=0;i<3;i++){const id=await reserve(f,'0.003');await settle(id,'0.003');}
  assert.equal((await balance(p)).consumed_paid_fen,'0.9000000000');assert.equal((await balance(p)).consumed_cash_fen,'0');
  await expire(p);assert.equal((await visible(f)).list_credit_fen,'0.1000000000');
  await assert.rejects(reserve(f,'0.001000000001'),e=>e.status===402);
  const id=await reserve(f,'0.001');await settle(id,'0.001');assert.equal((await balance(p)).consumed_cash_fen,'1');
  await expirePackGifts(pool);assert.equal((await balance(p)).remaining_fen,'0.0000000000');
 });
 await t.test('zero hold is versioned; round/trunc conversion conserves decimal wallet debit',async()=>{
  const f=await fixture(),p=await pack(f,{face:1,cash:1});
  const zero=await reserve(f,'0','a');assert.equal((await call(zero)).pack_reservation_version,1);
  assert.equal((await query('SELECT count(*)::int AS n FROM customer_call_pack_reservations WHERE call_id=$1',[zero]))[0].n,0);
  await settle(zero,'0');
  const id=await reserve(f,'0.000000000003','a');await settle(id,'0.000000000003');
  assert.equal((await query('SELECT face_fen::text AS n FROM credit_consumptions WHERE call_id=$1',[id]))[0].n,'0.0000000002');
  assert.equal((await balance(p)).remaining_fen,'0.9999999998');
 });
 await t.test('a one-unit rounded reservation is not lost to inverse truncation at settlement',async()=>{
  const f=await fixture(),p=await pack(f,{face:1,cash:1});
  cfg.customerPaid.usagePrices.a=14000;
  try{
   const id=await reserve(f,'0.000000000001','a');
   // Another pending call owns all remaining wallet units.
   const other=await reserve(f,'0.009999999999','b');
   await settle(id,'0.000000000001');assert.equal((await call(id)).charged_yuan,'0.000000000001');
   assert.equal((await balance(p)).remaining_fen,'0.9999999999');
   await settle(other,'0.009999999999');assert.equal((await balance(p)).remaining_fen,'0.0000000000');
  }finally{cfg.customerPaid.usagePrices.a=5000;}
 });
 await t.test('gift can settle before another call paid hold without recognising cash early',async()=>{
  const f=await fixture(),p=await pack(f);const paid=await reserve(f,'1'),gift=await reserve(f,'1');
  await expire(p);await settle(gift,'1');
  assert.equal((await balance(p)).consumed_paid_fen,'0.0000000000');assert.equal((await balance(p)).consumed_cash_fen,'0');
  await Promise.all([settle(paid,'1'),settle(paid,'1')]);
  assert.equal((await balance(p)).consumed_cash_fen,'100');assert.equal((await balance(p)).remaining_fen,'0.0000000000');
  assert.equal((await query("SELECT count(*)::int AS n FROM billing_ledger WHERE account_id=$1 AND kind='usage'",[f.account]))[0].n,1);
 });
 await t.test('settlement errors roll back pack, account and terminal state together',async()=>{
  const f=await fixture(),p=await pack(f);const id=await reserve(f,'1');
  await query('INSERT INTO credit_consumptions(call_id,pack_id,face_fen,cash_fen) VALUES($1,$2,1,0)',[id,p]);
  const before=await balance(p);
  await assert.rejects(settle(id,'1'),e=>e.code==='23505');assert.deepEqual(await balance(p),before);assert.equal((await call(id)).status,'pending');
  await query('DELETE FROM credit_consumptions WHERE call_id=$1',[id]);await settle(id,'1');assert.equal((await call(id)).status,'settled');
 });
 await t.test('legacy model packs stay proportional and dedicated-first, with model cost consumption intact',async()=>{
  const f=await fixture(),dedicated=await pack(f,{face:200,cash:100,model:'a'}),shared=await pack(f,{face:100,cash:100});
  const id=await reserve(f,'1','a');
  const [r]=await query('SELECT paid_fen::text,gift_fen::text FROM customer_call_pack_reservations WHERE call_id=$1',[id]);assert.deepEqual(r,{paid_fen:'50.0000000000',gift_fen:'50.0000000000'});
  await expire(dedicated);await expirePackGifts(pool);await settle(id,'1');
  assert.equal((await balance(dedicated)).consumed_paid_fen,'50.0000000000');assert.equal((await balance(dedicated)).consumed_cash_fen,'50');assert.equal((await balance(shared)).remaining_fen,'100.0000000000');
  assert.equal((await query('SELECT estimated_cost_fen::text AS n FROM credit_consumptions WHERE call_id=$1',[id]))[0].n,'35.0000000000');
 });
 await t.test('full migration replay must preserve booked cash when gift settles before reserved principal',async()=>{
  const f=await fixture(),p=await pack(f);await reserve(f,'1');const gift=await reserve(f,'1');await settle(gift,'1');
  const before=await balance(p);assert.equal(before.consumed_cash_fen,'0');
  await migrate(pool,customerAuth(pool,cfg,{queue:async()=>{}}));
  assert.deepEqual(await balance(p),before,'historical migration 076 must not rebook cash from gifted usage');
 });
 await t.test('a key limit is the cap itself, bounded by used + usable, and every key may take the whole amount',async()=>{
  const f=await fixture();await pack(f,{face:100,cash:100,remaining:100,paid:0,booked:0});
  const keys=[f.key.key_id];
  for(let n=0;n<11;n++)keys.push((await query("INSERT INTO customer_api_keys(account_id,owner_id,label,secret_hash,key_hint,model_ids,limit_yuan) VALUES($1,$2,$3,$4,'many',ARRAY['a'],0.5) RETURNING id",[f.account,f.owner,'many '+n,'hash-'+randomUUID()]))[0].id);
  const app=express();app.use(express.json());customerCreditRoutes(app,pool,{origin:'http://local'},(req,_res,next)=>{req.customer={id:f.owner};req.actor={kind:'customer',id:f.owner};next();});
  const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  const setLimit=(key,limit_yuan)=>fetch(`http://127.0.0.1:${server.address().port}/api/customer-credit/keys/${key}/limit`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({limit_yuan})});
  try{
   assert.equal((await setLimit(keys[0],'1.01')).status,409);
   for(const key of keys)assert.equal((await setLimit(key,'1.00')).status,200);
   assert.equal((await setLimit(keys[0],'0.45')).status,200);
   assert.equal(Number((await query('SELECT limit_yuan FROM customer_api_keys WHERE id=$1',[keys[0]]))[0].limit_yuan),0.45);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
 });
});
