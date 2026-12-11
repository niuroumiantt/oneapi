 function replacePanelContent(target,html){
  if(target.innerHTML===html)return;
  const selectors=['.pc-stage','.personal-table-wrap','[data-personal-content]'];
  const saved=selectors.flatMap(selector=>[...(target.matches(selector)?[target]:target.querySelectorAll(selector))].map((el,index)=>({selector,index,top:el.scrollTop,left:el.scrollLeft})));
  const top=target.scrollTop,left=target.scrollLeft;
  target.innerHTML=html;
  target.scrollTop=top;target.scrollLeft=left;
  for(const pos of saved){const el=target.matches(pos.selector)?target:target.querySelectorAll(pos.selector)[pos.index];if(el){el.scrollTop=pos.top;el.scrollLeft=pos.left;}}
 }
 function updatePersonalDashboard(){
  if(personalTab==='business')return;
  if(location.hash.slice(1)!==current)return;
  if(!panelOrg){const routeTab=current==='personal'?'overview':current.startsWith('personal/')?current.split('/')[1]:null;if(routeTab!==personalTab)return;}
  const content=host?.querySelector('[data-personal-content]');if(!content)return;
  if(personalTab==='overview'&&!panelOrg&&!employeeApi&&paidCredit?.enabled&&(!personalCallsState||personalCallsState.key)&&me?.user?.id)loadPersonalCalls();
  if(personalTab!=='compare'||!content.querySelector('.workspace-compare-frame'))replacePanelContent(content,personalDashboardContent());
  if(!panelOrg){const row=host.querySelector('.personal-console-stats');if(row)row.hidden=['overview','compare'].includes(personalTab);}
  syncPersonalUsageCharts();
  host.querySelectorAll('[data-personal-tab]').forEach(b=>{const active=b.dataset.tab===personalTab||(personalTab==='connect'&&b.dataset.tab===(current==='personal/connect/all'?'keys':'models'));b.classList.toggle('active',active);if(b.getAttribute('role')==='tab')b.setAttribute('aria-selected',String(active));else b.setAttribute('aria-current',active?'page':'false');});
 }
 function paintPersonalAccount(){
  const employeeLedger=companyEmployeeUi()&&employeeCredit?.enabled;
  const usage=employeeLedger?[]:(personalBilling?.usage_by_model||[]);
  const pilotCalls=personalPilot?.enabled?(personalPilot.usage_by_model||[]).reduce((sum,row)=>sum+Number(row.successful_calls||0),0):0;
  const callCount=employeeLedger
   ?Number(employeeCredit.calls_30d||0).toLocaleString('zh-CN')
   :pilotCalls?pilotCalls.toLocaleString('zh-CN'):usage.length?usage.reduce((sum,row)=>sum+Number(row.calls||0),0).toLocaleString('zh-CN'):'—';
  const balanceFen=employeeLedger
   ?String(Math.max(0,Math.floor((Number(employeeCredit.available_yuan)||0)*100+1e-7)))
   :(personalBilling?.list_credit_fen??personalBilling?.cash_balance_fen);
  const spentFen=employeeLedger
   ?String(Math.max(0,Math.floor((Number(employeeCredit.spent_yuan)||0)*100+1e-7)))
   :personalBilling?.total_spent_fen;
  const statusLabel=employeeLedger?'公司额度':personalPilot?.enabled?'限量测试':paidCredit?.enabled?'付费通道':'待开放';
  panelRedraw=null;
  if(employeeApi){mount(`<div data-personal-content>${personalDashboardContent()}</div>`);return;}
  mount(panelPage(null,personalTab,`<div class="personal-console-stats" ${['overview','compare'].includes(personalTab)?'hidden':''}><div class="pc-stat-balance">${ico('server')}<span>可用额度</span><strong>${personalMoney(balanceFen)}</strong></div><div class="pc-stat-spent">${ico('receipt-text')}<span>累计已用</span><strong>${personalMoney(spentFen)}</strong></div><div class="pc-stat-calls">${ico('chart-no-axes-combined')}<span>模型调用</span><strong>${callCount}</strong></div><div class="pc-stat-budget">${ico('clock')}<span>调用状态</span><strong>${statusLabel}</strong></div></div>${employeeCreditBand()}<div data-personal-content>${personalDashboardContent()}</div>`));
 }
 async function account(ticket,earlyBilling,earlyAccount){
  if(employeeApi){
   panelOrg=null;teamUsage=null;personalTab=current==='personal'?'overview':current.split('/')[1];
   const credit=await api('/api/customer-credit/status');if(ticket!==generation)return;paidCredit=credit;me={user:{id:credit.user_id}};
   employeeCredit=employeeApi.status;personalBilling=employeeApi.billing(employeeCredit);personalPilot={enabled:false};
   // Paint first; usage fills inside the real layout instead of a blank route shell.
   if(personalTab==='usage'){paintPersonalAccount();await loadPersonalUsage(false);if(ticket!==generation)return;}
   paintPersonalAccount();return;
  }
  // 商务管理 is a tab of the same console for employees; it has its own data and never reads the wallet.
  if(current==='personal/business'||current.startsWith('personal/business/')){
   if(!me.backoffice?.business){location.replace('#personal');return;}
   window.PromoTrack?.attach();
   return businessPage(ticket);
  }
  if(current!=='personal/vip'&&me.upgrade?.status==='approved'&&customerOrganizations().some(org=>org.id===me.upgrade.organization_id)){location.hash='organization/'+me.upgrade.organization_id;return;}
  panelOrg=null;teamUsage=null;
  personalTab=current.startsWith('personal/')?current.split('/')[1]:'overview';
  if(!['overview','models','keys','usage','compare','connect','vip'].includes(personalTab))personalTab='overview';
  if(personalTab==='vip'){panelRedraw=null;mount(panelPage(null,'vip',`<iframe class="workspace-compare-frame personal-api" title="VIP 合作计划" src="/promotion/vip.html?embedded=1&personal=1"></iframe>`));return;}
  // The comparison endpoint owns eligibility; do not wait for unrelated dashboard data.
  if(personalTab==='compare'){panelRedraw=null;mount(panelPage(null,'compare',comparePanel()));return;}
  const intent=readModelIntent();if(current.startsWith('personal/connect/'))personalSelected=current.slice('personal/connect/'.length);else if(intent?.scope==='personal')personalSelected=intent.id;
  // Stale-while-revalidate: keep the real personal chrome when we already have data; never flash the short "正在加载…" shell between tabs.
  const consoleAlive=Boolean(host?.querySelector('.personal-console[data-workspace-scope="personal"]'));
  const warm=Boolean((paidCredit||personalBilling)&&consoleAlive);
  if(warm)paintPersonalAccount();
  else if(!accountReadPaths.every(path=>navigationData.fresh(path)))accountLoading(personalTab);
  const usagePromise=personalTab==='usage'&&!creditActive()?loadPersonalUsage(false):null;
  // A company account has no personal wallet: read only the company ledger, never billing, pilot or personal credit.
  const companyOnly=Boolean(me.user?.company_employee);
  earlyBilling?.then(()=>{},()=>{});
  const billingPromise=companyOnly?Promise.resolve(null):navigationRead('/api/billing/personal',earlyBilling?.then(result=>{if(result.error)throw result.error;return result.data;}));
  const [billing,pilot,employee,credit]=await Promise.all([
   billingPromise.catch(e=>{if(e.status===401)throw e;return null;}),
   companyOnly?{enabled:false}:navigationRead('/api/pilot/status',earlyAccount?.['/api/pilot/status']).catch(()=>({enabled:false})),
   navigationRead('/api/employee-credit/status',earlyAccount?.['/api/employee-credit/status']).catch(()=>({enabled:false})),
   companyOnly?null:navigationRead('/api/customer-credit/status',earlyAccount?.['/api/customer-credit/status']).catch(()=>null)
  ]);
  if(ticket!==generation)return;
  personalBilling=billing;personalPilot=pilot;employeeCredit=employee;paidCredit=companyOnly?companyLedgerStatus(employee):credit;
  if(personalUsageKey?.owner!==me.user.id)personalUsageKey=null;
  if(usagePromise)await usagePromise;
  if(ticket!==generation)return;
  paintPersonalAccount();
  if(personalTab==='keys'&&openKeyFromUsage){
   const key=paidCredit?.keys?.find(k=>k.id===openKeyFromUsage);
   openKeyFromUsage='';
   if(key)personalKeyDetail(key);
  }
 }
 // 同一套页眉和目录：个人与企业只差权限，不差页面。
