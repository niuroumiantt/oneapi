 'use strict';
 const staffCompany=()=>current==='staff-team'||current.startsWith('staff-team/')||current.startsWith('boss/');
 const employeeApi=window.EmployeeApiContext;
 // Company staff shopping UI: no recharge / support / compare; balance is company-allocated.
 const companyEmployeeUi=()=>Boolean(employeeApi||me?.user?.company_employee);
 const customerRoles={owner:'企业管理者',admin:'企业管理者',billing:'企业管理者',department_admin:'企业成员',member:'企业成员'};
 const staffRoles={platform_admin:'平台管理员',operations:'商务',supply:'商务',finance:'商务',support:'商务',pending:'未开通'};
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const ico=n=>`<span data-icon="${n}"></span>`;
 const modelIntentKey='semifly.model-intent.v1';
 const modelIntentNames=Object.fromEntries((window.SemiflyModels||[]).map(m=>[m.id,m.name]));
 function readModelIntent(){try{const intent=JSON.parse(localStorage.getItem(modelIntentKey)||'null'),age=Date.now()-intent?.at;return intent&&['personal','enterprise'].includes(intent.scope)&&Number.isFinite(age)&&age>=0&&age<7*86400000&&((intent.scope==='personal'&&intent.id==='all')||(window.SemiflyModels||[]).some(m=>m.id===intent.id))?intent:null;}catch{return null;}}
 function chooseModelIntent(id,scope){if(!((scope==='personal'&&id==='all')||(window.SemiflyModels||[]).some(m=>m.id===id))||!['personal','enterprise'].includes(scope))return false;try{localStorage.setItem(modelIntentKey,JSON.stringify({id,scope,at:Date.now()}));}catch{}return true;}
 function modelIntentNote(scope){const intent=readModelIntent(),model=(window.SemiflyModels||[]).find(m=>m.id===intent?.id);return intent?.scope===scope&&model?`<p class="model-intent">已选择 <b>${esc(model.name)}</b>，登录后继续配置。 <a href="#market">返回模型广场 ${ico('arrow-right')}</a></p>`:'';}

 let host,current='account',authMode='login',generation=0,lastOrg=null,lastOrgBilling=null,joinPreview=null,me=null,staff=null,staffList=[],customers=[],sessions=[],resetToken=new URL(location.href).searchParams.get('reset_token'),supplyData={suppliers:[],offers:[]},offerDetail=null,promotionData={campaigns:[],products:[]},pricingData={products:[],proposals:[],decisions:[]},reviewData={products:[],reviews:[]},resetScrollOnMount=false;
 const opsPageCache=new Map();
 const navigationData=window.NavigationData.create({read:path=>api(path),owner:()=>me?.user?.id||null});
 const accountReadPaths=['/api/billing/personal','/api/pilot/status','/api/employee-credit/status','/api/customer-credit/status'];
 const navigationRead=(path,prefetched)=>navigationData.get(path,prefetched);
 function accountLoading(tab){
  // Prefer keeping the existing personal console over a mismatched blank shell.
  if(host?.querySelector('.personal-console[data-workspace-scope="personal"]')&&(paidCredit||personalBilling))return;
  const title={overview:'概览',models:'我的模型',keys:'管理 Key',usage:'API 密钥用量',connect:'模型接入',billing:'充值与账单'}[tab]||'工作台';
  mount(panelPage(null,tab,`<section class="pc-route-state" aria-busy="true"><h1>${title}</h1><p role="status">正在加载…</p></section>`));
 }
 if(resetToken)history.replaceState(null,'',location.pathname+'#reset-password');
 const handles=v=>['workspace','enterprise-register','enterprise-login','register','personal','personal/models','personal/keys','personal/usage','personal/compare','personal/vip','enterprise','account','reset-password','staff','staff-account','admin','security','demo/personal','support'].includes(v)||v.startsWith('personal/connect/')||v==='personal/business'||v.startsWith('personal/business/')||personalBillingRoute(v)||v.startsWith('billing/organization/')||v.startsWith('demo/organization/')||v.startsWith('organization/')||v.startsWith('join/')||v.startsWith('ops/')||v==='staff-team'||v.startsWith('staff-team/')||v.startsWith('boss/')||v.startsWith('/boss/');
 let orgLoadedAt=0,panelDataAt=0,modelHealth=null,modelHealthAt=0,modelHealthTried=0,modelHealthLoading=false;
 // A company account has exactly one ledger: the company allowance. The shared wallet pages keep their
 // shapes, but every read and write is routed to the company endpoints; no personal wallet is ever read.
 const companyHintKey='semifly.company-account.v1';
 function rememberedCompanyAccount(){try{return localStorage.getItem(companyHintKey)==='1';}catch{return false;}}
 function rememberCompanyAccount(info){if(!info?.user)return;try{if(info.user.company_employee)localStorage.setItem(companyHintKey,'1');else localStorage.removeItem(companyHintKey);}catch{}}
 const ledgerFen=value=>String(Math.max(0,Math.floor((Number(value)||0)*100+1e-7)));
 function companyLedgerStatus(data){
  if(!data?.enabled)return {enabled:false,keys:[],calls:[],models:[],list_credit_fen:'0',unallocated_fen:'0',held_fen:'0'};
  return {...data,list_credit_fen:ledgerFen(data.available_yuan),unallocated_fen:ledgerFen(data.available_yuan),held_fen:'0',models:data.models||[],calls:data.recent_calls||[],keys:(data.keys||[]).map(key=>({...key,model_ids:key.model_ids||data.model_ids||[]}))};
 }
 function companyLedgerRoute(path,body){
  const key=path.match(/^\/api\/customer-credit\/keys\/([a-zA-Z0-9_-]+)\/(label|limit|revoke)$/);
  if(path==='/api/customer-credit/status')return {path:'/api/employee-credit/status',body,shape:data=>{employeeCredit=data;return companyLedgerStatus(data);}};
  if(path==='/api/customer-credit/keys')return {path:'/api/employee-credit/keys',body,shape:data=>({...data,base_url:data.base_url||employeeCredit?.base_url})};
  if(key){
   const action=key[2]==='limit'?'manage':key[2];
   return {path:`/api/employee-credit/keys/${key[1]}/${action}`,body:key[2]==='label'?{label:body?.label}:key[2]==='limit'?{limit_yuan:body?.limit_yuan}:body,shape:data=>data};
  }
  if(/^\/api\/customer-credit\/usage(?:\/calls|\/chart)?(?:\?[^#\s\\]*)?$/.test(path))return {path:path.replace('/api/customer-credit/','/api/employee-credit/'),body,shape:data=>data};
  throw Object.assign(Error('公司账号只使用公司额度，没有个人钱包。'),{status:403});
 }
 async function api(path,body,method){
  if(employeeApi)return employeeApi.request(path,body,method);
  const ledger=me?.user?.company_employee&&path.startsWith('/api/customer-credit/')?companyLedgerRoute(path,body):null;
  if(ledger){path=ledger.path;body=ledger.body;}
  if(staffCompany()){
   if(path.startsWith('/api/platform/'))path=path.replace('/api/platform/','/api/staff/company/');
   else if(path.startsWith('/api/employee-credit/'))path=path.replace('/api/employee-credit/','/api/staff/company/credit/');
   else if(!path.startsWith('/api/staff/'))throw Object.assign(Error('请在对应工作空间完成此操作'),{status:403});
  }
  const mutation=Boolean(body||method)&&path!=='/api/billing/quote';
  if(mutation){navigationData.clear();orgLoadedAt=0;panelDataAt=0;lastOrgBilling=null;staffTeamCache=bossCustomerRows=null;}
  const r=await fetch(path,{method:method||(body?'POST':'GET'),headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,credentials:'same-origin',cache:'no-store'});
  let data;try{data=await r.json();}catch{data={};}
  if(mutation||r.status===401)navigationData.clear();
  if(r.status===401)staffTeamCache=bossStaff=bossCustomerRows=bossAccessInfo=null;
  if(!r.ok){const err=Error(data.error||translate(data.code,data.message)||'暂时无法完成，请稍后重试。');err.status=r.status;err.code=data.code;throw err;}
  return ledger?ledger.shape(data):data;
 }
 async function customerSignedIn(){try{return !!(await api('/api/platform/me')).user;}catch(e){return e.status!==401;}}
 function translate(code,message){const known={SESSION_NOT_FRESH:'查看登录设备前，请退出后重新登录以验证身份。',INVALID_EMAIL_OR_PASSWORD:'邮箱或密码不正确。',EMAIL_NOT_VERIFIED:'请先到邮箱完成验证；可重发验证邮件。',PASSWORD_POLICY:'密码须为 8–128 位，包含大写字母、小写字母和符号。',PASSWORD_TOO_SHORT:'密码至少需要 8 个字符。',PASSWORD_TOO_LONG:'密码不能超过 128 个字符。',INVALID_TOKEN:'链接无效或已经过期，请重新申请。',INVALID_PASSWORD:'当前密码不正确。',TOO_MANY_REQUESTS:'操作频繁，请稍后重试。',USER_ALREADY_EXISTS:'该邮箱已注册，请直接登录；忘记密码请点击「找回密码」。',USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:'该邮箱已注册，请直接登录；忘记密码请点击「找回密码」。',EMAIL_ALREADY_VERIFIED:'邮箱已经验证，无需再等验证邮件，请直接登录。'};return known[code]||(message&&/^[\u3400-\u9fff]/.test(message)?message:'操作未完成，请检查输入或稍后重试。');}
 const btn=(label,action,attrs='',kind='')=>`<button class="live-button ${kind}" data-live="${action}" ${attrs}>${label}</button>`;
 const accountMenu=(...args)=>window.SiteHeader.accountMenu(...args);
 function contextKind(){
  if(staffCompany())return 'staff';
  if(['staff','staff-account','admin'].includes(current)||(current.startsWith('ops/')||current.startsWith('staff?')))return 'staff';
  if(['enterprise','enterprise-register','enterprise-login'].includes(current)||current.startsWith('organization/')||current.startsWith('billing/organization/')||current.startsWith('demo/organization/')||current.startsWith('join/'))return 'enterprise';
  return 'personal';
 }
 // 客户只有一个身份入口，这里只给内部员工标明当前身份。
 function contextIndicator(){
  if(contextKind()!=='staff')return '';
  return `<div class="workspace-context workspace-context-staff" aria-label="当前身份：${esc(staffRoles[staff?.role]||'员工身份')}，平台内部"><i aria-hidden="true"></i><span><small>当前身份 · ${esc(staffRoles[staff?.role]||'员工身份')}</small><strong>平台内部</strong></span></div>`;
 }
 // While the session is still being read, show a neutral slot: a signed-in user must never see "登录 / 注册" flash first.
 const pendingAccount='<span class="account-pending" role="status" aria-label="正在确认登录状态"></span>';
 function header(pending=false){
  const kind=contextKind();
  const nav=kind==='staff'?(staff?`<a href="${window.SiteHeader.staffHome(staff)}">${staff.role==='platform_admin'?'商务工作台':'员工工作台'}</a>${staff.role==='platform_admin'?'<a href="#boss/finance/home">财务工作台</a><a href="#boss/technical/suppliers">技术后台</a>':''}`:''):'<a href="#universe">首页</a><a href="#market">模型广场</a><a href="#workspace">工作台</a>';
  return window.SiteHeader.render('workspace',{className:'live-header',account:pending&&!staff&&!me?.user?pendingAccount:accountMenu(staff||me?.user,staff?'staff':'customer'),tools:kind==='staff'?contextIndicator()+`<nav>${nav}</nav>`:''});
 }
 let publicTicket=0;
 async function refreshPublic(){
  const ticket=++publicTicket;
  const customer=await api('/api/platform/me').catch(()=>null);
  if(ticket!==publicTicket||document.body.classList.contains('identity-active'))return;
  document.querySelectorAll('[data-account-slot]').forEach(slot=>slot.innerHTML=accountMenu(customer?.user));
  if(customer?.user)window.PromoTrack?.attach();
  const label=document.getElementById('welcome-continue-label');
  if(label)label.textContent=customer?.user?'打开工作台':'登录 / 注册';
 }
 function sameWorkspaceFrame(previous,next){
  const a=previous.querySelector('.workspace-compare-frame'),b=next.querySelector('.workspace-compare-frame');
  return Boolean(a&&b&&a.getAttribute('src')===b.getAttribute('src'));
 }
 function mount(content){
  if(employeeApi){host.innerHTML=`<main class="employee-api-stage">${content}</main>`;host.hidden=false;document.body.classList.add("identity-active");document.body.classList.remove("identity-route-pending");syncPersonalUsageCharts();return;}
  const wasIdentityActive=document.body.classList.contains('identity-active');
  host.classList.toggle('org-dashboard',current.startsWith('organization/')||staffCompany());host.classList.toggle('supply-dashboard',current.startsWith('ops/supply')||current==='ops/products'||current==='ops/payments'||current==='ops/promotions');host.classList.toggle('invite-dashboard',current.startsWith('join/'));host.classList.toggle('enterprise-dashboard',['enterprise','enterprise-login','enterprise-register'].includes(current)&&!!me);host.classList.toggle('auth-dashboard',content.includes('class="live-auth-layout"'));
  const existing=host.querySelector('.supply-shell');
  const template=document.createElement('template');template.innerHTML=content;
  const next=template.content.querySelector('.supply-shell');
  const oldPanel=host.querySelector('.personal-console'),newPanel=template.content.querySelector('.personal-console');
  if(wasIdentityActive&&oldPanel&&newPanel&&oldPanel.dataset.workspaceScope===newPanel.dataset.workspaceScope){
   // Keep the chrome mounted; asynchronous data must not rebuild the whole workspace.
   const newHeader=newPanel.querySelector('.site-header');
   if(oldPanel.headerMarkup&&oldPanel.headerMarkup!==newHeader.outerHTML)oldPanel.querySelector('.site-header').replaceWith(newHeader.cloneNode(true));
   const oldNav=oldPanel.querySelector('.pc-sidebar nav'),newNav=newPanel.querySelector('.pc-sidebar nav');
   if(oldNav.innerHTML!==newNav.innerHTML)oldNav.innerHTML=newNav.innerHTML;
   const oldStage=oldPanel.querySelector('.pc-stage'),newStage=newPanel.querySelector('.pc-stage');
   const sameCompare=sameWorkspaceFrame(oldStage,newStage);
   if(!sameCompare){oldStage.className=newStage.className;replacePanelContent(oldStage,newStage.innerHTML);}
  }else if(wasIdentityActive&&current.startsWith('ops/')&&existing&&next){
   existing.querySelector('.supply-side').innerHTML=next.querySelector('.supply-side').innerHTML;
   existing.querySelector('.supply-content').replaceWith(next.querySelector('.supply-content'));
  }else if(wasIdentityActive&&current.startsWith('organization/')&&host.querySelector('.org-shell')&&template.content.querySelector('.org-shell')){
   const existingOrg=host.querySelector('.org-shell'),nextOrg=template.content.querySelector('.org-shell');
   existingOrg.querySelector('.org-sidebar').innerHTML=nextOrg.querySelector('.org-sidebar').innerHTML;
   existingOrg.querySelector('.org-content').replaceWith(nextOrg.querySelector('.org-content'));
  }else host.innerHTML=header()+`<main class="live-main">${content}</main>${window.SiteHeader.footer()}`;
  if(newPanel){const mounted=host.querySelector('.personal-console');if(mounted)mounted.headerMarkup=newPanel.querySelector('.site-header').outerHTML;}
  if(!wasIdentityActive){document.querySelectorAll('#market-view,#login-view').forEach(el=>el.hidden=true);window.LandingUI?.hide();}
  host.hidden=false;document.body.classList.remove('market-active','welcome-active','universe-active','ops-active','catalog-active','identity-context-personal','identity-context-enterprise','identity-context-staff');document.body.classList.add('identity-active','identity-context-'+contextKind());document.body.classList.toggle('personal-console-active',content.includes('class="personal-console"'));window.UniverseScene?.setActive(false);document.title='semifly.ai · '+(content.includes('personal-connect')?'模型接入':content.includes('my-models')?'我的模型':{personal:'个人工作台',enterprise:'企业管理工作台',staff:'内部工作台'}[contextKind()]);
  document.body.classList.remove('identity-route-pending');
  if(resetScrollOnMount){window.scrollTo(0,0);const stage=host.querySelector('.pc-stage');if(stage){stage.scrollTop=0;stage.scrollLeft=0;}resetScrollOnMount=false;}
  host.classList.remove('route-loading');
  syncPersonalUsageCharts();
  refreshSmsCountdown();
 }
 function syncPersonalUsageCharts(){
  const home=host?.querySelector('[data-overview-analysis]')||host?.querySelector('.personal-home');
  window.PersonalUsageCharts?.mount(home,me?.user?.id,employeeApi?'/api/staff/self-api/usage/chart':me?.user?.company_employee?'/api/employee-credit/usage/chart':undefined,{
   range:overviewRange,tab:overviewAnalysisTab,useCache:true,
   onData:()=>{const metrics=host?.querySelector('.ov-metrics');if(metrics)metrics.innerHTML=overviewMetrics(overviewAvailable());}
  });
 }
 async function staffContext(ticket){if(!staff){const info=await api('/api/staff/me');if(ticket!==generation)return false;staff=info.staff;}me=null;return true;}
 const note=(message,error=false)=>`<div class="live-notice ${error?'error':''}" role="${error?'alert':'status'}">${esc(message)}</div>`;
