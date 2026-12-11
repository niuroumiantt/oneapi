 async function route(view){
  focusRefundHeading=view===refundRoute&&current!==refundRoute;
  if(document.body.classList.contains('identity-active')&&view!==current&&personalBillingRoute(view)&&personalBillingRoute(current)&&me?.user&&personalBillingNavigation){
   const previous=current;current=view;
   if(personalBillingNavigation(view))return;
   current=previous;
  }
  if(personalConnectIssued&&view!=='personal/connect/'+personalConnectIssued.modelId)personalConnectIssued=null;
  const previous=current,wasIdentityActive=document.body.classList.contains('identity-active');
  if(staffCompany()&&view!=='staff-team'&&!view.startsWith('staff-team/'))me=null;
  current=view;if(view==='security'&&previous!=='security')personalSettingsView='overview';authMode=['register','enterprise-register'].includes(view)?'register':'login';publicTicket++;const ticket=++generation;if(Date.now()-panelDataAt>60000){panelData={tickets:null,sessions:null};panelDataAt=Date.now();}panelRedraw=null;
  if(!host){host=document.createElement('div');host.id='identity-view';host.hidden=true;document.body.append(host);}
  document.body.classList.add('identity-route-pending');
  if(staffCompany()){
   try{
    me=await api('/api/platform/me');const orgId=me.organizations?.find(o=>o.role==='owner')?.id;
    if(!orgId)throw Error('未找到公司所有者身份');
    const [data,credit]=await Promise.all([api('/api/platform/organizations/'+orgId),fetchOrgCredit(orgId,true)]);
    if(ticket!==generation)return;orgTab=view.endsWith('/usage')?'usage':'people';employeeCredit=credit.status;teamUsage=credit.team;organizationV2(data);
   }catch(error){if(ticket!==generation)return;if(error.status===401){location.replace('/api/staff/login?next=team');return;}mount(note(error.message,true)+'<a class="live-button" href="#staff-account">返回老板账号</a>');}return;
  }
  if(employeeApi){
   if(!['personal','personal/models','personal/keys','personal/usage','personal/compare'].includes(view)&&!/^personal\/connect\/[a-z0-9.-]+$/.test(view)){location.hash='personal';return;}
   try{await account(ticket);}catch(error){if(ticket===generation)mount(note(error.message,true));}return;
  }
  resetScrollOnMount=(!wasIdentityActive||previous!==view)&&!(previous.startsWith('ops/')&&view.startsWith('ops/'))&&!(previous.startsWith('organization/')&&view.startsWith('organization/')&&previous.split('/')[1]===view.split('/')[1]);
  if(wasIdentityActive&&staff&&previous.startsWith('ops/')&&!host.classList.contains('route-loading')){const oldShell=host.querySelector('.supply-shell');if(oldShell)opsPageCache.set(previous,oldShell.outerHTML);}
  const [,orgId,section]=view.match(/^organization\/([^/]+)\/?([^/]*)$/)||[];
  if(wasIdentityActive&&me?.user&&previous!==view&&(previous===`organization/${orgId}`||previous.startsWith(`organization/${orgId}/`))&&lastOrg?.organization?.id===orgId&&orgSections.includes(section)){
   orgTab=orgSection(section);organizationV2(lastOrg);
   if(Date.now()-orgLoadedAt<orgFreshMs)return;
   try{const updated=await api('/api/platform/organizations/'+encodeURIComponent(orgId));if(ticket===generation&&current===view&&JSON.stringify(updated)!==JSON.stringify(lastOrg))organizationV2(updated);if(ticket===generation&&current===view)refreshOrganizationBilling(orgId,ticket);}
   catch(e){if(ticket===generation){if(e.status===401){me=null;lastOrg=null;lastOrgBilling=null;authForm();}else if(e.status===403||e.status===404){lastOrg=null;lastOrgBilling=null;mount(hero('YOUR WORKSPACE','暂时无法打开这个空间。','请核对账号及企业权限。')+note(e.message,true)+'<a class="live-button" href="#workspace">返回工作台</a>');}}}
   return;
  }
  const staffView=view==='staff-account'||view==='admin'||view.startsWith('ops/');if(!host.innerHTML.trim())host.innerHTML=header(true)+'<main class="live-loading" role="status">正在打开你的工作空间…</main>'+window.SiteHeader.footer();
  // Coming from another view (console, landing): show this frame at once with a loading bar, instead of leaving the old page visible until data arrives.
  if(!wasIdentityActive){document.querySelectorAll('#market-view,#login-view').forEach(el=>el.hidden=true);window.LandingUI?.hide();window.UniverseScene?.setActive(false);document.body.classList.remove('market-active','welcome-active','universe-active','catalog-active');document.body.classList.add('identity-active');host.hidden=false;host.classList.add('route-loading');}
  if(wasIdentityActive&&staff&&view.startsWith('ops/')){
   const cached=opsPageCache.get(view);
   if(cached)mount(cached);
   else{const target=view.startsWith('ops/supply/')?'ops/supply':view;host.querySelectorAll('.supply-side a').forEach(link=>link.classList.toggle('active',link.getAttribute('href')==='#'+target));}
   host.classList.add('route-loading');
  }
  if(view==='enterprise-login'){location.replace('#workspace');return;}
  if(view==='enterprise-register'){location.replace('#register');return;}
  const coldPersonalTab=!me?.user&&(['personal','personal/models','personal/keys','personal/usage'].includes(view)||view.startsWith('personal/connect/'));
  const earlyBilling=!me?.user&&(['personal','account'].includes(view)||personalBillingRoute(view)||(coldPersonalTab&&!rememberedCompanyAccount()))?api('/api/billing/personal').then(data=>({data}),error=>({error})):null;
  // Cold entry: start the account reads together with the session read instead of after it. A remembered
  // company account skips the personal wallet reads, which it is never allowed to make.
  const earlyAccount=coldPersonalTab?(()=>{
   const company=rememberedCompanyAccount(),reads={'/api/employee-credit/status':api('/api/employee-credit/status')};
   if(!company){reads['/api/pilot/status']=api('/api/pilot/status');reads['/api/customer-credit/status']=api('/api/customer-credit/status');}
   for(const read of Object.values(reads))read.catch(()=>{});
   return reads;
  })():null;
  try{
   if(view==='reset-password'){me=null;staff=null;mount(hero('A FRESH START','重新出发，从这里开始。','重设密码后，其他登录会话会被撤销。')+`<section class="live-panel live-padding live-reset"><form id="live-reset-form" class="live-form">${passwordField('newPassword','新密码',true)}<div id="live-form-message" role="status">${resetToken?'':'没有有效的重设链接，请重新申请。'}</div><button class="live-button primary" ${resetToken?'':'disabled'} type="submit">保存新密码</button></form><a href="#workspace" class="live-button quiet">返回登录</a></section>`);return;}
   if(view==='staff'){location.replace('/staff.html');return;}
   if(view.startsWith('staff?')){me=null;staff=null;staffLogin();return;}
   if(view==='ops/verification'){location.hash='ops/supply';return;}
   if(view==='ops/models'){location.hash='ops/products';return;}
   if(view==='ops/supply'){try{await supplierLandingPage(ticket);}catch(e){if(ticket!==generation)return;if(e.status===401){staff=null;if(!staffSignIn('account'))staffLogin();}else mount(hero('SUPPLY OPERATIONS','暂时无法打开供应管理台。','请检查员工岗位权限。')+note(e.message,true));}return;}
   if(view==='ops/products'){try{await productLandingPage(ticket);}catch(e){if(ticket!==generation)return;if(e.status===401){staff=null;if(!staffSignIn('account'))staffLogin();}else mount(hero('MODEL PRODUCT DESIGN','暂时无法打开模型商品进度。','请检查员工岗位权限。')+note(e.message,true));}return;}
   if(view==='ops/payments'){try{await paymentPage(ticket);}catch(e){if(ticket!==generation)return;if(e.status===401){staff=null;if(!staffSignIn('account'))staffLogin();}else mount(hero('PAYMENT READINESS','暂时无法打开付费准备。','请检查员工岗位权限。')+note(e.message,true));}return;}
   if(/^ops\/supply\/[^/]+$/.test(view)){try{await supplierPage(ticket);}catch(e){if(ticket!==generation)return;if(e.status===401){staff=null;if(!staffSignIn('account'))staffLogin();}else mount(hero('SUPPLY OPERATIONS','暂时无法打开供应商详情。','请检查员工岗位权限。')+note(e.message,true));}return;}
   if(view==='ops/promotions'){try{await promotionPage(ticket);}catch(e){if(ticket!==generation)return;if(e.status===401){staff=null;if(!staffSignIn('account'))staffLogin();}else mount(hero('PROMOTION DESIGN','暂时无法打开活动草稿。','请检查员工岗位权限。')+note(e.message,true));}return;}
   if(view==='staff-account'||view==='admin'||view.startsWith('ops/')){try{await staffAccount(ticket);}catch(e){if(ticket!==generation)return;if(e.status===401&&staffSignIn('account'))return;staff=null;staffLogin();host.querySelector('.live-staff-entry').insertAdjacentHTML('afterbegin',note(e.status===401?'没有登录成功，请再试一次。':e.message,true));}return;}
   if(view.startsWith('join/')){staff=null;const apply=view.endsWith('/apply'),joinToken=view.slice(5,apply?-6:undefined);joinPreview=await api('/api/platform/join-links/preview?token='+encodeURIComponent(joinToken));try{me=await api('/api/platform/me');}catch(e){if(e.status!==401)throw e;me=null;authMode=apply?'login':'register';}if(ticket!==generation)return;if(apply&&me?.user){await api('/api/platform/join-requests',{token:joinToken});if(ticket!==generation)return;current='join/'+joinToken;mount(hero('JOIN REQUEST','入企申请已提交，等待企业管理者审批。','获批前没有企业预算、模型权限或 API Key。获批后，在个人控制台点「商务管理」，用公司账号登录一次，销售权限自动开通。')+'<a class="live-button" href="#workspace">返回个人空间</a>');history.replaceState(null,'',location.pathname+'#'+current);return;}joinPage();return;}
   const methods=loadAuthMethods();staff=null;if(!me?.user)me=await api('/api/platform/me').catch(async error=>{await methods;throw error;});
   if(view==='security'||view.endsWith('/settings'))await methods;if(ticket!==generation)return;
   rememberCompanyAccount(me);
   if(me?.user)window.PromoTrack?.attach();
   // Employees never shop: bounce recharge / support / compare into the personal workspace.
   if(me?.user?.company_employee&&(personalBillingRoute(view)||view==='support'||view==='personal/compare'||view.startsWith('billing/organization/'))){
    location.replace('#personal');
    return;
   }
   if(['workspace','account','register','enterprise'].includes(view)){
    const query=new URLSearchParams(cwAuthQuery());
    if(query.has('cw_join')){
     const vipParams=new URLSearchParams(),referrer=query.get('cw_join'),inviteCode=query.get('invite_code');
     if(referrer!=='1')vipParams.set('invite',referrer);
     if(inviteCode)vipParams.set('invite_code',inviteCode);
     location.replace('/promotion/vip.html'+(vipParams.size?'?'+vipParams:''));
     return;
    }
    location.replace('#'+(query.has('cw')?'billing/personal':workspaceTarget(view,true)));
    return;
   }
   const companyTarget=companyWorkspaceTarget(view);
   if(companyTarget){location.replace('#'+companyTarget);return;}
   const personalTarget=personalRedirect(view);if(personalTarget){location.replace('#'+personalTarget);return;}
   if(personalBillingRoute(view)||view.startsWith('billing/organization/'))await billingPage(ticket,earlyBilling);
   else if(view==='demo/personal'||view.startsWith('demo/organization/'))await demoPage(ticket);
   else if(view.startsWith('organization/')){const [orgId,section]=view.slice(13).split('/');if(lastOrg?.organization?.id===orgId&&Date.now()-orgLoadedAt<orgFreshMs){orgTab=orgSection(section);organizationV2(lastOrg);warmOrg(orgId);}else{const creditPromise=fetchOrgCredit(orgId,Boolean(me.organizations?.find(o=>o.id===orgId)?.is_manager));const data=await api('/api/platform/organizations/'+encodeURIComponent(orgId));const credit=await creditPromise;if(ticket===generation){orgTab=orgSection(section);employeeCredit=credit.status;teamUsage=credit.team;orgLoadedAt=Date.now();organizationV2(data);warmOrg(orgId);}}}
   else if(view==='upgrade')upgradePage();else if(view==='support')supportPage();
   else if(view==='security')securityPage();else await account(ticket,earlyBilling,earlyAccount);
  }catch(e){if(ticket!==generation)return;if(e.status===401){me=null;authForm();}else mount(hero('YOUR WORKSPACE','暂时无法打开这个空间。','请核对账号及企业权限。')+note(e.message,true)+'<a class="live-button" href="#workspace">返回工作台</a>');}
 }
