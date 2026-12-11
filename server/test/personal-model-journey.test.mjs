import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {marketCatalog} from '../src/official-models.mjs';
const modelBrandMark=()=>'';
const truncYuan=v=>{const n=Number(v)||0,fen=Math.floor(Math.abs(n)*100+1e-7);return (n<0&&fen?'-':'')+(fen/100).toFixed(2);};

const source=readFileSync(new URL('../../web/identity.js',import.meta.url),'utf8');
const section=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
const catalog=marketCatalog();
const wholeFen=value=>BigInt(String(value).split('.')[0]);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function apiPage({intent=null,balance='0',unallocated=balance,keys=[],models=catalog.slice(0,1)}={}){
 const context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,me:{user:{id:'u'}},companyEmployeeUi:()=>false,paidCredit:{models,keys,list_credit_fen:balance,unallocated_fen:unallocated},readModelIntent:()=>intent,personalCatalog:()=>catalog,personalSelected:intent?.id,personalPilot:null,ico:()=>'',esc,cleanYuan:v=>v==null||v===''?'':Number(v).toFixed(2),personalMoney:n=>`¥${(Number(n)/100).toFixed(2)}`,personalApiConnection:m=>`configuration:${m.id}`});
 return vm.runInContext(section(' function keyLimitFields(',' function paidKeyPanel(){')+'personalApiContent()',context);
}
test('model market hides unmounted models and keeps unknown routes off the wrong model',()=>{
 const nodes={'market-detail':{},'model-grid':{},'mx-price-host':{}};
 const window={SemiflyModels:catalog};
 const document={getElementById:id=>nodes[id]??null,querySelector:()=>null,addEventListener(){}};
 const context=vm.createContext({truncYuan,modelBrandMark,window,document,ResizeObserver:class{disconnect(){} observe(){}},setInterval(){},AbortSignal,fetch:async()=>({ok:false})});
 for(const path of ['model-background.js','model-explorer.js'])vm.runInContext(readFileSync(new URL('../../web/'+path,import.meta.url),'utf8'),context);
 // FlashX / unknown not in live mounts → notice, do not open another model's page
 const live=m=>m && ['deepseek-flash','glm-5.3','glm-5.3-flash'].includes(m.id);
 for(const id of ['glm-5.3-flashx','unknown-model']){
  window.ModelExplorer.route(id,live);
  assert.match(nodes['market-detail'].innerHTML,/未接通上游|暂无公开模型详情/);
  assert.doesNotMatch(nodes['market-detail'].innerHTML,/data-model-id="glm-5\.3-flashx"/);
  assert.doesNotMatch(nodes['model-grid'].innerHTML,/glm-5\.3-flashx/);
 }
 window.ModelExplorer.route('glm-5.3',live);
 assert.match(nodes['market-detail'].innerHTML,/data-model-id="glm-5\.3"/);
 assert.match(nodes['market-detail'].innerHTML,/官方 API 价/);
 assert.doesNotMatch(nodes['market-detail'].innerHTML,/你的消耗/);
 window.ModelExplorer.route(null,live);
 assert.match(nodes['market-detail'].innerHTML,/data-model-id="deepseek-flash"/);
});

