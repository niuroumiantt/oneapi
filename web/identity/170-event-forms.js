 document.addEventListener('submit',async e=>{
  // A field named "id" shadows form.id, so read the attribute.
  const form=e.target,formId=form.getAttribute('id')||'';if(!formId.startsWith('live-'))return;e.preventDefault();
  const values=Object.fromEntries(new FormData(form)),button=form.querySelector('[type=submit]'),message=form.querySelector('[role=status]');
  if(formId==='live-model-key'&&(button.disabled||personalConnectBusy))return;
  if(formId==='live-paid-key'){
   if(button.disabled)return;
   form.dataset.submitting='true';
  }
  if(formId==='live-recharge-confirm'&&button.disabled)return;
  button.disabled=true;message.innerHTML='';
  try{
   if(formId==='live-model-key'){
    const id=personalConnectModelId(),owner=me?.user?.id;personalConnectBusy=true;savePersonalConnectDraft();
    const result=await createPersonalModelKey(id,values.label,values.limit_yuan,id==='all'?personalUnifiedSelectedModels().map(m=>m.id):undefined);
    if(owner!==me?.user?.id)return;
    personalConnectIssued={...result,owner,modelId:id};personalConnectBusy=false;if(employeeApi&&id!=='all')setPersonalModelChoice(id,true);
    try{localStorage.removeItem(modelIntentKey);}catch{}
    if(current!=='personal/connect/'+id)location.hash='personal/connect/'+id;else updatePersonalDashboard();
    const credit=await api('/api/customer-credit/status').catch(()=>null);
    if(owner===me?.user?.id&&credit){paidCredit=credit;if(current==='personal/connect/'+id)updatePersonalDashboard();}
   }
   else if(formId==='live-recharge-confirm'){
    const review=rechargeReview;
    if(!review||review.ticket!==generation)throw Error('请返回充值页重新核对金额。');
    const {scope,orgId,channel,cashFen,promo,quote}=review;
    const same=alipayPay?.pendingKey&&alipayPay.pendingFen===cashFen&&alipayPay.scope===scope&&alipayPay.pendingChannel===channel&&alipayPay.pendingPromo===promo&&alipayPay.pendingQuotedFace===quote.face_fen&&alipayPay.pendingQuotedCash===quote.amount_fen&&alipayPay.pendingModelConfirmation===quote.discount_snapshot?.model_pack_confirmation;
    const key=same?alipayPay.pendingKey:crypto.randomUUID();
    alipayPay={scope,pendingKey:key,pendingFen:cashFen,pendingChannel:channel,pendingPromo:promo,pendingQuotedFace:quote.face_fen,pendingQuotedCash:quote.amount_fen,pendingModelConfirmation:quote.discount_snapshot?.model_pack_confirmation,order:alipayPay?.scope===scope?alipayPay.order:null};
    const base=orgId?'/api/billing/organizations/'+encodeURIComponent(orgId):'/api/billing/personal';
    const result=await api(base+'/'+PAY_CHANNELS[channel].path+'-orders',{cash_fen:cashFen,promo_code:promo,expected_cash_fen:quote.amount_fen,expected_face_fen:quote.face_fen,model_pack_confirmation:quote.discount_snapshot?.model_pack_confirmation,accepted_refund_policy:values.accept_refund_terms?quote.discount_snapshot?.refund_policy_key:undefined,idempotency_key:key});
    alipayPay={scope,order:result.order};
    if(review!==rechargeReview||review.ticket!==generation)return;
    rechargeReview=null;
    document.querySelector('#config-dialog').close();
    if(panelRedraw)panelRedraw();
    alipayWatch();
    if(result.order?.pay_url&&!window.open(result.order.pay_url,'_blank','noopener'))showToast('请允许弹窗，或点击「再次打开支付宝收银台」。');
   }else if(form.dataset.smsPurpose||formId==='live-sms-bind'){
    if(!form.dataset.smsChallenge||form.dataset.smsPhone!==values.phone)throw Error('请先为这个手机号获取验证码。');
    const binding=formId==='live-sms-bind';
    const purpose=binding?'bind':form.dataset.smsPurpose;
    const result=await api('/api/auth/sms/verify',{phone:values.phone,code:values.code,
     challenge:form.dataset.smsChallenge,purpose,newPassword:purpose==='password'?values.newPassword:undefined});
    if(binding){
     document.querySelector('#config-dialog').close();personalSettingsView='overview';panelData.smsBinding={lastFour:result.lastFour};securityPage();showToast('已绑定短信登录手机号。');
    }else if(purpose==='password'){
     panelData.smsBinding={...panelData.smsBinding,hasPassword:true};
     panelData.sessions=null;
     panelData['loading:sessions']=false;
     phonePasswordReset=false;
     redrawPasswordSettings();
     showToast('您的密码已更新，请用新密码登录。');
    }else await route(current);
   }else if(formId==='live-phone-password-login'){
    await api('/api/auth/sms/sign-in-password',values);
    await route(current);
   }else if(formId==='live-auth-form'){
    const emailSignup=authMode==='register'||authMode==='email-register';
    if(emailSignup){
     const password=form.querySelector('[name=password]');
     const toggle=form.querySelector('[data-password-toggle]');
     password.type='password';password.value='';password.setCustomValidity('');
     toggle.textContent='显示';toggle.setAttribute('aria-pressed','false');toggle.setAttribute('aria-label','显示密码');
     const checks=form.querySelector('[data-password-checks]');if(checks)checks.textContent='';
    }
    if(authMode==='recover'){await api('/api/auth/request-password-reset',{email:values.email,redirectTo:location.origin+'/#reset-password'});resetLinkCooldownUntil=Date.now()+60000;message.innerHTML=note('如果该邮箱已注册，会收到重设链接。请同时检查垃圾邮件。60 秒后可再次发送。');}
    else if(emailSignup){await api('/api/auth/sign-up/email',{...values,callbackURL:location.origin+'/'+cwAuthQuery()+'#'+(current.startsWith('join/')?current.replace(/\/apply$/,'')+'/apply':current)});message.innerHTML=verificationHelp(true);}
    else{await api('/api/auth/sign-in/email',{email:values.email,password:values.password});if(current.startsWith('join/')){const next=current.endsWith('/apply')?current:current+'/apply';history.replaceState(null,'',location.pathname+'#'+next);await route(next);}else await route(current);}
   }else if(formId==='live-demo-select'){await api('/api/demo/selections',{model_codes:new FormData(form).getAll('model_codes'),organization_id:demoOrg()});document.querySelector('#config-dialog').close();await demoPage();}
   else if(formId==='live-demo-order'){await api('/api/demo/orders',{amount_yuan:values.amount_yuan,organization_id:demoOrg()});document.querySelector('#config-dialog').close();await demoPage();}
   else if(formId==='live-demo-refund'){await api('/api/demo/refunds',{amount_fen:Math.round(Number(values.amount_yuan)*100),organization_id:demoOrg()});document.querySelector('#config-dialog').close();await demoPage();}
   else if(formId==='live-demo-allocation'){await api('/api/demo/allocations',{...values,model_codes:new FormData(form).getAll('model_codes'),organization_id:demoOrg()});document.querySelector('#config-dialog').close();await demoPage();}
   else if(formId==='live-demo-key'){await api('/api/demo/keys',{label:values.label,model_codes:new FormData(form).getAll('model_codes'),organization_id:demoOrg()});document.querySelector('#config-dialog').close();await demoPage();}
   else if(formId==='live-demo-usage'){await api('/api/demo/keys/'+values.key_id+'/usage',{model_code:values.model_code,input_tokens:values.input_tokens,output_tokens:values.output_tokens,organization_id:demoOrg()});document.querySelector('#config-dialog').close();await demoPage();}
   else if(formId==='live-employee-key-manage'){
    await api('/api/employee-credit/'+(values.scope==='team'?'team/':'')+'keys/'+encodeURIComponent(values.key)+'/manage',{label:values.label,limit_yuan:values.limit_yuan.trim()||null});
    document.querySelector('#config-dialog').close();
    if(lastOrg?.organization?.id)await refreshOrganizationBilling(lastOrg.organization.id,generation);else{employeeCredit=await api('/api/employee-credit/status');updatePersonalDashboard();}showToast('Key 已更新。');
   }
   else if(formId==='live-team-key-limits'){await api('/api/employee-credit/team/keys/'+encodeURIComponent(values.key)+'/limits',{max_concurrent:values.max_concurrent,per_minute:values.per_minute});document.querySelector('#config-dialog').close();await refreshOrganizationBilling(lastOrg.organization.id,generation);showToast('限流已更新。');}
   else if(formId==='live-company-pool'){await api('/api/employee-credit/team/pool',{yuan:values.yuan});document.querySelector('#config-dialog').close();await route(current);showToast('公司预算已增加。');}
   else if(formId==='live-team-quota'){await api('/api/employee-credit/team/members/'+encodeURIComponent(values.user)+'/quota',{yuan:values.yuan});document.querySelector('#config-dialog').close();await refreshOrganizationBilling(lastOrg.organization.id,generation);showToast('额度已更新。');}
   else if(formId==='live-pilot-create'){
    const result=await api('/api/pilot/keys',{label:values.label,model_id:values.model_id,confirm_model:values.confirm_model==='yes'});
    document.querySelector('#config-dialog').close();
    personalPilot=await api('/api/pilot/status');updatePersonalDashboard();
    dialog('平台测试 Key 已创建',keyIssuedGuide({secret:result.secret,baseUrl:personalPilot.base_url,modelIds:[result.key.model_id],note:`这把测试 Key 只能调用此型号，只支持非流式纯文本，最多输入 4000 字符、输出 256 Token，每天最多 ${personalPilot.daily_limit} 次。`}));
   }
   else if(formId==='live-upgrade'){await api('/api/platform/upgrade',{legal_name:values.legal_name,credit_code:values.credit_code,contact_name:values.contact_name,contact_phone:values.contact_phone,confirm_irreversible:values.confirm_irreversible==='yes'});me=await api('/api/platform/me');upgradePage();showToast('申请已提交。');}
   else if(formId==='live-ticket'){await api('/api/support/tickets',{subject:values.subject,body:values.body,category:values.category});supportDraft={category:'question',subject:'',body:''};supportDetail=null;delete panelData.tickets;delete panelData['loading:tickets'];delete panelData['error:tickets'];pageViews.support='list';await route(current);showToast('工单已提交。');}
   else if(formId==='live-paid-key'){
    const scope=paidScope(),models=new FormData(form).getAll('models'),payload={label:values.label,models,limit_yuan:values.limit_yuan};
    if(values.limit_yuan==='')payload.expected_unallocated_fen=form.dataset.availableFen;
    let result;
    try{result=await api('/api/customer-credit/keys'+scope,payload);}
    catch(err){
     if(err.status===409&&values.limit_yuan===''){
      const updated=await api('/api/customer-credit/status'+scope).catch(()=>null);
      if(updated)form.dataset.availableFen=updated.unallocated_fen;
      else throw Error('无法刷新可分配额度，请重新打开创建窗口后确认。');
     }
     throw err;
    }
    if(!panelOrg){try{localStorage.removeItem(modelIntentKey);}catch{}}
    dialog('Key 只显示一次',keyIssuedGuide({secret:result.secret,baseUrl:result.base_url,modelIds:result.key.model_ids,note:`本 Key 消费上限 ¥${truncYuan(result.key.limit_yuan)}。调用按官方 Token 单价、高峰倍率和模型倍率计算。`}));
    // Show the one-time secret even if refreshing the list fails.
    const credit=await api('/api/customer-credit/status'+scope).catch(()=>null);
    if(credit&&paidScope()===scope){
     paidCredit=credit;
     if(panelRedraw)panelRedraw();else updatePersonalDashboard();
    }
   }
   else if(['live-paid-limit','live-paid-rename'].includes(formId)){
    const rename=formId==='live-paid-rename',scope=paidScope(),ticket=generation;
    const payload=rename?{label:values.label}:{limit_yuan:values.limit_yuan};
    await api(`/api/customer-credit/keys/${values.key_id}/${rename?'label':'limit'}${scope}`,payload);
    const dialogBox=form.closest('dialog');
    const fresh=await api('/api/customer-credit/status'+scope).catch(()=>null);
    const message=rename?'Key 名称已更新。':'消费上限已更新。';
    if(ticket!==generation)return;
    if(fresh){
     paidCredit=fresh;
     if(panelRedraw)panelRedraw();else updatePersonalDashboard();
    }
    const key=fresh?.keys?.find(k=>k.id===values.key_id);
    if(form.isConnected&&dialogBox?.open){
     if(values.return_to_key&&key)personalKeyDetail(key);else dialogBox.close();
    }
    showToast(fresh?message:message+'列表暂未刷新，请重新打开管理页。');
   }
   else if(formId==='live-pack-refund'){
    const r=await api('/api/customer-credit/packs/'+encodeURIComponent(values.pack_id)+'/refund',{
     reason:values.reason,expected_amount_fen:Number(values.amount_fen),idempotency_key:values.request_key
    });
    form.closest('dialog')?.close();
    if(current===refundRoute)await route(refundRoute);
    showToast(r.status==='succeeded'?`已原路退回 ${yuanText(r.amount_fen)}。`:r.status==='failed'?'退款未成功，额度已恢复。':'退款处理中，请稍后刷新进度。');
   }
   else if(formId==='live-bank-transfer'){await api(form.dataset.path,{...values,idempotency_key:form.dataset.key});lastOrgBilling=null;await route(current);showToast('转账信息已提交，请等待财务核对。');}
   else if(formId==='live-invoice'){await api(form.dataset.path,{invoice_type:values.invoice_type,title:values.title,tax_number:values.tax_number,amount_yuan:values.amount_yuan,email:values.email,note:values.note});await route(current);showToast('开票申请已提交，财务开具后会发到收票邮箱。');}
   else if(formId==='live-dept-create'){await api(`/api/platform/organizations/${lastOrg.organization.id}/departments`,{name:values.name});pageViews.settings='departments';await route(current);showToast('部门已添加。');}
   else if(formId==='live-dept-rename'){const r=await api(`/api/platform/organizations/${lastOrg.organization.id}/departments/${values.id}`,{name:values.name},'PATCH');document.querySelector('#config-dialog').close();pageViews.settings='departments';await route(current);showToast(r.merged?'已合并到 '+r.name+'。':'已改名。');}
   else if(formId==='live-addressed-invite'){
    const feedback=form.querySelector('[data-invite-feedback]');
    try{
     const made=await api(`/api/platform/organizations/${lastOrg.organization.id}/join-links`,{email:values.email});
     let copied=false;try{await navigator.clipboard.writeText(made.url);copied=true;}catch{}
     await route(current);showToast(made.emailed?`邀请邮件已发送到 ${values.email}${copied?'，链接也已复制':''}。`:copied?'专属链接已复制，直接贴给他。':'专属链接已生成，点「复制」。');
    }catch(error){feedback.textContent=error.message;}
   }
   else if(formId==='live-member-update'){const {subject,was,business,...member}=values;await api(`/api/platform/organizations/${lastOrg.organization.id}/members/${values.id}`,member,'PATCH');if(subject&&(business==='yes')!==(was==='yes'))await api(`/api/staff/members/${encodeURIComponent(subject)}`,{role:business==='yes'?'operations':'pending',status:member.status==='suspended'?'suspended':'active'},'PATCH');document.querySelector('#config-dialog').close();await route(current);}
   else if(formId==='live-staff-update'){const admin=values.admin==='yes';await api(`/api/staff/members/${encodeURIComponent(values.subject)}`,{role:admin?'platform_admin':values.business==='yes'?'operations':'pending',status:values.status},'PATCH');document.querySelector('#config-dialog').close();await route(current);}
   else if(formId==='live-supply-supplier'){const created=await api('/api/staff/suppliers',values);document.querySelector('#config-dialog').close();location.hash='ops/supply/'+created.id;}
   else if(formId==='live-supply-supplier-update'){await api('/api/staff/suppliers/'+values.id,values,'PATCH');document.querySelector('#config-dialog').close();await supplierPage(generation);}
   else if(formId==='live-supply-test'){await api('/api/staff/supplier-offers/'+offerDetail.offer.id+'/tests',{...values,observed_at:new Date(values.observed_at).toISOString()});document.querySelector('#config-dialog').close();await supplierPage(generation,offerDetail.offer.id);showToast('测试证据已登记，仍需核验后才可用于发布决策。');}
   else if(formId==='live-supply-validation'){await api('/api/staff/supplier-offers/'+offerDetail.offer.id+'/validations',{...values,window_start:new Date(values.window_start).toISOString(),window_end:new Date(values.window_end).toISOString()});document.querySelector('#config-dialog').close();await supplierPage(generation,offerDetail.offer.id);showToast('验收报告已登记；产品仍不可售。');}
   else if(formId==='live-supply-offer'){const created=await api('/api/staff/supplier-offers',values);document.querySelector('#config-dialog').close();await supplierPage(generation,created.id);}
   else if(formId==='live-supply-product'){await api('/api/staff/model-products',values);document.querySelector('#config-dialog').close();await supplierPage(generation,values.offer_id);showToast('客户商品草稿已保存，尚未上架。');}
   else if(formId==='live-owned-product'){await api('/api/staff/owned-products',values);document.querySelector('#config-dialog').close();await productLandingPage(generation);showToast('自有服务草稿已保存，尚未上架。');}
   else if(formId==='live-product-profile'){await api('/api/staff/model-products/'+encodeURIComponent(values.id)+'/profile',{...values,capability_tags:new FormData(form).getAll('capability_tags')},'PATCH');document.querySelector('#config-dialog').close();await productLandingPage(generation);showToast('型号资料已保存，仍需验证和发布审批。');}
   else if(formId==='live-price-proposal'){await api('/api/staff/price-proposals',values);document.querySelector('#config-dialog').close();await productLandingPage(generation);showToast('价格草稿已保存，尚未审核或公开。');}
   else if(formId==='live-price-decision'){await api('/api/staff/price-proposals/'+encodeURIComponent(values.price_id)+'/decision',{status:values.status,notes:values.notes});document.querySelector('#config-dialog').close();await productLandingPage(generation);showToast('内部价格结论已记录；客户价格和付款仍未开放。');}
   else if(formId==='live-review-request'){await api('/api/staff/model-products/'+encodeURIComponent(values.product_id)+'/reviews',{notes:values.notes});document.querySelector('#config-dialog').close();await productLandingPage(generation);showToast('内部复核已提交，等待独立管理员处理。');}
   else if(formId==='live-review-decision'){await api('/api/staff/model-product-reviews/'+encodeURIComponent(values.review_id)+'/decision',{status:values.status,notes:values.notes});document.querySelector('#config-dialog').close();await productLandingPage(generation);showToast('复核结论已记录；商品仍未公开销售。');}
   else if(formId==='live-promotion'){const payload={...values,starts_at:new Date(values.starts_at).toISOString(),ends_at:new Date(values.ends_at).toISOString()};await api('/api/staff/promotion-campaigns',payload);document.querySelector('#config-dialog').close();await promotionPage(generation);showToast('活动草稿已保存，尚未发布。');}
   else if(formId==='live-supply-offer-update'){await api('/api/staff/supplier-offers/'+values.id,values,'PATCH');document.querySelector('#config-dialog').close();await supplierPage(generation,values.id);}
   else if(formId==='live-supply-check'){await api('/api/staff/supplier-offers/'+offerDetail.offer.id+'/checks/'+values.check_key,values,'PATCH');document.querySelector('#config-dialog').close();await supplierPage(generation,offerDetail.offer.id);}
   else if(formId==='live-password-form'){await api('/api/auth/change-password',{...values,revokeOtherSessions:true});panelData.sessions=null;panelData['loading:sessions']=false;delete panelData['error:sessions'];form.reset();message.innerHTML=note('密码已更新，其他设备已退出。');}
   else if(formId==='live-reset-form'){await api('/api/auth/reset-password',{token:resetToken,newPassword:values.newPassword});resetToken=null;form.reset();message.innerHTML=note('密码已重设，请返回登录。');}
  }catch(err){
   if(formId==='live-auth-form'&&err.code==='ACCOUNT_ALREADY_REGISTERED'){
    message.innerHTML=note('该邮箱已经注册。请直接登录、找回密码，或换个邮箱注册。',true)+registrationActions();
   }else if(formId==='live-sms-register'&&err.code==='SMS_PHONE_ALREADY_REGISTERED'){
    message.innerHTML=note(err.message,true)+btn('去登录','auth-mode','type="button" data-mode="sms"','quiet');
   }else message.innerHTML=note(err.message,true);
  }finally{
   if(formId==='live-model-key')personalConnectBusy=false;
   if(formId==='live-paid-key'&&form.isConnected){delete form.dataset.submitting;updatePaidKeyPreview(form);}
   else button.disabled=false;
   if(formId==='live-auth-form'&&authMode==='recover')refreshResetLinkCooldown();
  }
 });
 document.addEventListener('change',e=>{if(!e.target.matches('[data-usage-period]')||!['month','week','all'].includes(e.target.value))return;personalUsagePeriod=e.target.value;personalUsagePage=0;loadPersonalUsage();});
 document.addEventListener('change',e=>{if(!e.target.matches('[data-usage-page-size]'))return;const size=Number(e.target.value);if(![20,50,100].includes(size))return;personalCallsPageSize=size;personalUsagePage=0;loadPersonalCalls();});
 document.addEventListener('input',e=>{
  const search=e.target;
  if(!search.matches('[data-key-search]'))return;
  const library=search.closest('.ak-library'),query=search.value.trim().toLowerCase();
  for(const row of library.querySelectorAll('[data-key-row]')){
   const name=row.querySelector('[data-key-label]').textContent.toLowerCase(),hint=row.querySelector('[data-key-hint]').textContent.toLowerCase();
   row.hidden=Boolean(query&&!name.includes(query)&&!hint.includes(query));
  }
  for(const table of library.querySelectorAll('.ak-table'))table.hidden=!table.querySelector('[data-key-row]:not([hidden])');
  const stopped=library.querySelector('.api-stopped');
  if(stopped){
   if(query&&!Object.hasOwn(stopped.dataset,'beforeSearch'))stopped.dataset.beforeSearch=String(stopped.open);
   if(query)stopped.open=!stopped.querySelector('.ak-table').hidden;
   else if(Object.hasOwn(stopped.dataset,'beforeSearch')){stopped.open=stopped.dataset.beforeSearch==='true';delete stopped.dataset.beforeSearch;}
   stopped.hidden=Boolean(query&&stopped.querySelector('.ak-table').hidden);
  }
  const emptyActive=library.querySelector('[data-key-empty-active]');
  if(emptyActive)emptyActive.hidden=Boolean(query);
  library.querySelector('[data-key-search-empty]').hidden=Boolean(library.querySelector('[data-key-row]:not([hidden])'));
 });
 document.addEventListener('input',e=>{if(e.target.closest('#live-model-key'))savePersonalConnectDraft();});
 document.addEventListener('change',e=>{if(!e.target.matches('[data-agent-tool]'))return;savePersonalConnectDraft();agentToolId=e.target.value;personalModelGuideOpen=Boolean(e.target.closest('.pm-guide')?.open);updatePersonalDashboard();});
 document.addEventListener('change',e=>{if(!e.target.matches('[data-unified-config-model]'))return;savePersonalConnectDraft();personalUnifiedConfigModel=e.target.value;updatePersonalDashboard();});
 document.addEventListener('change',e=>{if(!e.target.matches('[data-api-model]'))return;personalSelected=e.target.value;chooseModelIntent(personalSelected,'personal');updatePersonalDashboard();});
 document.addEventListener('click',e=>{document.querySelectorAll('.account-menu[open]').forEach(menu=>{if(!menu.contains(e.target)||e.target.closest('a'))menu.open=false;});});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelectorAll('.account-menu[open]').forEach(menu=>{menu.open=false;menu.querySelector('summary').focus();});});
 window.addEventListener('focus',()=>{if(!document.body.classList.contains('identity-active'))refreshPublic();});
