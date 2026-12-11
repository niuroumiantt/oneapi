import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {customerAuth} from '../src/auth.mjs';
import {migrate} from '../src/migrate.mjs';
import {organizationRoutes} from '../src/organizations.mjs';
import {staffCompanyRoutes} from '../src/staff-company.mjs';
import {staffApiRoutes} from '../src/staff-api.mjs';
import {reclaimSettledCredit} from '../src/company-credit.mjs';
import {enforceStaffSurface} from '../src/staff-policy.mjs';
const url=process.env.STAFF_SCOPE_TEST_DATABASE_URL;
test('owner invites, approves, suspends, restores, removes and readmits employees with conserved company allowance',{skip:!url},async t=>{
 assert.match(new URL(url).pathname,/_test$/);
 const oldSecret=process.env.SUPPLIER_LAB_SECRET;process.env.SUPPLIER_LAB_SECRET='lifecycle-test-only-secret-1234567890';
 t.after(()=>{if(oldSecret===undefined)delete process.env.SUPPLIER_LAB_SECRET;else process.env.SUPPLIER_LAB_SECRET=oldSecret;});
 const pool=new pg.Pool({connectionString:url});let server;
 t.after(async()=>{server?.closeAllConnections();if(server)await new Promise(r=>server.close(r));await pool.end();});
 const cfg={origin:'http://127.0.0.1',secret:'employee-lifecycle-test-secret-1234567890',production:false};
 await migrate(pool,customerAuth(pool,cfg,{queue:async()=>{throw Error('No real mail');}}));
 const owner='owner-'+randomUUID(),employee='member-'+randomUUID(),outsider='other-'+randomUUID();
 for(const id of [owner,employee,outsider]){
  await pool.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt",disabled,"phoneOnly") VALUES($1,$1,$2,true,now(),now(),false,false)',[id,id+'@example.test']);
  await pool.query("INSERT INTO staff_members(subject,email,name,role,status) VALUES($1,$2,$1,$3,'active')",[id,id+'@example.test',id===owner?'platform_admin':'operations']);
 }
 const staffState=async subject=>({
  member:(await pool.query('SELECT * FROM staff_members WHERE subject=$1',[subject])).rows[0],
  sessions:(await pool.query('SELECT * FROM staff_sessions WHERE subject=$1 ORDER BY token_hash',[subject])).rows
 });
 const staffSession=async subject=>{await pool.query("INSERT INTO staff_sessions(token_hash,subject,access_payload,expires_at) VALUES($1,$2,'test-only',now()+interval '1 hour')",[randomUUID(),subject]);};
 const personalState=async()=>({
  user:(await pool.query('SELECT * FROM "user" WHERE id=$1',[employee])).rows[0],
  sessions:(await pool.query('SELECT * FROM session WHERE "userId"=$1 ORDER BY id',[employee])).rows
 });
 await pool.query('INSERT INTO session(id,"userId",token,"expiresAt","createdAt","updatedAt") VALUES($1,$2,$3,now()+interval \'1 day\',now(),now())',[randomUUID(),employee,randomUUID()]);
 const personalBefore=await personalState();
 const org=(await pool.query("INSERT INTO organizations(name,created_by) VALUES('Lifecycle test',$1) RETURNING id",[owner])).rows[0].id;
 cfg.employeeCredit={organizationId:org};
 await pool.query("INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner')",[org,owner]);
 const app=express();app.use(express.json());
 const customer=async(req,res,next)=>{req.customer=(await pool.query('SELECT * FROM "user" WHERE id=$1',[req.headers['x-user']||employee])).rows[0];req.actor={kind:'customer',id:req.customer.id};next();};
 const staff=async(req,res,next)=>{req.staff=(await pool.query('SELECT * FROM staff_members WHERE subject=$1',[req.headers['x-user']||owner])).rows[0];req.actor={kind:'staff',id:req.staff.subject};enforceStaffSurface(req);next();};
 const outbox=[],mail={queue:async message=>{outbox.push(message);}};
 organizationRoutes(app,pool,cfg,customer,mail);staffCompanyRoutes(app,pool,cfg,staff,mail);staffApiRoutes(app,pool,cfg,staff);
 app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
 server=await new Promise(r=>{const s=app.listen(0,'127.0.0.1',()=>r(s));});const base='http://127.0.0.1:'+server.address().port;
 const call=async(path,{body,method=body?'POST':'GET',user=owner}={})=>{const res=await fetch(base+path,{method,headers:{'Content-Type':'application/json','x-user':user},body:body?JSON.stringify(body):undefined});return {status:res.status,data:await res.json()};};
 const cp='/api/staff/company',op=cp+'/organizations/'+org;
 const mePath='/api/platform/me';
 assert.equal((await call(mePath)).data.organizations[0].company_workspace,'owner');
 assert.deepEqual((await call(mePath,{user:employee})).data.organizations,[]);

 await t.test('ordinary staff cannot read or mutate owner routes, including a forged org',async()=>{
  for(const path of [cp+'/me',op,cp+'/credit/team',cp+'/credit/team/analytics'])assert.equal((await call(path,{user:employee})).status,403);
  assert.equal((await call(cp+'/credit/team/pool',{user:employee,body:{yuan:100}})).status,403);
  assert.equal((await call(cp+'/organizations/'+randomUUID())).status,403);
 });
 assert.equal(Number((await call(cp+'/credit/team')).data.members.find(m=>m.user_id===owner).granted_yuan),0);
 const open=await call(op+'/join-links',{body:{}});assert.equal(open.status,201,JSON.stringify(open.data));assert.equal(open.data.recipient_email,null);
 assert.equal((await call(op+'/join-links',{body:{email:'not-an-email'}})).status,400);
 const invite=async()=>{const result=await call(op+'/join-links',{body:{email:employee.toUpperCase()+'@EXAMPLE.TEST'}});assert.equal(result.status,201,JSON.stringify(result.data));return result;};
 const link=await invite();let invitation=link.data.url.split('/#join/')[1];
 assert.equal(link.data.emailed,true);assert.equal(outbox.length,1,'an open link is not mailed; an addressed one is');
 assert.equal(outbox[0].to,employee+'@example.test');assert.ok(outbox[0].text.includes(link.data.url));
 assert.equal((await invite()).data.id,link.data.id);assert.equal(outbox.length,2,'asking again mails the same link again');
 const preview=await call('/api/platform/join-links/preview?token='+encodeURIComponent(invitation));
 assert.equal(preview.data.addressed,true);assert.equal(typeof preview.data.hasAccount,'boolean');
 assert.ok(!JSON.stringify(preview.data).includes(employee+'@example.test'));
 assert.equal((await call('/api/platform/join-requests',{user:outsider,body:{token:invitation}})).status,403);
 const join=()=>call('/api/platform/join-requests',{user:employee,body:{token:invitation}});
 assert.equal((await join()).status,202);
 let view=await call(op);const request=view.data.joinRequests[0].id;
 assert.equal((await call(op+'/join-requests/'+request+'/approve',{body:{}})).status,200);
 let member=(await call(op)).data.members.find(m=>m.user_id===employee);
 assert.equal(member.role,'member');
 assert.equal((await call('/api/platform/join-links/preview?token='+encodeURIComponent(invitation))).status,400);
 const credit=await call('/api/staff/self-api/status',{user:employee});assert.equal(Number(credit.data.granted_yuan),0);
 assert.equal((await call(cp+'/credit/team/members/'+employee+'/quota',{body:{yuan:10}})).status,409);
 assert.equal((await call(cp+'/credit/team/pool',{body:{yuan:10}})).status,200);
 assert.equal((await call(cp+'/credit/team/members/'+employee+'/quota',{body:{yuan:10}})).status,200);
 assert.equal((await call(mePath,{user:employee})).data.organizations[0].company_workspace,'employee');
 const key=await call('/api/staff/self-api/keys',{user:employee,body:{label:'Lifecycle key'}});assert.equal(key.status,201,JSON.stringify(key.data));
 await pool.query('UPDATE employee_credit_accounts SET spent_yuan=2 WHERE user_id=$1',[employee]);
 const pending=(await pool.query("INSERT INTO employee_calls(key_id,owner_id,model_id,status,hold_yuan) VALUES($1,$2,'deepseek-v4-pro','awaiting_bill',3) RETURNING id",[key.data.key.id,employee])).rows[0].id;
 const memberPath=op+'/members/'+member.id;
 const creditState=async()=>({
  account:(await pool.query('SELECT * FROM employee_credit_accounts WHERE user_id=$1',[employee])).rows[0],
  pool:(await pool.query('SELECT * FROM company_credit_pools WHERE organization_id=$1',[org])).rows[0],
  ledger:(await pool.query('SELECT * FROM company_credit_ledger WHERE organization_id=$1 ORDER BY id',[org])).rows,
  keys:(await pool.query('SELECT * FROM employee_api_keys WHERE owner_id=$1 ORDER BY id',[employee])).rows
 });
 await t.test('suspension revokes all staff sessions; restoration approves pending staff without adding credit',async()=>{
  // Verified email matching is case-insensitive.
  await pool.query('UPDATE staff_members SET email=upper(email) WHERE subject=$1',[employee]);
  await staffSession(employee);await staffSession(employee);
  const before=await creditState();
  assert.equal((await call(memberPath,{method:'PATCH',body:{status:'suspended'}})).status,200);
  const suspended=await staffState(employee);
  assert.equal(suspended.member.status,'suspended');assert.equal(suspended.member.role,'operations');assert.deepEqual(suspended.sessions,[]);
  assert.equal((await pool.query('SELECT status FROM memberships WHERE id=$1',[member.id])).rows[0].status,'suspended');
  assert.equal((await call('/api/staff/self-api/status',{user:employee})).status,403);
  const personal=await call(mePath,{user:employee});assert.equal(personal.status,200);assert.deepEqual(personal.data.organizations,[]);
  assert.deepEqual(await personalState(),personalBefore);assert.deepEqual(await creditState(),before);
  await pool.query("UPDATE staff_members SET status='active' WHERE subject=$1",[employee]);
  await staffSession(employee);
  assert.equal((await call(memberPath,{method:'PATCH',body:{status:'suspended'}})).status,200);
  assert.equal((await staffState(employee)).member.status,'suspended');
  assert.deepEqual((await staffState(employee)).sessions,[]);
  // An SSO login while suspended can leave a session; restoring must revoke it too.
  await pool.query("UPDATE staff_members SET role='pending' WHERE subject=$1",[employee]);
  await staffSession(employee);
  assert.equal((await call(memberPath,{method:'PATCH',body:{status:'active'}})).status,200);
  const restored=await staffState(employee);
  assert.equal(restored.member.status,'active');assert.equal(restored.member.role,'operations');assert.deepEqual(restored.sessions,[]);
  assert.equal((await pool.query('SELECT status FROM memberships WHERE id=$1',[member.id])).rows[0].status,'active');
  assert.equal((await call('/api/staff/self-api/status',{user:employee})).status,200);
  assert.equal((await call(mePath,{user:employee})).data.organizations[0].company_workspace,'employee');
  assert.deepEqual(await personalState(),personalBefore);assert.deepEqual(await creditState(),before);
 });
 await t.test('ordinary edits and repeated active status never restore independently suspended staff',async()=>{
  const department=await call(op+'/departments',{body:{name:'Lifecycle department'}});assert.equal(department.status,201);
  await pool.query("UPDATE staff_members SET status='suspended',role='support' WHERE subject=$1",[employee]);
  await staffSession(employee);const before=await staffState(employee);
  for(const body of [{department:'Lifecycle department'},{role:'owner'},{role:'member',status:'active'},{status:'active'}]){
   assert.equal((await call(memberPath,{method:'PATCH',body})).status,200);
   assert.deepEqual(await staffState(employee),before);
  }
  assert.equal((await call('/api/staff/self-api/status',{user:employee})).status,403);
  assert.equal((await call(memberPath,{method:'PATCH',body:{status:'suspended'}})).status,200);
  assert.equal((await call(memberPath,{method:'PATCH',body:{status:'active'}})).status,200);
  assert.equal((await staffState(employee)).member.role,'operations');assert.deepEqual((await staffState(employee)).sessions,[]);
 });
 await t.test('external organization suspension, restoration and removal cannot change internal staff or credit',async()=>{
  const external=(await pool.query("INSERT INTO organizations(name,created_by) VALUES('External lifecycle test',$1) RETURNING id",[owner])).rows[0].id;
  await pool.query("INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner')",[external,owner]);
  const externalMember=(await pool.query("INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'member') RETURNING id",[external,employee])).rows[0].id;
  const path='/api/platform/organizations/'+external+'/members/'+externalMember;
  await staffSession(employee);const before=await staffState(employee),allowance=await creditState();
  for(const status of ['suspended','active']){
   assert.equal((await call(path,{method:'PATCH',body:{status}})).status,200);
   assert.deepEqual(await staffState(employee),before);
  }
  assert.equal((await call(path,{method:'DELETE'})).status,200);
  assert.deepEqual(await staffState(employee),before);assert.deepEqual(await creditState(),allowance);
  assert.deepEqual(await personalState(),personalBefore);
 });
 await t.test('unverified email cannot change staff access',async()=>{
  const unverified=(await pool.query("INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'member') RETURNING id",[org,outsider])).rows[0].id;
  await pool.query('UPDATE "user" SET "emailVerified"=false WHERE id=$1',[outsider]);
  await staffSession(outsider);const before=await staffState(outsider);
  const path=op+'/members/'+unverified;
  for(const status of ['suspended','active']){
   assert.equal((await call(path,{method:'PATCH',body:{status}})).status,200);
   assert.deepEqual(await staffState(outsider),before);
  }
  assert.equal((await call(path,{method:'DELETE'})).status,200);
  assert.deepEqual(await staffState(outsider),before);
  await pool.query('UPDATE "user" SET "emailVerified"=true WHERE id=$1',[outsider]);
 });
 await t.test('last manager protection and platform-owner staff/session protection remain intact',async()=>{
  const ownerMember=(await call(op)).data.members.find(m=>m.user_id===owner);
  await staffSession(owner);const before=await staffState(owner);
  for(const body of [{status:'suspended'},{role:'member'}])assert.equal((await call(op+'/members/'+ownerMember.id,{method:'PATCH',body})).status,409);
  assert.equal((await call(op+'/members/'+ownerMember.id,{method:'DELETE'})).status,409);
  assert.deepEqual(await staffState(owner),before);
  // Another platform owner represented as an ordinary company member must also be excluded.
  await pool.query("UPDATE staff_members SET role='platform_admin' WHERE subject=$1",[outsider]);
  const otherOwner=(await pool.query("INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'member') RETURNING id",[org,outsider])).rows[0].id;
  const protectedStaff=await staffState(outsider),path=op+'/members/'+otherOwner;
  for(const status of ['suspended','active']){
   assert.equal((await call(path,{method:'PATCH',body:{status}})).status,200);
   assert.deepEqual(await staffState(outsider),protectedStaff);
  }
  assert.equal((await call(path,{method:'DELETE'})).status,200);
  assert.deepEqual(await staffState(outsider),protectedStaff);
 });
 await t.test('removal revokes keys and staff, returns only free allowance once',async()=>{
  assert.ok((await staffState(employee)).sessions.length>0);
  assert.equal((await call(op+'/members/'+member.id,{method:'DELETE'})).status,200);
  assert.equal((await staffState(employee)).member.status,'suspended');assert.deepEqual((await staffState(employee)).sessions,[]);
  assert.deepEqual(await personalState(),personalBefore);
  assert.equal((await call(op+'/members/'+member.id,{method:'DELETE'})).status,404);
  assert.equal(Number((await call(cp+'/credit/team')).data.company_pool.available_yuan),5);
  assert.ok((await pool.query('SELECT revoked_at FROM employee_api_keys WHERE id=$1',[key.data.key.id])).rows[0].revoked_at);
  assert.equal((await call('/api/staff/self-api/keys',{user:employee,body:{label:'denied'}})).status,403);
  assert.equal(Number((await pool.query('SELECT granted_yuan FROM employee_credit_accounts WHERE user_id=$1',[employee])).rows[0].granted_yuan),5);
 });
 await t.test('readmission resets approval, preserves history and never revives the old key',async()=>{
  const fresh=await invite();assert.notEqual(fresh.data.id,link.data.id);invitation=fresh.data.url.split('/#join/')[1];
  assert.equal((await join()).status,202);
  assert.equal((await join()).status,202);
  await staffSession(employee);
  assert.equal((await call(op+'/join-requests/'+request+'/approve',{body:{}})).status,200);
  assert.equal((await staffState(employee)).member.status,'active');assert.deepEqual((await staffState(employee)).sessions,[]);
  assert.deepEqual(await personalState(),personalBefore);
  assert.equal((await call(cp+'/credit/team/members/'+employee+'/quota',{body:{yuan:10}})).status,409);
  await pool.query("UPDATE employee_calls SET status='settled',charged_yuan=1 WHERE id=$1",[pending]);
  await pool.query('UPDATE employee_credit_accounts SET spent_yuan=spent_yuan+1 WHERE user_id=$1',[employee]);
  await reclaimSettledCredit(pool);await reclaimSettledCredit(pool);
  assert.equal(Number((await call(cp+'/credit/team')).data.company_pool.available_yuan),7);
  assert.equal((await call(cp+'/credit/team/members/'+employee+'/quota',{body:{yuan:8}})).status,200);
  assert.equal(Number((await call(cp+'/credit/team')).data.company_pool.available_yuan),2);
  const account=(await pool.query('SELECT * FROM employee_credit_accounts WHERE user_id=$1',[employee])).rows[0];assert.equal(Number(account.spent_yuan),3);assert.equal(Number(account.granted_yuan),8);
  assert.equal((await pool.query('SELECT role FROM staff_members WHERE subject=$1',[employee])).rows[0].role,'operations');
  assert.ok((await pool.query('SELECT revoked_at FROM employee_api_keys WHERE id=$1',[key.data.key.id])).rows[0].revoked_at);
  assert.equal((await call(cp+'/me',{user:employee})).status,403);
  const second=await call('/api/staff/self-api/keys',{user:employee,body:{label:'New admission key'}});assert.equal(second.status,201);
 });
 await t.test('parallel quota change/removal conserves money and cannot allocate after removal',async()=>{
  member=(await call(op)).data.members.find(m=>m.user_id===employee);
  const results=await Promise.all([call(cp+'/credit/team/members/'+employee+'/quota',{body:{yuan:9}}),call(op+'/members/'+member.id,{method:'DELETE'})]);
  assert.ok([200,404].includes(results[0].status),JSON.stringify(results));assert.equal(results[1].status,200);
  assert.equal(Number((await call(cp+'/credit/team')).data.company_pool.available_yuan),7);
  assert.equal((await call(cp+'/credit/team/members/'+employee+'/grant',{body:{yuan:1}})).status,404);
 });
});