test('personal and embedded employee workspaces only link to public model profiles',()=>{
 const window={innerWidth:1440,innerHeight:900};
 const background=readFileSync(new URL('../../web/model-background.js',import.meta.url),'utf8');
 for(const employeeApi of [null,{}]){
  const context=vm.createContext({truncYuan,modelBrandMark,window,employeeApi,catalog,esc,ico:()=>'',personalModelPages:{selected:0},personalBaseRate:()=>({}),personalPrice:()=>'',personalModelAccess:()=>({}),personalModelBalance:()=>''});
  vm.runInContext(background,context);
  const html=vm.runInContext(section(' const personalModelLibraryTitle=', '\n }\n')+'\n }\npersonalModelCollection(catalog,true)',context);
  assert.match(html,/<a href="#market\/glm-5\.3"/);
  assert.match(html,/>GLM-5\.3-FlashX</);
  assert.doesNotMatch(html,/#market\/glm-5\.3-flashx/);
 }
 const entry=readFileSync(new URL('../../web/employee-api.html',import.meta.url),'utf8');
 assert.match(entry,/model-background\.js[\s\S]*identity\.js/);
});

test('direct Key action is offered in the candidate library and capability tags never wrap',()=>{
 const window={innerWidth:1500,innerHeight:900};
 const context=vm.createContext({truncYuan,modelBrandMark,window,employeeApi:null,catalog,esc,ico:()=>'',personalModelPages:{selected:0,available:0},personalBaseRate:()=>({}),personalPrice:()=>'',personalModelAccess:()=>({action:'paid-create',label:'可用'}),personalModelBalance:()=>''});
 vm.runInContext(readFileSync(new URL('../../web/model-background.js',import.meta.url),'utf8'),context);
 const html=vm.runInContext(section(' const personalModelLibraryTitle=', '\n }\n')+'\n }\npersonalModelCollection(catalog,false)',context);
 assert.match(html,/生成单模型 Key<\/button>/);
 assert.doesNotMatch(html,/一键生成/);
 const selected=vm.runInContext('personalModelCollection(catalog,true)',context);
 assert.doesNotMatch(selected,/personal-model-use/);
 assert.match(selected,/personal-model-remove/);
 assert.match(html,/<span class="mm-tags"><span>图文<\/span><span>编程<\/span><\/span>/);
 assert.match(html,/mm-row/);
 assert.match(html,/mm-actions/);
 const css=readFileSync(new URL('../../web/identity.css',import.meta.url),'utf8');
 assert.match(css,/\.my-models\.mm-flow \.mm-columns/);
 assert.match(css,/\.my-models \.mm-row/);
 assert.match(css,/mm-flow-bridge/);
 assert.match(css,/\.mm-row-meta \.mm-tags\{display:inline-flex;gap:4px;flex-wrap:nowrap\}/);
});

test('empty selected models show a right-to-left pick guide',()=>{
 const window={innerWidth:1500,innerHeight:900};
 const context=vm.createContext({truncYuan,modelBrandMark,window,employeeApi:null,catalog,esc,ico:n=>`<i data-icon="${n}"></i>`,personalModelPages:{selected:0,available:0},personalBaseRate:()=>({}),personalPrice:()=>'',personalModelAccess:()=>({action:'paid-create',label:'可用'}),personalModelBalance:()=>''});
 const html=vm.runInContext(section(' const personalModelLibraryTitle=', '\n }\n')+'\n }\npersonalModelCollection([],true)',context);
 assert.match(html,/mm-empty-guide/);
 assert.match(html,/加入模型库/);
 assert.match(html,/备选模型库/);
 assert.match(html,/从右侧/);
 const css=readFileSync(new URL('../../web/identity.css',import.meta.url),'utf8');
 assert.match(css,/mm-add-nudge/);
 assert.match(css,/mm-flow-bridge/);
});

test('historical model balances render decimal principal and tiny gifts without integer conversion errors',()=>{
 const model={model_id:'deepseek-flash',name:'DeepSeek Flash',paid_fen:'911.1452360000',gift_fen:'0.0000000001',gift_code_fen:'0.0000000001'};
 let detail;
 const ctx=vm.createContext({truncYuan,modelBrandMark,personalBilling:{credit_scopes:[model],model_balances:[model]},esc,btn:()=>'',billingPager:()=>'',personalMoney:n=>`¥${(Number(n)/100).toFixed(2)}`,dialog:(_title,html)=>detail=html});
 vm.runInContext(section(' function personalScopeRows(',' function personalModelBalance('),ctx);
 const html=vm.runInContext('personalScopedBalance(personalBilling)',ctx);
 assert.match(html,/历史专属余额/);assert.match(html,/¥9.11/);assert.match(html,/赠送/);
 vm.runInContext(section(' function modelPackBalances(',' async function modelPackOrders(')+'modelPackBalances()',ctx);
 assert.match(detail,/剩余额度<\/dt><dd>¥9.11/);assert.doesNotMatch(detail,/NaN|Infinity/);
});

test('public market displays an observed peak price or labels the catalog fallback',async()=>{
 const nodes={'market-detail':{},'model-grid':{}};
 const window={SemiflyModels:catalog};
 const document={getElementById:id=>nodes[id]??null,querySelector:()=>null,addEventListener(){}};
 const explorer=readFileSync(new URL('../../web/model-explorer.js',import.meta.url),'utf8');
 const background=readFileSync(new URL('../../web/model-background.js',import.meta.url),'utf8');
 for(const peak of [null,{miss:2.5,hit:0.04,output:8}]){
  const feed={current_period:'peak',models:[{id:'deepseek-flash',status:'fresh',checked_at:'2026-11-27T02:00:00Z',rates:{miss:1,hit:0.02,output:4},peak_rates:peak}]};
  const context=vm.createContext({truncYuan,modelBrandMark,window,document,ResizeObserver:class{disconnect(){} observe(){}},setInterval(){},AbortSignal,fetch:async()=>({ok:true,json:async()=>feed})});
  vm.runInContext(background,context);vm.runInContext(explorer,context);
  await new Promise(resolve=>setImmediate(resolve));
  window.ModelExplorer.route('deepseek-flash',()=>true);
  const html=nodes['market-detail'].innerHTML;
  assert.match(html,peak?/输入未命中<\/th><td>¥2\.5<\/td>/:/输入未命中<\/th><td>¥2<\/td>/);
  assert.match(html,peak?/官网已核对/:/高峰价暂为目录参考价/);
  if(!peak)assert.doesNotMatch(html,/最近核对|官网已核对/);
 }
});

test('market estimator rejects fractional or out-of-range Token counts without an estimate',()=>{
 const out={}, token={value:'100000',dataset:{mxTokens:'miss'},validity:{badInput:false},setAttribute(name,value){this[name]=value;}};
 const explorer=readFileSync(new URL('../../web/model-explorer.js',import.meta.url),'utf8');
 const doc={getElementById:()=>out,querySelectorAll:()=>[token]};
 const context=vm.createContext({truncYuan,modelBrandMark,document:doc,current:'glm-5.3',getModel:()=>({}),pricing:()=>({rates:{miss:8}}),money:n=>'¥'+n});
 vm.runInContext(explorer.slice(explorer.indexOf(' function estimate(){'),explorer.indexOf(' async function refresh()')),context);
 const estimate=()=>vm.runInContext('estimate()',context);
 estimate();assert.equal(out.textContent,'¥0.8');assert.equal(token['aria-invalid'],'false');
 for(const value of ['100000.5','-1','10000001']){
  token.value=value;estimate();assert.match(out.textContent,/整数 Token/);assert.equal(token['aria-invalid'],'true');
 }
});

const intent={id:'deepseek-flash',scope:'personal'};
const key={id:'test',label:'<script>',model_ids:['deepseek-flash'],limit_yuan:'10',used_yuan:'2'};

test('key manager keeps creation in model setup and retains revoked key records',()=>{
 const html=apiPage({balance:'10000',keys:[key,{...key,id:'revoked',label:'hidden-key',revoked_at:'today'}]});
 assert.match(html,/创建通用 Key/);assert.match(html,/href="#personal\/connect\/all"/);assert.match(html,/href="#personal\/models"/);
 assert.match(html,/&lt;script&gt;/);assert.match(html,/hidden-key/);assert.match(html,/data-tone="stopped">已停用/);assert.doesNotMatch(html,/data-live="paid-create"|api-connection/);
 assert.match(html,/有效 Key<\/span><b>1 把/);
 assert.match(html,/>可调用模型<\/th>/);assert.match(html,/aria-valuetext="已用 ¥2.00 \/ 上限 ¥10.00"/);assert.match(html,/aria-valuenow="20.00"/);
});
test('dedicated creation posts exactly one model even when other models are available',async()=>{
 const calls=[],context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,me:{user:{id:'u'}},companyEmployeeUi:()=>false,wholeFen,personalCatalog:()=>catalog,api:async(path,body)=>{calls.push({path,body});return body?{secret:'fake'}:{enabled:true,models:catalog,keys:[key],list_credit_fen:'10000',unallocated_fen:'9000'};}});
 vm.runInContext(section(' async function createPersonalModelKey(', ' function personalRechargeNext('),context);
 await vm.runInContext("createPersonalModelKey('glm-5.3','My tool','10.00')",context);
 assert.deepEqual(JSON.parse(JSON.stringify(calls[1].body)),{label:'My tool',models:['glm-5.3'],limit_yuan:'10.00'});
});
test('dedicated creation rechecks availability, credit, key count and cap before issuing',async()=>{
 const base={enabled:true,models:catalog,keys:[],list_credit_fen:'10000',unallocated_fen:'10000'};
 for(const [patch,limit] of [[{models:[]},'10'],[{list_credit_fen:'0'},'10'],[{unallocated_fen:'100'},'10'],[{},'0'],[{},'bad']]){
  let posts=0;const context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,me:{user:{id:'u'}},companyEmployeeUi:()=>false,wholeFen,personalCatalog:()=>catalog,api:async(_,body)=>{if(body)posts++;return {...base,...patch};}});
  vm.runInContext(section(' async function createPersonalModelKey(', ' function personalRechargeNext('),context);
  await assert.rejects(vm.runInContext(`createPersonalModelKey('deepseek-flash','label',${JSON.stringify(limit)})`,context));assert.equal(posts,0);
 }
});
test('model intent supports every catalog entry and rejects stale or invalid persisted data',()=>{
 let stored=null;
 const context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,window:{SemiflyModels:catalog},localStorage:{getItem:()=>stored,setItem:(_,v)=>stored=v}});
 vm.runInContext("const modelIntentKey='test';"+section(' function readModelIntent(){',' function modelIntentNote('),context);
 for(const m of catalog){assert.equal(vm.runInContext(`chooseModelIntent(${JSON.stringify(m.id)},'personal')`,context),true);assert.equal(vm.runInContext('readModelIntent().id',context),m.id);}
 for(const value of ['invalid',JSON.stringify({...intent,at:Date.now()-8*86400000}),JSON.stringify({...intent,scope:'unknown',at:Date.now()}),JSON.stringify({...intent,at:Date.now()+86400000})]){stored=value;assert.equal(vm.runInContext('readModelIntent()',context),null);}
 assert.equal(vm.runInContext("chooseModelIntent('invented','personal')",context),false);
});
test('creation preselects the chosen model, or the saved selection for direct personal entry',()=>{
 for(const [saved,panelOrg,expected] of [[intent,null,1],[null,null,2],[null,{},1]]){
  let html='';
  const context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,panelOrg,personalChosenModels:()=>['deepseek-flash','deepseek-v4-pro'],readModelIntent:()=>saved,personalSelected:'deepseek-flash',esc,form:(_,markup)=>html=markup,document:{querySelector:()=>({dataset:{}})},updatePaidKeyPreview:()=>{}});
  vm.runInContext(section(' function paidKeyCreateForm(credit){'," document.addEventListener('change',e=>{")+`;paidKeyCreateForm(${JSON.stringify({models:catalog.slice(0,3),unallocated_fen:'10000'})});`,context);
  assert.equal((html.match(/name="models"[^>]* checked/g)||[]).length,expected);
 }
});
test('recharge preserves chosen model context and offers a return route before and after funding',()=>{
 const context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,readModelIntent:()=>intent,window:{SemiflyModels:catalog},esc,ico:()=>''});
 vm.runInContext(section(' function personalRechargeNext(data){',' function personalApiContent('),context);
 for(const balance of ['0','10000']){const html=vm.runInContext(`personalRechargeNext({list_credit_fen:'${balance}'})`,context);assert.match(html,/已记住 DeepSeek Flash/);assert.match(html,/#personal\/connect\/deepseek-flash/);assert.match(html,balance==='0'?/返回 API 配置/:/继续配置 API Key/);}
});
test('my models remembers additions and removals per account without modifying key permissions',()=>{
 const storage=new Map(),me={user:{id:'a'}},paidCredit={keys:[key]},context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,modelIntentKey:'intent',me,paidCredit,personalPilot:null,personalCatalog:()=>catalog,readModelIntent:()=>null,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}});
 vm.runInContext(section(' const personalModelChoices=new Map();',' function personalModelCollection('),context);
 const ids=()=>Array.from(vm.runInContext('personalChosenModels()',context));
 assert.deepEqual(ids(),[]);
 vm.runInContext("setPersonalModelChoice('glm-5.3',true);setPersonalModelChoice('deepseek-flash',false)",context);
 assert.deepEqual(ids(),['glm-5.3']);
 assert.deepEqual(paidCredit.keys[0].model_ids,['deepseek-flash']);
 vm.runInContext('personalModelChoices.clear()',context);
 assert.deepEqual(ids(),['glm-5.3']);
 me.user.id='b';assert.deepEqual(ids(),[]);
 vm.runInContext("setPersonalModelChoice('deepseek-flash',false)",context);assert.deepEqual(ids(),[]);
 assert.equal(vm.runInContext("setPersonalModelChoice('unknown',true)",context),false);
 vm.runInContext('setAllPersonalModels(true)',context);assert.equal(ids().length,catalog.length);
 vm.runInContext('setAllPersonalModels(false)',context);assert.deepEqual(ids(),[]);
 assert.deepEqual(paidCredit.keys[0].model_ids,['deepseek-flash']);
});


