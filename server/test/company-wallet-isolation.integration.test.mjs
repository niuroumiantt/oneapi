import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {customerAuth} from '../src/auth.mjs';
import {migrate} from '../src/migrate.mjs';
import {customerCreditRoutes} from '../src/customer-credit.mjs';
import {personalUsageRoutes} from '../src/personal-usage.mjs';
import {employeeCreditRoutes} from '../src/employee-credit.mjs';
import {configureCompanyIdentity} from '../src/company-identity.mjs';
import {comparisonAccounts} from '../src/compare-access.mjs';

const url=process.env.STAFF_SCOPE_TEST_DATABASE_URL;

test('a company account has exactly one ledger: the company allowance, never a personal wallet',{skip:!url},async t=>{
 assert.match(new URL(url).pathname,/_test$/);
 const oldSecret=process.env.SUPPLIER_LAB_SECRET;process.env.SUPPLIER_LAB_SECRET='wallet-isolation-test-secret-1234567890';
 t.after(()=>{if(oldSecret===undefined)delete process.env.SUPPLIER_LAB_SECRET;else process.env.SUPPLIER_LAB_SECRET=oldSecret;});
 const pool=new pg.Pool({connectionString:url});let server;
 t.after(async()=>{server?.closeAllConnections();if(server)await new Promise(r=>server.close(r));await pool.end();});
 const cfg={origin:'http://127.0.0.1',secret:'wallet-isolation-test-secret-1234567890',production:false};
 await migrate(pool,customerAuth(pool,cfg,{queue:async()=>{throw Error('No real mail');}}));
 const owner='owner-'+randomUUID(),member='member-'+randomUUID(),domain='domain-'+randomUUID(),shopper='shopper-'+randomUUID();
 const emails={[owner]:owner+'@example.test',[member]:member+'@example.test',[domain]:domain+'@glocalstorage.com',[shopper]:shopper+'@example.test'};
 for(const id of Object.keys(emails))await pool.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt",disabled,"phoneOnly") VALUES($1,$1,$2,true,now(),now(),false,false)',[id,emails[id]]);
 const org=(await pool.query("INSERT INTO organizations(name,created_by) VALUES('Wallet isolation test',$1) RETURNING id",[owner])).rows[0].id;
 cfg.employeeCredit={organizationId:org};configureCompanyIdentity(cfg);
 await pool.query("INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner')",[org,owner]);
 await pool.query("INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'member')",[org,member]);
 const app=express();app.use(express.json());
 const customer=async(req,res,next)=>{req.customer=(await pool.query('SELECT * FROM "user" WHERE id=$1',[req.headers['x-user']])).rows[0];req.actor={kind:'customer',id:req.customer.id};next();};
 customerCreditRoutes(app,pool,cfg,customer);personalUsageRoutes(app,pool,customer);employeeCreditRoutes(app,pool,cfg,customer);
 app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message,code:err.code}));
 server=await new Promise(r=>{const s=app.listen(0,'127.0.0.1',()=>r(s));});const base='http://127.0.0.1:'+server.address().port;
 const call=async(path,user,body)=>{const res=await fetch(base+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','x-user':user},body:body?JSON.stringify(body):undefined});return {status:res.status,data:await res.json()};};

 await t.test('company members and company-domain accounts cannot open or provision a personal wallet',async()=>{
  for(const user of [member,domain]){
   const wallet=await call('/api/customer-credit/status',user);
   assert.equal(wallet.status,403);assert.equal(wallet.data.code,'company_account_no_wallet');
  }
  const wallets=(await pool.query('SELECT count(*)::int AS n FROM billing_accounts WHERE owner_id=ANY($1)',[[member,domain]])).rows[0].n;
  assert.equal(wallets,0,'no personal wallet row may be created for a company account');
 });

 await t.test('a company member reads the company allowance and company usage',async()=>{
  const status=await call('/api/employee-credit/status',member);
  assert.equal(status.status,200);assert.equal(status.data.enabled,true);assert.equal(status.data.organization_id,org);
  for(const path of ['/api/employee-credit/usage?period=month','/api/employee-credit/usage/calls?period=month','/api/employee-credit/usage/chart']){
   const result=await call(path,member);assert.equal(result.status,200,path+' '+JSON.stringify(result.data));
  }
 });

 await t.test('company usage is closed to people outside the company',async()=>{
  for(const path of ['/api/employee-credit/usage?period=month','/api/employee-credit/usage/calls','/api/employee-credit/usage/chart'])assert.equal((await call(path,shopper)).status,403);
 });

 await t.test('an ordinary personal account keeps its own wallet',async()=>{
  const wallet=await call('/api/customer-credit/status',shopper);
  assert.equal(wallet.status,200);assert.ok(wallet.data.account_id);
 });

 await t.test('old personal credit on a company account is unreachable by comparison',async()=>{
  const account=(await pool.query("INSERT INTO billing_accounts(owner_id,cash_balance_fen,list_credit_fen) VALUES($1,500,1000) RETURNING id",[member])).rows[0].id;
  await pool.query("INSERT INTO credit_packs(account_id,source_kind,source_id,face_fen,cash_fen,remaining_fen) VALUES($1,'payment',$2,1000,500,1000)",[account,randomUUID()]);
  const accounts=await comparisonAccounts(pool,member,cfg);
  assert.ok(!accounts.some(a=>a.kind==='purchased'),JSON.stringify(accounts));
 });
});
