import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createApp} from '../src/app.mjs';
import {config} from '../src/core.mjs';
import {migrate} from '../src/migrate.mjs';
import {migrateStaffIdentity} from '../src/staff-migration.mjs';

const url=process.env.NATIVE_STAFF_TEST_DATABASE_URL;

test('native staff cutover, targeted invitations and independently revocable permissions',{skip:!url},async t=>{
 assert.match(new URL(url).pathname,/_test$/);
 const server=createServer(),pool=new pg.Pool({connectionString:url});
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await pool.end();});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const cfg=config({APP_ORIGIN:origin,DATABASE_URL:url,BETTER_AUTH_SECRET:'native-staff-test-fixture-only-734726182'});
 const sent=[],smsSent=new Map();
 cfg.sms={phoneHashSecret:'native-sms-fixture-987543-987543-987543'};
 cfg.smsProvider={send:async(phone,id)=>{smsSent.set(id,phone);return true;},
  verify:async(phone,id,code)=>smsSent.get(id)===phone&&code==='123456'};
 const {app,auth,mail}=createApp(pool,cfg,{sendMail:async m=>{sent.push(m);return {};},verify:async()=>true});
 await migrate(pool,auth);
 server.on('request',app);
 let ip=10;
 function browser(){
  const cookies=new Map(),address='192.0.2.'+(ip++);
  return async(path,{method='GET',body}={})=>{
   const res=await fetch(new URL(path,origin),{method,redirect:'manual',
    headers:{Origin:origin,'x-real-ip':address,'Content-Type':'application/json',
     Cookie:[...cookies].map(([k,v])=>k+'='+v).join('; ')},body:body===undefined?undefined:JSON.stringify(body)});
   for(const cookie of res.headers.getSetCookie()){
    const part=cookie.split(';')[0],index=part.indexOf('=');
    cookies.set(part.slice(0,index),part.slice(index+1));
   }
   const text=await res.text(),json=res.headers.get('content-type')?.includes('application/json');
   return {status:res.status,location:res.headers.get('location'),data:json&&text?JSON.parse(text):text};
  };
 }
 const post=(call,path,body)=>call(path,{method:'POST',body});
 const password='Test-Native!Staff294';
 const suffix=randomUUID().slice(0,8);
 async function register(label,domain='glocalstorage.com'){
  const call=browser(),email=label+'-'+suffix+'@'+domain;
  const registered=await post(call,'/api/auth/sign-up/email',{email,name:label,password,callbackURL:origin+'/#personal'});
  assert.equal(registered.status,200,JSON.stringify(registered.data));
  assert.equal((await call('/api/platform/me')).status,401);
  while(await mail.drain());
  const message=sent.findLast(m=>m.to===email&&m.subject.includes('验证'));
  assert.ok(message);
  assert.equal((await call(message.text.match(/https?:\/\/\S+/)[0])).status,302);
  assert.equal((await call('/api/platform/me')).status,200);
  const signIn=async()=>{
   const result=await post(call,'/api/auth/sign-in/email',{email,password});
   assert.equal(result.status,200,JSON.stringify(result.data));
  };
  return {call,email,id:registered.data.user.id,signIn};
 }
 const owner=await register('owner'),staff=await register('previous'),newStaff=await register('new','semifly.ai');
 const phone=browser(),outsider=await register('public','example.test');
 const org=(await pool.query("INSERT INTO organizations(name,created_by) VALUES('Native staff migration',$1) RETURNING id",[owner.id])).rows[0].id;
 cfg.employeeCredit.organizationId=org;
 for(const [person,role] of [[owner,'owner'],[staff,'member']]){
  await pool.query('INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,$3)',[org,person.id,role]);
 }
 const ownerSubject='legacy-owner-'+suffix,staffSubject='legacy-staff-'+suffix;
 for(const [subject,person,role,permissions] of [[ownerSubject,owner,'platform_admin',[]],[staffSubject,staff,'operations',['business']]]){
  await pool.query("INSERT INTO staff_members(subject,email,name,role,status,permissions) VALUES($1,$2,$1,$3,'active',$4)",[subject,person.email,role,permissions]);
 }
 await t.test('preflight binds existing owners and staff, preserving subjects and powers',async()=>{
  await pool.query('UPDATE "user" SET "emailVerified"=false WHERE id=$1',[owner.id]);
  await assert.rejects(migrateStaffIdentity(pool,org,{requireOwner:true}),/迁移未就绪/);
  assert.equal((await pool.query('SELECT local_user_id FROM staff_members WHERE subject=$1',[staffSubject])).rows[0].local_user_id,null);
  await pool.query('UPDATE "user" SET "emailVerified"=true WHERE id=$1',[owner.id]);
  assert.deepEqual(await migrateStaffIdentity(pool,org,{requireOwner:true,check:true}),{ownerReady:1,unbound:[],bindings:2});
  assert.equal((await migrateStaffIdentity(pool,org,{requireOwner:true})).bindings,2);
  assert.equal((await migrateStaffIdentity(pool,org,{requireOwner:true})).bindings,0);
  assert.equal((await owner.call('/api/staff/me')).status,401,'email-link login alone cannot open staff surfaces');
  assert.equal((await owner.call('/api/staff/login?next=team')).location,'/#staff?next=team');
  await owner.signIn();await staff.signIn();
  assert.equal((await owner.call('/api/staff/me')).data.staff.subject,ownerSubject);
  assert.equal((await owner.call('/api/staff/login?next=team')).location,'/#staff-team');
  assert.equal((await owner.call('/api/staff/login?next=team&section=usage')).location,'/#staff-team/usage');
  assert.equal((await owner.call('/api/staff/login?next=https%3A%2F%2Fexample.test')).location,'/#staff-account');
  assert.equal((await owner.call('/api/staff/callback')).status,404);
  assert.equal((await owner.call('/api/staff/company/me')).data.user.id,owner.id);
  assert.equal((await staff.call('/api/staff/me')).data.staff.subject,staffSubject);
  assert.equal((await staff.call('/api/staff/business/customers')).status,200);
  assert.equal((await staff.call('/api/staff/business/finance')).status,403);
 });
 const team='/api/staff/company/organizations/'+org;
 let requestId,subject;
 await t.test('only the owner can invite and approve an exact verified address on any email domain',async()=>{
  await outsider.signIn();await newStaff.signIn();
  assert.equal((await newStaff.call('/api/staff/me')).status,403);
  assert.equal((await post(staff.call,team+'/join-links',{email:newStaff.email})).status,403);
  assert.equal((await post(owner.call,team+'/join-links',{})).status,400);
  assert.equal((await post(owner.call,team+'/join-links',{email:'bad-email'})).status,400);
  assert.equal((await post(owner.call,team+'/join-links',{email:'phone-13900000000@phone-account.invalid'})).status,400);
  assert.equal((await post(owner.call,'/api/platform/organizations/'+org+'/join-links',{email:newStaff.email})).status,403);
  const invitation=await post(owner.call,team+'/join-links',{email:newStaff.email});
  assert.equal(invitation.status,201,JSON.stringify(invitation.data));
  assert.equal(invitation.data.recipient_email,newStaff.email);
  assert.equal(invitation.data.emailed,true);
  const token=invitation.data.url.split('/#join/')[1];
  assert.equal((await post(owner.call,team+'/departments',{name:'Management Team'})).status,201);
  const preview=await newStaff.call('/api/platform/join-links/preview?token='+encodeURIComponent(token));
  assert.deepEqual(preview.data.departments,[]);
  assert.equal((await post(outsider.call,'/api/platform/join-requests',{token})).status,403);
  assert.equal((await post(newStaff.call,'/api/platform/join-requests',{token,department:'Management Team',role:'owner',permissions:['finance']})).status,202);
  const pending=(await owner.call(team)).data.joinRequests[0];
  assert.equal(pending.department,'');
  requestId=pending.id;
  assert.equal((await post(newStaff.call,team+'/join-requests/'+requestId+'/approve',{permissions:['finance']})).status,403);
  await pool.query('UPDATE "user" SET "emailVerified"=false WHERE id=$1',[newStaff.id]);
  assert.equal((await post(owner.call,team+'/join-requests/'+requestId+'/approve',{})).status,409);
  await pool.query('UPDATE "user" SET "emailVerified"=true WHERE id=$1',[newStaff.id]);
  assert.equal((await post(owner.call,team+'/join-requests/'+requestId+'/approve',{permissions:['platform_admin']})).status,400);
  assert.equal((await post(owner.call,team+'/join-requests/'+requestId+'/approve',{department:'Unknown'})).status,400);
  assert.equal((await newStaff.call('/api/staff/me')).status,403);
  assert.equal((await post(owner.call,team+'/join-requests/'+requestId+'/approve',{department:'management team'})).status,200);
  assert.equal((await post(owner.call,team+'/join-requests/'+requestId+'/approve',{})).status,409);
  assert.equal((await newStaff.call('/api/platform/join-links/preview?token='+encodeURIComponent(token))).status,400);
  const member=await newStaff.call('/api/staff/me');
  assert.equal(member.status,200,JSON.stringify(member.data));subject=member.data.staff.subject;
  assert.deepEqual(member.data.staff.permissions,[]);
  const employee=(await owner.call(team)).data.members.find(person=>person.user_id===newStaff.id);
  assert.equal(employee.role,'member');
  assert.equal(employee.department,'Management Team');
  assert.deepEqual(await migrateStaffIdentity(pool,org,{requireOwner:true,check:true}),{ownerReady:1,unbound:[],bindings:0});
  assert.equal((await newStaff.call('/api/staff/self-api/status')).status,200);
  for(const path of ['/api/staff/business/customers','/api/staff/business/finance','/api/staff/gateway/console','/api/staff/company/me'])
   assert.equal((await newStaff.call(path)).status,403,path);
 });
 await t.test('one person can hold multiple workspaces, scope and revocation are checked per request',async()=>{
  assert.equal((await owner.call('/api/staff/members/'+encodeURIComponent(subject),{method:'PATCH',body:{permissions:['business','technical','finance']}})).status,200);
  const access=(await newStaff.call('/api/staff/workspace/access')).data;
  assert.deepEqual(access,{business:true,owner:false,commerce:false,finance:true,technical:true});
  for(const path of ['/api/staff/business/customers','/api/staff/business/finance','/api/staff/workspace/view?surface=finance','/api/staff/gateway/console'])
   assert.equal((await newStaff.call(path)).status,200,path);
  for(const path of ['/api/staff/company/me','/api/staff/customers/any/status','/api/staff/workspace/view?surface=owner','/api/staff/members']){
   const method=path.endsWith('/status')?'POST':'GET';
   assert.equal((await newStaff.call(path,{method,body:method==='POST'?{disabled:true}:undefined})).status,403,path);
  }
  const person=(await owner.call(team)).data.members.find(m=>m.user_id===newStaff.id);
  const path=team+'/members/'+person.id;
  assert.equal((await owner.call(path,{method:'PATCH',body:{permissions:['technical']}})).status,200);
  assert.equal((await newStaff.call('/api/staff/business/customers')).status,403);
  assert.equal((await newStaff.call('/api/staff/business/finance')).status,403);
  assert.equal((await newStaff.call('/api/staff/gateway/console')).status,200);
  assert.equal((await owner.call(path,{method:'PATCH',body:{status:'suspended'}})).status,200);
  assert.equal((await newStaff.call('/api/staff/me')).status,401);
  assert.equal((await owner.call(path,{method:'PATCH',body:{status:'active',permissions:[]}})).status,200);
  await newStaff.signIn();
  assert.equal((await newStaff.call('/api/staff/gateway/console')).status,403);
  assert.equal((await post(newStaff.call,'/api/staff/logout',{})).status,200);
  assert.equal((await newStaff.call('/api/staff/me')).status,401);
 });
 await t.test('public email and SMS users retain ordinary authentication and cannot access staff APIs',async()=>{
  assert.equal((await outsider.call('/api/platform/me')).status,200);
  assert.equal((await outsider.call('/api/auth/get-session')).data.session.staffPasswordAt,undefined);
  assert.equal((await outsider.call('/api/staff/me')).status,403);
  const number='139'+String(parseInt(suffix,16)).padStart(8,'0').slice(-8);
  const challenge=await post(phone,'/api/auth/sms/send',{phone:number,purpose:'register'});
  assert.equal(challenge.status,200,JSON.stringify(challenge.data));
  const verified=await post(phone,'/api/auth/sms/verify',{phone:number,challenge:challenge.data.challenge,purpose:'register',code:'123456',name:'SMS fixture'});
  assert.equal(verified.status,200,JSON.stringify(verified.data));
  assert.equal((await phone('/api/platform/me')).data.user.phoneOnly,true);
  assert.equal((await phone('/api/staff/me')).status,401);
 });
});
