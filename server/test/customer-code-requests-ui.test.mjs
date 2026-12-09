import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../private/workspace.js',import.meta.url),'utf8');
const settle=()=>new Promise(r=>setImmediate(r));
function app(fetch,hash='#direct'){
 const nodes=new Map(),events={},domEvents={},location={search:'',hash,origin:'https://test.invalid'},parent={};
 const node=s=>{if(!nodes.has(s))nodes.set(s,{innerHTML:'',textContent:'',hidden:false,dataset:{},classList:{toggle(){},add(){},remove(){}},showModal(){this.open=true;},close(){this.open=false;},replaceChildren(){}});return nodes.get(s)};
 const dialog=node('#dialog'),form=node('#dialogForm');
 form.querySelector=s=>s==='.form-error'?(form.error??={textContent:''}):s==='[type=submit]'?(form.submit??={disabled:false}):node(s);
 class FormData{constructor(f){this.fields=f.fields||{}}*[Symbol.iterator](){for(const [k,v] of Object.entries(this.fields))yield [k,v];}}
 const context=vm.createContext({innerHeight:900,fetch,AbortSignal,URLSearchParams,FormData,location,parent,window:{},document:{body:node('body'),querySelector:node,addEventListener:(k,f)=>domEvents[k]=f},addEventListener:(k,f)=>events[k]=f});
 vm.runInContext(source,context);
 return {nodes,events,domEvents,location,form,dialog,html:()=>node('#content').innerHTML,click:act=>domEvents.click({target:{closest:s=>s==='[data-act]'?{dataset:act,disabled:false}:null,id:''}})};
}
const response=data=>({ok:true,json:async()=>data});
const dashboard={staff:{role:'operations',admin:false,name:'员工'},counts:{}};
const dates={starts_at:'2026-12-01T00:00:00+08:00',ends_at:new Date(Date.parse('2027-01-01T00:00:00+08:00')+86400000).toISOString()};
const grants=[
 {id:'pending1',promo_code:null,name:'客户特殊推广申请',reason:'客户要求四折，预计充值一万元',status:'pending',state:'pending',customer_price_percent:40,min_cash_fen:1000,created_by:'me',created_at:'2026-11-28T10:00:00+08:00',grant_mode:'special'},
 {id:'approved1',promo_code:'ABCDEFGH',name:'客户特殊推广申请',reason:'年度合作特批',status:'active',state:'active',customer_price_percent:35,min_cash_fen:500,created_by:'me',created_at:'2026-11-27T10:00:00+08:00',decided_at:'2026-11-28T09:00:00+08:00',grant_mode:'special'}
];
const acquisition={administrator:false,owners:[],partners:[],codes:[],orders:[],vip_orders:[],grants};
test('one-click customer code dialog asks only for dates and never lets staff pick a code',async()=>{
 const posted=[];
 const a=app(async(path,options)=>{
  if(options?.method==='POST'){posted.push(JSON.parse(options.body));return response({id:'new1',status:'active',promo_code:'QRSTUVWX'});}
  if(path.includes('dashboard'))return response(dashboard);
  return response(acquisition);
 });
 await settle();assert.match(a.html(),/一键生成客户推广码/);assert.doesNotMatch(a.html(),/用途名称|8 个英文字母/);
 await a.click({act:'direct-new'});
 const body=a.form.innerHTML;
 assert.match(body,/以 <b>G<\/b> 开头的公司五折促销码|G<\/b> 开头/);assert.match(body,/name="starts_at"/);assert.match(body,/name="ends_at"/);
 assert.doesNotMatch(body,/name="promo_code"|name="reason"|name="customer_price_percent"|提交审批/);
 a.form.fields={starts_at:'2026-12-01',ends_at:'2027-01-01'};
 await a.form.onsubmit({preventDefault(){}});await settle();
 assert.equal(posted.length,1);assert.equal(posted[0].grant_mode,'quick');assert.equal(posted[0].business_line,'direct');assert.equal(posted[0].promo_code,undefined);
 assert.deepEqual(posted[0],{grant_mode:'quick',business_line:'direct',starts_at:'2026-12-01T00:00:00+08:00',ends_at:dates.ends_at});
});
test('my applications show the three approval steps and release the QR code only after approval',async()=>{
 const a=app(async path=>path.includes('dashboard')?response(dashboard):path.includes('business/customers')?response({customers:[],staff:[]}):response(acquisition),'#customerapplications');
 await settle();
 const html=a.html();
 for(const label of ['我的申请已提交','我的申请老板已批复','这件事情已成功'])assert.match(html,new RegExp(label));
 assert.match(html,/批复后生成推广码/);assert.match(html,/ABCDEFGH/);assert.match(html,/申请特殊推广码/);
 await a.click({act:'application-new'});await settle();
 assert.match(a.form.innerHTML,/申请理由（必填）/);assert.match(a.form.innerHTML,/name="customer_price_percent"/);assert.match(a.form.innerHTML,/name="min_cash_yuan"/);assert.match(a.form.innerHTML,/name="cap_yuan"/);
 assert.doesNotMatch(a.form.innerHTML,/name="promo_code"/);
 a.dialog.close();
 await a.click({act:'application-open',id:'pending1'});
 assert.match(a.form.innerHTML,/等待老板批复/);assert.doesNotMatch(a.form.innerHTML,/推广码二维码/);
 await a.click({act:'application-open',id:'approved1'});
 assert.match(a.form.innerHTML,/ABCDEFGH/);assert.match(a.form.innerHTML,/推广码二维码/);assert.match(a.form.innerHTML,/复制推广链接/);
});
