import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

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
  assert.match(submitSource,/action === 'code'[\s\S]{0,200}body = b\.model_id[\s\S]{0,120}: \{\}; \/\/ one-click/);
});

test('special request page offers model selection and shows two-stage approval progress',async()=>{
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
  assert.match(html,/name="model_id"/);
  assert.match(html,/name="reason"/);
  assert.match(html,/name="customer_price_percent"/);
  assert.match(html,/DeepSeek Flash/);
  assert.match(html,/GLM-5.3/);
});

test('special request submit posts model_ids array, percent and reason',()=>{
  assert.match(submitSource,/action === 'code-request'/);
  assert.match(submitSource,/path = '\/api\/cw\/code-requests'/);
  assert.match(submitSource,/model_ids:\[b\.model_id\]/);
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

test('backend enforces two-stage order and issues code only on owner approval',()=>{
  const src=readFileSync(new URL('../../server/src/cw-partners.mjs',import.meta.url),'utf8');
  assert.match(src,/status='pending_owner',boss_by=\$2,boss_at=now\(\)/);
  assert.match(src,/特批申请须由老板先审批/);
  assert.match(src,/最终审批须由该 VIP 的负责员工完成/);
  assert.match(src,/INSERT INTO cw_codes[\s\S]{0,300}await uniqueCode\(db\)/);
  assert.match(src,/queueVipCodeRequestMail\(db, cfg, mail, r\.id, 'submitted'\)/);
  assert.match(src,/queueVipCodeRequestMail\(pool, cfg, mail, rid/);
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
