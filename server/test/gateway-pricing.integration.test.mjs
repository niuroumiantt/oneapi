import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {customerAuth} from '../src/auth.mjs';
import {migrate} from '../src/migrate.mjs';
import {hash,token,vault} from '../src/core.mjs';
import {employeeInferenceRoutes,employeeRequest,holdYuan,settleEmployeeCalls} from '../src/employee-credit.mjs';
import {paidBackend,settleCustomerCalls} from '../src/customer-credit.mjs';
import {findOfficialModel} from '../src/official-models.mjs';

const url=process.env.TEST_GATEWAY_DATABASE_URL;
test('employee and paid gateway persist runtime prices across immediate and deferred settlement',{skip:!url},async t=>{
 assert.match(new URL(url).pathname,/_test$/);
 const pool=new pg.Pool({connectionString:url});let server;
 const oldSecret=process.env.SUPPLIER_LAB_SECRET;
 process.env.SUPPLIER_LAB_SECRET='gateway-pricing-test-only-secret-123456789';
 t.after(async()=>{
  server?.closeAllConnections();if(server)await new Promise(resolve=>server.close(resolve));await pool.end();
  if(oldSecret===undefined)delete process.env.SUPPLIER_LAB_SECRET;else process.env.SUPPLIER_LAB_SECRET=oldSecret;
 });
 const cfg={origin:'http://127.0.0.1',secret:'gateway-auth-test-only-secret-123456789',production:false,customerPaid:{enabled:true,models:['glm-5.3']}};
 await migrate(pool,customerAuth(pool,cfg,{queue:async()=>{}}));
 const owner='pricing-'+randomUUID();
 await pool.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt",disabled,"phoneOnly") VALUES($1,$1,$2,true,now(),now(),false,false)',[owner,owner+'@example.test']);
 await pool.query("INSERT INTO staff_members(subject,email,name,role,status) VALUES($1,$2,$1,'platform_admin','active')",[owner,owner+'@example.test']);
 const org=(await pool.query("INSERT INTO organizations(name,created_by) VALUES('Pricing fixture',$1) RETURNING id",[owner])).rows[0].id;
 cfg.employeeCredit={organizationId:org};
 await pool.query("INSERT INTO memberships(organization_id,user_id,role,status) VALUES($1,$2,'owner','active')",[org,owner]);
 await pool.query('INSERT INTO employee_credit_accounts(user_id,organization_id,granted_yuan) VALUES($1,$2,100)',[owner,org]);
 const employeeSecret='sf_emp_'+token(),paidSecret='sf_paid_'+token();
 await pool.query("INSERT INTO employee_api_keys(owner_id,label,secret_hash,key_hint) VALUES($1,'Fixture',$2,'fixture')",[owner,hash(employeeSecret)]);
 const account=(await pool.query('INSERT INTO billing_accounts(owner_id,cash_balance_fen,list_credit_fen) VALUES($1,10000,10000) RETURNING id',[owner])).rows[0].id;
 await pool.query("INSERT INTO credit_packs(account_id,source_kind,source_id,face_fen,cash_fen,remaining_fen) VALUES($1,'bank',$2,10000,10000,10000)",[account,randomUUID()]);
 await pool.query("INSERT INTO customer_api_keys(account_id,owner_id,label,secret_hash,key_hint,model_ids,limit_yuan) VALUES($1,$2,'Fixture',$3,'fixture',ARRAY['glm-5.3'],100)",[account,owner,hash(paidSecret)]);
 const supplier=(await pool.query("INSERT INTO supplier_lab_suppliers(name,kind,created_by) VALUES('Pricing fixture','supplier',$1) RETURNING id",[owner])).rows[0].id;
 const credential=(await pool.query("INSERT INTO supplier_lab_credentials(supplier_id,label,base_url,credential_ciphertext,credential_fingerprint,created_by) VALUES($1,'Fixture','https://kerapi.cn/v1',$2,$3,$4) RETURNING id",[supplier,vault(process.env.SUPPLIER_LAB_SECRET).seal({key:'local-upstream-fixture'}),randomUUID(),owner])).rows[0].id;
 await pool.query("INSERT INTO supplier_lab_endpoints(label,kind,base_url,model_id,credential_fingerprint,created_by,supplier_id,credential_id) VALUES('Fixture','supplier','https://kerapi.cn/v1','GLM-5.3',$1,$2,$3,$4)",[randomUUID(),owner,supplier,credential]);
 await pool.query("INSERT INTO model_catalog(id,name,listed,credit_multiplier) VALUES('glm-5.3','GLM 5.3',true,1) ON CONFLICT(id) DO UPDATE SET listed=true,credit_multiplier=1");
 await pool.query("DELETE FROM channel_states WHERE model_id='glm-5.3'");
 const sync=(await pool.query("INSERT INTO supplier_usage_syncs(credential_id,record_count,response_sha256,created_by) VALUES($1,1,'fixture',$2) RETURNING id",[credential,owner])).rows[0].id;
 const body={model:'glm-5.3',messages:[{role:'user',content:'price fixture'}],max_tokens:100};
 const counts={input:100,cached:20,output:10},rates=findOfficialModel(body.model).rates;
 let streaming=false,deferred=false,requestId,observed;
 const upstream=async()=>{
  const rows=(await pool.query(`SELECT price_snapshot,hold_yuan FROM ${observed.table} WHERE owner_id=$1 AND status='pending' ORDER BY created_at DESC LIMIT 1`,[owner])).rows;
  assert.equal(rows.length,1);observed.pending=rows[0];
  await pool.query("UPDATE model_catalog SET credit_multiplier=2 WHERE id='glm-5.3'");
  const usage={prompt_tokens:100,prompt_tokens_details:{cached_tokens:20},completion_tokens:10};
  return streaming?new Response('data: '+JSON.stringify({choices:[],...(deferred?{}:{usage})})+'\n\ndata: [DONE]\n\n',{headers:{'x-request-id':requestId,'content-type':'text/event-stream'}}):Response.json({choices:[],usage},{headers:{'x-request-id':requestId}});
 };
 const app=express();
 employeeInferenceRoutes(app,pool,cfg,upstream);
 employeeInferenceRoutes(app,pool,cfg,upstream,undefined,undefined,paidBackend(pool,cfg));
 app.use((error,_req,res,next)=>{if(res.headersSent)return next(error);res.status(error.status||500).json({error:error.message});});
 server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
 const base='http://127.0.0.1:'+server.address().port;
 for(const [kind,secret,table,settle] of [['employee',employeeSecret,'employee_calls',settleEmployeeCalls],['paid',paidSecret,'customer_calls',settleCustomerCalls]]){
  for(const mode of ['json','stream','deferred'])await t.test(kind+' '+mode,async()=>{
   const multiplier=mode==='stream'?0.75:0.5;
   await pool.query("UPDATE model_catalog SET credit_multiplier=$1 WHERE id='glm-5.3'",[multiplier]);
   streaming=mode!=='json';deferred=mode==='deferred';requestId='pricing-'+randomUUID();observed={table};
   const response=await fetch(base+'/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify({...body,stream:streaming})});
   const text=await response.text();assert.equal(response.status,200,text);
   assert.equal(observed.pending.price_snapshot.credit_multiplier,multiplier);
   assert.equal(observed.pending.price_snapshot.multiplier,multiplier);
   assert.equal(observed.pending.hold_yuan,holdYuan(rates,employeeRequest(body),multiplier));
   const read=async()=>(await pool.query(`SELECT * FROM ${table} WHERE upstream_request_id=$1`,[requestId])).rows[0];
   let row=await read();assert.equal(row.status,deferred?'awaiting_bill':'settled');
   if(deferred){
    await pool.query('INSERT INTO supplier_usage_records(credential_id,request_id,model_id,occurred_at,evidence,sync_id) VALUES($1,$2,$3,now(),$4,$5)',[credential,requestId,'GLM-5.3',{type:2,quota:1,input_tokens:100,cached_input_tokens:20,output_tokens:10},sync]);
    await settle(pool);row=await read();assert.equal(row.settlement_source,'supplier_tokens');
   }
   assert.equal(row.status,'settled');assert.equal(row.price_snapshot.multiplier,multiplier);
   assert.equal(row.charged_yuan,holdYuan(rates,counts,multiplier));
   const balance=async()=>kind==='employee'?(await pool.query('SELECT spent_yuan::text AS balance FROM employee_credit_accounts WHERE user_id=$1',[owner])).rows[0].balance:(await pool.query('SELECT list_credit_fen::text AS balance FROM billing_accounts WHERE id=$1',[account])).rows[0].balance;
   const before=await balance();await settle(pool);assert.equal(await balance(),before);
  });
 }
});