test('universal key uses all currently open models with one shared spending cap',async()=>{
 const open=[catalog[0],catalog[3],catalog[4]],calls=[];
 const context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,me:{user:{id:'u'}},companyEmployeeUi:()=>false,wholeFen,personalCatalog:()=>catalog,api:async(path,body)=>{calls.push({path,body});return body?{secret:'fake'}:{enabled:true,models:open,keys:[],list_credit_fen:'10000',unallocated_fen:'10000'};}});
 vm.runInContext(section(' async function createPersonalModelKey(', ' function personalRechargeNext('),context);
 await vm.runInContext(`createPersonalModelKey('all','通用 Key','10.00',${JSON.stringify(open.map(m=>m.id))})`,context);
 assert.deepEqual(JSON.parse(JSON.stringify(calls[1].body)),{label:'通用 Key',models:open.map(m=>m.id),limit_yuan:'10.00'});
});
test('universal key refuses issuance when no models are open',async()=>{
 let posts=0;
 const context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,me:{user:{id:'u'}},companyEmployeeUi:()=>false,wholeFen,personalCatalog:()=>catalog,api:async(_,body)=>{if(body)posts++;return {enabled:true,models:[],keys:[],list_credit_fen:'10000',unallocated_fen:'10000'};}});
 vm.runInContext(section(' async function createPersonalModelKey(', ' function personalRechargeNext('),context);
 await assert.rejects(vm.runInContext("createPersonalModelKey('all','通用 Key','10',['deepseek-flash'])",context));assert.equal(posts,0);
});
test('universal selection survives recharge without changing enterprise model intent',()=>{
 let stored=null;
 const context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,window:{SemiflyModels:catalog},localStorage:{getItem:()=>stored,setItem:(_,v)=>stored=v},esc,ico:()=>''});
 vm.runInContext("const modelIntentKey='test';"+section(' function readModelIntent(){',' function modelIntentNote(')+section(' function personalRechargeNext(data){',' function personalApiContent('),context);
 assert.equal(vm.runInContext("chooseModelIntent('all','personal')",context),true);
 assert.match(vm.runInContext("personalRechargeNext({list_credit_fen:'0'})",context),/#personal\/connect\/all/);
 assert.equal(vm.runInContext("chooseModelIntent('all','enterprise')",context),false);
});

