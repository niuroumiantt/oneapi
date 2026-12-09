 let personalUsagePeriod='month',personalUsageView='models',personalUsagePage=0,personalUsageRequest=0,personalUsageState=null;
 let personalUsageKey=null,openKeyFromUsage='';
 for(const query of ['(max-width:700px)','(max-height:679px)'])window.matchMedia(query).addEventListener('change',()=>{if(personalTab==='usage'&&!panelOrg){personalUsagePage=0;if(personalUsageView==='calls')loadPersonalCalls();else updatePersonalDashboard();}});
 async function loadPersonalUsage(redraw=true){
  if(personalUsageView==='calls')loadPersonalCalls();
  const owner=me?.user?.id,period=personalUsagePeriod,request=++personalUsageRequest;
  personalUsageState={owner,period,loading:true};
  if(redraw)updatePersonalDashboard();
  try{
   const data=await api('/api/customer-credit/usage?period='+period);
   if(request===personalUsageRequest&&owner===me?.user?.id)personalUsageState={owner,period,data};
  }catch(error){if(request===personalUsageRequest&&owner===me?.user?.id)personalUsageState={owner,period,error:'用量暂时无法加载，请重试。'};}
  if(redraw&&request===personalUsageRequest&&personalTab==='usage'&&!panelOrg)updatePersonalDashboard();
 }
 let personalCallsState=null,personalCallsRequest=0,personalCallsPageSize=20;
 async function loadPersonalCalls(){
  const owner=me?.user?.id,period=personalUsagePeriod,page=personalUsagePage,size=personalCallsPageSize,key=personalTab==='usage'?personalUsageKey?.id:undefined,request=++personalCallsRequest;
  personalCallsState={owner,period,page,size,key,loading:true};updatePersonalDashboard();
  try{const data=await api(`/api/customer-credit/usage/calls?period=${period}&page=${page}&size=${size}${key?'&key_id='+encodeURIComponent(key):''}`);if(request===personalCallsRequest&&owner===me?.user?.id)personalCallsState={owner,period,page,size,key,data};}
  catch(error){if(request===personalCallsRequest)personalCallsState={owner,period,page,size,key,error:true};}
  if(request===personalCallsRequest&&!panelOrg&&(personalTab==='usage'||personalTab==='overview'))updatePersonalDashboard();
 }
 function personalCallContent(){
  const state=personalCallsState?.owner===me?.user?.id&&personalCallsState.period===personalUsagePeriod&&personalCallsState.page===personalUsagePage&&personalCallsState.size===personalCallsPageSize&&personalCallsState.key===personalUsageKey?.id?personalCallsState:null,data=state?.data;
  if(state?.error)return '<div class="pu-empty" role="alert"><p>调用明细暂时无法加载。</p><button type="button" data-live="usage-calls-retry">重新加载</button></div>';
  if(!data)return '<div class="pu-empty" role="status">正在加载调用明细…</div>';
  const labels={pending:'调用中',awaiting_bill:'待结算',settled:'已结算',failed:'失败 · 未扣费'},count=n=>n===null?'—':BigInt(n||0).toLocaleString('zh-CN');
  const fmtMult=v=>{const n=Number(v);return Number.isFinite(n)&&n>0?n.toFixed(2).replace(/\.00$/,'').replace(/0$/,'')+'x':'—';};
  const rows=data.items.map(row=>{
   const status=labels[row.status]||row.status;
   const when=new Date(row.created_at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).replace(/\//g,'-');
   const cached=row.cached_input_tokens!=null&&BigInt(row.cached_input_tokens||0)>0n?` · 缓存 ${count(row.cached_input_tokens)}`:'';
   const credit=fmtMult(row.credit_multiplier),charge=fmtMult(row.charge_multiplier);
   const mult=charge!=='—'&&charge!==credit?`${credit}/${charge}`:credit;
   const fee=row.status==='settled'?personalMoney(row.cash_fen):row.status==='failed'?'¥0.00':'待结算';
   const fund=(row.funding_label||'官价').replace(/\s+/g,' ').trim();
   return `<tr><td class="pu-call-time"><time datetime="${esc(row.created_at)}">${when}</time><span>${esc(status)}</span></td><td class="pu-call-model"><strong>${esc(row.model_name)}</strong><span>${esc(row.key_hint)}</span></td><td>${esc(row.client||'—')}</td><td class="pu-call-tokens">${count(row.input_tokens)} / ${count(row.output_tokens)}${cached}</td><td class="pu-call-fund" title="${esc(fund)}">${esc(fund)}</td><td>${esc(mult)}</td><td><strong>${fee}</strong></td></tr>`;
  }).join('');
  return `${rows?`<div class="pu-call-scroll"><table class="pu-table pu-call-table" data-nosort><thead><tr><th>时间</th><th>模型 / Key</th><th>来源</th><th>输入 / 输出</th><th>资金 / 码</th><th>倍率</th><th>费用</th></tr></thead><tbody>${rows}</tbody></table></div>`:'<div class="pu-empty"><h2>这个时段还没有调用记录</h2></div>'}<nav class="pu-pages" aria-label="调用明细分页"><label>每页 <select data-usage-page-size aria-label="每页调用明细条数">${[20,50,100].map(size=>`<option value="${size}" ${personalCallsPageSize===size?'selected':''}>${size}</option>`).join('')}</select> 条</label><button type="button" data-live="usage-page" data-page="${personalUsagePage-1}" aria-label="上一页" ${personalUsagePage===0?'disabled':''}>${ico('chevron-left')}</button><span>第 ${personalUsagePage+1} 页</span><button type="button" data-live="usage-page" data-page="${personalUsagePage+1}" aria-label="下一页" ${data.has_more?'':'disabled'}>${ico('chevron-right')}</button></nav>`;
 }
 function personalUsageContent(){
  const state=personalUsageState?.owner===me?.user?.id&&personalUsageState.period===personalUsagePeriod?personalUsageState:null;
  const data=state?.data,rows=data?.[personalUsageView]||[],pageSize=window.innerWidth<=700||window.innerHeight<680?3:5,pages=Math.max(1,Math.ceil(rows.length/pageSize)),page=Math.min(personalUsagePage,pages-1);
  const count=n=>BigInt(n||0).toLocaleString('zh-CN'),money=n=>{const v=BigInt(n||0);return '¥'+(v/100n).toLocaleString('zh-CN')+'.'+String(v%100n).padStart(2,'0');};
  const filter=personalUsageView==='calls'&&typeof personalUsageKey!=='undefined'?personalUsageKey:null;
  const totals=filter?null:data?.totals;
  const content=personalUsageView==='calls'?personalCallContent():state?.error?`<div class="pu-empty" role="alert"><p>${state.error}</p><button type="button" data-live="usage-refresh">重新加载</button></div>`:!data?'<div class="pu-empty" role="status">正在加载用量…</div>':!rows.length?'<div class="pu-empty"><h2>这个时段还没有调用记录</h2><p>发起调用后，这里会显示模型和 Key 的用量。</p><a href="#personal/models">我的模型 '+ico('arrow-right')+'</a></div>':`<table class="pu-table" data-nosort><thead><tr><th>${personalUsageView==='models'?'模型':'API Key'}</th><th>输入 Token</th><th>输出 Token</th><th>费用</th></tr></thead><tbody>${rows.slice(page*pageSize,(page+1)*pageSize).map(row=>`<tr><td>${personalUsageView==='keys'?`<a class="pu-key-link" href="#personal/keys" data-live="usage-key-open" data-id="${esc(row.id)}" title="在管理 Key 中查看这把 Key">${ico('key-round')}<strong>${esc(row.name)}</strong></a><small>•••• ${esc(row.key_hint)}${row.revoked_at?' · 已停用':''}</small>`:`<strong>${esc(row.name)}</strong>`}</td><td>${count(row.input_tokens)}</td><td>${count(row.output_tokens)}</td><td>${money(row.cash_fen)}</td></tr>`).join('')}</tbody></table>`;
  return `<section class="personal-api personal-usage" aria-labelledby="pu-title"><header class="pu-heading"><h1 id="pu-title">API 密钥用量</h1><select data-usage-period aria-label="用量时间范围">${[['month','本月'],['week','最近 7 天'],['all','累计']].map(([value,label])=>`<option value="${value}" ${value===personalUsagePeriod?'selected':''}>${label}</option>`).join('')}</select></header><div class="pu-summary">${totals?`<span>总用量 <b>${count(BigInt(totals.input_tokens||0)+BigInt(totals.output_tokens||0))}</b> Token</span><span>费用 <b>${money(totals.cash_fen)}</b></span>`:'<span>API 调用用量</span>'}</div><nav class="pu-tabs" aria-label="用量分组"><button type="button" data-live="usage-view" data-usage-view="models" aria-pressed="${personalUsageView==='models'}">按模型</button><button type="button" data-live="usage-view" data-usage-view="keys" aria-pressed="${personalUsageView==='keys'}">按 Key</button><button type="button" data-live="usage-view" data-usage-view="calls" aria-pressed="${personalUsageView==='calls'}">调用明细</button></nav>${filter?`<div class="ak-usage-filter"><span>Key · <b>${esc(filter.label)}</b> · 尾号 ${esc(filter.key_hint)}</span><button type="button" data-live="usage-key-clear">显示全部 Key</button></div>`:''}<div class="pu-results" aria-live="polite">${content}</div><footer class="pu-foot"><p>${companyEmployeeUi()?'费用为已结算的公司额度消耗。':'费用为已结算实付消耗，赠送额度不计入。'}${Number(totals?.unsettled_calls||0)>0?` ${count(totals.unsettled_calls)} 次调用待结算。`:''}</p>${personalUsageView!=='calls'&&pages>1?`<nav class="pu-pages" aria-label="用量分页"><button type="button" data-live="usage-page" data-page="${page-1}" aria-label="上一页" ${page===0?'disabled':''}>${ico('chevron-left')}</button><span>${page+1} / ${pages}</span><button type="button" data-live="usage-page" data-page="${page+1}" aria-label="下一页" ${page===pages-1?'disabled':''}>${ico('chevron-right')}</button></nav>`:''}</footer></section>`;
 }
 function paidUsagePanel(){return `${purchaseEntry('usage')}<section class="personal-ledger"><h2>付费调用用量</h2><p>按调用时官网价格计量；实付款消耗按购买批次折算。没有可靠用量的请求暂时预留，不按估算强制扣费。</p><div class="personal-table-wrap"><table><thead><tr><th>时间</th><th>模型</th><th>输入 / 输出 Token</th><th>官价额度（元）</th><th>状态</th></tr></thead><tbody>${paidCredit.calls.map(c=>`<tr><td>${new Date(c.created_at).toLocaleString('zh-CN')}</td><td>${esc(c.model_id)}</td><td>${c.input_tokens??'—'} / ${c.output_tokens??'—'}</td><td>${c.charged_yuan==null?'待结算':Number(c.charged_yuan).toFixed(6)}</td><td>${esc({settled:'已结算',pending:'调用中',awaiting_bill:'等待用量',failed:'未扣费'}[c.status])}</td></tr>`).join('')}</tbody></table></div></section>`;}
