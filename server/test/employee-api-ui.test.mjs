import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const modelBrandMark=()=>'';
const truncYuan=v=>{const n=Number(v)||0,fen=Math.floor(Math.abs(n)*100+1e-7);return (n<0&&fen?'-':'')+(fen/100).toFixed(2);};
const source=readFileSync(new URL('../../web/identity.js',import.meta.url),'utf8');
const adapter=readFileSync(new URL('../../web/employee-api-context.js',import.meta.url),'utf8');
const usageCss=readFileSync(new URL('../../web/personal-usage-charts.css',import.meta.url),'utf8');
const section=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
const data={enabled:true,available_yuan:'37.25',spent_yuan:'12.35',models:[{id:'model',name:'Model'}],model_ids:['model'],base_url:'https://test.invalid/v1',keys:[{id:'own',label:'Own Key',model_ids:null,limit_yuan:null,used_yuan:'12.35'}]};
function context(){const requests=[],window={};vm.runInNewContext(adapter,{window,fetch:async(path,options)=>{requests.push({path,options});return {ok:true,json:async()=>path.endsWith('/status')?data:{key:{id:'own'}}};}});return {context:window.EmployeeApiContext,requests};}
test('company adapter maps only own endpoints and keeps shared quota separate from key caps',async()=>{
 const {context:c,requests}=context();const status=await c.request('/api/customer-credit/status');
 assert.equal(status.list_credit_fen,'3725');assert.equal(status.unallocated_fen,'3725');assert.equal(status.keys[0].limit_yuan,null);assert.deepEqual(Array.from(status.keys[0].model_ids),['model']);
 await c.request('/api/customer-credit/keys/own/limit',{limit_yuan:'20'});assert.equal(requests[1].path,'/api/staff/self-api/keys/own/manage');assert.deepEqual(JSON.parse(requests[1].options.body),{limit_yuan:'20'});
 for(const path of ['/api/billing/personal','/api/customer-credit/packs','/api/customer-credit/status?org=other','/api/employee-credit/team'])await assert.rejects(c.request(path));
 await c.request('/api/customer-credit/keys/own/label',{label:'New name'});
 assert.equal(requests[2].path,'/api/staff/self-api/keys/own/label');
 assert.deepEqual(JSON.parse(requests[2].options.body),{label:'New name'});
 assert.equal(requests.length,3);
});
test('rename uses the label-only endpoint, never replays a cached or supplied cap',async()=>{
 for(const cap of [null,'20.00']){
  const {context:c,requests}=context();c.normalize({...data,keys:[{...data.keys[0],limit_yuan:cap}]});
  await c.request('/api/customer-credit/keys/own/label',{label:'Renamed',limit_yuan:cap});
  assert.equal(requests.length,1);assert.equal(requests[0].path,'/api/staff/self-api/keys/own/label');
  assert.equal(requests[0].options.method,'POST');assert.deepEqual(JSON.parse(requests[0].options.body),{label:'Renamed'});
 }
 const {context:c,requests}=context();
 for(const suffix of ['own/label?org=other','own/label/extra','own/manage','../label','%2e%2e/label','a%2fb/label','a\\\\b/label','own/label#extra','own/label\n'])await assert.rejects(c.request('/api/customer-credit/keys/'+suffix,{label:'No'}));
 assert.equal(requests.length,0);
 for(const suffix of ['label','limit']){
  await c.request('/api/customer-credit/usage?period=/'+suffix);
  const request=requests.at(-1);assert.equal(request.options.method,'GET');assert.equal(request.options.body,undefined);
  assert.equal(request.path,'/api/staff/self-api/usage?period=/'+suffix,'query values cannot trigger key action mapping');
 }
});
test('rename form refreshes status without changing a concurrently updated cap or usage',async()=>{
 const stored={...data,keys:[{...data.keys[0],limit_yuan:'20.00'}]},requests=[],window={};
 vm.runInNewContext(adapter,{window,fetch:async(path,options)=>{
  requests.push(path);
  if(path.endsWith('/label')){
   const body=JSON.parse(options.body);assert.deepEqual(body,{label:'New name'});
   stored.keys[0].label=body.label;
  }else assert.ok(path.endsWith('/status'));
  return {ok:true,json:async()=>stored};
 }});
 const c=window.EmployeeApiContext;c.normalize(structuredClone(stored));
 // Another manager adjusts the cap after the UI last fetched status.
 stored.keys[0].limit_yuan='31.25';
 let closed=0,redrawn=0;
 const ctx={values:{key_id:'own',label:'New name'},formId:'live-paid-rename',api:c.request,paidScope:()=>'',generation:1,employeeApi:c,form:{isConnected:true,closest:()=>({open:true,close:()=>closed++})},panelRedraw:()=>redrawn++,showToast(){}};
 await vm.runInNewContext('(async()=>{if(false){}'+section("   else if(['live-paid-limit','live-paid-rename'].includes(formId))","   else if(formId==='live-pack-refund')")+'})()',ctx);
 assert.equal(closed,1);assert.equal(redrawn,1);assert.equal(ctx.paidCredit.keys[0].label,'New name');
 assert.equal(ctx.paidCredit.keys[0].limit_yuan,'31.25');assert.equal(ctx.paidCredit.keys[0].used_yuan,'12.35');
 assert.deepEqual(requests,['/api/staff/self-api/keys/own/label','/api/staff/self-api/status']);
});
test('a missing or failed label endpoint cannot fall back to quota management',async()=>{
 const requests=[],window={};
 vm.runInNewContext(adapter,{window,fetch:async path=>{requests.push(path);return {ok:false,status:404,json:async()=>({error:'Not available'})};}});
 await assert.rejects(window.EmployeeApiContext.request('/api/customer-credit/keys/own/label',{label:'New'}),{status:404});
 assert.deepEqual(requests,['/api/staff/self-api/keys/own/label']);
});
const companyUi=(employeeApi,me)=>({truncYuan,modelBrandMark,employeeApi,me,companyEmployeeUi:()=>Boolean(employeeApi||me?.user?.company_employee)});
test('same personal key template renders company mode without payment flows',()=>{
 const {context:c}=context(),paidCredit=c.normalize(data),me={user:{id:'u'}};
 const html=vm.runInNewContext(section(' function keyBudget(',' function paidKeyPanel(){')+'personalApiContent()',{...companyUi(c,me),paidCredit,ico:()=>'',esc:x=>String(x??''),personalMoney:n=>String(n),cleanYuan:n=>String(n??'')});
 assert.match(html,/class="personal-api api-key-manager"/);assert.match(html,/所有 Key 共用公司额度/);assert.match(html,/共用公司额度/);assert.match(html,/data-live="key-detail"/);assert.doesNotMatch(html,/充值|购买|支付|退款|billing\/personal/);
});
test('shared overview uses company balance and preserves personal purchase affordance outside employee mode',()=>{
 const {context:c}=context();const ctx={...companyUi(c,{user:{id:'u'}}),paidCredit:c.normalize(data),personalBilling:c.billing(data),personalPilot:null,ico:()=>'',esc:x=>x,personalMoney:n=>String(n),personalBalanceBar:()=>'<div>personal balance</div>',personalScopedBalance:()=>'<div>scope balance</div>',personalCompactViews:{home:'trends'},compactSections:(group,items)=>items.map(item=>item[1]).join('|'),personalPricePeriod:'offpeak',personalCallsState:null,window:{SemiflyModels:[{id:'model',name:'Model',price:{kind:'standard',standard:{miss:8}}}]}};
 const render=()=>vm.runInNewContext('(()=>{'+section('const overviewBig=','function overviewContent(){')+'\nreturn personalHomeContent();})()',ctx);
 assert.match(render(),/公司可用额度/);assert.doesNotMatch(render(),/billing\/personal|充值|查看账单/);
 ctx.employeeApi=null;ctx.me={user:{id:'u'}};ctx.companyEmployeeUi=()=>false;
 const personal=render();assert.match(personal,/billing\/personal/);assert.match(personal,/工作台概览/);
 assert.match(personal,/ov-hero/);assert.match(personal,/ov-metric-card/);assert.match(personal,/ov-analysis/);
 assert.match(personal,/24小时/);assert.match(personal,/消耗分布/);assert.match(personal,/调用次数排行/);assert.doesNotMatch(personal,/额度\|API 接入/);
 assert.match(personal,/pd-strip/);assert.match(personal,/充值/);assert.match(personal,/赠送|实付/);
});
test('company_employee personal console hides shop tabs, model yuan tags, and recharge copy',()=>{
 const me={user:{id:'staff',company_employee:true}},ico=n=>`<i data-icon="${n}"></i>`,esc=x=>String(x??'');
 const nav=vm.runInNewContext(section(' function panelNav(',' let personalVipState=null;')+'panelNav(null,"overview")',{...companyUi(null,me),staffCompany:()=>false,lastOrg:null,current:'personal',ico,esc});
 assert.match(nav,/概览/);assert.match(nav,/我的模型/);assert.match(nav,/管理 Key/);assert.match(nav,/API 密钥用量/);
 assert.doesNotMatch(nav,/充值与账单|支持|API 对比/);
 const balance=vm.runInNewContext(section(' function personalModelBalance(',' let personalCompactViews=')+'personalModelBalance("deepseek-flash")',{...companyUi(null,me),paidCredit:{models:[{id:'deepseek-flash',credit_multiplier:1.5}]},personalBilling:{credit_scopes:[{model_id:null,paid_fen:'1000',gift_fen:'0'}]},personalScopeRows:d=>d.credit_scopes,personalScopeAmount:()=>1000n,personalScopeMoney:()=>'¥10.00'});
 assert.match(balance,/同一额度池 · 1\.5x/);assert.doesNotMatch(balance,/¥10|¥/);
 const homeCtx={...companyUi(null,me),employeeCredit:{enabled:true,available_yuan:3.51,spent_yuan:6.49,keys:[],recent_calls:[],calls_30d:0,organization_id:'org',organization_name:'Glocal Team'},paidCredit:{enabled:true,keys:[],calls:[],models:[{id:'deepseek-flash',name:'DeepSeek Flash',credit_multiplier:1}]},personalBilling:{list_credit_fen:'1000',total_spent_fen:'0',credit_split:{green_fen:'0',red_fen:'1000',spent_red_fen:'0',max_face_fen:'1000',remaining_fen:'1000'}},personalPilot:null,personalCallsState:null,personalCompactViews:{home:'trends'},compactSections:()=>'',personalPricePeriod:'offpeak',ico,esc,personalMoney:n=>'¥'+(Number(n)/100).toFixed(2),window:{SemiflyModels:[{id:'deepseek-flash',name:'DeepSeek Flash',price:{kind:'standard',standard:{miss:1,output:2}}}]}};
 const home=vm.runInNewContext('(()=>{'+section('const overviewBig=','function overviewContent(){')+'\nreturn personalHomeContent();})()',homeCtx);
 assert.match(home,/公司分配/);assert.match(home,/¥3\.51/);assert.doesNotMatch(home,/¥10\.00/);assert.doesNotMatch(home,/充值|赠送|实付|billing\/personal/);
});
test('console denied auto-redirects staff login on 401 without interstitial choices',()=>{
 const consoleSource=readFileSync(new URL('../../web/console.js',import.meta.url),'utf8');
 assert.match(consoleSource,/error\.status === 401[\s\S]*location\.replace\('\/api\/staff\/login\?'\+query\)/);
 assert.doesNotMatch(consoleSource,/首次开通员工账号/);
});

