 document.addEventListener('change',e=>{if(!e.target.matches('[data-recharge-period]'))return;personalPricePeriod=e.target.value;const root=e.target.closest('.pb-estimate');root?.querySelectorAll('[data-recharge-period]').forEach(select=>{select.value=personalPricePeriod;});drawRechargeEstimate(root);});
 document.addEventListener('change',e=>{if(e.target.matches('[data-personal-price-period]')){personalPricePeriod=e.target.value==='peak'?'peak':'offpeak';updatePersonalDashboard();}});
document.addEventListener('change',e=>{
 if(!e.target.matches('[data-overview-model]'))return;
 overviewModelId=e.target.value;
 const option=e.target.selectedOptions[0],root=e.target.closest('.pd-model-pick');
 if(root&&option){
  const official=root.querySelector('[data-overview-official]'),price=root.querySelector('[data-overview-price]');
  if(official)official.textContent=option.dataset.overviewOfficial;
  if(price)price.textContent=option.dataset.overviewPrice;
  root.querySelectorAll('.pd-model-out small').forEach((small,index)=>{if(index===1)small.textContent=`你的扣费价（${option.textContent.match(/·\s*([\d.]+)x/)?.[1]||'1'}x）`;});
 }
});
 document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-live]');if(!b)return;const action=b.dataset.live;let message=host?.querySelector('#live-form-message');b.disabled=true;
  try{
   if(action==='personal-tab'){if(!panelOrg&&['overview','models','keys','usage','compare'].includes(b.dataset.tab)){const target=b.dataset.tab==='overview'?'personal':'personal/'+b.dataset.tab;if(target&&current!==target){location.hash=target;return;}}personalTab=b.dataset.tab;if(host?.querySelector('.personal-console')&&!panelRedraw&&current!=='upgrade')updatePersonalDashboard();else location.hash='personal';}
   else if(action==='usage-filter'||action==='usage-export'||action==='usage-filter-clear'){
    const from=action==='usage-filter-clear'?'':host.querySelector('[data-usage-from]')?.value||'',to=action==='usage-filter-clear'?'':host.querySelector('[data-usage-to]')?.value||'';
    if(from&&to&&from>to)throw Error('开始日期不能晚于结束日期。');
    usageFrom=from;usageTo=to;billingRecordPage=0;panelRedraw?.();
    if(action==='usage-export'){const a=document.createElement('a');a.href='/api/billing/personal/records/export?'+new URLSearchParams({from,to});a.download='semifly-usage.csv';document.body.append(a);a.click();a.remove();showToast('正在导出所选时间范围内的全部明细。');}
   }
   else if(action==='billing-record-page'){billingRecordPage=Math.max(0,Number(b.dataset.page));panelRedraw?.();}
   else if(action==='billing-invoice-page'){billingInvoicePage=Math.max(0,Number(b.dataset.page));panelRedraw?.();}
   else if(action==='billing-subview'){billingView=b.dataset.billingView;panelRedraw?.();}
   else if(action==='billing-retry'){await route(current);}
   else if(action==='page-turn'){pageViews[b.dataset.group+':page']=Number(b.dataset.page);if(panelRedraw)panelRedraw();else if(panelOrg&&lastOrg)organizationV2(lastOrg);else updatePersonalDashboard();}
   else if(action==='support-view'){pageViews.support=b.dataset.supportView;supportDetail=null;supportPage();}
   else if(action==='support-detail'){supportDetail=b.dataset.id;supportPage();}
   else if(action==='support-back'){supportDetail=null;supportPage();}
   else if(action==='support-retry'){const kind=b.dataset.kind;if(['tickets','answers'].includes(kind)){delete panelData['loading:'+kind];delete panelData['error:'+kind];panelData[kind]=null;supportPage();}}
   else if(action==='page-view'){
    pageViews[b.dataset.group]=b.dataset.pageView;
    if(b.dataset.group==='billing'&&personalBillingRoute(current)){
     const target={refund:refundRoute,history:billingHistoryRoute}[b.dataset.pageView]||'billing/personal';
     if(current!==target){location.hash=target;return;}
    }
    if(panelRedraw)panelRedraw();else if(panelOrg&&lastOrg)organizationV2(lastOrg);else updatePersonalDashboard();}
   else if(action==='pay-channel'){if(host?.querySelector('.personal-billing'))billingAmountDraft=host.querySelector('#alipay-yuan')?.value??billingAmountDraft;cwInputCode=host.querySelector('#pack-promo')?.value??cwInputCode;payChannel=b.dataset.channel;if(panelRedraw)panelRedraw();}
   else if(action==='alipay-amount'){alipayFen=Number(b.dataset.fen);const input=host.querySelector('#alipay-yuan');if(input){input.value=(alipayFen/100).toFixed(2);input.dispatchEvent(new Event('input',{bubbles:true}));}}
   else if(action==='paid-create'){
    const scope=paidScope(),ticket=generation,credit=await api('/api/customer-credit/status'+scope);
    if(ticket!==generation)return;
    paidCredit=credit;
    if(!panelOrg&&wholeFen(credit.list_credit_fen||0)<=0n){if(companyEmployeeUi())showToast('公司可用额度不足，请联系老板调整额度。');else location.hash='billing/personal';return;}
    if(!panelOrg&&wholeFen(credit.unallocated_fen||0)<=0n){showToast('生成 Key 需要至少 ¥0.01 可用额度。');return;}
    paidKeyCreateForm(credit);
   }
   else if(action==='key-detail'){personalKeyDetail(paidKeyRecord(b));}
   else if(action==='paid-revoke'){
    const key=paidKeyRecord(b),fromDetail=Boolean(b.closest('.ak-detail')),ticket=generation,scope=paidScope();
    if(!confirm(`停用「${key.label}」？停用后无法调用，历史用量会保留。`))return;
    await api('/api/customer-credit/keys/'+key.id+'/revoke'+scope,{});
    const fresh=await api('/api/customer-credit/status'+scope).catch(()=>null);
    if(ticket!==generation)return;
    paidCredit=fresh||{...paidCredit,keys:paidCredit.keys.map(k=>k.id===key.id?{...k,revoked_at:new Date().toISOString()}:k)};
    if(panelRedraw)panelRedraw();else updatePersonalDashboard();
    if(fromDetail&&b.isConnected)personalKeyDetail(paidKeyRecord(b));
    showToast('Key 已停用，记录已保留。');
   }
   else if(action==='paid-limit'){
    const key=paidKeyRecord(b),{used}=keyBudget(key),fromDetail=Boolean(b.closest('.ak-detail'));
    const available=Math.max(0,Number(paidCredit?.unallocated_fen||0)/100);
    const context=`<input type="hidden" name="key_id" value="${esc(key.id)}">${fromDetail?'<input type="hidden" name="return_to_key" value="1">':''}`;
    form('调整这把 Key 的消费上限',`${context}<p class="live-small">${esc(key.label)}</p>${keyLimitFields(key,{used,available})}`,'live-paid-limit','保存上限');
   }
   else if(action==='paid-rename'){
    const key=paidKeyRecord(b);
    form('重命名 Key',`<input type="hidden" name="key_id" value="${esc(key.id)}">${b.closest('.ak-detail')?'<input type="hidden" name="return_to_key" value="1">':''}<label>Key 名称<input name="label" required maxlength="50" value="${esc(key.label)}" autocomplete="off"></label><p class="live-small">名称用于识别这把 Key。</p>`,'live-paid-rename','保存名称');
   }
   else if(action==='usage-key-open'){openKeyFromUsage=b.dataset.id||'';location.hash='personal/keys';}
   else if(action==='key-usage'){
    const {id,label,key_hint}=paidKeyRecord(b);
    personalUsageKey={id,label,key_hint,owner:me.user.id};
    personalUsageView='calls';personalUsagePage=0;
    document.querySelector('#config-dialog').close();
    location.hash='personal/usage';
   }
   else if(action==='usage-key-clear'){personalUsageKey=null;personalUsagePage=0;loadPersonalCalls();}
   else if(action==='billing-refund-history'||action==='billing-refund-available'){
    billingRefundHistory=action==='billing-refund-history';
    billingRecordPage=0;
    panelRedraw?.();
    host?.querySelector('#refund-heading')?.focus();
   }
   else if(action==='refund-refresh'){navigationData.clear();await route(current);}
   else if(action==='pack-refund'){
    const pack=personalBilling?.packs?.find(p=>p.id===b.dataset.id);
    if(current!==refundRoute||!pack||!canRefundPack(pack))return;
    const amount=refundableAmount(pack),bonus=BigInt(pack.bonus_fen||0);
    form('确认退款',`<dl class="refund-confirm"><div><dt>预计退回</dt><dd><strong>${yuanText(amount)}</strong></dd></div><div><dt>退款方式</dt><dd>原路退回 · ${refundChannelName(pack)}</dd></div><div><dt>手续费</dt><dd>¥0.00</dd></div></dl>
     <p>${pack.model_name?`此订单仅限 ${esc(pack.model_name)}。`:""}${bonus>0n?`本订单的赠送额度 ${yuanText(bonus)} 将收回。`:''}申请后这笔额度包暂时冻结；成功后保留的不可退实付可继续消费，渠道拒绝则恢复全部冻结额度。</p>
     <label>退款原因<input name="reason" required maxlength="200"></label>
     <input type="hidden" name="pack_id" value="${esc(pack.id)}">
     <input type="hidden" name="amount_fen" value="${amount}">
     <input type="hidden" name="request_key" value="${crypto.randomUUID()}">`,'live-pack-refund',`确认退款 ${yuanText(amount)}`);
   }
   else if(action==='recharge-estimate-page'){
    rechargeEstimatePage=Number(b.dataset.page);
    const container=host.querySelector('#pb-recharge-estimate');
    if(container&&rechargeEstimate){drawRechargeEstimate(container);if(b.disabled)container.querySelector('button:not(:disabled)')?.focus({preventScroll:true});}
   }
   else if(action==='model-pack-balances'){modelPackBalances(Number(b.dataset.page||0));}
   else if(action==='model-pack-orders'){await modelPackOrders(Number(b.dataset.modelIndex||b.closest('nav')?.dataset.modelIndex||0),Number(b.dataset.page||0));}
   else if(action==='recharge-cancel'){
    rechargeReview=null;
    document.querySelector('#config-dialog').close();
    host.querySelector('#alipay-yuan')?.focus();
   }
   else if(action==='alipay-create'){
    const typed=host.querySelector('#alipay-yuan')?.value.trim();
    if(!typed){host.querySelector('#alipay-yuan')?.focus();throw Error('请先输入实付金额，最低 ¥5。');}
    if(typed){const m=/^(\d{1,5})(?:\.(\d{1,2}))?$/.exec(typed);if(!m)throw Error('请输入正确金额，最多两位小数。');alipayFen=Number(m[1])*100+Number((m[2]||'').padEnd(2,'0'));}
    if(alipayFen<500||alipayFen>5000000)throw Error('充值金额须在 ¥5.00 至 ¥50,000.00 之间。');
    const orgId=current.startsWith('billing/organization/')?current.slice('billing/organization/'.length):null,scope=orgId?'org:'+orgId:'personal';
    const promo=host.querySelector('#pack-promo')?.value.trim()||'';cwInputCode=promo;
    const channel=payChannel,cashFen=alipayFen,ticket=generation;
    const quote=await api('/api/billing/quote',{cash_fen:cashFen,promo_code:promo,organization_id:orgId});
    if(ticket!==generation)return;
    rechargeReview={scope,orgId,channel,cashFen,promo,quote,ticket};
    dialog('核对充值金额',`<form class="live-form" id="live-recharge-confirm">
      <p class="live-small">付款方式 · ${PAY_CHANNELS[channel].name}</p>${rechargeBreakdown(quote)}${quote.discount_snapshot?.model_pack?`<p class="live-small">模型优惠包 · ${esc(quote.discount_snapshot.model_pack.name)} · ${Number(quote.discount_snapshot.model_pack.price_bps)/1000} 折。仅限此模型，实付和赠送按购买比例扣减。</p>`:'<p class="live-small">通用额度 · 适用于账号已开放模型。</p>'}<p class="live-small">实付额度不设有效期。退款按本订单规则退可退实付；若有赠送额度，退款时收回赠送额度。赠送额度到账后 180 天有效，过期自动作废。</p>
      ${quote.discount_snapshot?.refund_policy?.non_refundable?`<label class="refund-terms"><input type="checkbox" name="accept_refund_terms" required><span>我已阅读并同意：${esc(quote.discount_snapshot.refund_policy.reason)}</span></label>`:''}
      <div id="live-dialog-message" role="status"></div>
      <div class="recharge-confirm-actions">
        <button type="button" class="live-button quiet" data-live="recharge-cancel">返回修改</button>
        <button type="submit" class="live-button primary">确认支付 ${rechargeAmounts(quote)[0][1]}</button>
      </div>
    </form>`);
   }
   else if(action==='alipay-refresh'){await alipayPoll(true);}
   else if(action==='alipay-reset'){clearInterval(alipayTimer);alipayTimer=null;alipayPay=null;if(panelRedraw)panelRedraw();}
   else if(action==='usage-view'){personalUsageView=['keys','calls'].includes(b.dataset.usageView)?b.dataset.usageView:'models';if(personalUsageView!=='calls')personalUsageKey=null;personalUsagePage=0;if(personalUsageView==='calls')loadPersonalCalls();else updatePersonalDashboard();}
   else if(action==='usage-page'){personalUsagePage=Math.max(0,Number(b.dataset.page)||0);if(personalUsageView==='calls')loadPersonalCalls();else updatePersonalDashboard();}
   else if(action==='usage-calls-retry'){loadPersonalCalls();}
   else if(action==='usage-refresh'){await loadPersonalUsage();}
   else if(action==='overview-range'){
    if(!OVERVIEW_RANGES.some(([key])=>key===b.dataset.range))return;
    overviewRange=b.dataset.range;updatePersonalDashboard();
    host?.querySelector(`[data-live="overview-range"][data-range="${overviewRange}"]`)?.focus({preventScroll:true});}
   else if(action==='overview-analysis-tab'){
    if(!OVERVIEW_ANALYSIS_TABS.some(([key])=>key===b.dataset.tab))return;
    overviewAnalysisTab=b.dataset.tab;updatePersonalDashboard();
    host?.querySelector(`[data-live="overview-analysis-tab"][data-tab="${overviewAnalysisTab}"]`)?.focus({preventScroll:true});}
   else if(action==='personal-compact-section'){
    const group=b.dataset.group,section=b.dataset.section;
    personalCompactViews[group]=section;
    b.closest('[data-compact-section]').dataset.compactSection=section;
    b.parentElement.querySelectorAll('button').forEach(button=>button.setAttribute('aria-pressed',String(button===b)));
   }
   else if(action==='personal-model-page'){
    personalModelPages[b.dataset.group]=Number(b.dataset.page);
    updatePersonalDashboard();
    host.querySelector(`[data-live="personal-model-page"][data-group="${b.dataset.group}"]:not(:disabled)`)?.focus({preventScroll:true});
   }
   else if(action==='personal-model-add-all'||action==='personal-model-clear'){
    const addAll=action==='personal-model-add-all';
    setAllPersonalModels(addAll);
    if(addAll&&!employeeApi)personalCompactViews.models='selected';
    updatePersonalDashboard();
    host?.querySelector('#mm-selected-title')?.focus({preventScroll:true});
    showToast(addAll?'已加入全部模型。':'已清空选择，已有 Key 不受影响。');
   }
   else if(action==='connect-model-remove'||action==='connect-model-restore'){if(personalConnectBusy||personalConnectIssued||personalConnectModelId()!=='all')return;savePersonalConnectDraft();const selected=personalUnifiedSelectedModels(),key=personalConnectDraftKey('all');personalUnifiedSelections.set(key,action==='connect-model-restore'?personalUnifiedRestorableModels().map(m=>m.id):selected.filter(m=>m.id!==b.dataset.id).map(m=>m.id));saveLibraryKeySelection(key);updatePersonalDashboard();host?.querySelector('[data-live=connect-model-restore]')?.focus({preventScroll:true});}
   else if(action==='connect-selected'){if(!prepareSelectedModelKey()){showToast('请先加入至少一个已开放模型。');return;}personalConnectStep='key';chooseModelIntent('all','personal');location.hash='personal/connect/all';}
   else if(action==='connect-unified'){savePersonalConnectDraft();personalUnifiedSelections.delete(personalConnectDraftKey('all'));personalLibraryKeyScopes.delete(personalConnectDraftKey('all'));try{sessionStorage.removeItem('semifly.model-library-key:'+personalConnectDraftKey('all'));}catch{}personalConnectStep='key';chooseModelIntent('all','personal');location.hash='personal/connect/all';}
   else if(action==='connect-recharge'){if(chooseModelIntent(personalConnectModelId(),'personal'))location.hash='billing/personal';}
   else if(action==='connect-secret-toggle'){const input=host?.querySelector('#mc-secret-value');if(input){const visible=input.type==='password';input.type=visible?'text':'password';b.setAttribute('aria-pressed',String(visible));b.setAttribute('aria-label',visible?'隐藏密钥':'显示密钥');b.title=visible?'隐藏密钥':'显示密钥';b.innerHTML=ico(visible?'eye-off':'eye');}}
   else if(action==='connect-step'){savePersonalConnectDraft();personalConnectStep=b.dataset.step;updatePersonalDashboard();}
   else if(action==='personal-model-manage'){try{localStorage.removeItem(modelIntentKey);}catch{}location.hash='personal/keys';}
   else if(action==='personal-model-add'||action==='personal-model-remove'){
    const adding=action==='personal-model-add';
    if(setPersonalModelChoice(b.dataset.id,adding)){
     updatePersonalDashboard();
     const modelId=CSS.escape(b.dataset.id);
     const next=employeeApi
      ? host?.querySelector(`[data-live="${adding?'personal-model-use':'personal-model-add'}"][data-id="${modelId}"]`)
      : host?.querySelector(adding?'[data-live="personal-model-add"]':'[data-live="personal-model-remove"]');
     (next||host?.querySelector(adding?'#mm-available-title':'#mm-selected-title'))?.focus({preventScroll:true});
     if(!employeeApi)showToast(adding?'已加入已选模型库。':'已从模型库移除。');
    }
   }
   else if(action==='personal-model-use'){if(employeeApi)setPersonalModelChoice(b.dataset.id,true);if(chooseModelIntent(b.dataset.id,'personal')){personalSelected=b.dataset.id;personalConnectStep='key';location.hash='personal/connect/'+b.dataset.id;}}
   else if(action==='clear-model-intent'){try{localStorage.removeItem(modelIntentKey);}catch{}updatePersonalDashboard();}

   else if(action==='pilot-open-keys'){personalTab='keys';updatePersonalDashboard();}
   else if(action==='pilot-refresh'){personalPilot=await api('/api/pilot/status');if(['models','usage'].includes(personalTab))updatePersonalDashboard();showToast('实测数据已刷新；没有向模型发送请求。');}
   else if(action==='pilot-create'){form('创建平台测试 Key',`<label>用途名称<input name="label" required maxlength="50" placeholder="例如：我的 Agent"></label><label>调用模型<select name="model_id" required>${personalPilot.model_ids.map(id=>`<option value="${esc(id)}" ${id===personalSelected?'selected':''}>${esc(modelIntentNames[id]||id)}</option>`).join('')}</select></label><label><input type="checkbox" name="confirm_model" value="yes" required> 我确认这枚 Key 只能调用我选择的型号；两款模型共用每天 10 次测试额度。</label><p class="live-small">Key 只显示一次，请立即保存。正式付费 Key 还须由付款方确认可用模型和预算上限。</p>`,'live-pilot-create','生成测试 Key');}
   else if(action==='employee-open-keys'){if(panelOrg)location.hash='organization/'+panelOrg.organization.id+'/keys';else{personalTab='keys';updatePersonalDashboard();}}
   else if(action==='company-pool-add'){form('增加公司 API 预算','<label>新增预算（元）<input name="yuan" type="number" min="0.01" max="100000" step="0.01" required></label><p class="live-small">这会增加公司允许员工消耗的 API 预算，不是充值或现金退款。</p>','live-company-pool','增加预算');}
   else if(action==='team-quota'){const row=teamUsage?.members.find(x=>x.user_id===b.dataset.user);if(!row)throw Error('额度数据还在读取，请稍后再试。');const granted=Number(row.granted_yuan),used=Number(row.spent_yuan)+Number(row.held_yuan),floor=(Math.ceil(used*100)/100).toFixed(2);form('调整 '+esc(b.dataset.name)+' 的额度',`<input type="hidden" name="user" value="${esc(b.dataset.user)}"><div class="quota-facts"><div><span>当前额度</span><b>${employeeYuan(granted)}</b></div><div><span>已用与结算中</span><b>${employeeYuan(used)}</b></div><div><span>剩余</span><b>${employeeYuan(Math.max(0,granted-used))}</b></div></div><div class="quota-field"><span>新的总额度（元）</span><div class="quota-input"><input type="range" data-quota-range data-used="${used}" min="${floor}" max="${Math.min(10000,Math.max(50,Math.ceil(Math.max(granted,used)*3/10)*10))}" step="any" value="${granted}" aria-label="拖动调整额度"><input name="yuan" data-quota-number inputmode="decimal" required value="${granted.toFixed(2)}" aria-label="新的总额度（元）"></div><div class="quota-scale"><span>最低 ¥${floor}</span><output data-quota-share>${used>0?`已用占新额度 ${(used/Math.max(granted,0.01)*100).toFixed(1)}%`:'尚未使用'}</output><span>¥${Math.min(10000,Math.max(50,Math.ceil(Math.max(granted,used)*3/10)*10))}</span></div></div><p class="live-small">调高从公司池分配，调低将未使用的部分退回公司池，最低 ¥${floor}。操作会写入操作记录。</p>${btn('收回全部剩余额度','quota-fill',`type="button" data-value="${floor}"`,'quiet')}`,'live-team-quota','保存额度');}
   else if(action==='quota-fill'){const f=document.querySelector('#live-team-quota');f.querySelector('[name=yuan]').value=b.dataset.value;syncQuota(f.querySelector('[name=yuan]'));}
   else if(action==='member-toggle'){const m=lastOrg.members[Number(b.dataset.index)];if(m.status==='active')dialog('停用 '+esc(m.name),`<p class="live-small">停用后，该员工不能进入企业空间，名下 Key 立即失效，已发额度保留。可以随时重新启用。</p>${btn('确认停用','confirm-toggle',`data-index="${b.dataset.index}"`,'danger')}`);else{await api(`/api/platform/organizations/${lastOrg.organization.id}/members/${m.id}`,{status:'active'},'PATCH');await route(current);showToast('已重新启用。');}}
   else if(action==='confirm-toggle'){const m=lastOrg.members[Number(b.dataset.index)];await api(`/api/platform/organizations/${lastOrg.organization.id}/members/${m.id}`,{status:'suspended'},'PATCH');document.querySelector('#config-dialog').close();await route(current);showToast('已停用。');}
   else if(action==='employee-key-manage'||action==='team-key-manage'){
    const manager=action==='team-key-manage',k=(manager?teamUsage?.keys:employeeCredit?.keys)?.find(x=>x.id===b.dataset.id);if(!k)throw Error('Key 数据还在读取，请稍后重试。');
    const mineAvailable=manager?null:Math.max(0,Number(employeeCredit?.available_yuan)||0);
    form('管理 Key',`<input type="hidden" name="key" value="${esc(k.id)}"><input type="hidden" name="scope" value="${manager?'team':'mine'}"><label>名称<input name="label" required maxlength="50" value="${esc(k.label)}"></label>${keyLimitFields(k,{used:Number(k.used_yuan||0),available:mineAvailable,optional:true})}`,'live-employee-key-manage','保存');
   }
   else if(action==='team-key-limits'){const k=teamUsage?.keys.find(x=>x.id===b.dataset.id);if(!k)throw Error('Key 数据还在读取，请稍后再试。');form('调整 '+esc(k.label)+' 的限流',`<input type="hidden" name="key" value="${esc(k.id)}"><label>同时进行的请求数（默认 10，最多 64）<input name="max_concurrent" inputmode="numeric" pattern="[0-9]*" placeholder="10" value="${k.max_concurrent??''}"></label><label>每分钟请求数（默认 60，最多 1200）<input name="per_minute" inputmode="numeric" pattern="[0-9]*" placeholder="60" value="${k.per_minute??''}"></label><p class="live-small">只对这把 Key 生效，留空即恢复默认。同时请求数按这位员工名下所有在途请求合计；每人还有 300 万 TPM 席位上限（所有 Key 共用）。操作会写入操作记录。</p>`,'live-team-key-limits','保存限流');}
   else if(action==='team-key-revoke'){if(confirm('停用后这枚 Key 将不能再调用，确定停用吗？')){await api('/api/employee-credit/team/keys/'+encodeURIComponent(b.dataset.id)+'/revoke',{});const open=document.querySelector('#config-dialog');if(open?.open)open.close();await refreshOrganizationBilling(lastOrg.organization.id,generation);showToast('Key 已停用。');}}
   else if(action==='employee-revoke'){if(confirm('停用后这枚 Key 将不能再调用，确定停用吗？')){await api('/api/employee-credit/keys/'+encodeURIComponent(b.dataset.id)+'/revoke',{});employeeCredit=await api('/api/employee-credit/status');updatePersonalDashboard();showToast('Key 已停用。');}}
   else if(action==='pilot-copy'){await navigator.clipboard.writeText(document.querySelector('#pilot-secret')?.textContent||'');showToast('Key 已复制。');}
   else if(action==='key-guide-copy'){await navigator.clipboard.writeText(b.dataset.copy);showToast(b.dataset.toast||'Key、地址、模型和示例已复制。');}
   else if(action==='pilot-revoke'){if(confirm('停用后这枚 Key 将不能再调用，确定停用吗？')){await api('/api/pilot/keys/'+encodeURIComponent(b.dataset.id)+'/revoke',{});personalPilot=await api('/api/pilot/status');updatePersonalDashboard();showToast('测试 Key 已停用。');}}
   else if(action==='auth-mode'){
    const email=host.querySelector('[name=email]')?.value||'',phone=host.querySelector('[name=phone]')?.value||'';
    authMode=b.dataset.mode;
    if(current.startsWith('join/'))joinPage();else authForm();
    const emailField=host.querySelector('[name=email]'),phoneField=host.querySelector('[name=phone]');
    if(emailField)emailField.value=email;
    if(phoneField)phoneField.value=phone;
    (emailField||phoneField)?.focus();
   }
   else if(action==='registration-email'){
    authMode=current.startsWith('join/')?'register':'email-register';await (current.startsWith('join/')?joinPage():authForm());host.querySelector('[name=email]')?.focus();
   }
   else if(action==='password-method'){
    phonePasswordReset=!phonePasswordReset;
    redrawPasswordSettings();
    host.querySelector('#live-phone-password-settings input,#live-password-form input')?.focus();
   }
   else if(action==='settings-view'){personalSettingsView=['password','phone','devices','vip-inbox','vip-profile'].includes(b.dataset.settingsView)?b.dataset.settingsView:'overview';securityPage();}
   else if(action==='settings-retry'){const kind=b.dataset.kind;if(['sessions','smsBinding','cwMe','cwStatements'].includes(kind)){panelData[kind]=null;panelData['loading:'+kind]=false;delete panelData['error:'+kind];securityPage();}}
   else if(action==='sms-bind'){
    form('绑定短信登录手机号',smsFields(true),'live-sms-bind','验证并绑定');
   }
   else if(action==='sms-send'){
    const form=b.closest('form'),purpose=form.id==='live-sms-bind'?'bind':form.dataset.smsPurpose;
    const status=form.querySelector('[role=status]'),phone=form.elements.phone,password=form.elements.password;
    if(!phone.reportValidity())return;
    if(password&&!password.value){password.focus();throw Error('请填写当前密码。');}
    if(Date.now()<Math.max(Number(form.dataset.smsRetryAt)||0,smsRetryByPhone.get(smsPhoneKey(phone.value))||0))throw Error('请在 60 秒后重新发送。');
    const phoneValue=phone.value;
    const result=await api('/api/auth/sms/send',{phone:phoneValue,purpose,password:password?.value});
    if(password){
     password.value='';password.type='password';password.required=false;
     const toggle=form.querySelector('[data-password-toggle]');toggle.textContent='显示';
     toggle.setAttribute('aria-pressed','false');toggle.setAttribute('aria-label','显示密码');
    }
    form.dataset.smsPhone=phoneValue;form.dataset.smsChallenge=result.challenge;form.dataset.smsRetryAt=String(Date.now()+result.retryAfter*1000);
    form.dataset.smsSentPhone=phoneValue;smsRetryByPhone.set(smsPhoneKey(phoneValue),Number(form.dataset.smsRetryAt));refreshSmsCountdown();
    form.elements.code.value='';form.elements.code.focus();
    status.innerHTML=note(purpose==='login'?'已受理验证码请求。首次使用请选择「去注册」。':'验证码已发送，有效期 5 分钟。');
   }
   else if(action==='refresh-join-requests'){await route(current);}
   else if(action==='resend'){const email=host.querySelector('[name=email]').value;if(!email)throw Error('请先填写邮箱。');await api('/api/auth/send-verification-email',{email,callbackURL:location.origin+'/'+cwAuthQuery()+'#'+current});message.innerHTML=verificationHelp(false);}
   else if(action==='boss-fold'){bossFold(b.dataset.group);}
   else if(action==='logout'){if(b.dataset.sessionKind==='staff'){await api('/api/staff/logout',{});window.ConsoleUI?.clearAccess();}else await api('/api/auth/sign-out',{});me=null;staff=null;lastOrg=null;lastOrgBilling=null;personalPilot=null;employeeCredit=null;personalConnectIssued=null;panelOrg=null;teamUsage=null;opsPageCache.clear();try{localStorage.removeItem(modelIntentKey);}catch{}publicTicket++;document.querySelectorAll('[data-account-slot]').forEach(slot=>slot.innerHTML=accountMenu(null));document.querySelectorAll('.account-menu').forEach(el=>el.removeAttribute('open'));if(location.hash==='#universe')refreshPublic();else location.hash='universe';}
   else if(action==='create-org')location.hash='upgrade';
   else if(action==='org-tab'){location.hash='organization/'+lastOrg.organization.id+'/'+b.dataset.tab;}
   else if(action==='demo-select'){form('选择可用模型',`<p class="live-small">可同时选择多个演示型号。更改选择不会挪动余额；停用相关演示接入后可取消型号。</p>${demoState.models.map(m=>`<label class="demo-check"><input type="checkbox" name="model_codes" value="${esc(m.code)}" ${demoState.selected_models.includes(m.code)?'checked':''}><span><b>${esc(m.name)}</b><small>${esc(m.kind)} · 输入 ¥${(m.input_fen_per_1000*10).toFixed(2)} / 百万 Token · 输出 ¥${(m.output_fen_per_1000*10).toFixed(2)} / 百万 Token（演示）</small></span></label>`).join('')}`,'live-demo-select','保存模型选择');}
   else if(action==='demo-order'){form('创建模拟充值单',`<label>充值金额（元，最低 ¥5）<input name="amount_yuan" type="number" min="5" max="100000" step="1" value="100" required></label><p class="live-small">这笔模拟充值进入当前个人或企业钱包，可供已授权的不同型号共用。确认后仍需点击“模拟付款”；不会请求真实收银台。</p>`,'live-demo-order','创建充值单');}
   else if(action==='demo-refund'){form('模拟未用余额退款',`<label>退款金额（元）<input name="amount_yuan" type="number" min="0.01" max="${(demoState.wallet.balance_fen/100).toFixed(2)}" step="0.01" value="${(demoState.wallet.balance_fen/100).toFixed(2)}" required></label><p class="live-small">只从未用模拟实付余额扣除，并关联原模拟充值单；不执行真实退款。真实付款按红绿模型：用量先扣红色实付、无手续费退红色剩余，绿色赠送整条收回。</p>`,'live-demo-refund','确认模拟退款');}
   else if(action==='demo-pay'){dialog('确认模拟付款',`<p class="live-small">这一步会把演示订单标记为已付，并增加模拟余额。不会连接支付渠道、扣款或生成真实发票。</p>${btn('确认模拟付款','demo-pay-confirm',`data-id="${b.dataset.id}"`,'primary')}`);}
   else if(action==='demo-pay-confirm'){await api('/api/demo/orders/'+b.dataset.id+'/pay',{organization_id:demoOrg()});document.querySelector('#config-dialog').close();await demoPage();}
   else if(action==='demo-allocate'){const member=demoState.members.find(m=>m.user_id===b.dataset.id),allocation=demoState.allocations.find(a=>a.user_id===member.user_id);form('设置模拟额度与型号',`<input type="hidden" name="user_id" value="${esc(member.user_id)}"><p class="live-small">${esc(member.name)} · ${esc(member.email)}</p><label>总额度（元）<input name="limit_yuan" type="number" required min="0" max="1000000" step="1" value="${Number(allocation?.limit_fen||0)/100}"></label><p class="live-small">允许使用的型号</p>${demoState.models.filter(m=>demoState.selected_models.includes(m.code)).map(m=>`<label class="demo-check"><input type="checkbox" name="model_codes" value="${esc(m.code)}" ${(allocation?.model_codes||[]).includes(m.code)?'checked':''}><span>${esc(m.name)}</span></label>`).join('')}<p class="live-small">员工预算总额不能超过企业已模拟付款的资金；减少型号前要先停用相关演示接入。</p>`,'live-demo-allocation','保存模拟授权');}
   else if(action==='demo-key'){form('创建演示接入',`<label>接入名称<input name="label" required maxlength="80" placeholder="例如：产品开发环境"></label><p class="live-small">选择此接入可以使用的型号；仅保存演示记录 ID，不生成真实密钥。</p>${demoState.models.filter(m=>demoState.selected_models.includes(m.code)).map(m=>`<label class="demo-check"><input type="checkbox" name="model_codes" value="${esc(m.code)}" checked><span>${esc(m.name)}</span></label>`).join('')}`,'live-demo-key','创建演示接入');}
   else if(action==='demo-use'){const key=demoState.keys.find(k=>k.id===b.dataset.id);form('模拟一次模型调用',`<input type="hidden" name="key_id" value="${esc(b.dataset.id)}"><label>使用型号<select name="model_code">${(key.model_codes||[key.model_code]).map(code=>`<option value="${esc(code)}">${esc(demoState.models.find(m=>m.code===code)?.name||code)}</option>`).join('')}</select></label><label>输入 Token<input name="input_tokens" type="number" required min="1" max="1000000" value="1200"></label><label>输出 Token<input name="output_tokens" type="number" required min="1" max="1000000" value="600"></label><p class="live-small">按所选型号的演示价格扣减钱包及员工额度，记录用量；不会向供应商发送请求。</p>`,'live-demo-usage','生成模拟使用记录');}
   else if(action==='demo-revoke'){await api('/api/demo/keys/'+b.dataset.id+'/revoke',{organization_id:demoOrg()});await demoPage();}
   else if(action==='create-join-link'){const made=await api(`/api/platform/organizations/${lastOrg.organization.id}/join-links`,{});let copied=false;try{await navigator.clipboard.writeText(made.url);copied=true;}catch{}await route(current);showToast(copied?'邀请链接已复制，直接贴到微信或邮件。':'邀请链接已生成，点「复制」。');}
   else if(action==='bank-refresh'){lastOrgBilling=null;await route(current);}
   else if(action==='copy-text'){await navigator.clipboard.writeText(b.dataset.text);showToast('已复制。');}
   else if(action==='copy-join-link'){await navigator.clipboard.writeText(b.dataset.url);showToast('邀请链接已复制。');}
   else if(action==='revoke-join-link'){await api(`/api/platform/organizations/${lastOrg.organization.id}/join-links/${b.dataset.id}/revoke`,{});await route(current);}
   else if(action==='approve-request'||action==='reject-request'){await api(`/api/platform/organizations/${lastOrg.organization.id}/join-requests/${b.dataset.id}/${action==='approve-request'?'approve':'reject'}`,{});await route(current);}
   else if(action==='member-detail'){openMemberDetail(b.dataset.user);}
   else if(action==='health-refresh'){modelHealthLoading=true;if(panelOrg&&lastOrg)organizationV2(lastOrg);try{const r=await api('/api/employee-credit/model-health/refresh',{});modelHealth=new Map(r.models.map(m=>[m.model_id,m]));modelHealthAt=Date.parse(r.checked_at)||Date.now();modelHealthTried=Date.now();showToast(r.throttled?`刚刚已实测过，${r.retry_after_seconds} 秒后可再次实测。`:'已完成实测。');}finally{modelHealthLoading=false;if(panelOrg&&lastOrg)organizationV2(lastOrg);}}
   else if(action==='analytics-range'){if(!['24h','7d','30d'].includes(b.dataset.range))return;analytics.range=b.dataset.range;loadAnalytics();organizationV2(lastOrg);}
   else if(action==='toggle-dead-keys'){const box=b.closest('.key-table');if(!box)return;const hide=box.dataset.dead==='hide';box.dataset.dead=hide?'show':'hide';b.textContent=hide?'隐藏':'显示';}
   else if(action==='analytics-retry'){loadAnalytics(true);organizationV2(lastOrg);}
   else if(action==='analytics-view'){analytics[b.dataset.anGroup]=b.dataset.anView;organizationV2(lastOrg);}
   else if(action==='toggle-summaries'){const on=!teamUsage?.summaries_enabled;dialog(on?'开启调用摘要':'关闭调用摘要',on?`<p class="live-small">开启后，每次调用会保存员工最后一条提问的前 60 个字，用来了解大致在做什么任务。密钥、邮箱、手机号、证件号、长数字会自动隐去；不保存完整对话和模型回复。摘要保存 30 天，只有企业管理者可见。员工生成 Key 的页面会显示这项提示。按《个人信息保护法》，请同时在公司制度中告知员工。</p>${btn('确认开启','confirm-summaries','data-on="1"','primary')}`:`<p class="live-small">关闭后不再记录，已保存的摘要会立即删除，无法恢复。来源、模型和费用记录不受影响。</p>${btn('确认关闭并删除','confirm-summaries','data-on="0"','danger')}`);}
   else if(action==='confirm-summaries'){await api('/api/employee-credit/team/summaries',{enabled:b.dataset.on==='1'},'PUT');document.querySelector('#config-dialog').close();await refreshOrganizationBilling(lastOrg.organization.id,generation);showToast(b.dataset.on==='1'?'已开启调用摘要。':'已关闭，已保存的摘要已删除。');}
   else if(action==='edit-member'){
    const m=lastOrg.members[Number(b.dataset.index)],self=m.user_id===me.user.id,isManagerRole=['owner','admin','billing'].includes(m.role),keys=(teamUsage?.keys||[]).filter(k=>k.owner_id===m.user_id&&!k.revoked_at);
    const roleField=self||staffCompany()?'':`<label>企业身份<select name="role"><option value="${isManagerRole?m.role:'owner'}" ${isManagerRole?'selected':''}>企业管理者 · 管理员工、额度和账单</option><option value="member" ${!isManagerRole?'selected':''}>企业成员 · 只看自己的额度和 Key</option></select></label>`;
    const statusField=self?'':`<label>账户状态<select name="status"><option value="active" ${m.status==='active'?'selected':''}>使用中</option><option value="suspended" ${m.status==='suspended'?'selected':''}>停用</option></select></label>`;
    const keyBtn=(label,action,k,hint,tone='')=>`<button type="button" class="mk-btn ${tone}" data-live="${action}" data-id="${esc(k.id)}" title="${hint}">${label}</button>`;
    const keyList=teamUsage?`<div class="member-keys"><b>有效 Key · ${keys.length}</b>${keys.map(k=>`<div class="mk-row"><span class="mk-info"><strong>${esc(k.label)}</strong><small>尾号 ${esc(k.key_hint)} · 同时 ${k.max_concurrent??3} 个 · 每分钟 ${k.per_minute??60} 次</small></span><span class="mk-actions">${keyBtn('管理','team-key-manage',k,'改名称、设这把 Key 的消费上限')}${keyBtn('限流','team-key-limits',k,'调整同时请求数和每分钟次数')}${keyBtn('停用','team-key-revoke',k,'立即停用，之后不能再调用','danger')}</span></div>`).join('')||'<p class="live-small">这位员工还没有生成 Key。</p>'}${keys.length?'<p class="live-small mk-legend">管理：改名称、设消费上限 · 限流：同时请求数与每分钟次数 · 停用：立即失效</p>':''}</div>`:'';
    // Back-office access is one choice made here, next to the person, not a second dialog behind a status button.
    const staffRecord=staffCompany()&&!self?staffList.find(x=>String(x.email).toLowerCase()===String(m.email).toLowerCase()):null;
    const businessField=!staffCompany()||self?'':staffRecord?`<input type="hidden" name="subject" value="${esc(staffRecord.subject)}"><input type="hidden" name="was" value="${staffRecord.role!=='pending'?'yes':''}"><label class="demo-check"><input type="checkbox" name="business" value="yes" ${staffRecord.role!=='pending'?'checked':''}> 开通商务管理：客户管理、VIP 管理、服务自己的客户</label>`:'<p class="live-small">商务管理：他用公司账号登录一次后自动开通。</p>';
    form('管理 '+esc(m.name),`<input type="hidden" name="id" value="${m.id}">${roleField}<label>部门<select name="department"><option value="">未分组</option>${(lastOrg.departments||[]).map(d=>`<option value="${esc(d.name)}" ${d.name===m.department?'selected':''}>${esc(d.name)}</option>`).join('')}${m.department&&!(lastOrg.departments||[]).some(d=>d.name===m.department)?`<option value="${esc(m.department)}" selected>${esc(m.department)}（不在部门列表中）</option>`:''}</select><small class="live-small">${staffCompany()?'从公司已有部门中选择。':'部门列表在“设置 · 部门”中维护。'}</small></label>${statusField}${businessField}${keyList}<p class="live-small">企业至少保留一位管理者。身份和状态变更会写入操作记录。</p>${self?'':btn('移出企业','remove-member',`type="button" data-id="${m.id}"`,'danger')}`,'live-member-update');
   }
   else if(action==='dept-rename'){form('部门改名',`<input type="hidden" name="id" value="${esc(b.dataset.id)}"><label>新名称<input name="name" maxlength="40" required value="${esc(b.dataset.name)}"></label><p class="live-small">所有成员会同步改名。改成已有部门的名字，会把两个部门合并。</p>`,'live-dept-rename','保存');}
   else if(action==='dept-delete'){dialog('删除部门 '+esc(b.dataset.name),`<p class="live-small">${Number(b.dataset.members)?`这个部门的 ${Number(b.dataset.members)} 位成员会回到“未分组”。`:'这个部门目前没有成员。'}操作会写入操作记录。</p>${btn('确认删除','confirm-dept-delete',`data-id="${esc(b.dataset.id)}"`,'danger')}`);}
   else if(action==='confirm-dept-delete'){await api(`/api/platform/organizations/${lastOrg.organization.id}/departments/${b.dataset.id}`,{},'DELETE');document.querySelector('#config-dialog').close();pageViews.settings='departments';await route(current);showToast('部门已删除。');}
   else if(action==='remove-member'){const person=lastOrg.members.find(m=>m.id===b.dataset.id);if(!person)throw Error('员工已不在名单中');dialog('移除 '+esc(person.name),`<p><strong>${esc(person.email)}</strong></p><p class="live-small">移除后，该成员失去企业访问和员工工作台权限，旧 API Key 永久停用。未使用额度回到公司池，结算中的额度稍后释放；历史调用保留。之后可以通过邀请链接重新申请，由老板再次批准并分配额度。</p>${btn('确认移出','confirm-remove',`data-id="${b.dataset.id}"`,'danger')}`);}
   else if(action==='confirm-remove'){await api(`/api/platform/organizations/${lastOrg.organization.id}/members/${b.dataset.id}`,{},'DELETE');document.querySelector('#config-dialog').close();await route(current);}
   else if(action==='request-join'){await api('/api/platform/join-requests',{token:current.slice(5),department:document.querySelector('[data-join-department]')?.value||''});mount(hero('JOIN REQUEST','申请已提交，等待企业管理者审批。','获批前没有企业预算、模型权限或 API Key。')+'<a class="live-button" href="#workspace">返回个人空间</a>');}
   else if(action==='org-audit'||action==='staff-audit'){const data=await api(action==='org-audit'?`/api/platform/organizations/${lastOrg.organization.id}/audit`:'/api/staff/audit');dialog('操作记录',`<div class="live-session-list">${data.length?data.map(r=>`<article><b>${esc(r.action)}</b><small>${new Date(r.created_at).toLocaleString('zh-CN')} · ${esc(r.actor_id)}</small></article>`).join(''):'暂无记录'}</div>`);}
   else if(action==='supply-add-supplier'){form('建立候选供应商',`<p class="live-small">先填清楚供方是谁、提供什么服务；下一步再进入产品与证据核验。</p><label>供应商名称<input name="display_name" required maxlength="100" placeholder="例如：AutoKernel"></label><label>拟签约法律主体<input name="legal_name" required maxlength="160" placeholder="营业执照上的完整名称"></label><label>供给类型<select name="service_type">${Object.entries(serviceTypes).map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select></label><label>服务地区<input name="region" required maxlength="80" placeholder="例如：中国大陆"></label><details class="supply-extra-fields"><summary>补充来源、联系人与下一步</summary><label>来源关系<select name="source_type">${Object.entries(sourceTypes).map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select></label><label>联系邮箱<input name="contact_email" type="email"></label><label>官方来源链接<input name="reference_url" type="url" placeholder="https://..."></label><label>下一步待办<input name="next_action" maxlength="240" placeholder="例如：取得接口文档和 SLA"></label><label>备注（请勿填写密钥）<textarea name="notes" maxlength="1000"></textarea></label></details>`,'live-supply-supplier','保存候选档案');}
   else if(action==='supply-edit-supplier'){const x=supplyData.suppliers.find(x=>x.id===b.dataset.id);form('管理 '+esc(x.display_name),`<input type="hidden" name="id" value="${x.id}"><label>状态<select name="status">${['candidate','reviewing','blocked'].map(v=>`<option value="${v}" ${x.status===v?'selected':''}>${supplyStatus[v]}</option>`).join('')}</select></label><label>供给类型<select name="service_type">${Object.entries(serviceTypes).map(([v,t])=>`<option value="${v}" ${x.service_type===v?'selected':''}>${t}</option>`).join('')}</select></label><label>来源关系<select name="source_type">${Object.entries(sourceTypes).map(([v,t])=>`<option value="${v}" ${x.source_type===v?'selected':''}>${t}</option>`).join('')}</select></label><label>下一步待办<input name="next_action" maxlength="240" value="${esc(x.next_action)}" placeholder="明确下一项可核验动作"></label><details class="supply-extra-fields"><summary>联系方式和备注</summary><label>联系邮箱<input name="contact_email" type="email" value="${esc(x.contact_email)}"></label><label>来源链接<input name="reference_url" type="url" value="${esc(x.reference_url)}"></label><label>备注<textarea name="notes" maxlength="1000">${esc(x.notes)}</textarea></label></details>`,'live-supply-supplier-update');}
   else if(action==='supply-add-offer'){form('新增供应产品草稿',`<label>供应商<select name="supplier_id">${supplyData.suppliers.filter(x=>x.status!=='blocked').map(x=>`<option value="${x.id}">${esc(x.display_name)}</option>`).join('')}</select></label><label>模型名称<input name="model_name" required maxlength="100" placeholder="例如：DeepSeek Chat"></label><label>上游模型标识<input name="upstream_model_id" required maxlength="120" placeholder="供方文档中的实际型号"></label><label>协议<select name="protocol"><option value="openai_compatible">OpenAI 兼容</option><option value="native">供方原生</option><option value="other">其他</option></select></label><label>服务地区<input name="region" required maxlength="80" placeholder="例如：中国大陆"></label><label>备注（请勿填写密钥）<textarea name="notes" maxlength="1000"></textarea></label>`,'live-supply-offer','保存产品草稿');}
   else if(action==='supply-add-product'){form('设计客户模型商品',`<input type="hidden" name="offer_id" value="${offerDetail.offer.id}"><label>客户看到的名称<input name="display_name" required maxlength="100" placeholder="例如：DeepSeek 通用"></label><label>商品代码<input name="product_code" required minlength="3" maxlength="50" pattern="[a-z0-9][a-z0-9-]{2,49}" placeholder="例如：deepseek-chat-cn"></label><label>简短介绍<textarea name="summary" maxlength="500" placeholder="适合什么任务"></textarea></label><p class="live-small">关联供给：${esc(offerDetail.offer.supplier_name)} · ${esc(offerDetail.offer.model_name)}。这只是内部草稿，不设售价、不上架、不生成 API Key。</p>`,'live-supply-product','保存商品草稿');}
   else if(action==='owned-product-add'){form('设计 semifly.ai 自有服务',`<p class="live-small">请写明真实交付内容和底层能力；仅创建内部草稿，不宣称自研基础模型，也不会公开销售。</p><label>服务名称<input name="display_name" required maxlength="100" placeholder="例如：semifly.ai 结构化摘要"></label><label>商品代码<input name="product_code" required minlength="3" maxlength="50" pattern="[a-z0-9][a-z0-9-]{2,49}"></label><label>服务地区<input name="region" required maxlength="80" placeholder="例如：中国大陆"></label><label>一句话简介<textarea name="summary" maxlength="500"></textarea></label><label>实际服务与底层能力说明<textarea name="source_description" required maxlength="500" placeholder="描述自有处理逻辑、依赖的模型或供应路径及授权状态"></textarea></label>`,'live-owned-product','保存自有服务草稿');}
   else if(action==='product-profile-list'){dialog('完善型号资料',`<p class="live-small">品牌、型号、能力与限制要逐项核对。空缺保持待验证，不使用供应商宣传值冒充实测。</p><div class="live-session-list">${pricingData.products.map(p=>`<article><b>${esc(p.display_name)}</b><small>${p.source_kind==='owned_service'?'semifly.ai 自有服务':esc(p.supplier_name||'供应商')} · ${esc(p.product_code)} · ${p.profile_updated_at?'资料已录入':'待补资料'}</small>${btn('编辑型号资料','product-profile',`data-id="${p.id}"`,'quiet')}</article>`).join('')}</div>`);}
   else if(action==='product-profile'){const p=pricingData.products.find(p=>p.id===b.dataset.id),tags=[['text','文本'],['image','图片'],['audio','音频'],['video','视频'],['streaming','流式'],['tool_calling','工具调用'],['structured_output','结构化输出'],['reasoning','推理'],['embedding','向量']];form('型号资料 · '+esc(p.display_name),`<input type="hidden" name="id" value="${p.id}"><label>品牌<input name="brand" required maxlength="80" value="${esc(p.brand)}" placeholder="例如：模型原品牌或 semifly.ai"></label><label>模型家族<input name="family" required maxlength="80" value="${esc(p.family)}"></label><label>精确版本<input name="version_label" maxlength="80" value="${esc(p.version_label)}"></label><label>适用场景<textarea name="use_cases" required maxlength="500">${esc(p.use_cases)}</textarea></label><label>已知限制<textarea name="service_limits" maxlength="500">${esc(p.service_limits)}</textarea></label><label>上下文窗口（Token，可空）<input name="context_window_tokens" type="number" min="1" max="100000000" value="${p.context_window_tokens||''}"></label><label>最大输出（Token，可空）<input name="max_output_tokens" type="number" min="1" max="100000000" value="${p.max_output_tokens||''}"></label><p class="live-small">确认过的能力</p>${tags.map(([key,label])=>`<label class="demo-check"><input name="capability_tags" type="checkbox" value="${key}" ${(p.capability_tags||[]).includes(key)?'checked':''}><span>${label}</span></label>`).join('')}<p class="live-small">这里只记录内部产品资料；公开上架仍需独立审批。</p>`,'live-product-profile','保存型号资料');}
   else if(action==='price-add'){form('设计内部价格草稿',`<p class="live-small">请先核对供方报价、计费单位和成本依据。价格草稿不会展示给客户，也不会开启收款。</p><label>模型商品<select name="model_product_id">${pricingData.products.filter(p=>p.status!=='blocked').map(p=>`<option value="${p.id}">${esc(p.display_name)} · ${esc(p.product_code)}</option>`).join('')}</select></label><label>输入价格（元 / 百万 tokens）<input name="input_yuan_per_million" type="number" required min="0.01" max="1000000" step="0.01"></label><label>输出价格（元 / 百万 tokens）<input name="output_yuan_per_million" type="number" required min="0.01" max="1000000" step="0.01"></label><label>依据链接（HTTPS）<input name="evidence_url" type="url" required placeholder="https://..."></label><label>价格说明<textarea name="notes" maxlength="1000" placeholder="计价假设、适用范围及待确认事项；不要填写密钥"></textarea></label>`,'live-price-proposal','保存内部草稿');}
   else if(action==='price-history'){dialog('内部价格草稿与依据',`<p class="live-small">按创建时间列出内部记录。以下金额不是对外报价，重新设计会保留旧版。</p><div class="live-session-list">${pricingData.proposals.map(q=>`<article><b>${esc(q.model_product_name)} · 输入 ¥${(Number(q.input_fen_per_million)/100).toFixed(2)} / 输出 ¥${(Number(q.output_fen_per_million)/100).toFixed(2)}</b><small>每百万 tokens · ${new Date(q.created_at).toLocaleString('zh-CN')} · ${esc(q.created_by)}</small><small>${esc(q.notes)}</small><a href="${esc(q.evidence_url)}" target="_blank" rel="noopener noreferrer">查看依据 ${ico('arrow-up-right')}</a></article>`).join('')}</div>`);}
   else if(action==='price-review-list'){
    const latest=new Map(),reviews=new Map(),decisions=new Map(pricingData.decisions.map(d=>[d.price_proposal_id,d]));
    for(const q of pricingData.proposals)if(!latest.has(q.model_product_id))latest.set(q.model_product_id,q);
    for(const r of reviewData.reviews)if(!reviews.has(r.model_product_id))reviews.set(r.model_product_id,r);
    dialog('价格内部复核',`<p class="live-small">只复核与最新商品证据绑定的价格版本。设计人不能复核自己的价格；即使内部批准，也不会对客户显示价格或开启付款。</p><div class="live-session-list">${[...latest.values()].map(q=>{const r=reviews.get(q.model_product_id),d=decisions.get(q.id),ready=r?.status==='internally_reviewed'&&r.price_proposal_id===q.id;return `<article><b>${esc(q.model_product_name)}</b><small>输入 ¥${(Number(q.input_fen_per_million)/100).toFixed(2)} · 输出 ¥${(Number(q.output_fen_per_million)/100).toFixed(2)} / 百万 Token</small><small>${d?.status==='approved'?'内部已批准 · 仍未公开':d?.status==='rejected'?'价格已退回':ready?'商品已复核 · 待价格批准':'先完成对应商品的内部复核'}</small>${d?.notes?`<small>意见：${esc(d.notes)}</small>`:''}${ready&&!d&&q.created_by!==staff.subject&&staff.role!=='pending'?`${btn('批准内部价格','price-review-decision',`data-price-id="${q.id}" data-status="approved"`,'quiet')}${btn('退回价格','price-review-decision',`data-price-id="${q.id}" data-status="rejected"`,'quiet')}`:''}</article>`;}).join('')}</div>`);
   }
   else if(action==='price-review-decision'){form(b.dataset.status==='approved'?'批准内部价格':'退回价格',`<input type="hidden" name="price_id" value="${esc(b.dataset.priceId)}"><input type="hidden" name="status" value="${esc(b.dataset.status)}"><p class="live-small">核对最新商品复核、供给与测试证据，以及计费单位和价格依据。此操作不公开价格，也不启用收款。</p><label>复核意见<textarea name="notes" required minlength="10" maxlength="1000" placeholder="说明复核依据与结论"></textarea></label>`,'live-price-decision','保存内部结论');}
   else if(action==='review-list'){const latest=new Map();for(const r of reviewData.reviews)if(!latest.has(r.model_product_id))latest.set(r.model_product_id,r);dialog('商品内部复核',`<p class="live-small">供给资料、人工验收报告和价格版本齐备后可申请独立复核。复核完成不等于获得销售许可，客户仍不能下单。</p><div class="live-session-list">${reviewData.products.map(p=>{const r=latest.get(p.id),state=r?.status==='requested'?'待复核':r?.status==='changes_requested'?'退回补充':r?.status==='internally_reviewed'?'内部复核完成':'未申请';return `<article><b>${esc(p.display_name)} · ${state}</b><small>${esc(p.product_code)}${r?` · 申请人 ${esc(r.requested_by)} · ${new Date(r.created_at).toLocaleString('zh-CN')}`:''}</small>${r?.reviewer_notes?`<small>复核意见：${esc(r.reviewer_notes)}</small>`:''}${reviewData.eligible.has(p.id)&&staff.role!=='pending'&&(!r||r.status==='changes_requested')?btn('申请内部复核','review-request',`data-product-id="${p.id}"`,'quiet'):''}${r?.status==='requested'&&staff.role==='platform_admin'&&r.requested_by!==staff.subject?`${btn('完成内部复核','review-decision',`data-review-id="${r.id}" data-status="internally_reviewed"`,'quiet')}${btn('退回补充','review-decision',`data-review-id="${r.id}" data-status="changes_requested"`,'quiet')}`:''}</article>`;}).join('')}</div>`);}
   else if(action==='review-request'){form('申请商品内部复核',`<input type="hidden" name="product_id" value="${esc(b.dataset.productId)}"><p class="live-small">系统会锁定当前供给、最新验收报告和价格草稿版本。另一位平台管理员复核；此步骤不会公开销售。</p><label>申请说明<textarea name="notes" maxlength="1000" placeholder="需要复核的依据或待关注事项"></textarea></label>`,'live-review-request','提交复核');}
   else if(action==='review-decision'){form(b.dataset.status==='internally_reviewed'?'完成内部复核':'退回补充',`<input type="hidden" name="review_id" value="${esc(b.dataset.reviewId)}"><input type="hidden" name="status" value="${esc(b.dataset.status)}"><p class="live-small">请复核原始证据与锁定版本。完成内部复核不会开启客户购买或调用。</p><label>复核意见<textarea name="notes" required maxlength="1000"></textarea></label>`,'live-review-decision','保存复核结论');}
   else if(action==='promotion-add'){form('设计促销活动草稿',`<label>活动名称<input name="name" required maxlength="100" placeholder="例如：新朋友探索计划"></label><label>模型及价格草稿<select name="price_proposal_id">${promotionData.priceOptions.map(q=>`<option value="${q.id}">${esc(q.model_product_name)} · 入 ¥${(Number(q.input_fen_per_million)/100).toFixed(2)} / 出 ¥${(Number(q.output_fen_per_million)/100).toFixed(2)} · 每百万 tokens</option>`).join('')}</select></label><label>客户价占公开价比例（%）<input name="customer_price_percent" type="number" required min="1" max="100" step="1" placeholder="例如 90"></label><label>推广佣金比例（%）<input name="commission_percent" type="number" required min="0" max="30" step="1" placeholder="例如 5；无佣金填 0"></label><label>优惠预算上限（元，整数）<input name="total_discount_budget_yuan" type="number" required min="1" max="1000000" step="1" placeholder="例如 1000"></label><label>开始时间<input name="starts_at" type="datetime-local" required></label><label>结束时间<input name="ends_at" type="datetime-local" required></label><p class="live-small">这些数值仅保存为内部草稿。所选价格只是内部草稿。没有发布审批、支付和用量账本时，活动不能兑换或计佣。</p>`,'live-promotion','保存活动草稿');}
   else if(action==='supply-select-offer'){await supplierPage(generation,b.dataset.id);}
   else if(action==='supply-edit-offer'){const x=offerDetail.offer;form('管理 '+esc(x.model_name),`<input type="hidden" name="id" value="${x.id}"><label>状态<select name="status">${['draft','reviewing','blocked'].map(v=>`<option value="${v}" ${x.status===v?'selected':''}>${supplyStatus[v]}</option>`).join('')}</select></label><label>备注<textarea name="notes" maxlength="1000">${esc(x.notes)}</textarea></label><p class="live-small">资料核验中不表示可售；真实授权、协议测试和计费核对完成前不会发布。</p>`,'live-supply-offer-update');}
   else if(action==='supply-add-test'){const now=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,16);form('登记测试结果',`<p class="live-small">仅记录已经执行且有外部证据的测试；此操作不会启用销售或调用。</p><label>测试项目<select name="test_type">${Object.entries(testTypes).map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select></label><label>结果<select name="result"><option value="passed">通过</option><option value="failed">失败</option><option value="inconclusive">待确认</option></select></label><label>实际测试时间<input name="observed_at" type="datetime-local" value="${now}" required></label><label>延迟（毫秒，可空）<input name="latency_ms" type="number" min="0" max="600000"></label><label>证据链接<input name="evidence_url" type="url" required placeholder="https://..."></label><label>结果说明<textarea name="notes" maxlength="1000"></textarea></label>`,'live-supply-test','保存测试记录');}
   else if(action==='supply-add-validation'){form('登记成组验收报告',`<p class="live-small">填写已完成的真实测试统计，附上可复核的 HTTPS 报告。该记录属于人工报告，不会自动开放销售或调用。</p><label>验收目标<input name="objective" required maxlength="200" placeholder="例如：高峰时段 20 并发对话测试"></label><label>开始时间<input name="window_start" type="datetime-local" required></label><label>结束时间<input name="window_end" type="datetime-local" required></label><label>请求样本数<input name="sample_count" type="number" required min="1" max="1000000"></label><label>成功数<input name="success_count" type="number" required min="0" max="1000000"></label><label>首 Token 延迟 p95（毫秒，可空）<input name="p95_ttft_ms" type="number" min="0" max="600000"></label><label>完整耗时 p95（毫秒，可空）<input name="p95_total_ms" type="number" min="0" max="600000"></label><label>用量与账单核对<select name="usage_check"><option value="not_checked">尚未核对</option><option value="matched">已核对一致</option><option value="mismatched">有差异</option></select></label><label>本次报告结论<select name="conclusion"><option value="inconclusive">待复核</option><option value="passed">报告通过</option><option value="failed">报告失败</option></select></label><label>报告证据链接<input name="evidence_url" type="url" required placeholder="https://..."></label><label>问题与复测说明<textarea name="notes" maxlength="1000"></textarea></label>`,'live-supply-validation','保存验收报告');}
   else if(action==='supply-edit-check'){const x=offerDetail.checks.find(c=>c.check_key===b.dataset.key);form('记录：'+supplyChecks[x.check_key],`<input type="hidden" name="check_key" value="${x.check_key}"><label>记录状态<select name="result"><option value="pending" ${x.result==='pending'?'selected':''}>待核对</option><option value="documented" ${x.result==='documented'?'selected':''}>资料已记录</option><option value="issue" ${x.result==='issue'?'selected':''}>发现问题</option></select></label><label>证据链接（记录资料时必填）<input name="evidence_url" type="url" value="${esc(x.evidence_url)}" placeholder="https://..."></label><label>核验说明<textarea name="notes" maxlength="1000">${esc(x.notes)}</textarea></label><p class="live-small">这是一条人工资料记录。接口连通、能力和账单仍需真实测试。</p>`,'live-supply-check');}
   else if(action==='edit-staff'){const s=staffList[Number(b.dataset.index)],admin=s.role==='platform_admin';form('设置 '+esc(s.name)+' 的权限',`<input type="hidden" name="subject" value="${esc(s.subject)}"><input type="hidden" name="admin" value="${admin?'yes':''}">${admin?'<p class="live-small">老板身份可管理公司经营、审批和资金。</p>':`<label class="demo-check"><input type="checkbox" name="business" value="yes" ${s.role!=='pending'?'checked':''}> 员工工作台：客户管理、VIP 管理、服务自己的客户</label>`}<label>状态<select name="status"><option value="active">有效</option><option value="suspended" ${s.status==='suspended'?'selected':''}>停用</option></select></label><p class="live-small">保存后撤销该员工当前会话，需重新登录。</p>`,'live-staff-update');}
   else if(action==='customer-status'){const u=customers[Number(b.dataset.index)];dialog(u.disabled?'恢复客户账户':'停用客户账户',`<p class="live-small">${esc(u.email)}。停用将撤销该客户所有semifly.ai会话；恢复后需要重新登录。</p>${btn('确认操作','confirm-customer-status',`data-index="${b.dataset.index}"`,'primary')}`);}
   else if(action==='confirm-customer-status'){const u=customers[Number(b.dataset.index)];await api(`/api/staff/customers/${encodeURIComponent(u.id)}/status`,{disabled:!u.disabled});document.querySelector('#config-dialog').close();await route(current);}
   else if(action==='revoke-others'){await api('/api/auth/revoke-other-sessions',{});panelData.sessions=null;panelData['loading:sessions']=false;delete panelData['error:sessions'];await route(current);showToast('其他设备已退出，当前登录保留。');}
  }catch(err){message=document.querySelector('#live-dialog-message')||host?.querySelector('#live-form-message');if(message)message.innerHTML=note(err.message,true);else showToast(err.message);}finally{b.disabled=false;if(action==='sms-send')refreshSmsCountdown();}
 });
