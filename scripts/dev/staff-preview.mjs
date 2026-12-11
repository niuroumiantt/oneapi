/** Local-only review host. Never proxies production; illustrative data lives in memory. */
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import qrcode from 'qrcode-generator';
import {OFFICIAL_MODELS,publicCapabilities} from '../../server/src/official-models.mjs';
import {REFERENCE_PROVIDERS} from '../../server/src/compare-network.mjs';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../../',import.meta.url));
const port=Number(process.env.STAFF_PREVIEW_PORT||3326);
const roles={operations:'员工身份',platform_admin:'老板身份'};
const stamp='2026-11-26T02:20:00.000Z';
const customers=[['c1','E26-示例01','示例 · 云帆科技','enterprise'],['c2','P26-示例02','示例 · 林同学','personal'],['c3','E26-示例03','示例 · 远山设计','enterprise']].map(([id,code,name,kind],i)=>({id,code,name,kind,email:`customer${i+1}@example.com`,tags:i===0?['重点客户']:[],stage:i===0?'following':'new',owner_subject:i===2?'other-demo':'demo',owner_name:i===2?'其他员工':'示例员工',list_credit_fen:180000,balance_fen:90000,recharged_fen:100000,credit_spent:0,credit_granted:0,calls_30d:24+i,last_call_at:stamp,created_at:stamp,open_tickets:1,members:3,organization_id:kind==='enterprise'?id:null}));
let tickets=[['t1','充值到账进度咨询','billing','open','first_line','c1'],['t2','客户端连接需要协助','question','in_progress','first_line','c2'],['t3','模型请求超时待排查','bug','in_progress','technical','c3']].map(([id,subject,category,status,tier,cid])=>({id,subject,category,status,tier,customer_id:cid,name:customers.find(c=>c.id===cid).name,customer_code:customers.find(c=>c.id===cid).code,email:'customer@example.com',created_at:stamp,body:'这是本地示例工单，用于检查处理流程。请协助核对并告知下一步。',replies:[]}));
const notes=new Map();
const promotionGrants=[];
const newPromoCode=()=>{for(let i=0;i<20;i++){const code='G'+Array.from({length:7},()=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.floor(Math.random()*26)]).join('');if(!promotionGrants.some(g=>g.promo_code===code))return code;}return null;};
const grantView=g=>({...g,state:g.status==='active'?(Date.parse(g.ends_at)<=Date.now()?'expired':Date.parse(g.starts_at)>Date.now()?'scheduled':'active'):g.status});
let answers=[{id:'a1',category:'question',question:'如何配置 API 接入地址？',answer:'在客户端中填写 API 接入地址，再使用自己的 API 密钥进行连接测试。',published:false,use_count:0}];
const financial={current:{month:'2026-11',accrual:{revenue:1200,upstream_cost:480,sales_cost:460,other_cost:20,gross_profit:720,operating_profit:720,channel_cost:0,credit_list:0,list_margin:0},cash:{received:2000,refunded:0,supplier_paid:600,channel_cost:0,net:1400,invoiced:0},balances:{customer_cash:800,credit_unused:0},by_product:[],by_customer:[],by_supplier:[]},series:Array.from({length:12},(_,i)=>{const d=new Date(2026,11-11+i,1);const r=300+i*i*9+(i%3)*80;return{month:d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'),revenue:r,upstream_cost:r*.42,credit_list:r*.3,received:r*1.4,refunded:i%4?0:60,supplier_paid:r*.5,channel_cost:r*.006};})};
const models=[['deepseek-flash','DeepSeek Flash','deepseek-v4-flash',1,4,18464,242,249.15,41200000,1900,0],['deepseek-flash-0910','DeepSeek Flash 0910','deepseek-v4-flash-0910',1,4,473,1,3.58,900000,2300,8],['glm-5.3','GLM-5.3','glm-5.3',8,28,4630,393,152.57,9100000,4200,20],['glm-5.3-flash','GLM-5.3-Flash','glm-5.3-flash',0.8,2.8,21,0,0.58,40000,1300,30],['glm-5.4','GLM-5.4','glm-5.4',8,28,0,0,0,0,null,null],['kimi-k3.1-pro','Kimi K3.1 Pro','kimi-k3.1-pro',13,68,0,0,0,0,null,null]].map(([id,name,upstream_model,input_yuan,output_yuan,calls,failed,yuan,tokens,p95_ms,days],i)=>({id,name,upstream_model,upstream:'kerapi',routed:true,paused:id==='glm-5.4',reason:id==='glm-5.4'?'上游限流，等待恢复':'',input_yuan,output_yuan,calls,failed,yuan,tokens,p95_ms,last_call_at:days===null?null:new Date(Date.now()-days*86400000-3600000).toISOString()}));
const invoice={id:'i1',customer_id:'c1',customer_code:customers[0].code,customer_name:customers[0].name,title:'示例 · 云帆科技',direction:'output',invoice_type:'general',amount_fen:100000,status:'requested',created_at:stamp};
const transfer={id:'b1',customer_code:customers[0].code,customer_name:customers[0].name,customer_kind:'enterprise',cash_fen:100000,face_fen:200000,received_day:'2026-11-26',payer_name:customers[0].name,reference:'DEMO-ONLY-001',status:'pending',created_by:'other-demo',created_by_name:'示例同事',created_at:stamp};
const apiModels=OFFICIAL_MODELS.slice(0,3).map(m=>({id:m.id,name:m.name,family:m.family,tags:m.tags,uses:m.uses,capabilities:publicCapabilities(m,32768),input_yuan:m.rates.input,cached_yuan:m.rates.cached,output_yuan:m.rates.output,peak_multiplier:m.peakPricing?2:1}));
const apiKeys=[{id:'local-demo-key',label:'示例 · 我的客户端',key_hint:'DEMO01',created_at:stamp,model_ids:null,limit_yuan:null,used_yuan:'12.35',calls:128,tokens:45200}];
const apiCalls=Array.from({length:12},(_,i)=>({id:'local-call-'+i,key_label:'示例 · 我的客户端',model_id:apiModels[i%apiModels.length].id,status:i===2?'failed':'settled',charged_yuan:i===2?'0':'0.0125',hold_yuan:0,input_tokens:1000+i*50,cached_input_tokens:200,output_tokens:800,latency_ms:320+i*80,error_code:i===2?'upstream_timeout':null,client:'示例客户端',created_at:new Date(Date.parse(stamp)-i*3600000).toISOString()}));
const apiStatus=()=>({enabled:true,user_id:'local-demo-employee',organization_name:'Semifly · 本地示例公司',organization_id:'local-demo-company',granted_yuan:'50',spent_yuan:'12.35',held_yuan:'0.40',available_yuan:'37.25',month_yuan:'12.35',calls_30d:128,failed_30d:1,base_url:`http://127.0.0.1:${port}/v1`,model_ids:apiModels.map(m=>m.id),models:apiModels,key_limit:5,keys:apiKeys,recent_calls:apiCalls,daily:Array.from({length:7},(_,i)=>({day:'2026-11-'+(20+i),model_id:apiModels[0].id,calls:10+i*2,yuan:0.5+i*0.1}))});
const mime={'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.html':'text/html','.png':'image/png','.webp':'image/webp'};
const privateFiles={'/api/staff/workspace/sales.js':'employee-sales.js','/api/staff/workspace/sales.css':'employee-sales.css','/api/staff/workspace/view':'workspace.html','/api/staff/workspace/console.js':'workspace.js','/api/staff/workspace/bridge.js':'workspace-bridge.js','/api/staff/select-menu.js':'select-menu.js','/api/staff/table-sort.js':'table-sort.js'};
const rootHtml=`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Semifly 员工工作台 · 本地评审</title><link rel="stylesheet" href="/site-header.css"><link rel="stylesheet" href="/console.css"><style>body{margin:0;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif}.preview-bar{position:fixed;inset:0 0 auto;height:42px;z-index:200;background:#edf1f6;border-bottom:1px solid #d5dce7;color:#3b4658;display:flex;align-items:center;gap:18px;padding:0 24px;font-size:13px}.preview-bar a{color:inherit;text-decoration:none;padding:4px 6px}.preview-bar a[aria-current]{font-weight:700;text-decoration:underline;text-underline-offset:5px}body.console-active>#previewBar{display:flex!important}#console-view{top:42px}.preview-bar nav{display:flex;gap:4px}.preview-bar span{margin-right:auto}.site-footer{display:flex;gap:18px;padding:12px 24px;color:#626875;font-size:12px;border-top:1px solid #e7e9ed}.site-footer a{margin-left:auto;color:inherit}.site-header-main{display:flex!important}.site-header .site-brand{width:auto}.site-header .site-account{margin-left:auto}.site-tools{min-height:45px}.preview-bar a:focus-visible{outline:2px solid #455d83}@media(max-width:650px){.preview-bar{height:70px;padding:8px 16px;flex-wrap:wrap;gap:2px}.preview-bar span{width:100%}#console-view{top:70px}.site-header .site-header-main{min-height:60px;padding-top:0}}</style><div class="preview-bar" id="previewBar" style="display:flex!important"><span><strong>本地评审</strong> · 示例数据 · 操作不触及真实业务</span><nav aria-label="本地示例身份">${Object.entries(roles).map(([key,label])=>`<a href="/?identity=${key==='platform_admin'?'owner':'employee'}#console/${key==='platform_admin'?'owner/overview':'business/home'}" data-role="${key}">${label}</a>`).join('')}</nav></div><script src="/site-header.js"></script><script src="/console.js"></script><script>const role=new URLSearchParams(location.search).get('identity')==='owner'?'platform_admin':'operations';document.querySelector('[data-role="'+(Object.keys(${JSON.stringify(roles)}).includes(role)?role:'platform_admin')+'"]').setAttribute('aria-current','page');function route(){if(!location.hash.startsWith('#console/'))location.hash='console/business/home';else ConsoleUI.render(location.hash.slice(1));}addEventListener('hashchange',route);route();</script></html>`;
http.createServer(async(req,res)=>{
 const origin=`http://127.0.0.1:${port}`;
 if(![`127.0.0.1:${port}`,`localhost:${port}`].includes(req.headers.host)||req.headers.origin&&!['http://'+req.headers.host].includes(req.headers.origin)){res.writeHead(403);return res.end('Local access only');}
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'self'");
 const url=new URL(req.url,origin),p=url.pathname;
 let role=(req.headers.cookie||'').match(/(?:^|;\s*)previewRole=(\w+)/)?.[1]||'operations';
 if(!roles[role])role='operations';
 const finance=role==='platform_admin',staff={name:finance?'示例老板':'示例员工',role,finance,admin:role==='platform_admin',technical:false};
 const json=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
 const html=body=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(body);};
 try{
 if(p==='/'){const chosen=url.searchParams.get('identity')==='owner'?'platform_admin':'operations';res.setHeader('Set-Cookie',`previewRole=${chosen}; Path=/; HttpOnly; SameSite=Strict`);return html(url.searchParams.get('entry')==='legacy'?await readFile(path.join(root,'web/index.html'),'utf8'):rootHtml);}
 if(['/compare.html','/employee-api.html'].includes(p))return html(await readFile(path.join(root,'web',p.slice(1)),'utf8'));
 if(p==='/promotion/vip.html')return html('<!doctype html><meta charset="utf-8"><style>body{font:15px/1.8 system-ui;padding:32px;color:#343d50}h2{font-size:22px}</style><h2>VIP 招募与客户档案</h2><p>本地评审保留此业务入口；本轮未接入 VIP 独立工作台的数据与操作。</p><p>可返回左侧“商务概览”查看业务结构。</p>');
 if(url.searchParams.get('surface')==='owner'&&!finance)return json({error:'老板工作台需要独立的老板身份'},403);
 if(privateFiles[p]){res.setHeader('Content-Type',(mime[path.extname(privateFiles[p])]||'text/plain')+'; charset=utf-8');return res.end(await readFile(path.join(root,'server/private',privateFiles[p])));}
 if(/^\/[a-z0-9-]+\.(js|css|svg|png|webp)$/.test(p)){res.setHeader('Content-Type',mime[path.extname(p)]);return res.end(await readFile(path.join(root,'web',p.slice(1))));}
 if(p==='/api/platform/me')return json({
  user:{id:'local-demo-employee',name:staff.name},
  organizations:[{id:'local-demo-company',name:'本地示例公司',role:finance?'owner':'member',company_workspace:finance?'owner':'employee'}],
  personal_assets:false,backoffice:{business:true,technical:finance},
 });
 const api=p.replace('/api/staff/','');
 const myCustomers=finance?customers:customers.filter(c=>c.owner_subject==='demo');
 const myTickets=tickets.filter(t=>myCustomers.some(c=>c.id===t.customer_id));
 if(!finance&&/^(business\/(finance|invoices|bank-transfers|supplier-payments|suppliers)|workspace\/(business|overview)|payments\/)/.test(api))return json({error:'当前示例岗位没有财务权限'},403);
 if(!finance&&req.method==='GET'&&api==='business/discounts')return json({error:'公司折扣管理需要老板身份'},403);
 if(req.method!=='GET'){
  let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>20000)return json({error:'内容过长'},413);}const b=JSON.parse(raw||'{}');
  if(req.method==='POST'&&api==='business/discounts'){
   // Local simulation of the two customer-code flows, not financial privileges.
   if(b.business_line!=='direct')return json({error:'此预览只支持客户推广码申请'},403);
   const quick=b.grant_mode==='quick',starts=Date.parse(b.starts_at),ends=Date.parse(b.ends_at);
   if(!Number.isFinite(starts)||!Number.isFinite(ends)||ends<=starts||ends-starts>366*86400000||ends<=Date.now())return json({error:'有效期须在一年以内且结束晚于现在和开始日期'},400);
   const percent=quick?50:Number(b.customer_price_percent),minimum=quick?'0':String(b.min_cash_yuan??'0');
   if(!Number.isInteger(percent)||percent<1||percent>99||!/^\d+(?:\.\d{1,2})?$/.test(minimum)||Number(minimum)>50000)return json({error:'请核对折扣比例与最低实付金额'},400);
   const reason=quick?'一键生成的通用客户推广码（默认五折，无门槛）':String(b.reason||'').trim();
   if(!quick&&(reason.length<5||reason.length>500))return json({error:'请写清楚特殊申请的理由'},400);
   if(b.non_refundable!==undefined&&typeof b.non_refundable!=='boolean')return json({error:'退款规则格式不正确'},400);
   const customer=b.customer_id?customers.find(c=>c.id===b.customer_id):null;
   if(b.customer_id&&!customer)return json({error:'客户不存在或不在你的负责范围'},404);
   const promo=quick?newPromoCode():null;
   if(quick&&!promo)return json({error:'暂时无法生成唯一推广码，请稍后重试'},409);
   const status=quick?'active':'pending',creator=finance?'demo-owner':'demo';
   const grant={id:randomUUID(),name:quick?'通用客户推广码':(String(b.name||'').trim()||'客户特殊推广申请'),reason,business_line:'direct',grant_mode:quick?'quick':'special',audience:customer?'customer':'all',customer_id:customer?.id||null,customer_name:customer?.name||null,promo_code:promo,customer_price_percent:percent,min_cash_fen:Math.round(Number(minimum)*100),cap_fen:b.cap_yuan?Math.round(Number(b.cap_yuan)*100):null,non_refundable:quick?false:b.non_refundable===true,starts_at:new Date(starts).toISOString(),ends_at:new Date(ends).toISOString(),status,created_by:creator,created_by_name:staff.name,created_at:new Date().toISOString(),customers:0,paid_fen:0,refunded_fen:0,used_fen:0,decided_at:status==='active'?new Date().toISOString():null};
   promotionGrants.unshift(grant);return json({id:grant.id,status,promo_code:promo,grant_mode:quick?'quick':'special'},201);
  }
  const decision=api.match(/^business\/discounts\/([^/]+)\/(approve|reject|revoke)$/);
  if(req.method==='POST'&&decision){
   const [,grantId,action]=decision,grant=promotionGrants.find(g=>g.id===grantId),subject=finance?'demo-owner':'demo';
   if(!finance&&action!=='revoke')return json({error:'客户推广申请由老板审批'},403);
   if(!grant||!finance&&grant.created_by!==subject)return json({error:'推广码不存在或不属于你'},404);
   if(Date.parse(grant.ends_at)<=Date.now())return json({error:'推广码已过期，不能恢复或复用'},409);
   if(action==='revoke'?grant.status!=='active':grant.status!=='pending')return json({error:'这条申请已处理或当前状态不支持此操作'},409);
   if(action!=='revoke'&&grant.created_by===subject)return json({error:'不能审批自己的申请'},409);
   if(action==='reject'&&!b.note?.trim())return json({error:'请填写驳回原因'},400);
   const approved=action==='approve'&&grant.status==='pending'&&!grant.promo_code;
   const promo=approved?newPromoCode():null;
   if(approved&&!promo)return json({error:'暂时无法生成唯一推广码，请稍后重试'},409);
   Object.assign(grant,{status:{approve:'active',reject:'rejected',revoke:'revoked'}[action],decided_at:new Date().toISOString(),decided_by:subject,decided_by_name:staff.name,decision_note:b.note||'',...(promo?{promo_code:promo}:{})});return json({id:grant.id,status:grant.status,promo_code:grant.promo_code||null});
  }
  if(api==='self-api/keys'){
   if(!b.label?.trim()||b.label.length>50)return json({error:'请填写用途名称'},400);
   if(apiKeys.filter(k=>!k.revoked_at).length>=5)return json({error:'最多保留5枚有效Key'},409);
   if(b.limit_yuan!=null&&(!Number.isFinite(Number(b.limit_yuan))||Number(b.limit_yuan)<=0||Number(b.limit_yuan)>37.25))return json({error:'消费上限超过公司可用额度'},400);
   const k={id:randomUUID(),label:b.label,key_hint:'DEMO02',created_at:new Date().toISOString(),model_ids:b.models||null,limit_yuan:b.limit_yuan,used_yuan:0,calls:0,tokens:0};apiKeys.push(k);return json({key:k,secret:'local_demo_not_a_real_api_key_'+randomUUID(),show_once:true},201);
  }
  const apiKey=api.match(/^self-api\/keys\/([^/]+)\/(manage|revoke)$/);
  if(apiKey){const k=apiKeys.find(k=>k.id===apiKey[1]);if(!k)return json({error:'Key不存在'},404);if(apiKey[2]==='revoke')k.revoked_at=new Date().toISOString();else{if(b.limit_yuan!=null&&Number(b.limit_yuan)>37.25+Number(k.used_yuan||0))return json({error:'消费上限超过公司可用额度'},409);k.label=b.label;k.limit_yuan=b.limit_yuan;}return json({ok:true});}
  const ticket=api.match(/^business\/tickets\/([^/]+)\/(reply|triage)$/);
  if(ticket){const t=tickets.find(t=>t.id===ticket[1]);if(!t||!finance&&!customers.some(c=>c.id===t.customer_id&&c.owner_subject==='demo'))return json({error:'工单不存在或不在你的负责范围内'},404);if(ticket[2]==='triage'){t.category=b.category;t.tier=b.tier;}else{t.replies.push({body:b.body,created_by_name:'示例员工',created_at:new Date().toISOString()});t.status=b.close?'closed':'in_progress';}return json({ok:true});}
  const customer=api.match(/^business\/customers\/([^/]+)(\/notes)?$/);
  if(customer){const c=customers.find(c=>c.id===customer[1]);if(!c||!finance&&c.owner_subject!=='demo')return json({error:'客户不存在或不在你的负责范围内'},404);if(!finance&&!customer[2]&&(b.owner_subject!==c.owner_subject||JSON.stringify(b.tags)!==JSON.stringify(c.tags)))return json({error:'客户归属和优惠分群由老板管理'},403);if(customer[2])notes.set(c.id,[...(notes.get(c.id)||[]),{body:b.body,created_by_name:'示例员工',created_at:new Date().toISOString()}]);else Object.assign(c,{stage:b.stage,owner_subject:b.owner_subject,tags:b.tags});return json({ok:true});}
  return json({error:'此操作未接入本地评审；未写入任何真实业务数据。'},409);
 }
 if(api==='self-api/usage/chart')return json({time_zone:'Asia/Shanghai',models:apiModels.map(({id,name})=>({id,name})),days:Array.from({length:90},(_,i)=>({date:new Date(Date.now()-(89-i)*86400000).toISOString().slice(0,10),values:apiModels.map((_,j)=>String((i+j)%4?1000+i*40:0)),total:String(apiModels.reduce((n,_,j)=>n+((i+j)%4?1000+i*40:0),0))})),unreported_calls:'0'});
 if(api==='self-api/usage'||api==='self-api/usage/calls'){
  const period=url.searchParams.get('period')||'month',page=Number(url.searchParams.get('page')||0),size=Number(url.searchParams.get('size')||3);
  const items=apiCalls.map(c=>({...c,model_name:apiModels.find(m=>m.id===c.model_id)?.name,key_hint:'DEMO01',cash_fen:c.status==='settled'?'1':null}));
  if(api.endsWith('/calls'))return json({period,page,has_more:items.length>(page+1)*size,items:items.slice(page*size,(page+1)*size)});
  const sum=rows=>({calls:rows.length,input_tokens:rows.reduce((n,c)=>n+c.input_tokens,0),output_tokens:rows.reduce((n,c)=>n+c.output_tokens,0),cash_fen:Math.floor(rows.reduce((n,c)=>n+Number(c.charged_yuan||0),0)*100),unsettled_calls:0});
  return json({period,totals:sum(apiCalls),models:apiModels.map(m=>({id:m.id,name:m.name,...sum(apiCalls.filter(c=>c.model_id===m.id))})),keys:[{id:'local-demo-key',name:'示例 · 我的客户端',key_hint:'DEMO01',...sum(apiCalls)}]});
 }
 if(api==='self-api/status')return json(apiStatus());
 if(api==='self-api/compare/config')return json({products:[{account_id:'local-demo-company',name:'公司分配额度 · 示例',kind:'allocated',available_yuan:'37.25',model_ids:apiModels.map(m=>m.id)}],models:apiModels,providers:REFERENCE_PROVIDERS,reference_prices:[],max_file_bytes:8000000,max_files:5,max_output_tokens:8192,timeout_seconds:180});
 if(api==='business/sales')return json({snapshotDay:stamp.slice(0,10),periods:{today:[],month:[],all:[]},tasks:[],actionCount:0,truncated:false});
 if(api==='workspace/access')return json({business:true,owner:finance,technical:false,finance});
 if(api==='business/dashboard'&&!finance)return json({staff,counts:{tickets:myTickets.filter(t=>t.status!=='closed'&&t.tier==='first_line').length,tickets_technical:myTickets.filter(t=>t.status!=='closed'&&t.tier==='technical').length,my_customers:myCustomers.length,vip_pending:0,vip_confirmed:0,vip_discount_pending:0,vip_activation_exception_pending:0},top_customers:[],finance:null});
 if(api==='business/dashboard')return json({staff,counts:{tickets:myTickets.filter(t=>t.status!=='closed'&&t.tier==='first_line').length,tickets_technical:myTickets.filter(t=>t.status!=='closed'&&t.tier==='technical').length,vip_pending:0,vip_discount_pending:0,vip_activation_exception_pending:0,discounts_pending:promotionGrants.filter(g=>g.status==='pending').length,models_paused:0,enterprises:2,individuals:1,customers_new_30d:3,users_active_30d:3,suppliers:0,discounts_active:promotionGrants.filter(g=>grantView(g).state==='active').length,...(finance?{invoices_requested:1,bank_transfers_pending:1,refunds_pending:0}:{})},top_customers:finance?customers:[],finance:finance&&(!url.searchParams.has('summary')||url.searchParams.get('finance')==='1')?financial:null});
 if(api==='business/support')return json({tickets:myTickets,answers});
 if(api==='business/customers')return json({customers:myCustomers,tags:[{tag:'重点客户',customers:1}],staff:[{subject:'demo',name:'示例员工'}]});
 if(api.startsWith('business/customers/')){const c=myCustomers.find(c=>c.id===api.split('/')[2]);return c?json({customer:c,notes:notes.get(c.id)||[],members:[],tickets:myTickets.filter(t=>t.customer_id===c.id),discounts:[],finance:finance?{invoice_limit:{available_fen:100000},orders:[],invoices:[]}:null}):json({error:'客户不存在'},404);}
 if(api==='business/finance')return json(financial);
 if(api==='business/invoices')return json({output:[invoice],input:[],suppliers:[]});
 if(api==='business/bank-transfers')return json({entries:[transfer],notices:[],current_subject:'demo',can_self_review:staff.admin});
 if(api==='business/supplier-payments')return json({payments:[],suppliers:[]});
 if(api==='payments/orders'){
  const summary=[{provider:'alipay_f2f',transactions:14,received_fen:'386000',refunded_fen:'20000',channel_fee_fen:'2316',fees_unreconciled:1},{provider:'wechat_native',transactions:9,received_fen:'254000',refunded_fen:'0',channel_fee_fen:'1524',fees_unreconciled:0}];
  if(url.searchParams.get('summary')==='1')return json({summary});
  const day=n=>new Date(Date.now()-n*86400000).toISOString();
  const orders=Array.from({length:14},(_,i)=>({id:'o'+i,out_trade_no:'SF2026'+String(1100+i),provider:i%3?'alipay_f2f':'wechat_native',provider_trade_no:'20261100'+i,status:'paid',amount_fen:String(10000+i*3100),refunded_fen:'0',paid_at:day(i),created_at:day(i),account_name:'示例客户 '+(i%4),account_kind:i%2?'organization':'personal',owner_email:'a'+i+'@example.com',payer_email:'pay'+i+'@example.com',account_balance_fen:'8800',list_credit_fen:String(10000+i*3100),refunds:[]}));
  return json({summary,orders,requests:[],customers:[{provider:'alipay_f2f',email:'pay1@example.com',transactions:3,received_fen:'90000'}],bill_sync:{enabled:true,yesterday:'2026-12-10',days:[{day:'2026-12-10',status:'matched',checked_at:day(1),matched:5,exceptions:0}]},wechat_bill_sync:{enabled:true,yesterday:'2026-12-10',days:[]},refund_policy:'退款只退红色实付剩余、不收手续费；绿色赠送额度整条收回并关闭额度包。'});
 }
 if(api==='cw')return json({enabled:true,administrator:staff.admin,partners:[],invite_codes:[],owners:[]});
 const qr=api.match(/^business\/direct-codes\/([^/]+)\/qr$/);
 if(qr){const g=promotionGrants.find(x=>x.id===qr[1]&&x.promo_code&&(finance||x.created_by==='demo'));if(!g)return json({error:'推广码不存在或不属于你'},404);const q=qrcode(0,'M');q.addData(origin+'/?cw='+encodeURIComponent(g.promo_code)+'#billing/personal');q.make();res.writeHead(200,{'Content-Type':'image/svg+xml; charset=utf-8','Cache-Control':'no-store'});return res.end(q.createSvgTag({cellSize:4,margin:4,scalable:true}));}
 if(api==='business/acquisition')return json({administrator:staff.admin,owners:[{subject:'demo',name:'示例员工'}],partners:[],grants:promotionGrants.filter(g=>finance||g.created_by==='demo').map(grantView),codes:[],orders:[],vip_orders:[],customers:[],commissions:[],stats:{}});
 if(api==='business/discounts')return json({grants:[],models:[],campaigns:[],customers,segments:[],admin:staff.admin});
 if(api==='business/suppliers')return json({suppliers:[]});
 if(api==='workspace/business')return json({models});
 if(api==='workspace/overview')return json({suppliers:[],reports:[],products:[],listings:[],can_manage:false});
 return json({error:'此入口未接入本地评审'},404);
 }catch(e){if(e.code==='ENOENT')return json({error:'文件不存在'},404);console.error(e.message);json({error:'本地示例读取失败'},500);}
}).listen(port,'127.0.0.1',()=>console.log(`Local employee preview: http://127.0.0.1:${port}/#console/business/home (sample data only)`));