test('universal key posts only the reviewed subset and never re-adds removed models',async()=>{
 const calls=[],context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,me:{user:{id:'u'}},companyEmployeeUi:()=>false,wholeFen,personalCatalog:()=>catalog,api:async(path,body)=>{calls.push({path,body});return body?{secret:'fake'}:{enabled:true,models:catalog,keys:[],list_credit_fen:'10000',unallocated_fen:'10000'};}});
 vm.runInContext(section(' async function createPersonalModelKey(', ' function personalRechargeNext('),context);
 await vm.runInContext("createPersonalModelKey('all','subset','10',['glm-5.3','glm-5.3'])",context);
 assert.deepEqual(JSON.parse(JSON.stringify(calls[1].body)),{label:'subset',models:['glm-5.3'],limit_yuan:'10'});
});
test('universal key rejects empty, unknown and newly unavailable selections before posting',async()=>{
 for(const ids of [[],['unknown'],['glm-5.3']]){
  let posts=0;const context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,me:{user:{id:'u'}},companyEmployeeUi:()=>false,wholeFen,personalCatalog:()=>catalog,api:async(_,body)=>{if(body)posts++;return {enabled:true,models:[catalog[0]],keys:[],list_credit_fen:'10000',unallocated_fen:'10000'};}});
  vm.runInContext(section(' async function createPersonalModelKey(', ' function personalRechargeNext('),context);
  await assert.rejects(vm.runInContext(`createPersonalModelKey('all','test','10',${JSON.stringify(ids)})`,context));assert.equal(posts,0);
 }
});
test('universal selection starts with open models and remains scoped to each account',()=>{
 const me={user:{id:'a'}},context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,me,paidCredit:{models:catalog.slice(0,3)},personalConnectDraftKey:id=>me.user.id+':'+id});
 vm.runInContext(section(' const personalUnifiedSelections=new Map();',' function personalConnectModelId()'),context);
 assert.equal(vm.runInContext('personalUnifiedSelectedModels().length',context),3);
 vm.runInContext("personalUnifiedSelections.set('a:all',[])",context);
 assert.equal(vm.runInContext('personalUnifiedSelectedModels().length',context),0);
 me.user.id='b';assert.equal(vm.runInContext('personalUnifiedSelectedModels().length',context),3);
 me.user.id='a';assert.equal(vm.runInContext('personalUnifiedSelectedModels().length',context),0);
});

