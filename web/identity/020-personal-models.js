 const creditActive=()=>Boolean(panelOrg&&employeeCredit?.enabled&&panelOrg.organization.id===employeeCredit.organization_id);
 const cwAuthQuery=()=>{
  const params=new URLSearchParams(location.search),query=new URLSearchParams();
  const promo=params.get('cw')||'',join=params.get('cw_join')||'';
  if(/^(?:[A-Z]{8}|\p{Script=Han}{8})$/iu.test(promo))query.set('cw',promo);
  if(join==='1'||/^[A-Z]{8}$/i.test(join)){
   query.set('cw_join',join);
   const inviteCode=params.get('invite_code')||'';
   if(/^[A-Z0-9_-]{2,32}$/.test(inviteCode))query.set('invite_code',inviteCode);
  }
  return query.size?'?'+query:'';
 };
 let cwOfferModel=null,cwOfferCode='',cwOfferKind='',cwInputCode=new URLSearchParams(location.search).get('cw')||'';
 const cwOfferHelp=()=>cwOfferModel?`该模型专属优惠已停用，请改用全模型通用促销码。`:cwOfferCode
  ? (cwOfferKind==='direct'?'已识别公司五折码（G 开头）。按「充 N 送 N」到账，付款前请核对。':cwOfferKind==='task'?'已填入专属 VIP 付款码。按折扣计入赠送，付款前请核对。':'已识别 VIP 五折码（L 开头）。按「充 N 送 N」到账，付款前请核对。')
  : (cwInputCode?'促销码尚未确认，请在下一步核对充送金额。':'未输入促销码：充多少到账多少；输入五折码后按「充 N 送 N」。');

 let alipayPay=null,alipayTimer=null,alipayFen=10000,payChannel='alipay_f2f',rechargeReview=null;
  const PAY_CHANNELS={alipay_f2f:{name:'支付宝',path:'alipay',chip:'支付宝电脑网站支付'},wechat_native:{name:'微信支付',path:'wechat',chip:'微信支付 Native'}};
 let panelOrg=null,teamUsage=null,personalBilling=null,personalPilot=null,employeeCredit=null,agentToolId='workbuddy',personalTab='overview',personalSelected='deepseek-flash',personalPricePeriod='offpeak';
 // API balances are decimal fen; trim sub-fen digits only for whole-fen display/checks.
 const wholeFen=value=>BigInt(String(value).split('.')[0]);
 const personalMoney=value=>{if(value===null||value===undefined)return '—';const cents=wholeFen(value),absolute=cents<0n?-cents:cents;return `${cents<0n?'-':''}¥${absolute/100n}.${String(absolute%100n).padStart(2,'0')}`;};
 const cleanYuan=value=>{if(value===null||value===undefined||value==='')return '';const n=Number(value);return Number.isFinite(n)?n.toFixed(2):String(value);};
 const employeeCatalog=()=>(employeeCredit.models||[]).map(m=>{const base={hit:Number(m.cached_yuan),miss:Number(m.input_yuan),output:Number(m.output_yuan)},peak={hit:base.hit*m.peak_multiplier,miss:base.miss*m.peak_multiplier,output:base.output*m.peak_multiplier},mult=Number(m.credit_multiplier)>0?Number(m.credit_multiplier):1;return {id:m.id,family:m.family,name:m.name,subtitle:m.tags.join('、'),tags:m.capability_tags||m.tags,uses:m.uses,upstreamId:m.id,creditMultiplier:mult,price:m.peak_multiplier>1?{kind:'timed',offpeak:base,peak}:{kind:'standard',standard:base}};});
 function personalCatalog(){
  if(employeeApi||creditActive())return employeeCatalog();
  const configured=paidCredit?.configured_model_ids;
  const catalog=window.SemiflyModels||[];
  return configured?catalog.filter(model=>configured.includes(model.id)):catalog.filter(model=>['deepseek','glm'].includes(model.family));
 }
 const personalBaseRate=m=>m.price?.kind==='timed'?m.price[personalPricePeriod]:m.price?.standard;
 const personalDiscount=value=>window.SemiflyPrice?.discountedRate(value)||'待发布';
 const personalPrice=value=>employeeApi||creditActive()?'¥'+Number(value):personalDiscount(value);
 let personalModelGuideOpen=false;
 function personalModelAccess(model){
  if(paidCredit?.enabled&&paidCredit.models?.some(m=>m.id===model.id))return {label:'可调用',action:'paid-create',base:paidCredit.base_url};
  if(personalPilot?.enabled&&personalPilot.model_ids?.includes(model.id))return {label:'限量测试',action:'pilot-create',base:personalPilot.base_url};
  return {label:'待开放',action:null,base:null};
 }
 const personalModelChoices=new Map();
 function personalModelChoiceKey(){return me?.user?.id?'semifly.'+(employeeApi?'employee':'personal')+'-models.v1:'+me.user.id:null;}
 function personalChosenModels(){
  const key=personalModelChoiceKey(),valid=new Set(personalCatalog().map(m=>m.id));
  let ids=personalModelChoices.get(key);
  if(!ids&&key){try{const saved=JSON.parse(localStorage.getItem(key)||'null');if(Array.isArray(saved))ids=saved;}catch{}}
  if(!ids)ids=[];
  return [...new Set(ids.filter(id=>valid.has(id)))];
 }
 function setPersonalModelChoice(id,selected){
  if(!personalCatalog().some(m=>m.id===id))return false;
  const key=personalModelChoiceKey(),ids=new Set(personalChosenModels());
  if(selected)ids.add(id);else{ids.delete(id);if(readModelIntent()?.id===id)try{localStorage.removeItem(modelIntentKey);}catch{}}
  const saved=[...ids];personalModelChoices.set(key,saved);
  if(key){try{localStorage.setItem(key,JSON.stringify(saved));}catch{}}
  return true;
 }
 function setAllPersonalModels(selected){
  const key=personalModelChoiceKey(),ids=selected?personalCatalog().map(m=>m.id):[];
  personalModelChoices.set(key,ids);if(key)try{localStorage.setItem(key,JSON.stringify(ids));}catch{}
  if(!selected)try{localStorage.removeItem(modelIntentKey);}catch{}
 }

 // Scope is independent of Key permissions. Values stay decimal until display.
 function personalScopeRows(data){return data?.credit_scopes??null;}
 function personalScopeAmount(row){const units=v=>{const [a,b='']=String(v||0).split('.');return BigInt(a)*10000000000n+BigInt(b.padEnd(10,'0').slice(0,10));};return units(row?.paid_credit_fen??row?.paid_fen)+units(row?.gift_fen);}
 const personalScopeMoney=units=>personalMoney(String(units/10000000000n));
 function personalScopedBalance(data,{compact=false}={}){
  const rows=personalScopeRows(data);if(!rows)return '<p class="scope-note">额度范围暂未加载，请刷新后查看。</p>';
  const common=rows.find(r=>!r.model_id),special=rows.filter(r=>r.model_id&&personalScopeAmount(r)>0);
  return `<div class="scope-summary${compact?' scope-compact':''}" aria-label="额度适用范围"><div class="scope-common"><span>通用额度</span><b>${personalScopeMoney(personalScopeAmount(common))}</b><small>所有模型共用同一额度池</small></div><div class="scope-special"><span>历史专属余额</span><b>${personalScopeMoney(special.reduce((n,r)=>n+personalScopeAmount(r),0n))}</b><small>旧订单保留，不再新售；调用按同一额度池扣费</small></div>${special.length?`<details class="scope-details"><summary>查看 ${special.length} 个模型的历史余额</summary><ul>${special.map(r=>`<li><span>${esc(r.name)}</span><b>${personalScopeMoney(personalScopeAmount(r))}</b><small>实付 ${personalMoney(r.paid_fen)}${personalScopeAmount({gift_fen:r.gift_code_fen})>0n?` · 赠送 ${personalMoney(r.gift_code_fen)}${r.next_gift_expires_at?' · 最近赠送到期 '+new Date(r.next_gift_expires_at).toLocaleDateString('zh-CN'):''}`:''}</small></li>`).join('')}</ul>${btn('按购买批次查看','model-pack-balances','type="button"','quiet')}</details>`:''}</div>`;
 }
 function personalModelBalance(id){
  const rows=personalScopeRows(personalBilling);if(!rows)return '<span class="scope-note">暂未加载</span>';
  const shared=personalScopeAmount(rows.find(r=>!r.model_id)),own=personalScopeAmount(rows.find(r=>r.model_id===id)),total=shared+own;
  const model=paidCredit?.models?.find(model=>model.id===id),mult=Number(model?.credit_multiplier)>0?Number(model.credit_multiplier):1;
  const legacy=own>0n?' · 含历史专属余额 '+personalScopeMoney(own):'';
  return `<b>${personalScopeMoney(total)}</b><small>${total>0?`同一额度池 · 算力倍率 ${mult}x${legacy}`:'暂无额度'}</small>`;
 }
 let personalCompactViews={home:'trends',models:'available',billing:'payment'};
 const personalModelPages={selected:0,available:0};
 const compactSections=(group,items)=>`<nav class="personal-compact-sections" aria-label="页面分区">${items.map(([key,text])=>`<button type="button" data-live="personal-compact-section" data-group="${group}" data-section="${key}" aria-pressed="${personalCompactViews[group]===key}">${text}</button>`).join('')}</nav>`;
 const personalModelLibraryTitle=selected=>(selected?'已选模型':'备选模型')+(employeeApi?'':'库');
 function personalModelCollection(models,selected){
  if(!models.length){
   if(!selected)return `<p class="mm-empty">${personalCatalog().length?'全部模型都已加入。':'暂无备选模型。'}</p>`;
   const addHint=employeeApi?'加入':'加入模型库';
   return `<div class="mm-empty mm-empty-guide" role="status"><div class="mm-empty-visual" aria-hidden="true"><span class="mm-empty-pill">${personalModelLibraryTitle(false)}</span><span class="mm-empty-arrows"><i></i><i></i><i></i></span><span class="mm-empty-pill mm-empty-pill-on">${ico('list-plus')}${personalModelLibraryTitle(true)}</span></div><p>从${personalModelLibraryTitle(false)}点「${addHint}」，放进这里后再一键生成 Key。</p></div>`;
  }
  const group=selected?'selected':'available';
  const size=employeeApi?models.length:window.innerWidth<=700?2:window.innerHeight<800?4:6;
  const pages=Math.ceil(models.length/size),page=Math.min(personalModelPages[group],pages-1);
  personalModelPages[group]=page;
  const useLabel=employeeApi?'一键接入':'生成单模型 Key',addLabel=employeeApi?'加入':'加入模型库';
  return `<table class="mm-table${employeeApi?'':' mm-scoped'}" data-nosort aria-label="${personalModelLibraryTitle(selected)}"><thead><tr><th>模型</th><th>能力</th><th>开放状态</th><th>输入 / 输出</th>${employeeApi?'':'<th>该模型额度</th>'}<th><span class="mm-sr-only">操作</span></th></tr></thead><tbody>${models.slice(page*size,(page+1)*size).map(m=>{
   const rate=personalBaseRate(m),access=personalModelAccess(m),tags=[m.capabilities?.input?.includes('image')?'图文':'文本',m.uses.includes('coding')?'编程':'推理'];
   const useAction=selected&&!employeeApi?'':access.action
    ? `<button type="button" class="mm-use" data-live="personal-model-use" data-id="${esc(m.id)}" aria-label="${useLabel} ${esc(m.name)}" title="为此模型生成独立 Key 并查看设置方法">${ico('key-round')}${useLabel}</button>`
    : employeeApi?'<span class="mm-wait">待开放</span>':'';
   return `<tr><td>${Object.hasOwn(window.SemiflyModelBackground||{},m.id)?`<a href="#market/${esc(m.id)}" title="了解 ${esc(m.name)}">${esc(m.name)}</a>`:esc(m.name)}</td><td><div class="mm-tags">${tags.map(t=>`<span>${t}</span>`).join('')}</div></td><td class="mm-status">${access.action?'<i aria-hidden="true"></i>':''}${access.label}</td><td class="mm-price"><span>${personalPrice(rate.miss)}</span><em>/</em><span>${personalPrice(rate.output)}</span></td>${employeeApi?'':`<td class="mm-balance">${access.action?personalModelBalance(m.id):'<small>开放后可使用</small>'}</td>`}<td><div class="mm-actions">${useAction}${selected?`<button type="button" class="mm-remove" data-live="personal-model-remove" data-id="${esc(m.id)}" aria-label="移除 ${esc(m.name)}" title="从清单移除，不会停用 Key">${ico('x')}</button>`:`<button type="button" class="mm-add" data-live="personal-model-add" data-id="${esc(m.id)}" aria-label="${addLabel} ${esc(m.name)}" title="${addLabel} ${esc(m.name)}">${ico('plus')}${addLabel}</button>`}</div></td></tr>`;
  }).join('')}</tbody></table>${pages>1?`<nav class="pu-pages mm-pages" aria-label="${personalModelLibraryTitle(selected)}分页"><button type="button" data-live="personal-model-page" data-group="${group}" data-page="${page-1}" aria-label="上一页" ${page===0?'disabled':''}>${ico('chevron-left')}</button><span>${page+1} / ${pages}</span><button type="button" data-live="personal-model-page" data-group="${group}" data-page="${page+1}" aria-label="下一页" ${page===pages-1?'disabled':''}>${ico('chevron-right')}</button></nav>`:''}`;
 }
 function personalModelsContent(){
  const chosen=new Set(personalChosenModels()),catalog=personalCatalog(),selected=catalog.filter(m=>chosen.has(m.id)),available=catalog.filter(m=>!chosen.has(m.id)),callable=(paidCredit?.models||[]).filter(m=>chosen.has(m.id)),guideEmpty=!selected.length&&!!available.length;
  const [selectedTitle,availableTitle]=[personalModelLibraryTitle(true),personalModelLibraryTitle(false)];
  const addAll=`<button type="button" data-live="personal-model-add-all" title="将全部备选模型加入已选模型库" ${available.length?'':'disabled'}>${ico('list-plus')}全选</button>`;
  return `<section class="personal-models my-models${guideEmpty?' mm-needs-pick':''}" data-compact-section="${personalCompactViews.models}" aria-labelledby="pm-title"><header class="mm-heading"><div><h1 id="pm-title">我的模型</h1><p class="mm-intro">Key 决定可调用的模型；额度按模型分别核对。</p></div><nav class="mm-head-actions" aria-label="模型与密钥"><a href="#market">模型广场${ico('arrow-up-right')}</a><a href="#personal/keys" data-live="personal-model-manage">管理 Key${ico('arrow-right')}</a></nav></header>
   ${employeeApi?'':compactSections('models',[['available',availableTitle],['selected',selectedTitle]])}
   <section class="mm-section mm-selected${guideEmpty?' mm-selected-empty':''}" aria-labelledby="mm-selected-title"><div class="mm-section-head"><div class="mm-selection-heading"><h2 id="mm-selected-title" tabindex="-1">${selectedTitle} <span>${selected.length}</span></h2>${selected.length?`<span class="mm-selection-note">${callable.length} 个可用于 Key${selected.length>callable.length?` · ${selected.length-callable.length} 个待开放`:''}</span>`:''}</div><div class="mm-section-actions">${employeeApi&&available.length?addAll:''}<button type="button" data-live="personal-model-clear" ${selected.length?'':'disabled'}>${ico('list-x')}清除</button><button type="button" class="mm-generate" data-live="connect-selected" ${callable.length&&paidCredit?.enabled?'':'disabled'}>${ico('key-round')}${employeeApi?'为已选模型生成 Key':'从模型库生成 Key'}</button></div></div>${personalModelCollection(selected,true)}${guideEmpty?`<div class="mm-flow-bridge" aria-hidden="true"><span class="mm-flow-bridge-arrow">${ico('arrow-left')}</span><small>加入</small></div>`:''}</section>
   ${(available.length||!employeeApi)?`<section class="mm-section mm-available${guideEmpty?' mm-available-guide':''}" aria-labelledby="mm-available-title"><div class="mm-section-head"><h2 id="mm-available-title" tabindex="-1">${availableTitle} <span>${available.length}</span></h2>${employeeApi?'<span class="mm-selection-note">加入清单，或直接接入</span>':addAll}</div>${personalModelCollection(available,false)}</section>`:''}
   <footer class="mm-foot"><span>官网价 · 元 / 百万 Token${employeeApi?'':'。所有模型共用同一额度池；结算占用与 Key 上限以调用时为准。'}</span><label>DeepSeek 时段<select data-personal-price-period aria-label="DeepSeek 价格时段"><option value="offpeak" ${personalPricePeriod==='offpeak'?'selected':''}>空闲</option><option value="peak" ${personalPricePeriod==='peak'?'selected':''}>高峰</option></select></label></footer>
  </section>`;
 }
 // Green: answering. Red: failing or not connected. Amber: not measured yet or paused.
 const modelLight=x=>x.tone==='live'?'green':x.tone==='failed'||x.status==='未接通'?'red':'amber';
 function personalModelMeasurement(modelId){
  if(creditActive()){const h=modelHealth?.get(modelId);
   if(h){if(h.status==='ok')return {latency:`${h.latency_ms} ms`,status:'实测正常',tone:'live',time:msTime(h.checked_at)};if(h.status==='failed')return {latency:h.error==='timeout'?'超时':'—',status:'实测失败',tone:'failed'};if(h.status==='paused')return {latency:'—',status:'已暂停',tone:'stale'};return {latency:'—',status:'未接通',tone:'stale'};}
   const c=(panelOrg?.permissions?.manager&&teamUsage?teamUsage.recent_calls:employeeCredit.recent_calls||[]).find(row=>row.model_id===modelId);if(!c)return {latency:modelHealthLoading?'测量中':'待实测',status:'可调用',tone:''};if(c.status==='failed')return {latency:'—',status:'上次失败',tone:'failed'};if(c.status==='pending')return {latency:'测试中',status:'进行中',tone:''};return {latency:c.latency_ms==null?'—':`${Math.round(c.latency_ms)} ms`,status:'最近成功',tone:'live',time:new Date(c.created_at).toLocaleString('zh-CN')};}
  const call=personalPilot?.enabled?(personalPilot.recent_calls||[]).find(row=>row.model_id===modelId):null;
  if(!call)return {latency:'待实测',status:paidCredit?.enabled&&paidCredit.models?.some(m=>m.id===modelId)?'可调用':'待验收',tone:''};
  if(call.status==='pending')return {latency:'测试中',status:'进行中',tone:''};
  if(call.status!=='succeeded')return {latency:'—',status:'上次失败',tone:'failed'};
  const ms=Number(call.latency_ms),age=Date.now()-Date.parse(call.created_at);
  if(call.latency_ms==null||!Number.isFinite(ms)||ms<0)return {latency:'待实测',status:'待验收',tone:''};
  const fresh=age>=0&&age<=24*60*60*1000;
  return {latency:`${Math.round(ms)} ms`,status:fresh?'最近成功':'需复测',tone:fresh?'live':'stale',time:new Date(call.created_at).toLocaleString('zh-CN')};
 }
 function personalRecent(){
  const pilot=personalPilot?.enabled?(personalPilot.recent_calls||[]).slice(0,8):[];
  const entries=(personalBilling?.entries||[]).filter(e=>e.kind==='usage'&&e.model_name&&e.input_tokens!=null&&e.output_tokens!=null).slice(0,5);
  const pilotRows=pilot.map(e=>`<tr><td>${new Date(e.created_at).toLocaleString('zh-CN')}</td><td>${esc(modelIntentNames[e.model_id]||e.model_id)} · 测试</td><td>${e.input_tokens??'—'}</td><td>${e.output_tokens??'—'}</td><td>${e.estimated_upstream_yuan==null?'—':'约 ¥'+Number(e.estimated_upstream_yuan).toFixed(6)}</td><td>${e.status==='succeeded'?'成功':e.status==='pending'?'进行中':'失败'}</td></tr>`).join('');
  const billingRows=entries.map(e=>`<tr><td>${new Date(e.created_at).toLocaleString('zh-CN')}</td><td>${esc(e.model_name)}</td><td>${Number(e.input_tokens).toLocaleString('zh-CN')}</td><td>${Number(e.output_tokens).toLocaleString('zh-CN')}</td><td>${personalMoney(e.amount_fen)}</td><td>已入账</td></tr>`).join('');
  return `<section class="personal-recent"><div class="personal-section-title"><h2>${ico('chart-no-axes-combined')} 最近调用</h2><span>${pilot.length?'平台测试 · 不扣客户余额':'当前个人空间 · 真实记录'}</span></div><div class="personal-table-wrap"><table><thead><tr><th>时间</th><th>模型</th><th>输入 tokens</th><th>输出 tokens</th><th>${pilot.length?'上游成本估计':'费用'}</th><th>结果</th></tr></thead><tbody>${pilotRows||billingRows||'<tr><td colspan="6" class="personal-model-empty">暂无真实调用记录。</td></tr>'}</tbody></table></div></section>`;
 }
 function personalPilotUsage(){
  const chart=personalPilot?.usage_chart,rows=chart?.rows||[],calls=personalPilot?.recent_calls||[],colors=['#2563eb','#7c3aed','#10b981','#06b6d4','#f59e0b'];
  const modelIds=[...new Set(rows.map(x=>x.model_id))],count=v=>Number(v||0).toLocaleString('zh-CN'),sum=f=>rows.reduce((n,r)=>n+Number(r[f]||0),0);
  const start=chart?Date.parse(chart.start):Date.now()-86400000,end=chart?Date.parse(chart.end):Date.now();const first=Math.floor(start/3600000)*3600000,slots=Array.from({length:Math.floor(end/3600000)-Math.floor(start/3600000)+1},(_,i)=>first+i*3600000);
  const buckets=modelIds.map(id=>slots.map(hour=>rows.filter(r=>r.model_id===id&&Date.parse(r.hour)===hour).reduce((a,r)=>({calls:a.calls+Number(r.calls),tokens:a.tokens+Number(r.input_tokens||0)+Number(r.output_tokens||0)}),{calls:0,tokens:0})));
  const legend=modelIds.map((id,i)=>`<span><i style="background:${colors[i%colors.length]}"></i>${esc(modelIntentNames[id]||id)}</span>`).join('');
  const svg=(mode)=>{
   const w=560,h=210,left=44,right=14,top=14,bottom=34,pw=w-left-right,ph=h-top-bottom;
   const totals=slots.map((_,i)=>buckets.reduce((n,b)=>n+b[i][mode],0)),max=Math.max(1,...totals),x=i=>left+(i+.5)*pw/slots.length,y=v=>top+ph-v/max*ph;
   let content=[0,.5,1].map(f=>`<line x1="${left}" x2="${w-right}" y1="${y(f*max)}" y2="${y(f*max)}" stroke="#e8ebf3"/><text x="${left-7}" y="${y(f*max)+4}" text-anchor="end" fill="#7d8699" font-size="10">${Math.round(max*f)}</text>`).join('');
   if(mode==='tokens')slots.forEach((_,i)=>{let base=0;buckets.forEach((b,j)=>{const v=b[i].tokens;if(v)content+=`<rect x="${x(i)-pw/slots.length*.35}" y="${y(base+v)}" width="${pw/slots.length*.7}" height="${v/max*ph}" fill="${colors[j%colors.length]}"><title>${esc(modelIds[j])} · ${new Date(slots[i]).toLocaleString('zh-CN')} · ${v} Token</title></rect>`;base+=v})});
   else buckets.forEach((b,j)=>{content+=`<polyline points="${b.map((v,i)=>x(i)+','+y(v.calls)).join(' ')}" stroke="${colors[j%colors.length]}" stroke-width="2" fill="none"/>`;b.forEach((v,i)=>{if(v.calls)content+=`<circle cx="${x(i)}" cy="${y(v.calls)}" r="3" fill="${colors[j%colors.length]}"><title>${esc(modelIds[j])} · ${new Date(slots[i]).toLocaleString('zh-CN')} · ${v.calls} 次</title></circle>`})});
   [0,Math.floor((slots.length-1)/2),slots.length-1].forEach(i=>{content+=`<text x="${x(i)}" y="${h-9}" text-anchor="middle" fill="#7d8699" font-size="10">${new Date(slots[i]).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})}</text>`});
   if(!rows.length)content+=`<text x="${w/2}" y="${h/2}" text-anchor="middle" fill="#8490a5" font-size="13">暂无真实调用，首次调用后显示</text>`;
   return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${mode==='tokens'?'按模型的每小时 Token 消耗':'按模型的每小时调用次数'}">${content}</svg>`;
  };
  const minutes=(end-start)/60000,requests=sum('calls'),tokens=sum('input_tokens')+sum('output_tokens');
  const callPage=pagedRows('pilot-calls',calls.slice(0,50)),callRows=callPage.items.map(c=>`<tr><td>${new Date(c.created_at).toLocaleString('zh-CN')}</td><td>${esc(modelIntentNames[c.model_id]||c.model_id)}<small>${esc(c.key_label)}</small></td><td>${c.input_tokens??'—'} / ${c.cache_hit_tokens??'—'} / ${c.output_tokens??'—'}</td><td>${c.latency_ms==null?'—':c.latency_ms+' ms'}</td><td>¥0 · 试用未扣款</td><td>${esc({succeeded:'成功',pending:'进行中',failed:'失败'}[c.status]||c.status)}</td></tr>`).join('');
  const usageViews=[['overview','用量概览'],['calls',`调用历史 · ${calls.length}`],['about','统计说明']],usageView=pageView('pilot-usage',usageViews);
  return tabbedPage('pilot-usage',usageViews,usageView==='calls'?`<div class="personal-table-wrap"><table><thead><tr><th>时间</th><th>模型 / Key</th><th>输入 / 缓存 / 输出</th><th>耗时</th><th>客户扣费</th><th>结果</th></tr></thead><tbody>${callRows||'<tr><td colspan="6" class="personal-model-empty">尚无真实调用记录。</td></tr>'}</tbody></table></div>${callPage.pager}`:usageView==='about'?`<p class="personal-pilot-disclaimer">当前为限量试用，不产生客户扣款，因此左图展示真实 Token 消耗，不虚构付费金额。缓存包含在输入中，不重复相加；RPM / TPM 为 24 小时平均值。尚未返回的 Token 不计入已知用量。上游采购账单仅在管理员后台查看。</p>`:`<div class="personal-pilot-usage"><div class="personal-usage-intro"><div><strong>用量统计</strong><span>最近 24 小时 · 当前个人空间</span></div><button data-live="pilot-refresh">刷新数据</button><a href="#billing/personal">付款与资金记录 →</a></div><div class="personal-pilot-metrics"><div><span>请求总数</span><strong>${count(requests)}</strong></div><div><span>${personalPilot?.enabled?'客户扣费 · 试用':'客户扣费 · 尚未调用'}</span><strong>¥0.00</strong></div><div><span>总 Token / 其中缓存</span><strong>${count(tokens)} / ${count(sum('cache_hit_tokens'))}</strong></div><div><span>平均 RPM</span><strong>${(requests/Math.max(1,minutes)).toFixed(3)}</strong></div><div><span>平均 TPM</span><strong>${(tokens/Math.max(1,minutes)).toFixed(2)}</strong></div></div><div class="customer-chart-grid"><section><div class="personal-section-title"><h2>Token 消耗分布</h2><span>按模型 · 每小时</span></div>${svg('tokens')}<div class="chart-legend">${legend}</div></section><section><div class="personal-section-title"><h2>模型调用趋势</h2><span>每小时请求数</span></div>${svg('calls')}<div class="chart-legend">${legend}</div></section></div></div>`);
 }
 const employeeYuan=v=>{const n=Number(v||0);return '¥'+(n>0&&n<0.01?n.toFixed(6):n.toFixed(2));};
 // Key 只显示一次，发放时必须同时给出接入地址、模型名称和可直接运行的示例。
 const curlExample=(baseUrl,model,key)=>`curl ${baseUrl}/chat/completions \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -H "X-Semifly-Client: my-script" \\\n  -d '{"model":"${model}","messages":[{"role":"user","content":"你好"}]}'`;
 const nodeExample=(baseUrl,model,key)=>`import OpenAI from "openai";\n\nconst client = new OpenAI({\n  baseURL: "${baseUrl}",\n  apiKey: "${key}",\n  defaultHeaders: { "X-Semifly-Client": "my-script" },\n});\nconst reply = await client.chat.completions.create({\n  model: "${model}",\n  messages: [{ role: "user", content: "你好" }],\n});\nconsole.log(reply.choices[0].message.content);`;
