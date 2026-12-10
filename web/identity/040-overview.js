const OVERVIEW_MAX_KEYS=10;
const overviewBig=value=>typeof value==='bigint'?value:BigInt(value??0);
const overviewModelName=id=>{
 const models=typeof window!=='undefined'&&Array.isArray(window.SemiflyModels)?window.SemiflyModels:[];
 return models.find(m=>m.id===id)?.name||id;
};
function overviewSplit(){
 const s=personalBilling?.credit_split;if(!s)return null;
 const green=overviewBig(s.green_fen),red=overviewBig(s.red_fen),spent=overviewBig(s.spent_red_fen);
 return {green,red,spent,max:green+red+spent};
}
function overviewGiftNote(split){
 const green=split?.green??0n;
 if(green<=0n)return '';
 const packs=(personalBilling?.packs||[]).filter(p=>!p.gift_expired&&p.gift_expires_at&&overviewBig(p.bonus_fen||p.green_exact_fen||0)>0n)
  .sort((a,b)=>new Date(a.gift_expires_at)-new Date(b.gift_expires_at));
 const next=packs[0]?.gift_expires_at||(personalBilling?.credit_scopes||[]).find(r=>!r.model_id&&r.next_gift_expires_at)?.next_gift_expires_at;
 const when=next?new Date(next).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}):'';
 return when?`赠送 ${personalMoney(String(green))}，有效期至 ${when}`:`赠送 ${personalMoney(String(green))}，180 天内有效`;
}
function overviewCreditBarMarkup(split,available){
 if(companyEmployeeUi())return '';
 const green=split?.green??0n,red=split?.red??available??0n,total=split?.max??(green+red);
 const pct=value=>total>0n?Math.max(0,Math.min(100,Number(value*100n/total))):0;
 const note=overviewGiftNote(split);
 return `<div class="ov-credit-bar credit-bar-outline"><div class="credit-bar" role="img" aria-label="${note||`可用 ${personalMoney(String(green+red))}`}">
   <i class="seg-green" style="width:${pct(green)}%"></i><i class="seg-red" style="width:${pct(red)}%"></i>
  </div></div>
  <div class="ov-credit-legend"><span><i class="dot-green"></i>赠送 ${personalMoney(String(green))}</span><span><i class="dot-red"></i>实付 ${personalMoney(String(red))}</span></div>
  ${note?`<p class="ov-credit-condition">${esc(note)}</p>`:''}`;
}
function overviewBalanceBlock(available){
 const split=overviewSplit(),headline=split?split.green+split.red:available;
 const label=companyEmployeeUi()?'公司分配 · 当前可用':'同一额度池 · 当前可用';
 return `<section class="pd-card pd-balance" aria-label="当前可用额度"><div class="pd-balance-top"><span>${label}</span><b>${headline===null?'—':personalMoney(String(headline))}</b></div>
  ${overviewCreditBarMarkup(split,available)}</section>`;
}
function overviewRecentCalls(){
 const state=personalCallsState?.owner===me?.user?.id&&!personalCallsState.key?personalCallsState:null;
 const rows=(state?.data?.items||paidCredit?.calls||[]).slice(0,5),labels={pending:'调用中',awaiting_bill:'待结算',settled:'已结算',failed:'失败 · 未扣费'};
 const shortTime=value=>new Date(value).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const money=value=>{const n=Number(value||0);return n?'¥'+(n.toFixed(4).replace(/0+$/,'').replace(/\.$/,'')):'¥0.00';};
 const multiplier=row=>{
  const model=(paidCredit?.models||[]).find(m=>m.id===row.model_id);
  const credit=Number(row.credit_multiplier||model?.credit_multiplier||1),charge=Number(row.charge_multiplier||credit);
  const fmt=n=>Number.isFinite(n)&&n>0?String(Number(n.toFixed(4))):'1';
  return charge!==credit?`${fmt(credit)}x → 实扣 ${fmt(charge)}x`:`${fmt(credit)}x`;
 };
 return `<section class="pd-card pd-calls" aria-labelledby="pd-calls-title"><div class="pd-card-head"><div><h2 id="pd-calls-title">最近调用</h2><p>只看和钱、工作量直接相关的几条</p></div><a href="${companyEmployeeUi()?'#personal/usage':'#billing/personal/usage'}">看用量 ${ico('arrow-right')}</a></div>
  ${rows.length?`<div class="pd-table-scroll"><table class="pd-table"><thead><tr><th>时间</th><th>模型</th><th>输入 / 输出</th><th>扣费倍率</th><th>扣费</th><th>状态</th></tr></thead><tbody>${rows.map(row=>`<tr><td>${shortTime(row.created_at)}</td><td>${esc(overviewModelName(row.model_id))}</td><td>${Number(row.input_tokens||0).toLocaleString('zh-CN')} / ${Number(row.output_tokens||0).toLocaleString('zh-CN')}</td><td>${esc(multiplier(row))}</td><td>${esc(money(row.charged_yuan))}</td><td><span class="pd-state-tag ${row.status==='settled'?'ok':row.status==='failed'?'bad':''}">${esc(labels[row.status]||row.status)}</span></td></tr>`).join('')}</tbody></table></div>`:'<p class="pd-empty">还没有调用记录。生成 Key 后，这里会显示最近几次调用。</p>'}</section>`;
}
function overviewQuickCards(available){
 const keys=paidCredit?.keys||[],active=keys.filter(k=>!k.revoked_at).length;
 const calls=(!personalCallsState?.key&&personalCallsState?.data?.items)||paidCredit?.calls||[],lastCall=calls[0];
 const pack=personalBilling?.packs?.[0],gift=pack&&overviewBig(pack.face_fen)>overviewBig(pack.cash_fen);
 const employee=companyEmployeeUi();
 const rechargeText=pack?`${new Date(pack.created_at).toLocaleDateString('zh-CN',{month:'2-digit',day:'2-digit'})} · ${gift?'折扣码到账，含赠送':'无码 1:1，全部实付'}`:'还没有充值记录';
 const usageHref=employee?'#personal/usage':'#billing/personal/usage';
 const card=(title,value,detail,href)=>`<div class="pd-card pd-quick"><span class="pd-quick-title">${title}</span><b>${value}</b><p>${detail}</p><a href="${href}">${href.includes('billing')?'看账单':'看用量'} ${ico('arrow-right')}</a></div>`;
 const arrival=employee?'':card('最近一次到账',pack?personalMoney(String(pack.face_fen)):'—',rechargeText,'#billing/personal');
 return `<div class="pd-quick-grid">${card('API 密钥',`${active} 把 <small>/ 最多 ${OVERVIEW_MAX_KEYS} 把</small>`,`${keys.length-active} 把已停用 · 单 Key 上限不占总额度`,'#personal/keys')}${card('最近一次调用',lastCall?money(lastCall.charged_yuan):'—',lastCall?`${shortTime(lastCall.created_at)} · ${overviewModelName(lastCall.model_id)}`:'暂无调用',usageHref)}${arrival}</div>`;
 function money(value){const n=Number(value||0);return n?'¥'+(n.toFixed(4).replace(/0+$/,'').replace(/\.$/,'')):'—';}
 function shortTime(value){return new Date(value).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});}
}
function overviewRateLabel(mult){
 if(mult===0.5)return '半价';if(mult===0.75)return '七五折';if(mult===1)return '官价';if(mult===1.75)return '比官价贵 75%';
 return `官价 ${mult}x`;
}
function overviewModelPicker(available){
 const models=(paidCredit?.models||[]).map(m=>{
  const meta=(typeof window!=='undefined'&&Array.isArray(window.SemiflyModels)?window.SemiflyModels:[]).find(x=>x.id===m.id);
  const price=meta?.price,rate=price?.kind==='timed'?price[personalPricePeriod]:price?.standard;
  const mult=Number(m.credit_multiplier)>0?Number(m.credit_multiplier):1;
  const officialIn=Number(rate?.miss||0),officialOut=Number(rate?.output||0);
  return {id:m.id,name:meta?.name||m.name||m.id,mult,officialIn,officialOut,input:officialIn*mult,output:officialOut*mult};
 }).filter(m=>m.officialIn>0);
 if(!models.length)return '';
 const selected=models.some(m=>m.id===overviewModelId)?overviewModelId:models[0].id;
 const yuan=Number(available??0n)/100,tokens=unit=>unit>0?Math.floor(yuan/unit).toLocaleString('zh-CN'):'—';
 const priceText=value=>'¥'+Number(value||0).toFixed(2);
 const options=models.map(m=>`<option value="${esc(m.id)}" data-overview-price="${priceText(m.input)}" data-overview-official="${priceText(m.officialIn)} / ${priceText(m.officialOut)}" data-overview-tokens="${tokens(m.input)}" ${m.id===selected?'selected':''}>${esc(m.name)} · ${m.mult}x（${overviewRateLabel(m.mult)}）</option>`).join('');
 const current=models.find(m=>m.id===selected);
 const rows=models.map(m=>`<div class="pd-model-row"><span>${esc(m.name)}</span><span>${priceText(m.officialIn)} / ${priceText(m.officialOut)}</span><span>${m.mult}x</span><span>${priceText(m.input)} / ${priceText(m.output)}</span></div>`).join('');
 return `<section class="pd-card pd-model-pick" aria-labelledby="pd-model-pick-title"><div class="pd-card-head"><div><h2 id="pd-model-pick-title">模型价格与倍率</h2><p>官方 Token 价 × 倍率 = 扣费价；所有模型共用同一额度池</p></div></div>
  <label class="pd-model-select"><span>试算模型</span><select data-overview-model>${options}</select></label>
  <div class="pd-model-out"><div><small>官方价：输入 / 输出（每百万 Token）</small><b data-overview-official>${priceText(current.officialIn)} / ${priceText(current.officialOut)}</b></div><div><small>你的扣费价（${current.mult}x）</small><b data-overview-price>${priceText(current.input)} / ${priceText(current.output)}</b></div></div>
  <div class="pd-model-list" aria-label="各模型官方价格与折算价"><div class="pd-model-row pd-model-row-head"><span>模型</span><span>官方 入/出</span><span>倍率</span><span>你的 入/出</span></div>${rows}</div></section>`;
}
let overviewModelId='';
let overviewRange='24h';
let overviewAnalysisTab='distribution';
const OVERVIEW_RANGES=[['24h','24小时'],['today','当天'],['7d','7天'],['14d','14天'],['30d','30天']];
const OVERVIEW_ANALYSIS_TABS=[['distribution','消耗分布'],['trend','消耗趋势'],['calls-distribution','调用次数分布'],['calls-ranking','调用次数排行']];
const OVERVIEW_RANGE_DAYS={'24h':1,today:1,'7d':7,'14d':14,'30d':30};
function employeeCreditFen(field){
 // Company employees use employee_credit_accounts (yuan). Convert to fen so overviewMoney stays consistent.
 // Staff EmployeeApiContext already maps that ledger into personalBilling; do not double-convert.
 if(employeeApi||!companyEmployeeUi()||typeof employeeCredit==='undefined'||!employeeCredit?.enabled)return null;
 return BigInt(Math.max(0,Math.floor((Number(employeeCredit[field])||0)*100+1e-7)));
}
function overviewAvailable(){
 const fromEmployee=employeeCreditFen('available_yuan');
 if(fromEmployee!==null)return fromEmployee;
 const remaining=personalBilling?BigInt(personalBilling.list_credit_fen??personalBilling.cash_balance_fen??0)-BigInt(Math.ceil(Number(paidCredit?.held_fen??0))):null;
 return remaining===null?null:remaining>0n?remaining:0n;
}
function overviewRangeStart(range){
 const now=Date.now();
 if(range==='24h')return new Date(now-86400000);
 const shifted=new Date(now+8*3600000);
 shifted.setUTCHours(0,0,0,0);
 const today=new Date(shifted.getTime()-8*3600000),days=OVERVIEW_RANGE_DAYS[range]||1;
 return new Date(today.getTime()-(days-1)*86400000);
}
function overviewGreeting(){
 const hour=new Date(Date.now()+8*3600000).getUTCHours();
 return hour<6?'夜深了':hour<11?'早上好':hour<14?'中午好':hour<18?'下午好':'晚上好';
}
function overviewAccountName(){
 const user=me?.user||{};
 return user.name||user.nickname||String(user.email||'').split('@')[0]||'开发者';
}
function overviewShort(value){
 const n=BigInt(value||0),abs=n<0n?-n:n;
 const text=abs>=1000000n?`${(Number(abs)/1000000).toFixed(1)}M`:abs>=1000n?`${(Number(abs)/1000).toFixed(1)}k`:String(abs);
 return n<0n?'-'+text:text;
}
function overviewNumbers(available){
 const split=overviewSplit(),face=split?.max??0n,remaining=split?split.green+split.red:(available??0n);
 const quota=face>remaining?face-remaining:0n;
 const employeeSpent=employeeCreditFen('spent_yuan');
 const spent=employeeSpent!==null?employeeSpent:BigInt(Math.max(0,Math.round(Number(personalBilling?.total_spent_fen||0))));
 const employeeLedger=employeeCreditFen('available_yuan')!==null;
 const recent=(employeeLedger&&typeof employeeCredit!=='undefined'?employeeCredit.recent_calls:null)||paidCredit?.calls||personalCallsState?.data?.items||[],from=overviewRangeStart(overviewRange).getTime();
 const scoped=recent.filter(call=>new Date(call.created_at).getTime()>=from);
 const requests=scoped.length,counted=scoped.filter(call=>call.status==='settled'&&call.input_tokens!=null&&call.output_tokens!=null).length;
 const snapshot=window.PersonalUsageCharts?.getSnapshot?.(),scopeDays=snapshot?.days||[];
 const days=scopeDays.slice(-(OVERVIEW_RANGE_DAYS[overviewRange]||1));
 const tokens=days.reduce((sum,day)=>sum+BigInt(day.total||0),0n);
 return {available,spent,requests,counted,quota,tokens,scopeNote:recent.length?'最近 100 笔':'按累计用量'};
}
function overviewMetrics(available){
 const n=overviewNumbers(available),money=value=>personalMoney(value),employee=companyEmployeeUi();
 const split=overviewSplit()||{green:0n,red:available??0n,spent:0n,max:(available??0n)};
 // Personal/VIP keep the gift/paid bar; employees only show a single company-allocated balance.
 const accountExtra=employee?'':`<div class="ov-metric-credit">${overviewCreditBarMarkup(split,available)}</div>`;
 const keySource=employeeCreditFen('available_yuan')!==null&&typeof employeeCredit!=='undefined'?employeeCredit.keys:paidCredit?.keys;
 const keys=(keySource||[]).filter(k=>!k.revoked_at).length;
 const card=(icon,tone,title,items,action,extra='')=>`<section class="ov-metric-card"><div class="ov-metric-head"><span class="ov-metric-icon ${tone}">${ico(icon)}</span><h2>${title}</h2></div>${items.map(([label,value,detail],index)=>`<div class="ov-metric-row"><div><span>${label}</span><strong>${value}</strong>${detail?`<small>${detail}</small>`:''}</div>${index===0&&action?`<a href="${action.href}">${action.label} ${ico('arrow-right')}</a>`:''}</div>`).join('')}${extra}</section>`;
 return card('receipt-text','ov-tone-blue','账户数据',[
  ['当前余额',money(n.available),employee?'公司分配 · 企业额度':'同一额度池 · 官价额度']
 ],employee?null:{label:'充值',href:'#billing/personal'},accountExtra)
 +card('chart-no-axes-combined','ov-tone-green','使用统计',[
  ['请求次数',n.requests.toLocaleString('zh-CN'),n.scopeNote],
  ['有效 Key',`${keys} / ${OVERVIEW_MAX_KEYS}`,'管理 Key 可调整上限']
 ])
 +card('cpu','ov-tone-amber','资源消耗',[
  ['统计额度',money(n.quota),'按官价额度折算'],
  ['统计 Tokens',overviewShort(n.tokens),'选中时间范围累计']
 ]);
}
function overviewHeader(available){
 const time=new Date();
 const date=time.toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai',month:'long',day:'numeric',weekday:'long'});
 const clock=time.toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const pills=OVERVIEW_RANGES.map(([key,label])=>`<button type="button" data-live="overview-range" data-range="${key}" aria-pressed="${overviewRange===key}">${label}</button>`).join('');
 return `<header class="ov-hero"><div class="ov-hero-copy"><h1 id="ph-title"><span class="ov-wave" aria-hidden="true">👋</span>${overviewGreeting()}，${esc(overviewAccountName())}</h1><p>工作台概览 · ${date} · 数据刷新 ${clock}</p></div><div class="ov-range" role="group" aria-label="统计时间范围">${pills}</div></header><div class="ov-metrics">${overviewMetrics(available)}</div>`;
}
function overviewCallsPanel(){
 const from=overviewRangeStart(overviewRange).getTime();
 const calls=(paidCredit?.calls||personalCallsState?.data?.items||[]).filter(call=>new Date(call.created_at).getTime()>=from);
 const byModel=new Map();
 for(const call of calls){
  const id=call.model_id||'unknown',row=byModel.get(id)||{id,name:overviewModelName(id),calls:0,tokens:0n,yuan:0};
  row.calls++;row.tokens+=BigInt(call.input_tokens||0)+BigInt(call.output_tokens||0);row.yuan+=Number(call.charged_yuan||0);byModel.set(id,row);
 }
 const rows=[...byModel.values()].sort((a,b)=>b.calls-a.calls||a.name.localeCompare(b.name));
 if(!rows.length)return `<div class="ov-calls-empty">${ico('chart-no-axes-combined')}<b>选中时间范围还没有调用</b><p>生成 API Key 并发起第一次调用后，这里会按模型统计次数。</p><a href="#personal/connect/all" data-live="connect-unified">去接入 ${ico('arrow-right')}</a></div>`;
 const label=OVERVIEW_RANGES.find(([key])=>key===overviewRange)?.[1]||'24小时';
 if(overviewAnalysisTab==='calls-ranking'){
  return `<div class="ov-calls-panel"><div class="ov-calls-head"><div><h3>调用次数排行</h3><p>${label} · 最近 100 笔调用</p></div><b>${rows.reduce((n,r)=>n+r.calls,0).toLocaleString('zh-CN')} 次</b></div><div class="ov-rank"><div class="ov-rank-row ov-rank-head"><span>排名</span><span>模型</span><span>调用</span><span>Token</span></div>${rows.map((r,i)=>`<div class="ov-rank-row"><span class="ov-rank-index ${i<3?'ov-rank-top':''}">${i+1}</span><span>${esc(r.name)}</span><b>${r.calls.toLocaleString('zh-CN')}</b><span>${overviewShort(r.tokens)}</span></div>`).join('')}</div></div>`;
 }
 const max=rows[0].calls||1;
 return `<div class="ov-calls-panel"><div class="ov-calls-head"><div><h3>调用次数分布</h3><p>${label} · 最近 100 笔调用</p></div><b>${rows.reduce((n,r)=>n+r.calls,0).toLocaleString('zh-CN')} 次</b></div><div class="ov-dist-list">${rows.map(r=>`<div class="ov-dist-row"><span class="ov-dist-name">${esc(r.name)}</span><div class="ov-dist-track"><i style="width:${r.calls/max*100}%"></i></div><b>${r.calls.toLocaleString('zh-CN')}</b></div>`).join('')}</div></div>`;
}
function overviewAnalyticsPanel(){
 const tabs=OVERVIEW_ANALYSIS_TABS.map(([key,label])=>`<button type="button" data-live="overview-analysis-tab" data-tab="${key}" aria-pressed="${overviewAnalysisTab===key}">${label}</button>`).join('');
 const calls=overviewAnalysisTab.startsWith('calls-');
 return `<section class="ov-analysis" data-analysis-tab="${overviewAnalysisTab}" aria-labelledby="ov-analysis-title"><div class="ov-analysis-head"><h2 id="ov-analysis-title">${ico('clock')}模型数据分析</h2><div class="ov-analysis-tabs" role="group" aria-label="模型数据分析视图">${tabs}</div></div><div class="ov-analysis-body" data-overview-analysis${calls?' hidden':''}></div>${calls?`<div class="ov-calls-body">${overviewCallsPanel()}</div>`:''}</section>`;
}
function personalHomeContent(){
  const credit=paidCredit?.enabled?paidCredit:personalPilot?.enabled?personalPilot:null;
  const base=credit?.base_url,keys=(credit?.keys||[]).filter(k=>!k.revoked_at);
  const available=overviewAvailable();
  const tab=(name,label)=>`<button type="button" class="ph-link" data-live="personal-tab" data-tab="${name}">${label}${ico('arrow-right')}</button>`;
  if(employeeApi)return `<section class="personal-home" data-compact-section="${personalCompactViews.home}" aria-labelledby="ph-title">
    <h1 id="ph-title">概览</h1>
    <section class="ph-balance" aria-label="公司分配额度">
      <div class="ph-balance-main"><span>公司可用额度</span><strong>${available===null?'—':personalMoney(available)}</strong><p>${available===null?'额度暂未加载，请刷新重试。':'公司统一分配，调用从公司额度扣除'}</p></div>
      <div class="ph-spent"><span>累计消费</span><b>${personalBilling?personalMoney(personalBilling.total_spent_fen):'—'}</b></div>
    </section>
    <section class="ph-connect" aria-labelledby="ph-connect-title"><div class="ph-section-head"><h2 id="ph-connect-title">API 接入</h2><a class="ph-link" href="#docs">接入文档${ico('arrow-up-right')}</a></div>
      ${base?`<div class="ph-endpoint"><span>API 地址</span><code>${esc(base)}</code><button type="button" class="ph-copy" data-live="copy-text" data-text="${esc(base)}" aria-label="复制 API 地址">${ico('copy')}<span>复制</span></button></div><div class="ph-key-row"><span>${keys.length?`${keys.length} 枚有效密钥`:'创建密钥，开始第一次调用'}</span>${tab('keys',keys.length?'管理密钥':'创建密钥')}</div>`:`<p class="ph-unavailable">公司尚未分配 API 额度，请联系老板开通。</p>`}
    </section>
  </section>`;
  return `<section class="personal-home pd-overview-home" data-compact-section="${personalCompactViews.home}" aria-label="工作台概览">
    ${compactSections('home',[['trends','每日用量'],['activity','使用状态']])}
    ${overviewHeader(available)}
    ${overviewAnalyticsPanel()}
    <div class="pd-strip"><span class="pd-live"><i></i>${paidCredit?.enabled?'网关正常':'付费通道待开放'}</span><span>默认线路 <b>KerAPI</b></span><span>当前时段 <b>${personalPricePeriod==='peak'?'高峰':'空闲'}</b></span><span>所有模型共用 <b>同一额度池</b></span><span><a class="ph-link" href="#personal/connect/all" data-live="connect-unified">生成 Key</a>${companyEmployeeUi()?'':` · <a class="ph-link" href="#billing/personal">充值</a>`}</span></div>
  </section>`;
}
function overviewContent(){
  if(!panelOrg)return personalHomeContent();
const d=overviewData(),tabLink=(tab,text,cls='')=>panelOrg?`<button type="button" class="${cls}" data-live="org-tab" data-tab="${tab}">${text}</button>`:`<button type="button" class="${cls}" data-live="personal-tab" data-tab="${tab}">${text}</button>`;
  const days=Array.from({length:14},(_,i)=>new Date(Date.now()+8*3600000-(13-i)*86400000).toISOString().slice(0,10)),week=days.slice(-7);
  const total=day=>d.daily.filter(x=>x.day===day).reduce((n,x)=>n+Number(x.yuan),0),burn=week.reduce((n,day)=>n+total(day),0)/7,left=d.balance!==null&&burn>0?Math.floor(d.balance/burn):null;
  const modelIds=[...new Set(d.daily.map(x=>x.model_id))],palette=['#8e2deb','#17a673','#f58d09','#2f7de1','#e0457b','#5b6478'],color=id=>palette[modelIds.indexOf(id)%palette.length],max=Math.max(...days.map(total),0.000001);
  const bars=days.map(day=>`<div class="team-bar" title="${day} · ${employeeYuan(total(day))}">${d.daily.filter(x=>x.day===day).map(x=>`<i style="height:${Math.max(Number(x.yuan)/max*100,Number(x.yuan)>0?2:0)}%;background:${color(x.model_id)}" title="${esc(x.model_id)} · ${employeeYuan(x.yuan)} · ${x.calls} 次"></i>`).join('')}<small>${day.slice(5)}</small></div>`).join('');
  const recharge=d.action==='recharge'&&(panelOrg||personalBilling?.payments_enabled)?`<a class="overview-primary" href="${panelOrg?'#billing/organization/'+esc(panelOrg.organization.id):'#billing/personal'}">${ico('server')} 充值</a>`:'';
  // 个人账户：已充值显示红绿条，未充值显示「待充值」引导，去掉复杂标签。
  const isPersonalEmpty=!panelOrg&&!creditActive()&&!(personalBilling?.credit_split&&BigInt(personalBilling.credit_split.remaining_fen||0)>0);
  const personalEmpty=`<div class="overview-empty-state"><p>还没有可用额度。充值后这里会显示你的累计实付进度；使用促销码时，不同模型会按各自折扣显示可实际使用的额度。</p><a class="overview-primary" href="#billing/personal">${ico('server')} 去充值</a></div>`;
  const hero=`<section class="overview-hero"><div class="overview-balance"><span>${d.title}</span><strong>${d.balance===null?'未开通':'¥'+d.balance.toFixed(2)}</strong><small>${isPersonalEmpty?'待充值 · 充值后按官价使用':left===null?d.note:`按近 7 天消费，预计可用 ${left.toLocaleString('zh-CN')} 天 · ${d.note}`}</small></div>${isPersonalEmpty?personalEmpty:creditBarBlock()}<div class="overview-figures">${d.figures.map(([k,v])=>`<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>${isPersonalEmpty?'':recharge}</section>`;
  const trend=`<section class="personal-pilot-log"><div class="personal-section-title"><h2>消费趋势</h2><span>最近 14 天 · 按模型</span></div>${d.daily.length?`<div class="team-bars">${bars}</div><div class="chart-legend trend-legend">${modelIds.map(id=>`<span><i class="team-dot" style="background:${color(id)}"></i>${esc(id)}</span>`).join('')}</div>`:`<div class="overview-empty"><p>还没有消费记录。生成 Key 并发起第一次调用后，这里会显示真实消费。</p>${tabLink('keys','去生成 Key')}</div>`}</section>`;
  const credit=creditActive(),base=credit?employeeCredit.base_url:paidCredit?.enabled?paidCredit.base_url:(!panelOrg&&personalPilot?.enabled?personalPilot.base_url:null),keyCount=credit?(employeeCredit.keys||[]).filter(k=>!k.revoked_at).length:paidCredit?.enabled?(paidCredit.keys||[]).filter(k=>!k.revoked_at).length:(!panelOrg&&personalPilot?.enabled?(personalPilot.keys||[]).filter(k=>!k.revoked_at).length:0),sampleModel=credit?employeeCredit.model_ids?.[0]:paidCredit?.enabled?paidCredit.models?.[0]?.id:(!panelOrg?personalPilot?.model_ids?.[0]:null);
  const sample=base&&sampleModel?`curl ${base}/chat/completions -H "Authorization: Bearer 你的Key" -H "Content-Type: application/json" -d '{"model":"${sampleModel}","messages":[{"role":"user","content":"你好"}]}'`:'';
  const connect=`<section class="personal-pilot-log overview-connect"><div class="personal-section-title"><h2>快速接入</h2></div>${base?`<div class="overview-row"><div><small>接入地址</small><code>${esc(base)}</code></div><button type="button" data-live="copy-text" data-text="${esc(base)}">复制</button></div><div class="overview-row"><div><small>我的 Key</small><b>${keyCount} 枚有效</b></div>${tabLink('keys',keyCount?'管理':'生成')}</div><div class="overview-row"><div><small>调用示例</small><code class="overview-sample">${esc(sample)}</code></div><button type="button" data-live="copy-text" data-text="${esc(sample)}">复制</button></div>`:`<p class="personal-model-empty">${employeeCredit?.enabled&&!panelOrg?`你有 <a href="#personal/keys">${esc(employeeCredit.organization_name)}</a> 的公司额度，请在工作台生成 Key 后调用。`:'当前账号尚未开通调用。'}</p>`}</section>`;
  const catalog=personalCatalog(),inUse=catalog.filter(m=>d.used.includes(m.id));
  const modelsCta=`<section class="overview-models-cta"><div><b>${ico('layers')} ${inUse.length?`我在用 ${inUse.length} 个模型`:'模型与价格'}</b><p>${inUse.length?'详细型号、延迟与接入配置在「模型」页。':'在「模型」页查看可用型号、价格与接入配置。'}</p></div>${tabLink('models','打开模型页')}</section>`;
  const attention=`<section class="personal-pilot-log overview-attention"><div class="personal-section-title"><h2>需要处理</h2></div>${d.attention.length?`<ul>${d.attention.map(x=>`<li>${x}</li>`).join('')}</ul>`:'<p class="personal-model-empty">暂无需要处理的事项。</p>'}</section>`;
  if(panelOrg?.permissions?.manager&&creditActive()&&teamUsage)return managerOverview(hero,trend,connect,attention);
  return `<div class="overview-page">${hero}<div class="overview-grid">${trend}${connect}${attention}${modelsCta}</div></div>`;
 }
 function personalDashboardContent(){
  if(personalTab==='overview')return overviewContent();
  if(personalTab==='usage'&&!panelOrg&&!creditActive())return personalUsageContent();
  if(personalTab==='compare')return comparePanel();
  if(personalTab==='models'&&!panelOrg)return personalModelsContent();
  if(personalTab==='connect'&&!panelOrg)return personalConnectContent();
  if(personalTab==='keys'&&!panelOrg&&(employeeApi||paidCredit?.enabled||paidCredit?.keys?.length||paidCredit&&!personalPilot?.enabled))return personalApiContent();
  if(personalTab==='models')return `<section class="personal-state-panel"><h2>模型与价格</h2><p>在模型广场查看已发布的模型、能力和价格。</p><a class="live-button primary" href="#market">查看模型广场</a></section>`;
  if(personalTab==='keys'){
   if(panelOrg&&!creditActive()&&paidCredit)return paidKeyPanel();
   if(panelOrg)return `<section class="personal-state-panel"><span class="live-eyebrow">API KEYS / 密钥</span><h2>公司额度还没有开通</h2><p>这个企业开通公司额度后，员工可以在这里生成自己的 Key，调用费用从公司额度扣除。</p></section>`;
   if(!personalPilot?.enabled)return `<section class="personal-state-panel personal-keys-guide"><span class="live-eyebrow">API KEYS / 密钥</span><h2>个人 API Key 即将开放</h2><p>模型调用正在做最后的供应、计费和付款验收。开放后，你可以在这里生成 Key，接入 Cursor、Claude Code 等工具。</p><div class="keys-guide-grid"><article><b>${ico('layers')} 现在可以</b><p><a href="#market">在模型广场看模型和价格</a>，或<a href="#support">提交工单</a>告诉我们你想用的模型。</p></article><article><b>${ico('building-2')} 如果你是企业员工</b><p>请公司管理者发邀请链接。加入后用公司额度生成 Key，不需要个人充值。</p></article><article><b>${ico('command')} 开放之后</b><p>先充值，再回到这里生成 Key，按实际用量扣费。</p></article></div></section>`;
   const keys=personalPilot.keys||[];
   return `<section class="personal-state-panel personal-pilot-keys"><span class="live-eyebrow">REAL PILOT / 限量测试</span><h2>创建自己的平台测试 Key</h2><p>每枚 Key 只用于选定的 DeepSeek 型号。每天最多 ${personalPilot.daily_limit} 次，今天已用 ${personalPilot.calls_today} 次；实际请求消耗我们的上游测试额度，不扣你的余额。当前只支持非流式纯文本，最多输入 4000 字符、输出 256 Token。</p><div class="pilot-key-setup"><div><small>接入地址</small><code>${esc(personalPilot.base_url)}</code></div><div><small>可选模型</small><code>${personalPilot.model_ids.map(esc).join(' / ')}</code></div></div><button class="personal-key-button personal-key-button-active" type="button" data-live="pilot-create">${ico('command')} 创建测试 Key</button><div class="pilot-key-list">${keys.length?keys.map(k=>`<div><span><b>${esc(k.label)}</b><small>尾号 ${esc(k.key_hint)} · ${esc(modelIntentNames[k.model_id]||k.model_id)} · ${k.revoked_at?'已停用':'可调用'}</small></span>${k.revoked_at?'':`<button type="button" data-live="pilot-revoke" data-id="${esc(k.id)}">停用</button>`}</div>`).join(''):'<p>尚未创建测试 Key。</p>'}</div><p>Key 只在创建时显示一次；请妥善保存。上游 DeepSeek Key 不会交付给你或出现在网页源代码里。</p></section>`;
  }
  if(!creditActive()&&paidCredit)return paidUsagePanel();
  if(personalPilot?.enabled||!(personalBilling?.usage_by_model||[]).length)return personalPilotUsage();
  const entries=(personalBilling?.entries||[]).slice(0,8);
  const usageViews=[['models','模型用量'],['ledger','资金流水'],['recent','最近调用']];
  return tabbedPage('personal-usage',usageViews,pageView('personal-usage',usageViews)==='recent'?personalRecent():pageView('personal-usage',usageViews)==='ledger'?`<section class="personal-ledger"><div class="personal-section-title"><h2>资金流水</h2><a href="#billing/personal">查看全部 ${ico('arrow-right')}</a></div>${entries.length?`<div class="personal-table-wrap"><table><thead><tr><th>时间</th><th>事项</th><th>金额</th><th>结余</th></tr></thead><tbody>${entries.map(e=>`<tr><td>${new Date(e.created_at).toLocaleString('zh-CN')}</td><td>${esc(({recharge:'充值',usage:'模型使用',refund:'退款',reversal:'冲正'}[e.kind]||'资金变动'))}</td><td>${personalMoney(e.amount_fen)}</td><td>${personalMoney(e.balance_after_fen)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="personal-empty-ledger">暂无真实资金流水。</p>'}</section>`:modelUsagePanel('personal',personalBilling?.usage_by_model||[]));
 }
