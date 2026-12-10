/* Shared site navigation and account markup. Page tools stay in a second row. */
(() => {
 'use strict';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const ico=n=>`<span data-icon="${n}"></span>`;
 const assetBase=new URL('.',document.currentScript.src);
 if(!document.querySelector('.skills-page > [data-screen-local]')) for(const [tag,file] of [['link','screen-pages.css'],['script','screen-pages.js']]){const el=document.createElement(tag);if(tag==='link'){el.rel='stylesheet';el.href=new URL(file,assetBase);}else{el.src=new URL(file,assetBase);el.defer=true;}document.head.append(el);}
 const standalone=!!document.querySelector('[data-site-header="skills"],[data-site-header="compare"]');
 const root=(standalone||/\/(?:cw(?:-terms)?\.html|promotion\/vip\.html)$/.test(location.pathname))?new URL('index.html',assetBase).href:'';
 const skills=new URL(assetBase.pathname.endsWith('/web/')?'../prototypes/skills/':'skills/',assetBase).href;
 const vipPortal='/promotion/vip.html';
 function accountName(user){
  const name=esc(user.name||user.email);
  if(user.company_employee)return `<span class="account-name-staff"><b>${name}</b><i class="staff-badge" aria-hidden="true">员工</i></span>`;
  if(!user.vip)return `<b>${name}</b>`;
  return `<span class="account-name-vip"><b>${name}</b><i class="vip-badge" aria-hidden="true">VIP</i></span>`;
 }
 const staffHome = staff => staff.role==='platform_admin' ? '#console/commerce/home' : '#console/business/home';
 function accountMenu(user,kind='customer',settingsHref='#security'){
  if(!user)return `<a class="live-signin" href="#workspace">${ico('user-round')}<span>登录 / 注册</span></a>`;
  const name=esc(user.name||user.email),initial=esc(Array.from(user.name||user.email||'U')[0]),named=accountName(user);
  const status=kind==='staff'?(user.role==='platform_admin'?'老板已登录':'员工已登录'):user.company_employee?'公司员工已登录':user.vip?'VIP 已登录':'已登录';
  const tone=user.company_employee?' is-staff':user.vip?' is-vip':'';
  const ariaExtra=user.company_employee?'，公司员工':user.vip?'，VIP':'';
  const vipLinks=kind!=='staff'&&user.vip&&!user.company_employee?`<a href="${settingsHref}">${ico('receipt-text')} 月账单与 VIP 资料</a>`:'';
  return `<details class="account-menu${tone}"><summary aria-label="账户菜单：${name}${ariaExtra}，已登录"><span class="account-avatar" aria-hidden="true">${initial}<i></i></span><span class="account-label">${named}<small>${status}</small></span>${ico('chevron-down')}</summary><div class="account-popover"><div class="account-person">${named}<small>${esc(user.email)}</small></div>${kind==='staff'?`<a href="${staffHome(user)}">${ico('layout-dashboard')} ${user.role==='platform_admin'?'商务工作台':'员工工作台'}</a>${user.role==='platform_admin'?`<a href="#console/finance/home">${ico('layout-dashboard')} 财务工作台</a>`:''}<a href="#staff-account">${ico('shield-check')} 账户与权限</a>`:`<a href="#workspace">${ico('layout-dashboard')} 我的工作台</a><a href="${settingsHref}">${ico('settings')} 账户设置</a>${vipLinks}`}<button data-live="logout" data-session-kind="${kind}">${ico('log-in')} 退出登录</button></div></details>`;
 }

 function render(active, {account='', tools='', className=''}={}) {
  const links=[['universe','首页',root+'#universe'],['market','模型广场',root+'#market'],['skills','Skills 广场',skills],['docs','文档',root+'#docs']];
  return `<header class="site-header ${className}"><div class="site-header-main"><a class="site-brand" href="${root}#universe" aria-label="semifly.ai 首页"><img src="${new URL('pinapi-wordmark.svg',assetBase)}" alt="semifly.ai" width="168" height="44"></a><nav class="site-nav" aria-label="主要导航">${links.map(([id,label,url])=>`<a href="${url}"${id===active?' aria-current="page"':''}>${label}</a>`).join('')}</nav><div class="site-header-actions">${window.PersonalTheme?.control()||''}<div class="site-account" ${account?'':'data-account-slot'}>${account||accountMenu(null)}</div></div></div>${tools?`<div class="site-tools">${tools}</div>`:''}</header>`;
 }
 function footer(){
  const number=document.documentElement?.dataset.icpFiling;
  const filing=number?`<a class="site-filing" href="https://beian.miit.gov.cn/" rel="noopener noreferrer">${esc(number)}</a>`:'';
  return `<footer class="site-footer"><nav class="site-footer-sites" aria-label="站点域名"><a href="https://semifly.cn/">semifly.cn</a><a href="https://semifly.ai/">semifly.ai</a></nav>${filing}<a class="site-footer-docs" href="${root}#docs">使用文档</a></footer>`;
 }
 // Values and controls are already escaped by each caller.
 function profileRow(label,value,control=''){
  return `<div class="profile-row"><span class="profile-label">${esc(label)}</span><div class="profile-value">${value}</div>${control}</div>`;
 }
 window.SiteHeader={render,accountMenu,footer,profileRow,staffHome};
 if(window.parent===window){const script=document.createElement('script');script.src=new URL('vip-notifications.js',assetBase).href;script.defer=true;document.head.append(script);}
 document.querySelectorAll('[data-site-footer]').forEach(el=>el.outerHTML=footer());
 document.querySelectorAll('[data-site-header]').forEach(el=>el.outerHTML=render(el.dataset.siteHeader==='compare'?'workspace':el.dataset.siteHeader));
 if(standalone){
  const slot=document.querySelector('[data-account-slot]');
  const prefixLinks=()=>slot.querySelectorAll('a[href^="#"]').forEach(a=>a.href=root+a.getAttribute('href'));
  prefixLinks();
  (async()=>{try{
   let response=await fetch('/api/platform/me',{credentials:'same-origin',cache:'no-store'}),kind='customer',user;
   if(response.ok)user=(await response.json()).user;
   else if(response.status===401){response=await fetch('/api/staff/me',{credentials:'same-origin',cache:'no-store'});if(response.ok){user=(await response.json()).staff;kind='staff';}}
   if(user){slot.innerHTML=accountMenu(user,kind);prefixLinks();}
  }catch{/* Keep a working account entry when the session service is unavailable. */}})();
  document.addEventListener('click',async e=>{
   document.querySelectorAll('.account-menu[open]').forEach(menu=>{if(!menu.contains(e.target)||e.target.closest('a'))menu.open=false;});
   const button=e.target.closest('[data-live="logout"]');if(!button)return;
   button.disabled=true;
   try{const response=await fetch(button.dataset.sessionKind==='staff'?'/api/staff/logout':'/api/auth/sign-out',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'});if(!response.ok)throw Error();slot.innerHTML=accountMenu(null);prefixLinks();}catch{button.disabled=false;button.textContent='退出失败，点击重试';}
  });
  document.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelectorAll('.account-menu[open]').forEach(menu=>{menu.open=false;menu.querySelector('summary').focus();});});
 }
})();