const pythonExample=(baseUrl,model,key)=>`from openai import OpenAI\n\nclient = OpenAI(\n    base_url="${baseUrl}",\n    api_key="${key}",\n    default_headers={"X-Semifly-Client": "my-script"},\n)\nreply = client.chat.completions.create(\n    model="${model}",\n    messages=[{"role": "user", "content": "你好"}],\n)\nprint(reply.choices[0].message.content)`;
 const keyExamples=(baseUrl,model,key)=>`<details class="key-guide-example"><summary>命令行示例（curl）</summary><pre>${esc(curlExample(baseUrl,model,key))}</pre></details><details class="key-guide-example"><summary>Python 示例（OpenAI SDK）</summary><pre>${esc(pythonExample(baseUrl,model,key))}</pre></details>`;
 function keyUsageSteps(baseUrl,model,key,note){
  return `<ol class="key-guide-steps"><li>在工具或代码里选择“OpenAI 兼容”（自定义接口）。</li><li>填入 Base URL 和 API Key。地址已包含 <code>/v1</code>，不要再追加。</li><li>模型名称按上面的写法原样填写，然后发送一条消息测试。</li></ol>${keyExamples(baseUrl,model,key)}${note?`<p class="live-small">${esc(note)}</p>`:''}`;
 }
 function keyIssuedGuide({secret,baseUrl,modelIds,note}){
  const model=modelIds[0],others=modelIds.slice(1);
  const config=[`API Key: ${secret}`,`Base URL: ${baseUrl}`,`Model: ${model||'暂无可用模型'}`,...(others.length?[`其他可用模型: ${others.join(', ')}`]:[]),...(model?['',curlExample(baseUrl,model,secret)]:[])].join('\n');
  const field=(label,value,extra='')=>`<div class="key-guide-field"><div class="key-guide-field-meta"><small>${esc(label)}</small><button type="button" data-live="key-guide-copy" data-copy="${esc(value)}" data-toast="${esc(label)}已复制。">复制</button></div><code${label==='API Key'?' id="pilot-secret" class="pilot-secret"':''}>${esc(value)}</code>${extra}</div>`;
  return `<p class="key-guide-warning">这把 Key 只显示这一次，关闭后无法再次查看，请先保存。</p><div class="key-guide-fields">${field('API Key',secret)}${field('接入地址（Base URL）',baseUrl)}${field('模型名称（Model）',model||'暂无可用模型',others.length?`<small>也可换成：${others.map(esc).join('、')}</small>`:'')}</div><div class="key-guide-actions">${btn('复制全部配置','key-guide-copy',`data-copy="${esc(config)}"`,'primary')}${btn('只复制 Key','pilot-copy')}</div>${model?keyUsageSteps(baseUrl,model,secret,note):''}`;
 }
 const employeeKeyNote=c=>`只支持对话接口 /chat/completions，可用流式和工具调用；单次 max_tokens 不超过 ${c.max_output_tokens}。所有 Key 共用你的公司额度，余额和调用历史在“密钥”页查看。Key 遗失后请停用并重新生成。`;
 function employeeCreditBand(){
  if(!employeeCredit?.enabled||panelOrg)return '';
  return `<a class="employee-credit-reminder" href="#organization/${esc(employeeCredit.organization_id)}/keys"><span>你有 <b>${esc(employeeCredit.organization_name)}</b> 的公司额度 <b>${employeeYuan(employeeCredit.available_yuan)}</b> 可用，在企业空间生成 Key 并使用</span>${ico('arrow-right')}</a>`;
 }
 // 字段名和路径取自各工具官方文档（2026-11 查证）。只收录能走 OpenAI Chat Completions 的工具，其余明确标为暂不支持。