// PostgreSQL numeric(30,10) balances must pass through the actual UI formatter.
test('key manager renders decimal-fen production balances without a BigInt exception',()=>{
 const context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,me:{user:{id:'u'}},companyEmployeeUi:()=>false,paidCredit:{models:catalog,keys:[key],list_credit_fen:'0.0000000000',unallocated_fen:'0'},ico:()=>'',esc});
 vm.runInContext(section(' const wholeFen=', ' const employeeCatalog='),context);
 vm.runInContext(section(' function keyLimitFields(',' function paidKeyPanel(){'),context);
 assert.match(vm.runInContext('personalApiContent()',context),/账户可用额度<\/span><b>¥0.00<\/b>/);
 for(const [value,want] of [['10000.0000000000','¥100.00'],['9999.9999999999','¥99.99'],['900719925474099312.1234567890','¥9007199254740993.12'],['-123.456','-¥1.23']]){
  assert.equal(vm.runInContext(`personalMoney(${JSON.stringify(value)})`,context),want);
 }
});
test('model key creation accepts decimal-fen balances and still blocks zero credit',async()=>{
 for(const balance of ['10000.1234567890','0.0000000000']){
  let posts=0;
  const context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,me:{user:{id:'u'}},companyEmployeeUi:()=>false,wholeFen,personalCatalog:()=>catalog,api:async(_,body)=>{if(body){posts++;return {secret:'fake'};}return {enabled:true,models:catalog,keys:[],list_credit_fen:balance,unallocated_fen:'10000'};}});
  vm.runInContext(section(' async function createPersonalModelKey(', ' function personalRechargeNext('),context);
  const call=()=>vm.runInContext("createPersonalModelKey('deepseek-flash','test','10')",context);
  if(balance.startsWith('0.')){await assert.rejects(call);assert.equal(posts,0);}else{await call();assert.equal(posts,1);}
 }
});

