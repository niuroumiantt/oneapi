import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {customerAuth} from '../src/auth.mjs';
import {migrate} from '../src/migrate.mjs';
import {promoFunnelRoutes} from '../src/promo-funnel.mjs';

const url=process.env.STAFF_SCOPE_TEST_DATABASE_URL;

test('promotion funnel counts visits, new sign-ups and payments per employee',{skip:!url},async t=>{
 assert.match(new URL(url).pathname,/_test$/);
 const oldSecret=process.env.SUPPLIER_LAB_SECRET;process.env.SUPPLIER_LAB_SECRET='promo-funnel-test-secret-1234567890123';
 t.after(()=>{if(oldSecret===undefined)delete process.env.SUPPLIER_LAB_SECRET;else process.env.SUPPLIER_LAB_SECRET=oldSecret;});
 const pool=new pg.Pool({connectionString:url});let server;
 t.after(async()=>{server?.closeAllConnections();if(server)await new Promise(r=>server.close(r));await pool.end();});
 const cfg={origin:'http://127.0.0.1',secret:'promo-funnel-test-secret-1234567890123',production:false};
 await migrate(pool,customerAuth(pool,cfg,{queue:async()=>{throw Error('No real mail');}}));
 const tag=randomUUID().slice(0,8),alice='alice-'+tag,bob='bob-'+tag,boss='boss-'+tag;
 for(const [subject,role] of [[alice,'operations'],[bob,'operations'],[boss,'platform_admin']])await pool.query("INSERT INTO staff_members(subject,email,name,role,status,permissions) VALUES($1,$2,$1,$3,'active',$4)",[subject,subject+'@example.test',role,role==='operations'?['business']:[]]);
 const fresh='fresh-'+tag,stale='stale-'+tag;
 await pool.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt",disabled,"phoneOnly") VALUES($1,$1,$2,true,now(),now(),false,false)',[fresh,fresh+'@example.test']);
 await pool.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt",disabled,"phoneOnly") VALUES($1,$1,$2,true,now()-interval \'30 days\',now(),false,false)',[stale,stale+'@example.test']);
 // Codes are generated per run so a previous run in the same database never collides.
 const letters='ABCDEFGHJKLMNPQRSTUVWXYZ',word=()=>Array.from({length:7},()=>letters[Math.floor(Math.random()*letters.length)]).join('');
 const directCode='G'+word(),inviteCode='INV'+tag.toUpperCase().replace(/[^A-Z0-9]/g,'X');
 await pool.query(`INSERT INTO discount_grants(name,audience,customer_price_percent,starts_at,ends_at,reason,status,created_by,promo_code,business_line)
  VALUES('漏斗测试','all',50,now(),now()+interval '30 days','test','active',$1,$2,'direct')`,[alice,directCode]);
 await pool.query('INSERT INTO vip_invite_codes(code,max_uses,created_by) VALUES($1,5,$2)',[inviteCode,alice]);

 const app=express();app.use(express.json());
 const customer=async(req,res,next)=>{req.customer=(await pool.query('SELECT * FROM "user" WHERE id=$1',[req.headers['x-user']])).rows[0];if(!req.customer)return res.status(401).json({error:'login'});next();};
 const staff=async(req,res,next)=>{req.staff=(await pool.query('SELECT * FROM staff_members WHERE subject=$1',[req.headers['x-staff']])).rows[0];if(!req.staff)return res.status(401).json({error:'staff'});next();};
 promoFunnelRoutes(app,pool,customer,staff);
 app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
 server=await new Promise(r=>{const s=app.listen(0,'127.0.0.1',()=>r(s));});const base='http://127.0.0.1:'+server.address().port;
 const post=async(path,body,headers={})=>{const res=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});return {status:res.status,data:res.status===204?null:await res.json().catch(()=>null)};};
 const funnel=async(subject,period='all')=>(await (await fetch(base+'/api/staff/business/funnel?period='+period,{headers:{'x-staff':subject}})).json());
 const visitor=()=>randomUUID().replaceAll('-','');

 await t.test('a visit is recorded once per visitor and day, and unknown codes look the same',async()=>{
  const v=visitor();
  assert.equal((await post('/api/public/promo-touch',{code:directCode,visitor:v})).status,204);
  assert.equal((await post('/api/public/promo-touch',{code:directCode,visitor:v})).status,204);
  assert.equal((await post('/api/public/promo-touch',{code:'ZZZZZZZZ',visitor:visitor()})).status,204);
  assert.equal((await post('/api/public/promo-touch',{code:directCode,visitor:'not-a-visitor'})).status,400);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM promo_touches WHERE code=$1',[directCode])).rows[0].n,1);
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM promo_touches WHERE code='ZZZZZZZZ'")).rows[0].n,0);
 });

 await t.test('only a brand-new account is attached, and only once',async()=>{
  const v=visitor();
  await post('/api/public/promo-touch',{code:directCode,visitor:v});
  assert.deepEqual((await post('/api/promo/attach',{code:directCode,visitor:v},{'x-user':stale})).data,{attached:false});
  assert.deepEqual((await post('/api/promo/attach',{code:directCode,visitor:v},{'x-user':fresh})).data,{attached:true});
  assert.deepEqual((await post('/api/promo/attach',{code:directCode,visitor:visitor()},{'x-user':fresh})).data,{attached:false});
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM promo_touches WHERE user_id=$1',[fresh])).rows[0].n,1);
 });

 await t.test('the owner sees the funnel; another employee does not; the boss sees all',async()=>{
  const mine=await funnel(alice);
  assert.equal(mine.customer.visitors,2);assert.equal(mine.customer.registered,1);assert.equal(mine.customer.paid,0);
  assert.equal((await funnel(bob)).customer.visitors,0);
  assert.ok((await funnel(boss)).customer.visitors>=2);
  assert.deepEqual(mine.by_code[directCode],{visitors:2,registered:1,paid:0},'every code can be followed on its own');
 });

 await t.test('the boss can open one employee funnel; others cannot widen theirs',async()=>{
  const as=async(subject,query)=>(await fetch(base+'/api/staff/business/funnel?period=all&'+query,{headers:{'x-staff':subject}}));
  assert.equal((await (await as(boss,'owner='+alice)).json()).customer.visitors,2);
  assert.equal((await (await as(boss,'owner='+bob)).json()).customer.visitors,0);
  assert.equal((await (await as(boss,'owner=self')).json()).customer.visitors,0);
  assert.ok((await (await as(boss,'owner=all')).json()).customer.visitors>=2);
  assert.equal((await as(boss,'owner=nobody-'+tag)).status,404);
  assert.equal((await (await as(bob,'owner='+alice)).json()).customer.visitors,0);
 });

 await t.test('a payment by the attached account moves the funnel to paid',async()=>{
  const account=(await pool.query('INSERT INTO billing_accounts(owner_id) VALUES($1) RETURNING id',[fresh])).rows[0].id;
  await pool.query("INSERT INTO payment_orders(out_trade_no,account_id,created_by,provider,amount_fen,face_fen,idempotency_key,expires_at,status,paid_at,provider_trade_no) VALUES($1,$2,$3,'alipay_f2f',1000,2000,$4,now(),'paid',now(),$5)",['T'+tag,account,fresh,'K'+tag,'P'+tag]);
  assert.equal((await funnel(alice)).customer.paid,1);
 });

 await t.test('an invite link counts its visits, with applications read from the VIP records',async()=>{
  await post('/api/public/promo-touch',{code:inviteCode,visitor:visitor()});
  const result=await funnel(alice);
  assert.equal(result.vip_invite.visitors,1);assert.equal(result.vip_invite.registered,0);
  assert.equal((await funnel(bob)).vip_invite.visitors,0);
 });
});
