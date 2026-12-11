/* Unified console at #console/<business|commerce|finance|technical>/<section>: one fixed header, back offices load in frames below. Frames speak the protocol in server/private/workspace-bridge.js. */
(() => {
 'use strict';
 const commercePages = ['home','acquisition','direct','promotions','approvals','suppliers','customers','upgrades','products','discounts','cw','tickets','answers'];
 const financePages = ['home','overview','pnl','payments','transfers','invoices','payables'];
 const financeOnly = new Set(['overview','pnl','payments','transfers','invoices','payables']);
 const known = {
  // API overview/models/keys/usage live on #personal/* — legacy api* hashes redirect there.
  business: ['vipcodes','customeroverview','vipoverview','customerapplications','vipapplications','home','acquisition','direct','cw','customers','tickets','answers','approvals','promotions','pending'],
  commerce: commercePages,
  finance: financePages,
  technical: ['upstream', 'pool', 'downstream', 'overview', 'lab', 'keys', 'evalkeys', 'features', 'agents', 'agentcmp', 'matrix', 'supplier', 'suppliers', 'credentials', 'models', 'tests', 'transactions', 'compare', 'identity', 'verify', 'tools', 'stress', 'monitor', 'routing', 'handoff', 'releases', 'billing', 'servers', 'capacity', 'prices', 'catalog', 'market'],
  owner: [...new Set([...commercePages, ...financePages])] // legacy hash remap
 };
 const personalApiRedirect = {apioverview:'#personal',apimodels:'#personal/models',apikeys:'#personal/keys',apiusage:'#personal/usage',apicompare:'#personal'};
 const titles = { owner:'商务工作台', commerce:'商务工作台', finance:'财务工作台', business: '员工工作台', technical: '技术后台' };
 // One technical shell (gateway). Old Lab section names map into the four zones + optional tool.
 const technicalRoute = {
  suppliers:{zone:'suppliers'}, supplier:{zone:'suppliers'}, overview:{zone:'suppliers'},
  upstream:{zone:'upstream'}, keys:{zone:'upstream'}, credentials:{zone:'upstream'},
  models:{zone:'suppliers'}, catalog:{zone:'suppliers'}, market:{zone:'suppliers'},
  pool:{zone:'pool'}, downstream:{zone:'downstream'},
  identity:{zone:'upstream',tool:'verify',lab:'identity'}, compare:{zone:'upstream',tool:'verify',lab:'compare'},
  agentcmp:{zone:'upstream',tool:'verify',lab:'agentcmp'},
  evalkeys:{zone:'upstream',tool:'verify',lab:'evalkeys'},
  verify:{zone:'upstream',tool:'verify',lab:'identity'},
  // Legacy Lab sections remapped: accept/stress → pool deep; monitor → board
  features:{zone:'pool',tool:'deep',lab:'features'}, agents:{zone:'pool',tool:'deep',lab:'agents'},
  matrix:{zone:'pool',tool:'deep',lab:'matrix'}, tests:{zone:'pool',tool:'deep',lab:'tests'},
  transactions:{zone:'pool',tool:'deep',lab:'transactions'},
  stress:{zone:'pool',tool:'deep',lab:'stress'}, monitor:{zone:'upstream'},
  routing:{zone:'pool',tool:'routing'}, handoff:{zone:'pool',tool:'deep',lab:'handoff'},
  releases:{zone:'pool',tool:'deep',lab:'releases'},
  billing:{zone:'upstream',tool:'billing'}, servers:{zone:'pool',tool:'servers'},
  capacity:{zone:'pool',tool:'capacity'}, prices:{zone:'pool',tool:'prices'},
  lab:{zone:'upstream',tool:'verify',lab:'identity'}, tools:{zone:'upstream',tool:'verify',lab:'identity'}
 };
 const positions = { owner:'home', commerce:'home', finance:'home', business: 'home', technical: 'suppliers' }, frames = {};
 let host = null, access = null, accessPromise = null, current = null, supplier = '', routeTicket = 0;
 const resolveTechnical = section => technicalRoute[section] || {zone:'suppliers'};
 const technicalHash = (section) => {
  const r = resolveTechnical(section);
  if ((r.tool === 'verify' || r.tool === 'tools') && r.lab) return r.zone + '/verify/' + r.lab;
  if (r.tool === 'verify' || r.tool === 'tools') return r.zone + '/verify';
  if (r.tool === 'deep' && r.lab) return r.zone + '/deep/' + r.lab;
  if (r.tool === 'deep') return r.zone + '/deep';
  if (r.tool) return r.zone + '/' + r.tool;
  return r.zone;
 };
 const technicalSrc = (section) => '/api/staff/gateway/console#' + technicalHash(section);
 const handles = view => view === 'console' || view.startsWith('console/');
 const bossTabs = workspace => workspace === 'commerce' || workspace === 'finance' || workspace === 'owner';
 const remapOwner = (section) => financeOnly.has(section) ? 'finance' : 'commerce';

 function shell() {
  if (host) return;
  host = document.createElement('div');
  host.id = 'console-view';
  host.hidden = true;
  host.innerHTML = `${window.SiteHeader.render('workspace',{className:'cs-top',account:'<a class="live-signin" href="#staff-account" data-staff-account hidden>账户与权限</a><button type="button" class="cs-signout" data-live="logout" data-session-kind="staff" hidden>退出登录</button>',tools:`<nav class="cs-tabs" role="tablist" aria-label="切换面板"><a href="#workspace" role="tab" aria-selected="false">个人与企业空间</a><a href="#console/business" data-console-tab="business" role="tab" aria-selected="false" hidden>员工工作台</a><a href="#console/commerce" data-console-tab="commerce" role="tab" aria-selected="false" hidden>商务工作台</a><a href="#console/finance" data-console-tab="finance" role="tab" aria-selected="false" hidden>财务工作台</a><a href="#console/technical" data-console-tab="technical" role="tab" aria-selected="false" hidden>技术后台</a></nav><a href="#staff-team" data-owner-team hidden>员工管理</a><span class="cs-live" role="status">正在验证员工权限…</span>`})}<main class="cs-panes"><div class="cs-message" role="status">正在打开后台…</div></main>${window.SiteHeader.footer()}`;
  document.body.append(host);
 }
 const panes = () => host.querySelector('.cs-panes'), message = () => host.querySelector('.cs-message'), live = text => { host.querySelector('.cs-live').textContent = text; };
 const hashFor = (workspace, section) => '#console/' + workspace + '/' + section + (workspace === 'technical' && supplier ? '?supplier=' + encodeURIComponent(supplier) : '');

 function loadAccess() {
  if (access) return Promise.resolve(access);
  if (accessPromise) return accessPromise;
  const request = fetch('/api/staff/workspace/access', { credentials: 'same-origin' }).then(async r => {
   if (!r.ok) { const e = new Error(r.status === 401 ? '员工登录已过期，请重新登录。' : '你的员工账户没有后台权限。'); e.status = r.status; throw e; }
   return r.json();
  }).then(a => { if (accessPromise===request) access = a; return a; })
   .finally(() => { if (accessPromise===request) accessPromise = null; });
  accessPromise = request;
  return request;
 }

 function denied(error, workspace, section) {
  current = null;
  for (const frame of Object.values(frames)) frame.hidden = true;
  for (const tab of host.querySelectorAll('[data-console-tab]')) tab.hidden = true;
  host.querySelector('[data-owner-team]').hidden = true;
  setAccountControls(Boolean(access?.business || access?.commerce || access?.finance || access?.owner || access?.technical));
  const query = new URLSearchParams({next:workspace==='business'?'employee':workspace==='commerce'||workspace==='finance'||workspace==='owner'?'owner':workspace});
  if (known[workspace]?.includes(section)) query.set('section',section);
  // 401: go straight to company OIDC — no interstitial with 员工登录 / 切换 / 首次开通.
  if (error.status === 401) {
   location.replace('/api/staff/login?'+query);
   return;
  }
  const m = message();
  m.hidden = false;
  m.textContent = error.message;
  const actions = document.createElement('div');
  actions.className = 'cs-signin-actions';
  query.set('relogin','1');
  const switchAccount = document.createElement('a');
  switchAccount.href = '/api/staff/login?'+query;
  switchAccount.textContent = '切换公司账号';
  actions.append(switchAccount);
  if (error.status===403 && bossTabs(workspace) && access?.business) {
   const employeeHome = document.createElement('a');
   employeeHome.href = '#console/business/home';
   employeeHome.textContent = '返回员工工作台';
   actions.append(employeeHome);
  }
  m.append(actions);
  live('无法进入当前工作台');
 }

 function setAccountControls(visible) {
  for(const control of host.querySelectorAll('[data-staff-account], .cs-signout')) control.hidden = !visible;
 }

 function show(workspace, section) {
  if (workspace === 'owner') workspace = remapOwner(section);
  if (!access?.[workspace] && !(workspace==='commerce'&&access?.owner) && !(workspace==='finance'&&(access?.finance||access?.owner))) {
   const text = bossTabs(workspace) ? '商务 / 财务工作台仅对老板账号开放。' : '当前公司账号没有此工作台的权限。';
   denied(Object.assign(new Error(text),{status:403}),workspace,section);
   return;
  }
  section = known[workspace].includes(section) ? section : positions[workspace];
  if (workspace === 'technical' && (section === 'overview' || section === 'supplier')) section = 'suppliers';
  positions[workspace] = section;
  if (workspace === 'commerce' || workspace === 'finance') positions.owner = section;
  current = workspace;
  host.classList.toggle('technical', workspace === 'technical');
  host.classList.toggle('owner-workspace', bossTabs(workspace));
  host.classList.toggle('commerce-workspace', workspace === 'commerce');
  host.classList.toggle('finance-workspace', workspace === 'finance');
  host.querySelector('[data-owner-team]').hidden=!bossTabs(workspace);
  setAccountControls(true);
  for (const tab of host.querySelectorAll('[data-console-tab]')) {
   const name = tab.dataset.consoleTab;
   const allowed = access[name] || (name==='commerce'&&access.owner) || (name==='finance'&&(access.finance||access.owner));
   tab.hidden = !allowed || (bossTabs(workspace) && name==='business') || name==='owner';
   tab.setAttribute('aria-selected', String(name === workspace));
   tab.href = '#console/' + name + '/' + positions[name];
  }
  // Technical console is a single gateway shell; old Lab URLs remap into zones/tools.
  const frameKey = workspace === 'technical' ? 'technical-gateway' : workspace;
  const surface = workspace === 'finance' ? 'finance' : workspace === 'commerce' ? 'commerce' : '';
  const navigateSection = workspace === 'technical' ? technicalHash(section) : section;
  if (!frames[frameKey]) {
   const frame = document.createElement('iframe');
   frame.title = workspace === 'technical' ? '技术后台' : titles[workspace] || '业务运营工作台';
   frame.src = workspace === 'technical'
    ? technicalSrc(section)
    : '/api/staff/workspace/view' + (surface ? '?surface=' + surface : '') + '#' + section;
   frame.addEventListener('load', () => {
    frame.dataset.loaded = 'true';
    if (current === workspace) message().hidden = true;
   });
   frames[frameKey] = frame;
   panes().append(frame);
  }
  for (const [name, frame] of Object.entries(frames)) {
   const active = name === frameKey;
   frame.hidden = !active;
   if (active) frame.contentWindow?.postMessage({ type: 'workspace-navigate', section: navigateSection }, location.origin);
  }
  // Drop stale Lab frame if any left from older sessions in this tab.
  if (frames['technical-lab']) { frames['technical-lab'].remove(); delete frames['technical-lab']; }
  const loading = !frames[frameKey].dataset.loaded;
  message().textContent = '正在打开' + titles[workspace] + '…';
  message().hidden = !loading;
  live(workspace==='commerce' ? '商务工作台' : workspace==='finance' ? '财务工作台' : workspace==='business' ? '员工工作空间' : '技术后台');
  document.title = 'semifly.ai · ' + titles[workspace];
  const target = hashFor(workspace, section);
  if (location.hash !== target) history.replaceState(null, '', location.pathname + location.search + target);
 }

 const businessTab = {home:'',overview:'',customers:'/customers',customeroverview:'/customers',customerapplications:'/customers',direct:'/customers',acquisition:'/customers',cw:'/vip',vipcodes:'/vip',vipoverview:'/vip',vipapplications:'/vip',tickets:'/feedback'};
 // The boss console no longer has its own promotion, VIP recruiting and approval pages: they open in 商务管理.
 const commerceMoved = {acquisition:'/customers',direct:'/customers',promotions:'/vip',approvals:'/customers',cw:'/vip'};
 async function businessTabFor(tab, includeBoss = false) {
  try {
   const response = await fetch('/api/platform/me', {credentials:'same-origin'});
   if (!response.ok) return null;
   const info = await response.json();
   return info.backoffice?.business && (includeBoss || !info.backoffice?.technical) ? tab : null;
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
  const [path, query = ''] = view.split('?');
  const [, requested = '', section = ''] = path.split('/');
  if (personalApiRedirect[section]) { location.replace(personalApiRedirect[section]); return; }
  // Employees who also have a customer account use the business tab inside the personal console; the old pages stay for staff-only logins and the owner.
  if ((requested === 'commerce' || requested === 'owner') && Object.hasOwn(commerceMoved, section)) {
   const tab = await businessTabFor(commerceMoved[section], true);
   if (tab !== null) { location.replace('#personal/business' + tab); return; }
  }
  if (requested === 'business' && Object.hasOwn(businessTab, section || 'home')) {
   const tab = await businessTabFor(businessTab[section || 'home']);
   if (tab !== null) { location.replace('#personal/business' + tab); return; }
  }
  let workspace = Object.hasOwn(known, requested) ? requested : '';
  if (workspace === 'owner') workspace = remapOwner(section);
  host.classList.toggle('owner-workspace',bossTabs(workspace));
  host.classList.toggle('commerce-workspace',workspace==='commerce');
  host.classList.toggle('finance-workspace',workspace==='finance');
  host.classList.toggle('technical',workspace==='technical');
  const ticket = ++routeTicket;
  const pick = new URLSearchParams(query).get('supplier');
  if (pick && /^[a-f0-9-]{36}$/.test(pick)) supplier = pick;
  try { await loadAccess(); } catch (e) {
   if (ticket===routeTicket) denied(e,workspace||'business',section);
   return;
  }
  if (ticket===routeTicket && !host.hidden) {
   const fallback = access.commerce || access.owner ? 'commerce' : access.finance ? 'finance' : access.business ? 'business' : 'technical';
   show(workspace || current || fallback, section);
  }
 }

 function hide() {
  ++routeTicket;
  if (host) host.hidden = true;
  document.body.classList.remove('console-active');
 }

 addEventListener('message', e => {
  if (e.origin !== location.origin || !host) return;
  const frameName = Object.keys(frames).find(k => frames[k].contentWindow === e.source);
  if (!frameName) return;
  const workspace = frameName.startsWith('technical') ? 'technical' : frameName;
  const m = e.data;
  if (m?.type === 'supplier-selected' && workspace === 'technical' && typeof m.id === 'string' && /^[a-f0-9-]{36}$/.test(m.id)) supplier = m.id;
  if (m?.type === 'workspace-switch' && known[m.workspace]) {
   // Lab surface links become console sections; gateway keeps zone/tool names.
   let section = m.section;
   if (m.surface === 'lab') section = section && section !== 'overview' ? section : 'lab';
   else if (m.surface === 'gateway') {
    // upstream/tools/identity → identity for bookmarkable console URL when tool is set
    const parts = String(section || 'suppliers').split('/');
    section = (parts[1] === 'deep' || parts[1] === 'tools' || parts[1] === 'verify') ? (parts[2] || parts[1] || 'lab') : (parts[1] || parts[0] || 'suppliers');
    if (section === 'supplier') section = 'suppliers';
   }
   location.hash = 'console/' + m.workspace + (section ? '/' + section : '');
   return;
  }
  if (m?.type === 'workspace-position') {
   let section = m.section;
   // Gateway may report upstream/tools/identity — fold to a known console section.
   if (workspace === 'technical' && typeof section === 'string' && section.includes('/')) {
    const parts = section.split('/');
    section = (parts[1] === 'deep' || parts[1] === 'tools' || parts[1] === 'verify') ? (parts[2] || parts[1] || 'lab') : (parts[1] || parts[0]);
   }
   if (section === 'supplier') section = 'suppliers';
   if (!known[workspace]?.includes(section)) return;
   positions[workspace] = section;
   const tab = host.querySelector(`[data-console-tab="${workspace}"]`);
   if (tab) tab.href = '#console/' + workspace + '/' + section;
   if (workspace === current && !host.hidden) history.replaceState(null, '', location.pathname + location.search + hashFor(workspace, section));
  }
  if (m?.type === 'lab-progress' && workspace === 'technical') live(String(m.text).slice(0, 100));
 });

 function clearAccess() {
  ++routeTicket;
  access = null;
  accessPromise = null;
  current = null;
  supplier = '';
  for (const [name, frame] of Object.entries(frames)) {
   frame.remove();
   delete frames[name];
  }
  Object.assign(positions,{owner:'home',commerce:'home',finance:'home',business:'home',technical:'suppliers'});
 }

 window.ConsoleUI = { handles, render, hide, clearAccess };
})();