test('selected collection scopes a new shared key to only chosen open models',async()=>{
 const open=[catalog[0],catalog[3],catalog[4]],calls=[],me={user:{id:'selected-owner'}};
 let chosen=[open[0].id,open[2].id,catalog[2].id];
 const saved=new Map(),sessionStorage={getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,value)};
 const credit={enabled:true,models:open,keys:[],list_credit_fen:'10000',unallocated_fen:'10000'};
 const context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,companyEmployeeUi:()=>false,sessionStorage,me,paidCredit:credit,personalChosenModels:()=>chosen,personalConnectDraftKey:id=>me.user.id+':'+id,wholeFen,personalCatalog:()=>catalog,api:async(path,body)=>{if(body)calls.push(body);return body?{secret:'fake'}:credit;}});
 vm.runInContext(section(' const personalUnifiedSelections=new Map();',' function personalConnectModelId()')+section(' async function createPersonalModelKey(', ' function personalRechargeNext('),context);
 assert.equal(vm.runInContext('prepareSelectedModelKey()',context),true);
 await vm.runInContext("createPersonalModelKey('all','selected','10',personalUnifiedSelectedModels().map(m=>m.id))",context);
 assert.deepEqual(Array.from(calls[0].models),[open[0].id,open[2].id]);
 assert.deepEqual(Array.from(vm.runInContext('personalUnifiedRestorableModels().map(m=>m.id)',context)),[open[0].id,open[2].id]);
 vm.runInContext(`personalUnifiedSelections.set('selected-owner:all',['${open[0].id}']);saveLibraryKeySelection('selected-owner:all');personalUnifiedSelections.clear();personalLibraryKeyScopes.clear();`,context);
 assert.deepEqual(Array.from(vm.runInContext('personalUnifiedSelectedModels().map(m=>m.id)',context)),[open[0].id]);
 assert.deepEqual(Array.from(vm.runInContext('personalUnifiedRestorableModels().map(m=>m.id)',context)),[open[0].id,open[2].id]);
 chosen=[catalog[2].id];assert.equal(vm.runInContext('prepareSelectedModelKey()',context),false);
 chosen=[];assert.equal(vm.runInContext('prepareSelectedModelKey()',context),false);
 chosen=[open[1].id];me.user.id='other-owner';assert.equal(vm.runInContext('prepareSelectedModelKey()',context),true);
 assert.deepEqual(Array.from(vm.runInContext('personalUnifiedSelectedModels().map(m=>m.id)',context)),[open[1].id]);
 me.user.id='selected-owner';assert.deepEqual(Array.from(vm.runInContext('personalUnifiedSelectedModels().map(m=>m.id)',context)),[open[0].id]);
});


