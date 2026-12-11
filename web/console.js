/* 员工工作台 #console/business/<section>：只给没有个人控制台的纯员工登录。老板的商务、财务、技术后台在 #boss/*，与个人控制台同一套侧栏；旧的 #console 地址都转到那里。 */
(() => {
 'use strict';
 const pages = ['home','pending','customers','tickets','answers','customeroverview','customerapplications','vipcodes','vipoverview','vipapplications','acquisition','direct','cw','approvals','promotions'];
 const personalApiRedirect = {apioverview:'#personal',apimodels:'#personal/models',apikeys:'#personal/keys',apiusage:'#personal/usage',apicompare:'#personal'};
 const financeOnly = new Set(['overview','pnl','payments','transfers','invoices','payables']);
 const bossMoved = new Set(['acquisition','direct','promotions','approvals','cw']);
 const zones = new Set(['suppliers','upstream','pool','downstream']);
 // Employees who also hold a customer account work in 商务管理 inside the personal console; the boss's old promotion and approval pages live there too.
 const businessTab = {home:'',overview:'',customers:'/customers',customeroverview:'/customers',customerapplications:'/customers',direct:'/customers',acquisition:'/customers',approvals:'/customers',cw:'/vip',promotions:'/vip',vipcodes:'/vip',vipoverview:'/vip',vipapplications:'/vip',tickets:'/feedback'};
 let host = null, access = null, accessPromise = null, frame = null, routeTicket = 0;
 const handles = view => view === 'console' || view.startsWith('console/');

 function shell() {
  if (host) return;
  host = document.createElement('div');
  host.id = 'console-view';
  host.hidden = true;
  host.innerHTML = `${window.SiteHeader.render('workspace',{className:'cs-top',account:'<button type="button" class="cs-signout" data-live="logout" data-session-kind="staff">退出登录</button>',tools:'<span class="cs-live" role="status">正在验证员工权限…</span>'})}<main class="cs-panes"><div class="cs-message" role="status">正在打开后台…</div></main>${window.SiteHeader.footer()}`;
  document.body.append(host);
 }
 const message = () => host.querySelector('.cs-message');

 function loadAccess() {
  if (access) return Promise.resolve(access);
  if (accessPromise) return accessPromise;
  const request = fetch('/api/staff/workspace/access', { credentials: 'same-origin' }).then(r => {
   if (!r.ok) { const e = new Error(r.status === 401 ? '员工登录已过期，请重新登录。' : '你的员工账户没有后台权限。'); e.status = r.status; throw e; }
   return r.json();
  }).then(a => { if (accessPromise === request) access = a; return a; })
   .finally(() => { if (accessPromise === request) accessPromise = null; });
  return accessPromise = request;
 }

 function denied(error) {
  if (frame) frame.hidden = true;
  const query = new URLSearchParams({next:'employee'});
  // 401: go straight to company OIDC — no interstitial with 员工登录 / 切换 / 首次开通.
  if (error.status === 401) { location.replace('/api/staff/login?'+query); return; }
  message().hidden = false;
  message().textContent = error.message;
  host.querySelector('.cs-live').textContent = '无法进入当前工作台';
 }

 async function me() {
  try {
   const response = await fetch('/api/platform/me', {credentials:'same-origin'});
   return response.ok ? response.json() : null;
  } catch { return null; }
 }

 async function render(view) {
  shell();
  window.LandingUI?.hide();
  window.IdentityUI?.cancel?.();
  document.body.classList.remove('identity-active', 'market-active', 'welcome-active', 'universe-active', 'catalog-active');
  window.UniverseScene?.setActive(false);
  for (const id of ['identity-view', 'market-view', 'login-view']) { const el = document.getElementById(id); if (el) el.hidden = true; }
  document.body.classList.add('console-active');
  host.hidden = false;
  const [path] = view.split('?');
  const [, requested = '', section = ''] = path.split('/');
  const ticket = ++routeTicket;
  if (personalApiRedirect[section]) { location.replace(personalApiRedirect[section]); return; }
  const boss = ['commerce','finance','owner','technical'].includes(requested);
  const tab = Object.hasOwn(businessTab, section || 'home') ? businessTab[section || 'home'] : null;
  const moved = requested === 'business' ? tab !== null : (requested === 'commerce' || requested === 'owner') && bossMoved.has(section);
  if (moved) {
   const info = await me();
   if (ticket !== routeTicket) return;
   if (info?.backoffice?.business && (requested !== 'business' || !info.backoffice.technical)) { location.replace('#personal/business' + tab); return; }
  }
  // The boss's three back offices open inside the personal console shell.
  if (boss) {
   const space = requested === 'owner' ? (financeOnly.has(section) ? 'finance' : 'commerce') : requested;
   const target = space === 'technical' ? (zones.has(section.split('/')[0]) ? section : '') : section;
   location.replace('#boss/' + space + (target ? '/' + target : '')); return;
  }
  try { await loadAccess(); } catch (e) { if (ticket === routeTicket) denied(e); return; }
  if (ticket !== routeTicket || host.hidden) return;
  if (!access.business) { denied(Object.assign(new Error('当前公司账号没有员工工作台的权限。'),{status:403})); return; }
  const open = pages.includes(section) ? section : 'home';
  if (!frame) {
   frame = document.createElement('iframe');
   frame.title = '员工工作台';
   frame.src = '/api/staff/workspace/view#' + open;
   frame.addEventListener('load', () => { message().hidden = true; });
   host.querySelector('.cs-panes').append(frame);
  } else {
   frame.hidden = false;
   frame.contentWindow?.postMessage({ type: 'workspace-navigate', section: open }, location.origin);
  }
  message().hidden = Boolean(frame.dataset.loaded);
  host.querySelector('.cs-live').textContent = '员工工作空间';
  document.title = 'semifly.ai · 员工工作台';
  const target = '#console/business/' + open;
  if (location.hash !== target) history.replaceState(null, '', location.pathname + location.search + target);
 }

 function hide() {
  ++routeTicket;
  if (host) host.hidden = true;
  document.body.classList.remove('console-active');
 }

 addEventListener('message', e => {
  if (e.origin !== location.origin || !host || !frame || e.source !== frame.contentWindow) return;
  const m = e.data;
  if (m?.type === 'workspace-switch' && ['commerce','finance','technical'].includes(m.workspace)) location.hash = 'boss/' + m.workspace + (m.section ? '/' + m.section : '');
  if (m?.type === 'workspace-position' && pages.includes(m.section) && !host.hidden) history.replaceState(null, '', location.pathname + location.search + '#console/business/' + m.section);
 });

 function clearAccess() {
  ++routeTicket;
  access = accessPromise = null;
  frame?.remove();
  frame = null;
 }

 window.ConsoleUI = { handles, render, hide, clearAccess };
})();
