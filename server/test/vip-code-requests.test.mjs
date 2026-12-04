import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import express from 'express';
import pg from 'pg';
import {randomUUID, randomInt} from 'node:crypto';
import {customerAuth} from '../src/auth.mjs';
import {migrate} from '../src/migrate.mjs';
import {cwRoutes} from '../src/cw-partners.mjs';
import {enforceStaffSurface} from '../src/staff-policy.mjs';
import {HttpError} from '../src/core.mjs';

const cw=readFileSync(new URL('../../web/cw.js',import.meta.url),'utf8');
const drawSource=cw.slice(cw.indexOf('  let personalPage='),cw.indexOf('\n  async function draw()'));
const submitSource=cw.slice(cw.indexOf("  document.addEventListener('submit'"),cw.indexOf('\n  let checking='));

function harness(status='active',options={}){
  const nodes=new Map(),node=key=>{if(!nodes.has(key))nodes.set(key,{innerHTML:'',textContent:'',dataset:{}});return nodes.get(key);};
  const data={partner:{status,legal_name:'测试伙伴',public_code:'VIP12345'},codes:[],contracts:[],payouts:[],
    available_models:[{id:'deepseek-flash',name:'DeepSeek Flash'},{id:'glm-5.3',name:'GLM-5.3'}],
    code_requests:[],...options.data};
  const calls=[];
  const ctx=vm.createContext({
    data,base:'/api/cw',staff:false,params:new URLSearchParams('personal=1'),tab:'overview',
    innerWidth:1280,innerHeight:515,offset:0,viewVersion:1,location:{origin:'https://example.test'},
    window:{parent:null},parent:{postMessage(){}},
    document:{documentElement:{classList:{add(){}}},querySelector(){return null;},addEventListener(){}},
    $:node,esc:v=>String(v??''),money:v=>'¥'+(Number(v||0)/100).toFixed(2),when:v=>v||'—',
    labels:{},hasCurrentContract:cs=>cs.some(c=>Date.parse(c.expires_at)>Date.now()),hasPromotionTrial:()=>false,
    table:(h,r)=>`<table>${h.join('|')}${r}</table>`,form:(a,h,l)=>`<form data-action="${a}">${h}${l}</form>`,
    field:(n,l)=>`<input name="${n}">`,discount:v=>v+'%',promotionStatus:()=> '已生效',
    payLink:code=>'/?cw='+code,employeeInviteCode:'',referrer:'',
    api:async(path,body)=>{calls.push({path,body});return options.response||{events:[],has_more:false};},
  });
  vm.runInContext(drawSource,ctx);
  vm.runInContext(submitSource,ctx);
  return {ctx,nodes,data,calls,async draw(tab){ctx.tab=tab;await vm.runInContext("drawPersonalVIP($('#cw-content'),viewVersion)",ctx);return node('#cw-content').innerHTML;}};
}

test('one-click code form has no fields and posts an empty body',async()=>{
  const h=harness('active',{data:{contracts:[{expires_at:'2099-01-01'}]}});
  const list=await h.draw('codes');
  assert.match(list,/一键生成推广码/);
  const html=await h.draw('new-code');
  assert.match(html,/8 位推广码/);
  assert.match(html,/默认五折/);
  assert.match(html,/全部模型/);
  assert.match(html,/走特批申请/);
  assert.doesNotMatch(html,/客户价格比例|推广码名称|每码仅限一个模型/);
  assert.match(html,/<form data-action="code">[^<]*<\/form>/); // no <input> fields inside
  assert.match(submitSource,/action === 'code'[\s\S]{0,200}body = \{\}; \/\/ one-click/);
});