test('model key form accepts decimal-fen API values and still renders generation',()=>{
 const context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,me:{user:{id:'u'}},companyEmployeeUi:()=>false,personalConnectIssued:null,personalConnectModelId:()=> 'deepseek-flash',personalCatalog:()=>catalog,personalModelAccess:()=>({action:'paid-create'}),personalConnectDrafts:new Map(),personalConnectDraftKey:id=>id,personalConnectStep:'key',personalConnectBusy:false,personalConnectConfig:()=>'',wholeFen,esc,ico:()=>'',personalMoney:n=>String(n),paidCredit:{enabled:true,models:catalog,keys:[],list_credit_fen:'14000.0000000000',unallocated_fen:'14000.0000000000'}});
 const html=vm.runInContext(section(' function personalConnectContent(){',' async function createPersonalModelKey(')+'personalConnectContent()',context);
 assert.match(html,/id="live-model-key"/);assert.match(html,/生成专属 Key/);assert.match(html,/value="140.00"/);
});
test('decimal unallocated credit permits issuing a reviewed key without rounding up',async()=>{
 let posts=0;const context=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,me:{user:{id:'u'}},companyEmployeeUi:()=>false,wholeFen,personalCatalog:()=>catalog,api:async(_,body)=>{if(body){posts++;return {secret:'fixture'};}return {enabled:true,models:catalog,keys:[],list_credit_fen:'1000.9999999999',unallocated_fen:'1000.9999999999'};}});
 vm.runInContext(section(' async function createPersonalModelKey(', ' function personalRechargeNext('),context);
 await vm.runInContext("createPersonalModelKey('deepseek-flash','decimal','10.00')",context);
 await assert.rejects(vm.runInContext("createPersonalModelKey('deepseek-flash','decimal','10.01')",context));assert.equal(posts,1);
});

