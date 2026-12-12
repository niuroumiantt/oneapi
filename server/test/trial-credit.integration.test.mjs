import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {customerAuth} from '../src/auth.mjs';
import {migrate} from '../src/migrate.mjs';
import {trialCreditRoutes} from '../src/trial-credit.mjs';
import {prepareCredit,visibleCredit,cleanExpiredCredit,allocateCredit,fenUnits} from '../src/credit-pack-balances.mjs';

const url=process.env.STAFF_SCOPE_TEST_DATABASE_URL;

test('trial credit: sales ask, the boss approves, a free pack appears and expires',{skip:!url},async t=>{
 assert.match(new URL(url).pathname,/_test$/);
 const oldSecret=process.env.SUPPLIER_LAB_SECRET;process.env.SUPPLIER_LAB_SECRET='trial-credit-test-secret-12345678901234';
 t.after(()=>{if(oldSecret===undefined)delete process.env.SUPPLIER_LAB_SECRET;else process.env.SUPPLIER_LAB_SECRET=oldSecret;});
 const pool=new pg.Pool({connectionString:url});let server;
 t.after(async()=>{server?.closeAllConnections();if(server)await new Promise(r=>server.close(r));await pool.end();});
 const cfg={origin:'http://127.0.0.1',secret:'trial-credit-test-secret-12345678901234',production:false};
 await migrate(pool,customerAuth(pool,cfg,{queue:async()=>{throw Error('No real mail');}}));
 const tag=randomUUID().slice(0,8),alice='alice-'+tag,bob='bob-'+tag,boss='boss-'+tag;
 for(const [subject,role] of [[alice,'operations'],[bob,'operations'],[boss,'platform_admin']])await pool.query("INSERT INTO staff_members(subject,email,name,role,status,permissions) VALUES($1,$2,$1,$3,'active',$4)",[subject,subject+'@example.test',role,role==='operations'?['business']:[]]);
 const mine='mine-'+tag,theirs='theirs-'+tag,payer='payer-'+tag,second='second-'+tag;
 for(const u of [mine,theirs,payer,second])await pool.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt",disabled,"phoneOnly") VALUES($1,$1,$2,true,now(),now(),false,false)',[u,u+'@example.test']);
 const touch=(user,owner,code)=>pool.query("INSERT INTO promo_touches(kind,code,owner_subject,visitor,user_id,attached_at) VALUES('direct',$1,$2,$3,$4,now())",[code,owner,randomUUID().replaceAll('-',''),user]);
 await touch(mine,alice,'AAAAAAAA');await touch(theirs,bob,'BBBBBBBB');await touch(payer,alice,'AAAAAAAA');await touch(second,alice,'AAAAAAAA');
 const paidAccount=(await pool.query('INSERT INTO billing_accounts(owner_id) VALUES($1) RETURNING id',[payer])).rows[0].id;
 await pool.query("INSERT INTO payment_orders(out_trade_no,account_id,created_by,provider,amount_fen,face_fen,idempotency_key,expires_at,status,paid_at,provider_trade_no) VALUES($1,$2,$3,'alipay_f2f',1000,1000,$4,now(),'paid',now(),$5)",['T'+tag,paidAccount,payer,'K'+tag,'P'+tag]);

 const app=express();app.use(express.json());
 const staff=async(req,res,next)=>{req.staff=(await pool.query('SELECT * FROM staff_members WHERE subject=$1',[req.headers['x-staff']])).rows[0];req.actor={kind:'staff',id:req.staff.subject};next();};
 trialCreditRoutes(app,pool,staff);
 app.use((err,req,res,next)=>{if(!err.status)console.error('ERR',err.message);res.status(err.status||500).json({error:err.message})});
 server=await new Promise(r=>{const s=app.listen(0,'127.0.0.1',()=>r(s));});const base='http://127.0.0.1:'+server.address().port;
 const call=async(path,who,body)=>{const res=await fetch(base+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','x-staff':who},body:body?JSON.stringify(body):undefined});return {status:res.status,data:await res.json().catch(()=>null)};};
 let trialId;

 await t.test('sales see only their own unpaid sign-ups as candidates',async()=>{
  const list=await call('/api/staff/business/trials',alice);
  assert.equal(list.status,200);
  assert.deepEqual(list.data.prospects.map(p=>p.user_id).sort(),[mine,second].sort());
  assert.deepEqual(list.data.offer,{face_fen:500,days:7});
 });

 await t.test('a request needs the requester\'s own sign-up, an unpaid customer and no earlier trial',async()=>{
  assert.equal((await call('/api/staff/business/trials',alice,{user_id:theirs,reason:'x'})).status,403);
  assert.equal((await call('/api/staff/business/trials',alice,{user_id:payer,reason:'x'})).status,409);
  assert.equal((await call('/api/staff/business/trials',alice,{user_id:mine})).status,400);
  const made=await call('/api/staff/business/trials',alice,{user_id:mine,reason:'想先试试 GLM'});
  assert.equal(made.status,201);trialId=made.data.id;
  assert.equal((await call('/api/staff/business/trials',alice,{user_id:mine,reason:'again'})).status,409);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM credit_packs WHERE source_kind=$1 AND source_id=$2',['trial',trialId])).rows[0].n,0,'asking never gives credit');
 });

 await t.test('only the boss decides; the other employee cannot even see the request',async()=>{
  assert.equal((await call(`/api/staff/business/trials/${trialId}/decision`,alice,{action:'approve'})).status,403);
  assert.equal((await call('/api/staff/business/trials',bob)).data.trials.length,0);
  assert.ok((await call('/api/staff/business/trials',boss)).data.trials.some(row=>row.id===trialId));
 });

 await t.test('approval adds a free pack of ¥5 that can be spent and is counted once',async()=>{
  assert.equal((await call(`/api/staff/business/trials/${trialId}/decision`,boss,{action:'approve'})).status,200);
  assert.equal((await call(`/api/staff/business/trials/${trialId}/decision`,boss,{action:'approve'})).status,409);
  const pack=(await pool.query("SELECT * FROM credit_packs WHERE source_kind='trial' AND source_id=$1",[trialId])).rows[0];
  assert.equal(String(pack.face_fen),'500');assert.equal(String(pack.cash_fen),'0');assert.ok(pack.gift_expires_at>new Date(Date.now()+6*864e5)&&pack.gift_expires_at<new Date(Date.now()+8*864e5));
  const account=(await pool.query('SELECT * FROM billing_accounts WHERE owner_id=$1',[mine])).rows[0];
  assert.equal(Number(account.list_credit_fen),500);assert.equal(Number(account.cash_balance_fen),0);
  const state=await prepareCredit(pool,account.id);
  assert.equal(visibleCredit(state).available_fen,'500.0000000000');
  const plan=allocateCredit(state,'any-model',fenUnits('120'));
  assert.equal(plan.shortfall,0n);
  const taken=[...plan.allocations.values()][0];assert.equal(taken.paid,0n);assert.equal(taken.gift,fenUnits('120'));
 });

 await t.test('an unspent trial is forfeited at expiry and the account total follows',async()=>{
  const account=(await pool.query('SELECT id FROM billing_accounts WHERE owner_id=$1',[mine])).rows[0].id;
  await pool.query("UPDATE credit_packs SET gift_expires_at=now()-interval '1 minute' WHERE source_kind='trial' AND source_id=$1",[trialId]);
  const state=await prepareCredit(pool,account);
  assert.equal(await cleanExpiredCredit(pool,state),'500.0000000000');
  assert.equal(Number((await pool.query('SELECT list_credit_fen FROM billing_accounts WHERE id=$1',[account])).rows[0].list_credit_fen),0);
  assert.equal(visibleCredit(await prepareCredit(pool,account)).available_fen,'0.0000000000');
 });

 await t.test('a rejected request leaves no credit and may be asked again',async()=>{
  const made=await call('/api/staff/business/trials',alice,{user_id:second,reason:'展会客户'});
  assert.equal((await call(`/api/staff/business/trials/${made.data.id}/decision`,boss,{action:'reject'})).status,400,'a rejection needs a reason');
  assert.equal((await call(`/api/staff/business/trials/${made.data.id}/decision`,boss,{action:'reject',note:'先看看用量'})).status,200);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM billing_accounts WHERE owner_id=$1',[second])).rows[0].n,0);
  assert.equal((await call('/api/staff/business/trials',alice,{user_id:second,reason:'补充说明后再次申请'})).status,201);
 });
});
