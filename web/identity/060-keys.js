 let paidCredit=null;
 function paidScope(){return panelOrg?'?org='+encodeURIComponent(panelOrg.organization.id):'';}
 function updatePaidKeyPreview(form){
  const options=[...form.querySelectorAll('[name="models"]')];
  const selected=options.filter(option=>option.checked).length;
  const selectAll=form.querySelector('[data-paid-key-all]');
  selectAll.checked=options.length>0&&selected===options.length;
  selectAll.indeterminate=selected>0&&selected<options.length;
  const value=form.elements.limit_yuan.value;
  const available=BigInt(form.dataset.availableFen||0);
  const match=value.match(/^(\d{1,6})(?:\.(\d{1,2}))?$/);
  const requested=value===''?available:match?BigInt(match[1])*100n+BigInt((match[2]||'').padEnd(2,'0')):0n;
  form.querySelector('[data-paid-key-preview]').textContent=requested>0n?`本 Key 消费上限 ${yuanText(requested)}`:'本 Key 消费上限 —';
  form.querySelector('[data-paid-key-available]').textContent=`当前未分配额度 ${yuanText(available)}`;
  form.elements.limit_yuan.setCustomValidity(requested>available?'消费上限不能超过当前未分配额度。':value!==''&&!requested?'请输入大于零的金额，最多两位小数。':'');
  form.querySelector('[type=submit]').disabled=form.dataset.submitting==='true'||!selected||requested<=0n||requested>available;
 }
 function paidKeyCreateForm(credit){
  if(!credit.models.length)throw Error('当前没有已开放的付费模型，请稍后再试。');
  const savedIntent=!panelOrg?readModelIntent():null,intent=savedIntent?.scope==='personal'?savedIntent:null;
  const preferred=credit.models.some(model=>model.id===(intent?.id||personalSelected))?(intent?.id||personalSelected):credit.models[0].id;
  const chosen=new Set(!panelOrg&&!intent?personalChosenModels():[preferred]);
  const models=credit.models.map(model=>`<label><input type="checkbox" name="models" value="${esc(model.id)}" ${chosen.has(model.id)?'checked':''}> <span>${esc(model.name)}</span></label>`).join('');
  form('创建付费 Key',`<label>用途名称<input name="label" required maxlength="50"></label>
   <fieldset class="paid-key-models"><legend>允许模型（可多选）</legend><p class="live-small">同一把 Key 可调用所选模型；每次请求用 model 指定一个。</p>
    <label><input type="checkbox" data-paid-key-all> <span>全选已开放模型</span></label>
    <div>${models}</div>
   </fieldset>
   <label>消费上限（元，可留空）<input name="limit_yuan" inputmode="decimal" maxlength="9" placeholder="留空使用当前未分配额度" aria-describedby="paid-key-amount"></label>
   <div class="paid-key-amount" id="paid-key-amount" aria-live="polite"><strong data-paid-key-preview></strong><span data-paid-key-available></span></div>`,'live-paid-key','生成 Key');
  const editor=document.querySelector('#live-paid-key');
  editor.dataset.availableFen=credit.unallocated_fen;
  updatePaidKeyPreview(editor);
 }
 document.addEventListener('change',e=>{
  const editor=e.target.closest('#live-paid-key');
  if(!editor||!e.target.matches('[data-paid-key-all],[name="models"]'))return;
  if(e.target.matches('[data-paid-key-all]'))editor.querySelectorAll('[name="models"]').forEach(option=>{option.checked=e.target.checked;});
  updatePaidKeyPreview(editor);
 });
 document.addEventListener('input',e=>{
  if(e.target.matches('#live-paid-key [name="limit_yuan"]'))updatePaidKeyPreview(e.target.form);
 });
 let personalConnectIssued=null,personalConnectBusy=false,personalConnectStep='key';
 const personalConnectDrafts=new Map();
 let personalUnifiedConfigModel='';
 const personalUnifiedSelections=new Map();
 const personalLibraryKeyScopes=new Map();
 function prepareSelectedModelKey(){
  const chosen=new Set(personalChosenModels());
  const ids=(paidCredit?.enabled?paidCredit.models||[]:[]).filter(m=>chosen.has(m.id)).map(m=>m.id);
  if(!ids.length)return false;
  const key=personalConnectDraftKey('all');
  personalUnifiedSelections.set(key,ids);
  if(!employeeApi){personalLibraryKeyScopes.set(key,ids);saveLibraryKeySelection(key);}
  return true;
 }
 function saveLibraryKeySelection(key){
  const scope=personalLibraryKeyScopes.get(key);
  if(scope)try{
   sessionStorage.setItem('semifly.model-library-key:'+key,JSON.stringify({scope,selected:personalUnifiedSelections.get(key)}));
  }catch{}
 }
 function personalUnifiedRestorableModels(){
  const models=paidCredit?.models||[];
  const scope=personalLibraryKeyScopes.get(personalConnectDraftKey('all'));
  return scope?models.filter(m=>scope.includes(m.id)):models;
 }
 function personalUnifiedSelectedModels(){
  const key=personalConnectDraftKey('all');
  if(!personalUnifiedSelections.has(key)){
   let draft=null;
   try{draft=JSON.parse(sessionStorage.getItem('semifly.model-library-key:'+key));}catch{}
   if(Array.isArray(draft?.scope)&&Array.isArray(draft.selected)){
    personalLibraryKeyScopes.set(key,draft.scope);
    personalUnifiedSelections.set(key,draft.selected.filter(id=>draft.scope.includes(id)));
   }else personalUnifiedSelections.set(key,(paidCredit?.models||[]).map(m=>m.id));
  }
  const selected=new Set(personalUnifiedSelections.get(key));
  return (paidCredit?.models||[]).filter(m=>selected.has(m.id));
 }

 function personalConnectModelId(){return current.startsWith('personal/connect/')?current.slice('personal/connect/'.length):'';}
 function personalConnectDraftKey(id){return (me?.user?.id||'')+':'+id;}
 function savePersonalConnectDraft(){const form=host?.querySelector('#live-model-key');if(form)personalConnectDrafts.set(personalConnectDraftKey(personalConnectModelId()),{label:form.elements.label.value,limit:form.elements.limit_yuan.value});}
 function personalConnectConfig(model,options=[]){
  if(!model)return '<section class="mc-config"><h2>设置方法</h2><p class="mc-note">请先在模型清单中保留至少一个模型。</p></section>';
  const unified=personalConnectModelId()==='all';
  const tool=agentTool(),issued=personalConnectIssued?.owner===me?.user?.id&&personalConnectIssued?.modelId===personalConnectModelId()?personalConnectIssued:null;
  const base=issued?.base_url||personalModelAccess(model).base||'https://semifly.cn/v1',secret=issued?.secret||'YOUR_API_KEY';
  const config=tool.snippet?tool.snippet(base,secret,model.id):tool.id==='api'?curlExample(base,model.id,secret):`Base URL: ${base}\nAPI Key: ${secret}\nModel: ${model.id}`;
  const steps=tool.steps.map(step=>step.replaceAll('下面三项','地址、Key 和模型 ID').replaceAll('下面的模型名称','本页模型 ID').replaceAll('下面的配置','复制的配置').replace('在“curl / Python / Node”页复制示例。','点击“复制配置”获取 curl 示例。'));
  const field=(label,value)=>`<div class="mc-config-field"><span>${esc(label)}</span><code>${esc(value)}</code><button type="button" data-live="copy-text" data-text="${esc(value)}" aria-label="复制${esc(label)}">${ico('copy')}</button></div>`;
  return `<section class="mc-config" aria-labelledby="mc-config-title"><div class="mc-section-title"><h2 id="mc-config-title">设置方法</h2><a href="#docs">完整文档${ico('arrow-up-right')}</a></div><label class="mc-tool">使用工具${agentToolSelect()}</label>${tool.unsupported?`<p class="mc-message">${esc(tool.unsupported)}</p>`:`<div class="mc-config-fields">${field('API 地址',base)}${unified?`<div class="mc-config-field"><label for="mc-call-model">调用模型</label><select id="mc-call-model" data-unified-config-model aria-label="选择通用 Key 的调用模型">${options.map(m=>`<option value="${esc(m.id)}" ${m.id===model.id?'selected':''}>${esc(m.name)}</option>`).join('')}</select><button type="button" data-live="copy-text" data-text="${esc(model.id)}" aria-label="复制模型 ID">${ico('copy')}</button></div>`:field('模型 ID',model.id)}</div><ol class="mc-steps">${steps.map(x=>`<li>${esc(x)}</li>`).join('')}</ol><button type="button" class="mc-copy-config" data-live="copy-text" data-text="${esc(config)}">${ico('copy')}复制${tool.id==='api'?'curl 示例':'配置'}</button><p class="mc-note">${issued?(unified?'切换模型只需更换模型 ID，地址和 Key 保持不变。':'配置中已包含刚生成的专属 Key。'):'生成 Key 后，再复制完整配置。'}</p>`}</section>`;
 }
 function personalConnectContent(){
  const id=personalConnectModelId(),unified=id==='all',p=paidCredit;
  const issued=personalConnectIssued?.owner===me?.user?.id&&personalConnectIssued?.modelId===id?personalConnectIssued:null;
  const allowed=unified?(issued?issued.key.model_ids.map(mid=>(p?.models||[]).find(m=>m.id===mid)||personalCatalog().find(m=>m.id===mid)||{id:mid,name:mid}):personalUnifiedSelectedModels()):[];
  const model=unified?(allowed.find(m=>m.id===personalUnifiedConfigModel)||allowed[0]):personalCatalog().find(m=>m.id===id);
  if(!unified&&!model)return '<section class="personal-api personal-connect"><a href="#personal/models">返回我的模型</a><h1>没有找到这个模型</h1></section>';
  const title=unified?'通用 Key':model.name+' 模型专属 Key';
  const fromLibrary=unified&&personalLibraryKeyScopes.has(personalConnectDraftKey('all'));
  const restoreLabel=fromLibrary?'恢复库内模型':'恢复全部';
  const access=unified?{action:p?.enabled&&p.models?.length?'paid-create':null,label:'暂未开放'}:personalModelAccess(model),paid=access.action==='paid-create',keys=(p?.keys||[]).filter(k=>!k.revoked_at),available=wholeFen(p?.unallocated_fen||0),balance=wholeFen(p?.list_credit_fen||0);
  const draft=personalConnectDrafts.get(personalConnectDraftKey(id))||{label:unified?'通用 Key':model.name,limit:(Number(available)/100).toFixed(2)};
  const restorable=unified?personalUnifiedRestorableModels():[];
  const emptyScope=restorable.length?`至少保留一个模型。请点击「${restoreLabel}」后重新选择。`:'所选模型当前无法用于创建 Key。请返回重新选择。';
  const scope=unified?`<div class="mc-scope"><div class="mc-scope-heading"><span>${issued?'可调用模型':'包含模型'} · ${allowed.length}</span>${!issued&&allowed.length<restorable.length?`<button type="button" data-live="connect-model-restore" ${personalConnectBusy?'disabled':''}>${restoreLabel}</button>`:''}</div><ul class="mc-model-list">${allowed.map(m=>`<li><span>${esc(m.name)}</span>${issued?'':`<button type="button" data-live="connect-model-remove" data-id="${esc(m.id)}" aria-label="从通用 Key 移除 ${esc(m.name)}" title="移除此模型" ${personalConnectBusy?'disabled':''}>${ico('x')}</button>`}</li>`).join('')}</ul>${allowed.length?'':`<p class="mc-selection-empty">${emptyScope}</p>`}</div>`:'';
  let keyContent='';
  if(issued){keyContent=`<div class="mc-success">${ico('check')}Key 已生成</div><div class="mc-secret-label"><label for="mc-secret-value">API Key</label><div class="mc-secret"><input id="mc-secret-value" type="password" readonly value="${esc(issued.secret)}" aria-label="${esc(title)}" autocomplete="off" spellcheck="false"><button type="button" data-live="connect-secret-toggle" aria-controls="mc-secret-value" aria-label="显示密钥" title="显示密钥" aria-pressed="false">${ico('eye')}</button><button type="button" data-live="copy-text" data-text="${esc(issued.secret)}" aria-label="复制 Key">${ico('copy')}</button></div></div><dl class="mc-issued-meta">${unified?'':`<div><dt>允许模型</dt><dd>${esc(model.name)}</dd></div>`}<div><dt>${unified?'共用消费上限':'消费上限'}</dt><dd>¥${Number(issued.key.limit_yuan).toFixed(2)}</dd></div></dl><p class="mc-note">完整 Key 仅在本页显示，离开前请复制保存。</p><button type="button" class="pm-primary mc-mobile-next" data-live="connect-step" data-step="config">查看设置方法${ico('arrow-right')}</button>`;}
  else if(!paid){keyContent=`<p class="mc-message">${unified?'当前尚无已开放模型，开放后可创建通用 Key。':access.action==='pilot-create'?'此模型目前仅开放限量测试，可生成只调用此型号的测试 Key。':'此模型尚未开放调用，开放后可在这里生成专属 Key。'}</p>${access.action==='pilot-create'?'<button type="button" class="pm-primary" data-live="pilot-create">生成测试 Key</button>':'<a class="mc-text-link" href="#personal/models">返回我的模型</a>'}`;}
  else if(companyEmployeeUi()&&available<=0n){keyContent='<p class="mc-message">公司可用额度不足，请联系老板调整额度。</p>';}
  else if(balance<=0n){keyContent=companyEmployeeUi()?'<p class="mc-message">公司可用额度不足，请联系老板调整额度。</p>':'<p class="mc-message">先补充账户额度，再生成 Key。</p><a class="pm-primary" href="#billing/personal" data-live="connect-recharge">充值后继续</a>';}
  else if(available<=0n){keyContent=companyEmployeeUi()?'<p class="mc-message">公司可用额度已用完，请联系管理者。</p><a class="mc-text-link" href="#personal/keys">管理已有 Key</a>':'<p class="mc-message">账户额度已用完。充值后即可继续创建 Key。</p><a class="pm-primary" href="#billing/personal" data-live="connect-recharge">充值</a><a class="mc-text-link" href="#personal/keys">管理已有 Key</a>';}
  else{keyContent=`<form id="live-model-key" class="mc-form"><div class="mc-form-fields"><label>用途名称<input name="label" value="${esc(draft.label)}" required maxlength="50" autocomplete="off"></label><label>消费上限（元）<input name="limit_yuan" value="${esc(draft.limit)}" required inputmode="decimal" pattern="[0-9]+(\\.[0-9]{1,2})?" maxlength="9"></label></div><p class="mc-note">${companyEmployeeUi()?'公司可用额度':'账户剩余额度'} ${personalMoney(p.unallocated_fen)}。${companyEmployeeUi()?'所有 Key 共用此额度，上限不代表额外分配。':'每把 Key 的上限只是自己的消费封顶，可设为全额；各 Key 共用同一额度池，用完即一起停止。'}${unified?'所有模型共用此上限，按实际调用计费。':`此 Key 仅允许 ${esc(model.name)}。`}</p><div role="status" aria-live="polite"></div><button type="submit" class="pm-primary" ${personalConnectBusy||(unified&&!allowed.length)?'disabled':''}>${ico('key-round')}${personalConnectBusy?'正在生成…':unified?'一键生成通用 Key':'生成专属 Key'}</button>${unified?'<span class="mc-generate-note">可调用以上模型</span>':''}</form>`;}
  return `<section class="personal-api personal-connect ${unified?'mc-unified':''}" data-step="${personalConnectStep}" aria-labelledby="mc-title"><header class="mc-heading"><div><a class="mc-back" href="${unified&&!fromLibrary?'#personal/keys':'#personal/models'}">${ico('arrow-left')}${unified&&!fromLibrary?'API 密钥':'我的模型'}</a><h1 id="mc-title">${esc(title)}</h1><p>${unified?(issued?'一把 Key，调用以下模型。':(fromLibrary?'可调用范围来自已选模型库。你可以在下方移除模型。':allowed.length<(p?.models||[]).length?'包含你选中的已开放模型，可继续移除或恢复全部。':'包含全部已开放模型，可移除不需要的型号。')):`只调用这个模型。<a class="mc-unified-link" href="#personal/connect/all" data-live="connect-unified">多模型共用？创建通用 Key ${ico('arrow-right')}</a>`}</p></div><a class="mc-manage" href="#personal/keys">管理 Key${ico('arrow-up-right')}</a></header><nav class="mc-tabs" aria-label="接入步骤"><button type="button" data-live="connect-step" data-step="key" aria-pressed="${personalConnectStep==='key'}">${unified?'通用 Key':'专属 Key'}</button><button type="button" data-live="connect-step" data-step="config" aria-pressed="${personalConnectStep==='config'}">设置方法</button></nav><div class="mc-layout"><section class="mc-key" aria-labelledby="mc-key-title"><div class="mc-section-title"><h2 id="mc-key-title">密钥与额度</h2><span>${paid?'可用额度 '+personalMoney(p.list_credit_fen):access.label}</span></div>${scope}${keyContent}</section>${personalConnectConfig(model,allowed)}</div></section>`;
 }
 async function createPersonalModelKey(id,label,limit,selectedModels){
  if(id!=='all'&&!personalCatalog().some(m=>m.id===id))throw Error('请选择有效模型。');
  const models=id==='all'?(Array.isArray(selectedModels)?[...new Set(selectedModels)]:[]):[id];
  if(!models.length)throw Error('请至少保留一个模型。');
  const credit=await api('/api/customer-credit/status');
  if(models.some(mid=>!credit.models?.some(m=>m.id===mid)))throw Error('所选模型的开放状态已变化，请刷新后重新选择。');
  if(!credit.enabled||!credit.models?.length||(id!=='all'&&!credit.models.some(m=>m.id===id)))throw Error('此模型当前未开放调用。');
  if(wholeFen(credit.list_credit_fen||0)<=0n)throw Error(companyEmployeeUi()?'公司可用额度不足，请联系老板调整额度。':'请先充值账户额度。');
  const match=String(limit).match(/^(\d{1,6})(?:\.(\d{1,2}))?$/),fen=match?BigInt(match[1])*100n+BigInt((match[2]||'').padEnd(2,'0')):0n;
  if(fen<=0n||fen>wholeFen(credit.unallocated_fen||0))throw Error('消费上限须大于零，且不超过当前可分配额度。');
  return api('/api/customer-credit/keys',{label,models,limit_yuan:String(limit)});
 }
 function personalRechargeNext(data){
  const intent=readModelIntent(),model=intent?.scope==='personal'?(intent.id==='all'?{id:'all',name:'通用 Key'}:(window.SemiflyModels||[]).find(m=>m.id===intent.id)):null,ready=BigInt(data.list_credit_fen??data.cash_balance_fen??0)>0n;
  return `<aside class="api-next"><div><strong>${ready?'额度已可用，继续接入':'充值后，继续配置 API Key'}</strong><p>${model?`已记住 ${esc(model.name)}。`:''}充值进入个人账户，可用于账户已开放的模型。</p></div><a href="${model?'#personal/connect/'+esc(model.id):'#personal/keys'}">${ready?'继续配置 API Key':'返回 API 配置'}${ico('arrow-right')}</a></aside>`;
 }

 // The single body of every "change this Key's cap" dialog (personal, VIP, company employee, manager):
 // type the cap you want. It may be anything up to what this Key has already used plus what is still usable.
 function keyLimitFields(key,{used=0,available=null,optional=false}={}){
  const max=available===null?null:Math.max(0,used+available);
  const hint=max===null
   ?`已用及预占 <b>¥${truncYuan(used)}</b>。可设到「已用 + 该员工当前可用额度」，不能低于已用和预占。`
   :`现在可用额度 <b>¥${truncYuan(available)}</b>，这把 Key 最多可设 <b>¥${truncYuan(max)}</b>（含已用 ¥${truncYuan(used)}）。不能低于已用和预占的额度。`;
  return `<label>新的消费上限（元）<input name="limit_yuan" ${optional?'':'required '}inputmode="decimal" value="${esc(cleanYuan(key.limit_yuan))}" placeholder="${optional?'留空则共用额度':'例如 10'}"></label><p class="live-small">${hint} 直接输入想要的数字，不是增减。各 Key 共用同一额度池，哪把先用完哪把先停。</p>`;
 }
 function keyBudget(key){
  const used=Math.max(0,Number(key.used_yuan)||0);
  const limit=key.limit_yuan==null?null:Math.max(0,Number(key.limit_yuan)||0);
  const percent=limit===null?0:limit===0?100:Math.min(100,used/limit*100);
  return {used,limit,percent};
 }
 function keyStatus(key,budget){
  const [tone,label]=key.revoked_at?['stopped','已停用']
   :budget.percent>=100?['full','已达上限']:budget.percent>=80?['near','接近上限']:['active','有效'];
  return `<span class="ak-status" data-tone="${tone}">${label}</span>`;
 }
 function keyMeter(key,budget,{detail=false}={}){
  const {used,limit,percent}=budget;
  if(limit===null)return `<span class="ak-meter"><b>¥${truncYuan(used)}</b> 共用公司额度</span>`;
  const text=`已用 ¥${truncYuan(used)} / 上限 ¥${truncYuan(limit)}`;
  return `<div class="ak-meter${detail?' ak-meter-detail':''}"><span class="ak-meter-text"><b>¥${truncYuan(used)}</b> / ¥${truncYuan(limit)}</span><span class="ak-meter-track" data-tone="${percent>=100?'full':percent>=80?'near':'active'}" role="progressbar" aria-label="${esc(key.label)}额度占用" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent.toFixed(2)}" aria-valuetext="${text}"><i style="width:${percent}%"></i></span>${detail?`<small class="ak-meter-note">${companyEmployeeUi()?'此上限只约束本 Key；所有 Key 共用公司分配额度。':'此上限只约束本 Key；账户实付 / 赠送构成见概览与充值页。'}</small>`:''}</div>`;
 }
 const keyModelEntries=key=>{
  // Pool-bound keys follow the live sell-pool allowlist at call time; prefer that for display.
  const poolIds=key?.sell_pool_id&&paidCredit?.sell_pool?.follows_pool?paidCredit.sell_pool.model_ids:null;
  const ids=(poolIds?.length?poolIds:key.model_ids)||[];
  return ids.map(id=>({id,name:paidCredit.models?.find(m=>m.id===id)?.name||(typeof modelIntentNames==='undefined'?null:modelIntentNames[id])||id}));
 };
 const keyModelNames=key=>keyModelEntries(key).map(entry=>entry.name);
 const modelChips=(entries,extra='')=>`<ul class="ak-model-chips${extra}">${entries.map(entry=>`<li>${modelBrandMark(entry.id)}${esc(entry.name)}</li>`).join('')}</ul>`;
 function personalApiContent(){
  const p=paidCredit,allKeys=p.keys||[],active=allKeys.filter(k=>!k.revoked_at),stopped=allKeys.filter(k=>k.revoked_at);
  const employee=companyEmployeeUi(),label=employee?'公司可用额度':'账户可用额度',balanceFen=Number(p.list_credit_fen);
  const balance=balanceFen>0&&balanceFen<1?'小于 ¥0.01':personalMoney(p.list_credit_fen);
  const open=p.enabled!==false;
  const canCall=balanceFen>0;
  const row=k=>{
   const budget=keyBudget(k),entries=keyModelEntries(k);
   const rename=k.revoked_at?'':`<button type="button" data-live="paid-rename" data-id="${esc(k.id)}" aria-label="重命名 ${esc(k.label)}">改名</button>`;
   return `<tr data-key-row id="key-${esc(k.id)}"><th scope="row" class="ak-name"><div class="ak-name-in"><strong data-key-label>${esc(k.label)}</strong><small>尾号 <code data-key-hint>${esc(k.key_hint)}</code></small></div></th><td class="ak-state">${keyStatus(k,budget)}</td><td class="ak-model">${entries.length?modelChips(entries,' ak-model-row'):'—'}</td><td class="ak-budget">${keyMeter(k,budget)}</td><td class="ak-action"><div class="ak-action-in">${rename}<button type="button" data-live="key-detail" data-id="${esc(k.id)}" aria-label="查看详情 ${esc(k.label)}，尾号 ${esc(k.key_hint)}">详情 ${ico('chevron-right')}</button></div></td></tr>`;
  };
  const table=(list,name)=>list.length?`<table class="ak-table" aria-label="${name}" data-nosort><thead><tr><th scope="col">Key 名称</th><th scope="col">状态</th><th scope="col">可调用模型</th><th scope="col">已用 / 消费上限</th><th scope="col">操作</th></tr></thead><tbody>${list.map(row).join('')}</tbody></table>`:'';
  const stoppedFold=stopped.length?`<details class="api-stopped"><summary>${ico('chevron-right')} 已停用的 Key <b>${stopped.length}</b></summary>${table(stopped,'已停用的 Key')}</details>`:'';
  const create=open?`<nav class="ak-create" aria-label="创建密钥"><a href="#personal/connect/all" data-live="connect-unified">创建通用 Key</a><a class="pm-primary" href="#personal/models">${ico('plus')} 创建 Key</a></nav>`:'';
  return `<section class="personal-api api-key-manager" aria-labelledby="api-title">
   <header class="ak-head"><h1 id="api-title">管理 Key</h1>${create}</header>
   <section class="ak-account" aria-label="账户与 Key 概况"><div><span>${label}</span><b>${balance}</b>${employee?'':'<a href="#billing/personal">充值 →</a>'}</div><div><span>有效 Key</span><b>${active.length} 把</b></div></section>
   ${!open?'<p class="ak-notice">付费调用暂未开放。你仍可查看已有 Key。</p>':!canCall?`<p class="ak-notice" role="status">${employee?'公司可用额度已用完，请联系管理者。':'账户可用额度已用完。充值后，有效且未达上限的 Key 可继续调用。'}</p>`:''}
   <p class="ak-shared">${employee?'所有 Key 共用公司额度。':'所有 Key 共用账户额度，每把 Key 的消费上限单独设置。'}</p>
   ${allKeys.length?`<div class="ak-library"><div class="ak-toolbar"><h2>我的 Key</h2><label>${ico('search')}<input type="search" data-key-search aria-label="按 Key 名称或尾号搜索" placeholder="搜索名称或尾号" autocomplete="off" maxlength="50"></label></div>${table(active,'有效 Key')}${!active.length?'<p class="ak-empty" data-key-empty-active>当前没有有效 Key。</p>':''}${stoppedFold}<p class="ak-empty" data-key-search-empty role="status" hidden>没有找到匹配的 Key。</p></div>`:`<div class="ak-library ak-empty"><h2>还没有 API Key</h2><p>${open?'创建 Key 后，可在这里查看模型范围、消费上限和用量。':'付费调用开放后，可在这里创建和管理 Key。'}</p></div>`}
  </section>`;
 }
 function personalKeyDetail(key){
  const budget=keyBudget(key),entries=keyModelEntries(key);
  const date=value=>value?`<time datetime="${esc(value)}">${esc(new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}))}</time>`:'—';
  const action=(name,label)=>`<button class="ak-detail-button" type="button" data-live="${name}" data-id="${esc(key.id)}">${label}</button>`;
  const usage=employeeApi?'':`<a class="ak-detail-button" href="#personal/usage" data-live="key-usage" data-id="${esc(key.id)}">查看这把 Key 的用量 ${ico('arrow-right')}</a>`;
  showDialog(`<section class="ak-detail" data-key-detail="${esc(key.id)}" aria-labelledby="ak-detail-title">
   <header><h2 id="ak-detail-title" tabindex="-1">${esc(key.label)}</h2><p>尾号 <code>${esc(key.key_hint)}</code> ${keyStatus(key,budget)}</p></header>
   <section><h3>${ico('key-round')} Key 信息</h3><dl><div><dt>创建时间</dt><dd>${date(key.created_at)}</dd></div><div><dt>累计调用</dt><dd>${Number(key.calls||0).toLocaleString('zh-CN')} 次</dd></div>${key.revoked_at?`<div><dt>停用时间</dt><dd>${date(key.revoked_at)}</dd></div>`:''}</dl>${key.revoked_at?'':action('paid-rename','改名')}</section>
   <section><h3>${ico('layers')} 可调用模型 · ${entries.length}</h3>${entries.length?modelChips(entries):'<p>暂无模型记录。与备选模型库同源：后台开放的型号会出现在这里。</p>'}</section>
   <section><h3>${ico('chart-no-axes-combined')} 额度与用量</h3>${keyMeter(key,budget,{detail:true})}<p>已用额度含未结算调用的预占。</p><div class="ak-detail-actions">${usage}${key.revoked_at?'':action('paid-limit','调整上限')}</div></section>
   ${key.revoked_at?'':`<footer>${action('paid-revoke','停用 Key')}<small>停用后立即失效，历史用量仍可查看。</small></footer>`}
  </section>`);
  document.getElementById('ak-detail-title')?.focus();
 }
 function paidKeyRecord(button){
  const key=paidCredit?.keys?.find(k=>k.id===button.dataset.id);
  if(!key)throw Error('找不到这把 Key，请刷新列表。');
  return key;
 }
 function paidKeyPanel(){
  const p=paidCredit;
  const bill=panelOrg?'#billing/organization/'+esc(panelOrg.organization.id):'#billing/personal';
  const s=personalBilling?.credit_split;
  // 余额构成红绿条：与概览一致（虚线框=历史累计，左绿右红，已用实付透明露出）。
  const creditBar=s&&BigInt(s.max_face_fen||s.face_fen||0)?(f=>{const max=BigInt(f.max_face_fen||f.face_fen),green=BigInt(f.green_fen||0),red=BigInt(f.red_fen||0),spent=BigInt(f.spent_red_fen||0),pct=v=>Number(max)>0?Math.max(0,Math.min(100,Number(v)/Number(max)*100)):0,gw=pct(green),rw=pct(red),sw=pct(spent);return `<div class="credit-bar-block"><div class="credit-bar-head"><span>官价额度构成</span><b>可用 ${personalMoney(f.remaining_fen)} / 历史累计 ${personalMoney(f.max_face_fen||f.face_fen)}</b></div><div class="credit-bar-outline"><div class="credit-bar" role="img" aria-label="赠送 ${personalMoney(String(green))}，实付剩余 ${personalMoney(String(red))}，已用实付 ${personalMoney(String(spent))}"><i class="seg-green" style="width:${gw}%">${gw>=18?personalMoney(String(green)):''}</i><i class="seg-red" style="width:${rw}%">${rw>=18?personalMoney(String(red)):''}</i><i class="seg-spent-red" style="width:${sw}%"></i></div></div><div class="credit-bar-legend"><span><i class="dot-green"></i>赠送 ${personalMoney(String(green))}</span><span><i class="dot-red"></i>实付剩余 ${personalMoney(String(red))}</span><span><i class="dot-spent"></i>已用实付 ${personalMoney(String(spent))}</span></div></div>`;})(s):'';
  const keyRows=p.keys.map(k=>{const used=Number(k.used_yuan||0),limit=Number(k.limit_yuan||0),pct=limit>0?Math.min(100,used/limit*100):0;return `<div class="paid-key-row"><div class="paid-key-main"><b>${esc(k.label)}</b><small>尾号 ${esc(k.key_hint)} · ${(k.model_ids||[]).map(esc).join(' / ')} · ${new Date(k.created_at).toLocaleDateString('zh-CN')}${k.revoked_at?' · 已停用':''}</small></div><div class="paid-key-meter"><div class="paid-key-meter-bar"><i style="width:${pct}%"></i></div><small>已用 ¥${truncYuan(used)} / 上限 ¥${truncYuan(limit)} · ${k.calls||0} 次调用</small></div><div class="paid-key-actions">${k.revoked_at?'<span class="live-pill muted">已停用</span>':`<button type="button" data-live="paid-limit" data-id="${esc(k.id)}">调额度</button><button type="button" data-live="paid-revoke" data-id="${esc(k.id)}">停用</button>`}</div></div>`;}).join('');
  return `${purchaseEntry('keys')}<section class="personal-state-panel paid-keys-panel"><div class="paid-keys-head"><div><h2>我的付费 API Key</h2><p>调用按官方 Token 价 × 模型倍率扣同一额度池；每把 Key 单独选模型、设消费上限，用到上限即停止。</p></div>${p.enabled?`<button class="live-button primary" data-live="paid-create">${ico('command')} 生成 Key</button>`:''}</div>${creditBar}<div class="paid-key-list">${keyRows||'<p class="personal-model-empty">还没有 Key。生成第一把 Key 后，这里会显示它的模型、消费上限和已用额度。</p>'}</div>${p.enabled?`<p class="live-small">最多保留 10 把有效 Key；Key 只在创建时显示一次。已停用的 Key 仍保留用量记录。</p>`:'<p class="live-small">付费调用尚未开放，生成 Key 的入口会在验收后开启。</p>'}<div class="paid-keys-foot"><a href="${bill}">${ico('receipt-text')} 购买额度 / 账单与退款</a><a href="#realtesting">${ico('arrow-left-right')} API 对比（我们与官方 API 逐项实测）</a></div></section>`; }