test('special request page is all-model and shows two-stage approval progress',async()=>{
  const h=harness('active',{
    data:{contracts:[{expires_at:'2099-01-01'}],code_requests:[
      {id:'r1',status:'pending_boss',model_ids:['glm-5.3'],customer_price_percent:40,reason:'为指定模型申请特殊折扣',created_at:'2026-11-29',boss_name:null,owner_name:'销售小李'},
      {id:'r2',status:'approved',model_ids:['deepseek-flash'],customer_price_percent:45,reason:'批量客户专项',created_at:'2026-11-28',boss_name:'老板',owner_name:'销售小李',issued_code:'SPECIAL1'},
    ]},
  });
  const html=await h.draw('code-requests');
  assert.match(html,/特批申请/);
  assert.match(html,/老板审批/);
  assert.match(html,/负责员工/);
  assert.match(html,/待老板审批/);
  assert.match(html,/已通过 · 推广码已生成/);
  assert.match(html,/data-action="code-request"/);
  assert.doesNotMatch(html,/name="model_id"/);
  assert.match(html,/name="reason"/);
  assert.match(html,/name="customer_price_percent"/);
  assert.match(html,/DeepSeek Flash/);
  assert.match(html,/GLM-5.3/);
});

test('special request submit posts percent and reason without a model scope',()=>{
  assert.match(submitSource,/action === 'code-request'/);
  assert.match(submitSource,/path = '\/api\/cw\/code-requests'/);
  assert.doesNotMatch(submitSource,/model_ids:\[b\.model_id\]/);
  assert.match(submitSource,/customer_price_percent:Number\(b\.customer_price_percent\)/);
  assert.match(submitSource,/reason:b\.reason/);
});

test('staff code request section shows two-stage decision controls by role',()=>{
  const secStart=cw.indexOf('  function vipCodeRequestSection(');
  const secEnd=cw.indexOf('\n  function ',secStart+10);
  const secSource=cw.slice(secStart,secEnd);
  const ctx=vm.createContext({table:(h,r)=>`<table>${r}</table>`,esc:v=>String(v??''),when:v=>v||'—',
    payLink:c=>'/?cw='+c,form:(a,h,l)=>`<form data-action="${a}">${h}${l}</form>`});
  ctx.d={code_requests:[
    {id:'r1',status:'pending_boss',model_ids:['glm-5.3'],customer_price_percent:40,reason:'特殊折扣申请',created_at:'2026-11-29',boss_name:null,owner_name:'销售小李'},
    {id:'r2',status:'pending_owner',model_ids:['deepseek-flash'],customer_price_percent:45,reason:'批量客户专项',created_at:'2026-11-28',boss_name:'老板',owner_name:'销售小李'},
  ],administrator:true,finance:true,is_owner:false};
  const boss=vm.runInContext(secSource+';vipCodeRequestSection(d)',ctx);
  assert.match(boss,/老板批准，转负责员工/);
  assert.match(boss,/等待对方审批/);
  ctx.d={...ctx.d,administrator:false,finance:false,is_owner:true};
  const owner=vm.runInContext('vipCodeRequestSection(d)',ctx);
  assert.match(owner,/最终批准并生成推广码/);
  ctx.d={...ctx.d,is_owner:false};
  const other=vm.runInContext('vipCodeRequestSection(d)',ctx);
  assert.doesNotMatch(other,/data-action="vip-code-request-decision"/);
});