test('injected personal usage charts do not put the new overview into a half-width grid cell',()=>{
 const legacy=usageCss.indexOf('.personal-console[data-workspace-scope="personal"] .personal-home:has(.pd-usage) {');
 const override=usageCss.lastIndexOf('.personal-console[data-workspace-scope="personal"] .personal-home.pd-overview-home{display:block;min-height:0;max-width:none}');
 assert.ok(legacy>=0,'legacy chart grid rule is present');
 assert.ok(override>legacy,'the overview-specific full-width override must come after the chart grid rule');
});

test('old company links land in the unified employee or owner workspaces without reclassifying outside organizations',()=>{
 const target=vm.runInNewContext(section(' function companyWorkspaceTarget(',' function personalRedirect(')+'companyWorkspaceTarget',{});
 const orgs=[{id:'current-company',company_workspace:'employee'},{id:'other-company'}];
 for(const [from,to] of Object.entries({
  'organization/current-company':'personal',
  'organization/current-company/models':'personal/models',
  'organization/current-company/keys':'personal/keys',
  'organization/current-company/usage':'personal/usage',
  'organization/current-company/compare':'personal',
  'organization/current-company/support':'console/business/tickets',
  'billing/organization/current-company':'personal',
  'organization/other-company/models':'',
  'personal/vip':'',
 }))assert.equal(target(from,orgs),to,from);
 assert.equal(target('organization/current-company/people',[{id:'current-company',company_workspace:'owner'}]),'staff-team');
 assert.doesNotMatch(source,/personal-console-grid|live-employee-create|live-direct-create/);
});