test('key manager shows a single account balance and keeps stopped keys in their own fold',()=>{
 const html=apiPage({balance:'10000',keys:[key,{...key,id:'k2',label:'Stopped',revoked_at:'today',used_yuan:'2.00'}]});
 assert.match(html,/管理 Key/);
 assert.match(html,/有效 Key<\/span><b>1 把/);
 assert.equal((html.match(/账户可用额度/g)||[]).length,1);
 assert.match(html,/按 Key 名称或尾号搜索/);
 assert.match(html,/data-live="key-detail"/);
 assert.match(html,/<tr[^>]*id="key-test"[\s\S]*?data-live="paid-rename"/);
 assert.doesNotMatch(html,/<details class="api-stopped">[\s\S]*data-live="paid-rename"/);
 assert.match(html,/<details class="api-stopped">[\s\S]*id="key-k2"[\s\S]*<\/details>/);
 assert.doesNotMatch(html,/<details class="api-stopped" open/);
 assert.match(html,/<tbody><tr[^>]*id="key-test"[\s\S]*?<\/tbody>/);
});
test('Key details and limit editor use the same budget as the list',()=>{
 const selected={...key,used_yuan:'0.86',limit_yuan:'9.96'},paidCredit={list_credit_fen:'0',unallocated_fen:'0',keys:[selected]};
 let dialog='';
 const ctx=vm.createContext({truncYuan,modelBrandMark,employeeApi:null,me:{user:{id:'u'}},companyEmployeeUi:()=>false,paidCredit,esc,cleanYuan:v=>Number(v).toFixed(2),ico:()=>'',showDialog:value=>dialog=value,document:{getElementById:()=>null},form:(title,body)=>{dialog=body;},b:{dataset:{id:selected.id},closest:()=>true},action:'paid-limit'});
 vm.runInContext(section(' function keyLimitFields(',' function paidKeyPanel(){')+'personalKeyDetail(paidCredit.keys[0])',ctx);
 assert.match(dialog,/¥0.86<\/b> \/ ¥9.96/);
 assert.match(dialog,/含未结算调用的预占/);
 assert.match(dialog,/data-live="key-usage"/);
 vm.runInContext("(()=>{"+section("   else if(action==='paid-limit'){","   else if(action==='paid-rename')").replace('else if','if')+"})()",ctx);
 assert.match(dialog,/这把 Key 最多可设 <b>¥0.86<\/b>（含已用 ¥0.86）/);
 assert.match(dialog,/name="limit_yuan"[^>]*value="9.96"/);
});
test('usage by key renders each key name as a link back to key management',()=>{
 // No `org` in the context on purpose: personalUsageContent() must not reference it.
 const ctx=vm.createContext({truncYuan,modelBrandMark,me:{user:{id:'u'}},companyEmployeeUi:()=>false,personalUsagePeriod:'month',personalUsageView:'keys',personalUsagePage:0,personalUsageState:{owner:'u',period:'month',data:{totals:{input_tokens:'100',output_tokens:'50',cash_fen:'100',unsettled_calls:0},keys:[{id:'k1',name:'Main',key_hint:'abc123',input_tokens:'100',output_tokens:'50',cash_fen:'100',revoked_at:null}]}},window:{innerWidth:1200,innerHeight:900},esc,ico:()=>'',personalMoney:n=>'¥'+n,employeeApi:null,personalUsageView:'keys'});
 const html=vm.runInContext(section(' function personalUsageContent(){',' function paidUsagePanel(){')+'personalUsageContent()',ctx);
 assert.match(html,/<h1 id="pu-title">API 密钥用量<\/h1>/);assert.match(html,/data-live="usage-key-open"/);
 assert.match(html,/href="#personal\/keys"/);assert.match(html,/data-id="k1"/);assert.match(html,/Main/);
});