// Opt-in, dedicated PostgreSQL database only. No fallback to the application's DB.
// Fixtures are uniquely named; migrations are real and no existing rows are truncated.
const databaseURL=process.env.TEST_VIP_CODE_DATABASE_URL;
test('VIP special-code HTTP decisions enforce real staff policy and transactional issuance',
  {skip:databaseURL?false:'set TEST_VIP_CODE_DATABASE_URL to a dedicated *_test PostgreSQL database',timeout:90000},async t=>{
  assert.match(new URL(databaseURL).pathname,/_test$/, 'VIP code integration tests require a dedicated *_test database');
  const pool=new pg.Pool({connectionString:databaseURL,max:12});
  let server;
  t.after(async()=>{
    server?.closeAllConnections();
    if(server)await new Promise(resolve=>server.close(resolve));
    await pool.end();
  });
  const cfg={origin:'http://127.0.0.1',secret:'vip-code-integration-secret-not-production-12345',production:false,cw:{enabled:true}};
  const notices=[];
  const mail={ready:true,queue:async message=>notices.push(message)};
  await migrate(pool,customerAuth(pool,cfg,mail));
  const subjects={boss:randomUUID(),owner:randomUUID(),other:randomUUID(),suspended:randomUUID(),pending:randomUUID()};
  for(const [name,subject] of Object.entries(subjects))await pool.query(
    `INSERT INTO staff_members(subject,email,name,role,status) VALUES($1,$2,$3,$4,$5)`,
    [subject,subject+'@example.test',name,name==='boss'?'platform_admin':name==='pending'?'pending':'operations',name==='suspended'?'suspended':'active']);
  for(const subject of Object.values(subjects)) {
    await pool.query('INSERT INTO staff_finance_access(subject,granted_by) VALUES($1,$2)',[subject,subjects.boss]);
    await pool.query('INSERT INTO staff_technical_access(subject,granted_by) VALUES($1,$2)',[subject,subjects.boss]);
  }
  const app=express();app.use(express.json());
  // Test-only authentication selects persisted identities, not caller-supplied roles.
  // Authorization is the production middleware on Express's actual matched route.
  const staff=async(req,_res,next)=>{
    req.staff=(await pool.query(`SELECT s.*,
      EXISTS(SELECT 1 FROM staff_finance_access f WHERE f.subject=s.subject) AS finance_access,
      EXISTS(SELECT 1 FROM staff_technical_access a WHERE a.subject=s.subject) AS technical_access
      FROM staff_members s WHERE s.subject=$1`,[req.headers['x-test-staff']||''])).rows[0];
    if(!req.staff)throw new HttpError(401,'staff login required');
    req.actor={kind:'staff',id:req.staff.subject};
    enforceStaffSurface(req);next();
  };
  const customer=async(req,_res,next)=>{
    req.customer=(await pool.query('SELECT * FROM "user" WHERE id=$1',[req.headers['x-test-customer']||''])).rows[0];
    if(!req.customer)throw new HttpError(401,'customer login required');
    req.actor={kind:'customer',id:req.customer.id};next();
  };
  cwRoutes(app,pool,customer,staff,cfg,mail);
  app.use((err,_req,res,_next)=>res.status(err.status||500).json({error:err.message}));
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  const origin='http://127.0.0.1:'+server.address().port;
  const post=async(path,body,who='owner',user=null)=>{
    const res=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json',
      ...(who?{'x-test-staff':subjects[who]}:{}),...(user?{'x-test-customer':user}:{})},body:JSON.stringify(body)});
    return {status:res.status,data:await res.json()};
  };
  const expectStatus=(result,status)=>{assert.equal(result.status,status,JSON.stringify(result.data));return result.data;};
  const fixture=async(owner='owner',percent=60)=>{
    const user=randomUUID();
    await pool.query(`INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt",disabled,"phoneOnly")
      VALUES($1,'VIP fixture',$2,true,now(),now(),false,false)`,[user,user+'@example.test']);
    const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ';
    const publicCode=Array.from({length:8},()=>alphabet[randomInt(alphabet.length)]).join('');
    const partner=(await pool.query(`INSERT INTO cw_partners(user_id,public_code,status,legal_name,contact_cipher,consent_version,owner_subject)
      VALUES($1,$2,'active','VIP fixture','test-only','cw-privacy-v1',$3) RETURNING id`,[user,publicCode,subjects[owner]])).rows[0].id;
    await pool.query(`INSERT INTO cw_contracts(partner_id,template_version,document_sha256,signature_reference,identity_reference,expires_at,verified_by)
      VALUES($1,'test-only',$2,'test-only','test-only',now()+interval '30 days',$3)`,[partner,'a'.repeat(64),subjects.boss]);
    const request=expectStatus(await post('/api/cw/code-requests',{reason:'真实两阶段审批测试',customer_price_percent:percent},null,user),201);
    assert.deepEqual(request.model_ids,[]);
    return {partner,user,id:request.id};
  };
  const decision=(f,who='owner',status='approved',extra={})=>post(`/api/staff/cw/${f.partner}/code-requests/${f.id}/decision`,
    {status,decision_note:'审批测试意见',...extra},who);
  const snapshot=async f=>({
    request:(await pool.query('SELECT * FROM vip_code_requests WHERE id=$1',[f.id])).rows[0],
    codes:(await pool.query('SELECT * FROM cw_codes WHERE partner_id=$1 ORDER BY id',[f.partner])).rows,
    audits:(await pool.query('SELECT * FROM audit_events WHERE subject_id=$1 ORDER BY id',[f.id])).rows,
    notices:[...notices],
  });
  const denied=async(f,operation,status)=>{
    const before=await snapshot(f);expectStatus(await operation(),status);assert.deepEqual(await snapshot(f),before);
  };
  const bossApprove=async f=>{
    const result=expectStatus(await decision(f,'boss'),200);
    assert.equal(result.status,'pending_owner');assert.equal(result.issued_code,null);
    const state=await snapshot(f);
    assert.equal(state.codes.length,0);assert.equal(state.request.boss_by,subjects.boss);
    assert.ok(state.request.boss_at);assert.equal(state.request.owner_at,null);
    return result;
  };

  await t.test('customer submits, boss approves without issuing, responsible employee alone finally issues',async()=>{
    const f=await fixture();const submitted=await snapshot(f);
    assert.equal(submitted.request.status,'pending_boss');assert.equal(submitted.codes.length,0);
    assert.ok(notices.some(n=>n.to===subjects.owner+'@example.test'&&n.subject.includes('等待老板审批')));
    await bossApprove(f);
    const result=expectStatus(await decision(f),200);
    assert.equal(result.status,'approved');assert.match(result.issued_code,/^[A-HJ-NP-Z]{8}$/);
    const final=await snapshot(f),code=final.codes[0];
    assert.equal(final.codes.length,1);assert.equal(final.request.owner_by,subjects.owner);assert.ok(final.request.owner_at);
    assert.equal(final.request.issued_code_id,code.id);assert.equal(code.code,result.issued_code);
    assert.equal(code.status,'active');assert.equal(code.customer_price_percent,60);
    assert.equal(code.model_id,null);assert.equal(code.model_price_bps,null);
    const contract=(await pool.query('SELECT expires_at FROM cw_contracts WHERE partner_id=$1',[f.partner])).rows[0];
    assert.deepEqual(code.ends_at,contract.expires_at);
    assert.deepEqual(final.audits.map(a=>a.action).sort(),['cw.code_request_approved','cw.code_request_pending_owner','cw.code_requested']);
    assert.ok(notices.some(n=>n.subject.includes('特批申请已完成两级审批并生成推广码')));
    for(const status of ['approved','rejected'])await denied(f,()=>decision(f,'owner',status),409);
    await denied(f,()=>decision(f,'boss'),409);
  });

  await t.test('approved special percentages survive issuance and full migration replay',async()=>{
    const issued=[];
    for(const percent of [1,45,99]){
      const f=await fixture('owner',percent);await bossApprove(f);expectStatus(await decision(f),200);
      const code=(await snapshot(f)).codes[0];assert.equal(code.customer_price_percent,percent);issued.push(code);
    }
    await migrate(pool,customerAuth(pool,cfg,mail));
    for(const code of issued){
      const stored=(await pool.query('SELECT customer_price_percent,commission_bps FROM cw_codes WHERE id=$1',[code.id])).rows[0];
      assert.equal(stored.customer_price_percent,code.customer_price_percent);assert.equal(stored.commission_bps,code.commission_bps);
    }
  });

  await t.test('stage authority applies to approval AND rejection, irrespective of legacy privilege switches',async()=>{
    const f=await fixture();
    for(const status of ['approved','rejected']) {
      await denied(f,()=>decision(f,'owner',status),403);
      await denied(f,()=>decision(f,'other',status),404);
    }
    await bossApprove(f);
    for(const status of ['approved','rejected']) {
      await denied(f,()=>decision(f,'boss',status),403);
      await denied(f,()=>decision(f,'other',status),404);
    }
    expectStatus(await decision(f,'owner','rejected'),200);
    const state=await snapshot(f);
    assert.equal(state.request.status,'rejected');assert.equal(state.request.boss_by,subjects.boss);
    assert.equal(state.request.owner_by,subjects.owner);assert.equal(state.codes.length,0);
    await denied(f,()=>decision(f),409);
    const first=await fixture();expectStatus(await decision(first,'boss','rejected'),200);
    const rejected=await snapshot(first);
    assert.equal(rejected.request.status,'rejected');assert.equal(rejected.request.boss_by,subjects.boss);
    assert.ok(rejected.request.boss_at);assert.equal(rejected.request.owner_by,null);assert.equal(rejected.codes.length,0);
    await denied(first,()=>decision(first,'boss'),409);
  });

  await t.test('cross-VIP request substitution cannot use an owned partner or boss bypass',async()=>{
    const a=await fixture(),b=await fixture('other');
    await bossApprove(a);await bossApprove(b);
    for(const who of ['owner','boss'])for(const status of ['approved','rejected']) {
      const before=await snapshot(b);
      await denied(a,()=>decision({...a,id:b.id},who,status),404);
      assert.deepEqual(await snapshot(b),before);
    }
    await denied(b,()=>decision(b,'owner'),404);
  });

  await t.test('current database owner and staff status control final approval',async()=>{
    const f=await fixture();await bossApprove(f);
    await pool.query("UPDATE staff_members SET status='suspended' WHERE subject=$1",[subjects.owner]);
    try { for(const status of ['approved','rejected'])await denied(f,()=>decision(f,'owner',status),403); }
    finally { await pool.query("UPDATE staff_members SET status='active' WHERE subject=$1",[subjects.owner]); }
    for(const who of ['suspended','pending']) {
      const inactive=await fixture(who);await bossApprove(inactive);
      for(const status of ['approved','rejected'])await denied(inactive,()=>decision(inactive,who,status),403);
    }
    await pool.query('UPDATE cw_partners SET owner_subject=$2 WHERE id=$1',[f.partner,subjects.other]);
    await denied(f,()=>decision(f,'owner'),404);
    expectStatus(await decision(f,'other'),200);
    assert.equal((await snapshot(f)).request.owner_by,subjects.other);
  });

  await t.test('other approval routes remain forbidden through real HTTP routing',async()=>{
    const f=await fixture();
    for(const suffix of [`discount-requests/${f.id}/decision`,`activation-exceptions/${f.id}/decision`,'contract','owner','status'])
      await denied(f,()=>post(`/api/staff/cw/${f.partner}/${suffix}`,{status:'approved'}),403);
    await denied(f,()=>post(`/api/staff/cw/codes/${randomUUID()}/review`,{status:'active'}),403);
    await denied(f,()=>post(`/api/staff/cw/payouts/${randomUUID()}/review`,{status:'approved'}),403);
    await denied(f,()=>post(`/api/staff/cw/${f.partner}/code-requests/${f.id}/decision?surface=owner`,{status:'approved'}),403);
  });

  await t.test('parallel approvals issue one code and one final audit, concurrent rejection cannot double-decide',async()=>{
    const f=await fixture();
    const bosses=await Promise.all(Array.from({length:4},()=>decision(f,'boss')));
    assert.deepEqual(bosses.map(r=>r.status).sort(),[200,403,403,403]);
    assert.equal((await snapshot(f)).codes.length,0);
    const noticesBefore=notices.length;
    const results=await Promise.all(Array.from({length:8},()=>decision(f)));
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409,409,409,409,409,409,409]);
    const final=await snapshot(f);
    assert.equal(final.codes.length,1);assert.equal(final.request.issued_code_id,final.codes[0].id);
    assert.equal(final.audits.filter(a=>a.action==='cw.code_request_approved').length,1);
    assert.equal(notices.length-noticesBefore,1,'only the successful final decision sends mail');
    const race=await fixture();await bossApprove(race);
    const mixed=await Promise.all([decision(race),decision(race,'owner','rejected')]);
    assert.deepEqual(mixed.map(r=>r.status).sort(),[200,409]);
    const state=await snapshot(race),approved=state.request.status==='approved';
    assert.equal(state.codes.length,approved?1:0);
    assert.equal(state.request.issued_code_id,approved?state.codes[0].id:null);
    assert.equal(state.audits.filter(a=>['cw.code_request_approved','cw.code_request_rejected'].includes(a.action)).length,1);
  });

  await t.test('eligibility is rechecked at final approval; expired contract/trial cannot issue',async()=>{
    const f=await fixture();await bossApprove(f);
    await pool.query("UPDATE cw_contracts SET expires_at=now()-interval '1 day' WHERE partner_id=$1",[f.partner]);
    await pool.query("UPDATE cw_partners SET promotion_trial_until=now()-interval '1 hour' WHERE id=$1",[f.partner]);
    await denied(f,()=>decision(f),409);
    await pool.query('UPDATE cw_partners SET promotion_trial_until=NULL WHERE id=$1',[f.partner]);
    await denied(f,()=>decision(f),409);
    // A valid trial still qualifies even when a historical contract has expired.
    await pool.query("UPDATE cw_partners SET promotion_trial_until=now()+interval '2 days' WHERE id=$1",[f.partner]);
    expectStatus(await decision(f),200);
    const trial=(await pool.query('SELECT promotion_trial_until FROM cw_partners WHERE id=$1',[f.partner])).rows[0];
    assert.deepEqual((await snapshot(f)).codes[0].ends_at,trial.promotion_trial_until);
    const expired=await fixture();await bossApprove(expired);
    await pool.query('DELETE FROM cw_contracts WHERE partner_id=$1',[expired.partner]);
    await denied(expired,()=>decision(expired),409);
    expectStatus(await decision(expired,'owner','rejected'),200);
  });

  await t.test('historical single/multiple model scopes never silently become all-model codes',async()=>{
    for(const modelIds of [['glm-5.3'],['glm-5.3','deepseek-flash']]) {
      const f=await fixture();
      await pool.query('UPDATE vip_code_requests SET model_ids=$2 WHERE id=$1',[f.id,modelIds]);
      await bossApprove(f);
      await denied(f,()=>decision(f,'owner','approved',{model_ids:[],customer_price_percent:1}),409);
      assert.deepEqual((await snapshot(f)).request.model_ids,modelIds);
      expectStatus(await decision(f,'owner','rejected'),200);
      assert.equal((await snapshot(f)).codes.length,0);
    }
  });
});

test('decision endpoint route and clean limit formatting are wired',()=>{
  assert.match(submitSource,/action === 'vip-code-request-decision'/);
  const credit=readFileSync(new URL('../../server/src/customer-credit.mjs',import.meta.url),'utf8');
  assert.match(credit,/to_char\(k\.limit_yuan,'FM9999999990\.00'\)/);
  const identity=readFileSync(new URL('../../web/identity.js',import.meta.url),'utf8');
  assert.match(identity,/const cleanYuan=/);
  assert.match(identity,/esc\(cleanYuan\(k\.limit_yuan\)\)/);
  assert.match(identity,/value="\$\{esc\(cleanYuan\(b\.dataset\.limit\)\)\}"/);
});