test('team key tables render shared and capped allowances with escaped names',()=>{
 const ctx={esc:s=>String(s??'').replaceAll('<','&lt;').replaceAll('"','&quot;'),yuan2:n=>'¥'+Number(n||0).toFixed(2),btn:(label,action,attrs)=>`<button data-live="${action}" ${attrs}>${label}</button>`};
 const table=vm.runInNewContext(section(' function keyTable(',' function memberDetailBody(')+'keyTable',ctx);
 assert.match(table([]),/还没有 Key/);
 const html=table([{id:'own',label:'<script>',owner_name:'Employee',key_hint:'test',limit_yuan:null,used_yuan:2},{id:'revoked',label:'Old',limit_yuan:5,revoked_at:'2026-01-01'}],{owner:true,action:'team-key-revoke'});
 assert.match(html,/&lt;script>/);assert.doesNotMatch(html,/<script>/);assert.match(html,/共用员工额度/);assert.match(html,/¥5.00/);assert.match(html,/data-live="team-key-manage"/);assert.doesNotMatch(html,/data-id="revoked"/);
});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const analyticsData=(range='24h',model='test-model')=>({range,unit:range==='24h'?'hour':'day',minutes:1440,peak:{peak_rpm:1,peak_tpm:2},models:[{model_id:model,calls:1,tokens:2,yuan:0.1,failed:0}],buckets:[]});
function analyticsHarness(){
 let now=1000000,draws=0;const requests=[],root={innerHTML:''};
 const ctx={root,me:{user:{id:'manager-a'}},panelOrg:{organization:{id:'org-a'}},current:'organization/org-a/usage',generation:1,orgTab:'usage',pageViews:{},
  Date:class extends Date{static now(){return now;}},esc:s=>String(s).replaceAll('<','&lt;'),yuan2:n=>'¥'+n,perMinute:n=>String(n),
  api:path=>{const request={path,...deferred()};requests.push(request);return request.promise;},onDraw:()=>draws++};
 ctx.lastOrg=ctx.panelOrg;ctx.staffCompany=()=>ctx.current.startsWith('staff-team');
 vm.createContext(ctx);
 const actions=section("   else if(action==='analytics-range')","   else if(action==='toggle-summaries')");
 vm.runInContext(section(' const analytics=',' function teamUsageContent(')+`
  function draw(){onDraw();loadAnalytics();root.innerHTML=analyticsPanel();}
  function organizationV2(){draw();}
  function click(dataset){const b={dataset},action=dataset.live;if(false){}${actions}}
  function state(){return analyticsRequest();}
 `,ctx);
 return {ctx,requests,root,draw:()=>ctx.draw(),click:dataset=>ctx.click(dataset),advance:ms=>now+=ms,get draws(){return draws;}};
}
test('team trend failure renders an explicit retry and cannot create a render/request storm',async()=>{
 const h=analyticsHarness();h.draw();assert.equal(h.requests.length,1);
 h.requests[0].reject(Error('Unavailable <details>'));await settle();
 assert.match(h.root.innerHTML,/role="alert"/);assert.match(h.root.innerHTML,/Unavailable &lt;details>/);
 assert.match(h.root.innerHTML,/data-live="analytics-retry"/);assert.doesNotMatch(h.root.innerHTML,/正在读取统计/);
 for(let i=0;i<100;i++)h.draw();assert.equal(h.requests.length,1);
 h.advance(120000);h.draw();assert.equal(h.requests.length,1,'error requires explicit retry even after cooldown');
 h.click({live:'analytics-retry'});h.click({live:'analytics-retry'});
 assert.equal(h.requests.length,2,'manual retries coalesce while loading');assert.match(h.root.innerHTML,/aria-busy="true"/);
 h.requests[1].resolve(analyticsData());await settle();
 assert.match(h.root.innerHTML,/test-model/);assert.doesNotMatch(h.root.innerHTML,/role="alert"/);
 for(let i=0;i<20;i++)h.draw();assert.equal(h.requests.length,2);
 h.advance(59999);h.draw();assert.equal(h.requests.length,2);
 h.advance(2);h.draw();assert.equal(h.requests.length,3,'successful data observes a 60 second refresh cooldown');
});
test('team trend switches range immediately and ignores a slow old response and old failure',async()=>{
 for(const failOld of [false,true]){
  const h=analyticsHarness();h.draw();
  h.click({live:'analytics-range',range:'7d'});assert.equal(h.requests.length,2);
  assert.equal(h.requests[1].path,'/api/employee-credit/team/analytics?range=7d');
  h.requests[1].resolve(analyticsData('7d','new-range'));await settle();
  const draws=h.draws;
  if(failOld)h.requests[0].reject(Error('stale failure'));else h.requests[0].resolve(analyticsData('24h','old-range'));
  await settle();assert.equal(h.draws,draws);assert.equal(h.ctx.state().data.range,'7d');
  assert.match(h.root.innerHTML,/new-range/);assert.doesNotMatch(h.root.innerHTML,/old-range|stale failure/);
  h.click({live:'analytics-range',range:'invalid'});assert.equal(h.requests.length,2);
 }
});
test('returning to a still-pending range does not revive its previous request',async()=>{
 const h=analyticsHarness();h.draw();h.click({live:'analytics-range',range:'7d'});h.click({live:'analytics-range',range:'24h'});
 assert.equal(h.requests.length,3);
 h.requests[0].resolve(analyticsData('24h','stale-same-range'));await settle();
 assert.equal(h.ctx.state().data,null);assert.equal(h.ctx.state().loading,true);assert.doesNotMatch(h.root.innerHTML,/stale-same-range/);
 h.requests[2].resolve(analyticsData('24h','current-range'));await settle();assert.match(h.root.innerHTML,/current-range/);
 h.requests[1].reject(Error('stale other range'));await settle();assert.match(h.root.innerHTML,/current-range/);
});
test('account, organization, workspace namespace and navigation epoch isolate trend data and in-flight requests',async()=>{
 const changes=[
  ctx=>{ctx.me={user:{id:'manager-b'}};},
  ctx=>{ctx.panelOrg=ctx.lastOrg={organization:{id:'org-b'}};ctx.current='organization/org-b/usage';},
  ctx=>{ctx.current='staff-team/usage';},
  ctx=>{ctx.generation++;}
 ];
 for(const change of changes){
  const h=analyticsHarness();h.draw();h.requests[0].resolve(analyticsData('24h','private-old'));await settle();
  assert.match(h.root.innerHTML,/private-old/);
  h.advance(60001);h.draw();assert.equal(h.requests.length,2);
  change(h.ctx);h.draw();assert.equal(h.requests.length,3);assert.doesNotMatch(h.root.innerHTML,/private-old/);
  h.requests[1].resolve(analyticsData('24h','late-private-old'));await settle();
  assert.equal(h.ctx.state().data,null);assert.equal(h.ctx.state().loading,true);assert.doesNotMatch(h.root.innerHTML,/private-old/);
  h.requests[2].resolve(analyticsData('24h','current-identity'));await settle();assert.match(h.root.innerHTML,/current-identity/);
 }
});
test('leaving the organization cannot let a pending trend remount the old workspace',async()=>{
 const h=analyticsHarness();h.draw();const draws=h.draws;h.ctx.current='personal';
 h.requests[0].resolve(analyticsData());await settle();assert.equal(h.draws,draws);
 assert.equal(h.ctx.state().data,null);assert.equal(h.ctx.state().key,'');
 await h.ctx.loadAnalytics();assert.equal(h.requests.length,1);
});
test('a mismatched analytics response becomes a retryable error, not a reload loop',async()=>{
 const h=analyticsHarness();h.draw();h.requests[0].resolve(analyticsData('30d'));await settle();
 assert.match(h.root.innerHTML,/统计时间范围不匹配/);h.draw();assert.equal(h.requests.length,1);
});
test('switching the trend range keeps the previous chart (dimmed) instead of a blank loading state',async()=>{
 const h=analyticsHarness();h.draw();h.requests[0].resolve(analyticsData('24h','day-model'));await settle();
 h.click({live:'analytics-range',range:'7d'});
 assert.match(h.root.innerHTML,/day-model/);assert.match(h.root.innerHTML,/an-stale/);assert.doesNotMatch(h.root.innerHTML,/正在读取统计/);
 h.requests[1].resolve(analyticsData('7d','week-model'));await settle();
 assert.match(h.root.innerHTML,/week-model/);assert.doesNotMatch(h.root.innerHTML,/an-stale/);
 h.click({live:'analytics-range',range:'24h'});assert.match(h.root.innerHTML,/day-model|week-model/);assert.doesNotMatch(h.root.innerHTML,/正在读取统计/);
});
test('key tables hide stopped or expired keys behind one note and can show them again',()=>{
 const ctx={esc:s=>String(s),btn:(l)=>`<b>${l}</b>`,yuan2:n=>'¥'+n,Date};vm.createContext(ctx);
 vm.runInContext(section(' function keyTable(',' function memberDetailBody('),ctx);
 const live={id:'a',label:'live',key_hint:'1111'},old={id:'b',label:'old',key_hint:'2222',revoked_at:'2026-01-01'},lapsed={id:'c',label:'lapsed',key_hint:'3333',expires_at:'2020-01-01'};
 const html=ctx.keyTable([live,old,lapsed]);
 assert.match(html,/data-dead="hide"/);assert.equal((html.match(/class="key-dead"/g)||[]).length,2);
 assert.match(html,/已隐藏 2 个已停用或到期的 Key/);assert.match(html,/data-live="toggle-dead-keys"/);
 assert.doesNotMatch(ctx.keyTable([live]),/key-dead-note/);assert.match(ctx.keyTable([live]),/data-dead="show"/);
 assert.match(ctx.keyTable([old]),/没有有效 Key/);
});
