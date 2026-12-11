 const AGENT_TOOLS=[
  {id:'workbuddy',name:'WorkBuddy',base:'接口地址',key:'API Key',model:'模型名称',steps:['打开 头像 → 系统设置 → 模型，添加模型。','供应商选“自定义 / Custom”，填入下面三项，点“测试连接”。','让 Agent 操作文件时打开“工具调用”，最大输出 Token 不要超过 32768。']},
  {id:'qoder',name:'Qoder',base:'接口地址（Base URL）',key:'API Key',model:'Model ID',steps:['打开 设置 → 模型 → 添加模型。','供应商的“自定义”分组选 OpenAI Compatible，类型选 Chat Completions API。','填入下面三项，点“校验并添加模型”。Model ID 添加后不能修改。']},
  {id:'trae',name:'Trae',base:'自定义请求地址',key:'API 密钥',model:'模型 ID',steps:['打开 设置 → 模型 → 添加模型，选“自定义模型”。','API 格式选“OpenAI Chat Completions”，关闭“完整 URL”开关。','填入下面三项，点“添加模型”，Trae 会自动检测连接。']},
  {id:'cursor',name:'Cursor',base:'Override OpenAI Base URL',key:'OpenAI API Key',model:'Custom Model',steps:['打开 Cursor Settings → Models → API Keys。','打开 OpenAI API Key 和 Override OpenAI Base URL 两个开关，分别填入 Key 和地址。','点 Add Custom Model，添加下面的模型名称。'],note:'Cursor 自定义地址一般需要付费方案，开启后其他 OpenAI 模型的请求也会发到这里。有用户反映 Agent 模式不能使用自定义模型，Ask 模式可用。'},
  {id:'cline',name:'Cline',base:'Base URL',key:'API Key',model:'Model ID',steps:['在 VS Code 打开 Cline 设置（⚙）。','API Provider 选 OpenAI Compatible，填入下面三项。','在 Model Configuration 把 Max Output Tokens 设为不超过 32768。']},
  {id:'roo',name:'Roo Code',base:'Base URL',key:'API Key',model:'Model',steps:['在 VS Code 打开 Roo Code 设置。','API Provider 选 OpenAI Compatible，填入下面三项。','把最大输出 Token 设为不超过 32768。']},
  {id:'opencode',name:'OpenCode',base:'baseURL',key:'apiKey',model:'models',steps:['把下面的配置写入 ~/.config/opencode/opencode.json，不要提交到代码仓库。','在 OpenCode 里运行 /models，选择 semifly 下的模型。'],snippet:(b,k,m)=>{const j=JSON.stringify;return `{\n  "$schema": "https://opencode.ai/config.json",\n  "provider": { "semifly": {\n    "npm": "@ai-sdk/openai-compatible",\n    "name": "Semifly",\n    "options": { "baseURL": ${j(b)}, "apiKey": ${j(k)} },\n    "models": { ${j(m)}: { "name": ${j(m)}, "limit": { "context": 128000, "output": 32768 } } }\n  } }\n}`;}},
  {id:'api',name:'不用 Agent · 直接调用 API（curl / Python / Node）',base:'Base URL',key:'API Key',model:'Model',steps:['按 OpenAI Chat Completions 格式请求 接口地址 + /chat/completions，地址已包含 /v1。','请求头带 Authorization: Bearer 你的 Key；model 填下面的模型名称。','在“curl / Python / Node”页复制示例代码，替换 Key 后即可运行。','建议在请求头加 X-Semifly-Client: 你的脚本名，管理者就能看出调用来自哪里。中文名请先做 URL 编码。'],examples:true},
  {id:'other',name:'自建 Agent / 其他 OpenAI 兼容工具',base:'Base URL',key:'API Key',model:'Model',steps:['在工具或自建 Agent 里选择“OpenAI 兼容”或“自定义接口”。','填入下面三项。地址已包含 /v1，不要再追加。','自建 Agent 请在请求头加 X-Semifly-Client: 你的 Agent 名，管理者就能看出调用来自哪里。中文名请先做 URL 编码。','需要工具调用（function calling）时用 tools 参数；单次输出不超过 32768 Token。'],examples:true},
  {id:'claude-code',name:'Claude Code',unsupported:'Claude Code 需要 Anthropic Messages 接口（/v1/messages）。Semifly 目前只提供 OpenAI Chat Completions，暂时不能直接接入。'},
  {id:'codex',name:'Codex',unsupported:'Codex 的自定义服务商只支持 Responses API（/v1/responses）。Semifly 目前只提供 OpenAI Chat Completions，暂时不能直接接入。'}
 ];
 const agentTool=()=>AGENT_TOOLS.find(t=>t.id===agentToolId)||AGENT_TOOLS[0];
 const agentToolSelect=()=>{const option=t=>`<option value="${t.id}"${t.id===agentTool().id?' selected':''}>${esc(t.name)}</option>`;return `<select data-agent-tool aria-label="选择接入工具">${AGENT_TOOLS.filter(t=>!t.unsupported).map(option).join('')}<optgroup label="暂不支持">${AGENT_TOOLS.filter(t=>t.unsupported).map(option).join('')}</optgroup></select>`;};
 const agentToolHint=()=>agentTool().unsupported||agentTool().steps.slice(0,2).join(' ');
 const agentToolTitle=()=>{const t=agentTool();return t.unsupported?`${t.name} 暂不支持接入：`:t.id==='other'?'在自建 Agent 或其他兼容工具中使用此 API 的方法：':t.id==='api'?'不用 Agent，直接调用此 API 的方法：':`在 ${t.name} 智能体中使用此 API 的方法：`;};
 const labelEm=(...labels)=>(Math.max(...labels.map(t=>[...String(t||'')].reduce((n,c)=>n+(/[\u2e80-\uffff]/.test(c)?1:.56),0)))+.8).toFixed(1);
 // 工作台各页固定在一屏内，内容多时用这组标签切换视角。
 const pageViews={};
 const pageView=(group,items)=>items.some(([key])=>key===pageViews[group])?pageViews[group]:items[0][0];
 const pageTabs=(group,items)=>`<div class="pc-view-tabs" role="tablist">${items.map(([key,label])=>`<button type="button" role="tab" aria-selected="${pageView(group,items)===key}" class="${pageView(group,items)===key?'active':''}" data-live="page-view" data-group="${group}" data-page-view="${key}">${label}</button>`).join('')}</div>`;
 // 长表格按当前窗口能放下的行数分页，不在页面里滚动。
 const pageSize=()=>Math.max(5,Math.floor((window.innerHeight-270)/44));
 function pagedRows(group,items){
  const size=pageSize(),pages=Math.max(1,Math.ceil(items.length/size)),page=Math.min(pages,Math.max(1,pageViews[group+':page']||1));
  const turn=(label,target,off)=>`<button type="button" ${off?'disabled':''} data-live="page-turn" data-group="${group}" data-page="${target}">${label}</button>`;
  return {items,pager:pages>1?`<div class="pc-pager" data-pager="${group}" data-page="${page}" data-size="${size}">${turn('上一页',page-1,page<=1)}<span>第 ${page} / ${pages} 页 · 共 ${items.length} 条</span>${turn('下一页',page+1,page>=pages)}</div>`:''};
 }
 const tabbedPage=(group,items,body)=>`<section class="pc-tab-page">${pageTabs(group,items)}<div class="pc-tab-body">${body}</div></section>`;
 function warmOrg(orgId){
  setTimeout(()=>{
   if(lastOrg?.organization?.id!==orgId)return;
   const redraw=()=>{if(panelOrg&&lastOrg?.organization?.id===orgId&&['support','settings'].includes(orgTab))organizationV2(lastOrg);};
   loadPanelData('tickets','/api/support/tickets',redraw);loadPanelData('answers','/api/support/answers',redraw);loadPanelData('sessions','/api/auth/list-sessions',redraw);
   if(lastOrg.permissions?.manager&&!(lastOrgBilling?.id===orgId&&Date.now()-lastOrgBilling.at<orgFreshMs))api('/api/billing/organizations/'+encodeURIComponent(orgId)).then(data=>{lastOrgBilling={id:orgId,data,at:Date.now()};}).catch(()=>{});
  },300);
 }
 const healthBar=()=>{const t=modelHealthAt?new Date(modelHealthAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'';return `<span class="health-bar">${modelHealthLoading?'正在实测…':t?`实测于 ${t} · 每 10 分钟自动更新`:'尚未实测'}<button type="button" class="health-refresh" data-live="health-refresh" ${modelHealthLoading?'disabled':''}>${ico('clock')} 立即实测</button></span>`;};
 function loadModelHealth(redraw){
  if(!creditActive()||modelHealthLoading||Date.now()-modelHealthTried<5*60000)return;
  modelHealthLoading=true;modelHealthTried=Date.now();
  api('/api/employee-credit/model-health').then(r=>{modelHealth=new Map(r.models.map(m=>[m.model_id,m]));modelHealthAt=Date.parse(r.checked_at)||Date.now();}).catch(()=>{}).finally(()=>{modelHealthLoading=false;redraw();});
 }
 function msTime(value){
  if(!value)return '—';const d=new Date(value),p=Object.fromEntries(new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(d).map(x=>[x.type,x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}.${String(d.getMilliseconds()).padStart(3,'0')}`;
 }
 function connectedFor(from,to){
  const ms=Math.max(0,(to?Date.parse(to):Date.now())-Date.parse(from)),d=Math.floor(ms/86400000),h=Math.floor(ms%86400000/3600000),m=Math.floor(ms%3600000/60000);
  return d?`${d} 天 ${h} 小时`:h?`${h} 小时 ${m} 分`:`${m} 分钟`;
 }
 function usageShare(used,granted){
  const g=Number(granted),u=Number(used),pct=g>0?Math.min(100,u/g*100):0;
  return {pct,tone:pct>=90?'high':pct>=60?'mid':'low',label:u>0&&pct<0.1?'<0.1':pct.toFixed(pct<10?1:0)};
 }
 const usageMeter=(used,granted)=>{const x=usageShare(used,granted);return `<span class="usage-meter ${x.tone}" title="已用 ${x.label}%"><i style="width:${x.pct.toFixed(2)}%"></i></span>`;};
 const usagePct=(used,granted)=>`<b class="usage-pct">${usageShare(used,granted).label}%</b>`;
 const usageBar=(used,granted)=>usageMeter(used,granted)+usagePct(used,granted);
 const yuan2=v=>{const n=Number(v||0);return n>0&&n<0.01?'<¥0.01':'¥'+truncYuan(n);};
 const rolePill=role=>{const manager=['owner','admin','billing'].includes(role);return `<span class="role-pill ${manager?'manager':''}">${customerRoles[role]||'企业成员'}</span>`;};
 const LIVE_MS=5*60*1000;
 const isLive=(lastAt,active)=>Number(active)>0||(lastAt&&Date.now()-Date.parse(lastAt)<LIVE_MS);
 const liveDot=(on,label='使用中')=>on?`<span class="live-dot" title="进行中或 5 分钟内有调用"><i></i>${label}</span>`:'';
 // Average per minute over the last 24 hours, the same definition KerAPI uses.
 const perMinute=(value,minutes=1440)=>{const v=Number(value||0)/minutes;return v===0?'0':v<0.01?'<0.01':v<10?v.toFixed(2):Math.round(v).toLocaleString('zh-CN');};
 const loadCell=x=>`<td class="load-cell" data-sort="${Number(x.calls_24h||0)}" title="最近 24 小时：${Number(x.calls_24h||0)} 次调用，${Number(x.tokens_24h||0).toLocaleString('zh-CN')} Token；峰值为最忙的一分钟"><b>${perMinute(x.calls_24h)}</b> / ${perMinute(x.tokens_24h)}<small>峰值 ${Number(x.peak_rpm||0)} 次/分</small></td>`;
 function keyTable(keys,{owner=false,action='employee-revoke'}={}){
  if(!keys.length)return '<p class="personal-model-empty">还没有 Key。</p>';
  const manage=action==='team-key-revoke'?'team-key-manage':'employee-key-manage';
  // Stopped or expired keys only take room: hidden until asked for.
  const dead=keys.filter(k=>Boolean(k.revoked_at)||(k.expires_at&&Date.parse(k.expires_at)<=Date.now())).length;
  return `<div class="key-table" data-dead="${dead?'hide':'show'}" data-live-count="${keys.length-dead}">${keys.length>dead?'':'<p class="personal-model-empty key-none">没有有效 Key。</p>'}<div class="personal-table-wrap"><table><thead><tr><th>Key</th>${owner?'<th>员工</th>':''}<th>模型</th><th>已用 / 上限</th><th>状态</th><th>操作</th></tr></thead><tbody>${keys.map(k=>{
   const inactive=Boolean(k.revoked_at)||(k.expires_at&&Date.parse(k.expires_at)<=Date.now());
   return `<tr${inactive?' class="key-dead"':''}><td>${esc(k.label)}<small>••••${esc(k.key_hint)}</small></td>${owner?`<td>${esc(k.owner_name||k.name||k.owner_id)}</td>`:''}<td>${k.model_ids?.length?k.model_ids.map(esc).join('、'):'全部可用模型'}</td><td>${yuan2(k.used_yuan)} / ${k.limit_yuan==null?'共用员工额度':yuan2(k.limit_yuan)}</td><td>${inactive?'已停用或到期':'有效'}</td><td>${inactive?'—':btn('管理',manage,`data-id="${esc(k.id)}"`,'quiet')+' '+btn('停用',action,`data-id="${esc(k.id)}"`,'quiet')}</td></tr>`;
  }).join('')}</tbody></table></div>${dead?`<p class="live-small key-dead-note">已隐藏 ${dead} 个已停用或到期的 Key · <button type="button" class="link-button" data-live="toggle-dead-keys">显示</button></p>`:''}</div>`;
 }
 function memberDetailBody(userId,d){
  const p=lastOrg?.members.find(x=>x.user_id===userId)||{},u=teamUsage?.members.find(x=>x.user_id===userId),index=lastOrg?.members.findIndex(x=>x.user_id===userId)??-1;
  const name=p.name||u?.name||'员工',on=(p.status||u?.status)==='active',fact=(k,v)=>`<div><span>${k}</span><b>${v}</b></div>`,when=v=>v?msTime(v):'—';
  const calls=d?.calls||[],liveKeys=new Set(calls.filter(c=>c.status==='pending'||Date.now()-Date.parse(c.created_at)<LIVE_MS).map(c=>c.key_id));
  const keys=(teamUsage?.keys||[]).filter(k=>k.owner_id===userId).map(k=>liveKeys.has(k.id)?{...k,active_calls:1}:k),state={pending:'进行中',awaiting_bill:'结算中',settled:'已结算',failed:'失败 · 未扣'};
  const liveNow=d?[...(d.models||[]).filter(m=>isLive(m.last_call_at,m.active_calls)).map(m=>m.model_id),...keys.filter(k=>!k.revoked_at&&isLive(k.last_call_at,k.active_calls)).map(k=>'Key '+k.label)]:[];
  const quota=u?`<section class="detail-block"><h3>公司额度</h3><div class="detail-meter">${usageBar(u.spent_yuan,u.granted_yuan)}</div><div class="detail-facts">${fact('总额度',yuan2(u.granted_yuan))}${fact('已用',yuan2(u.spent_yuan))}${fact('结算中',yuan2(u.held_yuan))}${fact('剩余',yuan2(Math.max(0,Number(u.granted_yuan)-Number(u.spent_yuan)-Number(u.held_yuan))))}</div></section>`:'<p class="live-small">这个企业尚未开通公司额度。</p>';
  if(!d)return `<div class="member-detail"><p class="live-small">正在读取 ${esc(name)} 的使用明细…</p>${quota}</div>`;
  const now=`<section class="detail-block detail-now"><h3>此刻 ${liveNow.length?liveDot(true,'正在使用'):'<span class="live-idle">5 分钟内没有调用</span>'}</h3>${liveNow.length?`<p>${liveNow.map(esc).join('、')}</p>`:''}</section>`;
  const models=`<section class="detail-block"><h3>模型 <small>近 30 天</small></h3>${d.models.length?`<div class="personal-table-wrap"><table><thead><tr><th>模型</th><th>调用</th><th>Token</th><th>金额</th><th>RPM / TPM<br><small>24 小时平均</small></th><th>最近使用</th></tr></thead><tbody>${d.models.map(m=>`<tr><td>${isLive(m.last_call_at,m.active_calls)?liveDot(true,''):'<span class="idle-dot"></span>'}${esc(m.model_id)}</td><td>${m.calls}</td><td>${Number(m.tokens).toLocaleString('zh-CN')}</td><td>${yuan2(m.yuan)}</td>${loadCell(m)}<td class="mono">${when(m.last_call_at)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="personal-model-empty">近 30 天没有调用。</p>'}</section>`;
  const clients=`<section class="detail-block"><h3>调用来源 <small>按请求自带的客户端标识识别</small></h3>${d.clients.length?`<div class="detail-sources">${d.clients.map(c=>`<div>${isLive(c.last_call_at)?liveDot(true,''):'<span class="idle-dot"></span>'}<b>${esc(c.client)}</b><small>${c.calls} 次 · ${esc((c.models||[]).join('、'))} · 最近 ${when(c.last_call_at)}</small></div>`).join('')}</div>`:'<p class="personal-model-empty">暂无记录。</p>'}<p class="live-small">“未识别”表示工具用了通用开发包，没有写明自己的名字；自建 Agent 可在请求头加 X-Semifly-Client 自报名称。</p></section>`;
  const callTable=calls.length?`<div class="personal-table-wrap detail-calls"><table><thead><tr><th>时间</th><th>来源</th><th>模型 / Key</th><th>输入 / 输出</th><th>金额</th><th>状态</th>${d.summaries_enabled?'<th>提问摘要</th>':''}</tr></thead><tbody>${calls.map(c=>`<tr><td class="mono">${msTime(c.created_at)}</td><td title="${esc(c.client_detail||'')}">${esc(c.client||'未记录')}</td><td>${esc(c.model_id)}<small>${esc(c.key_label)}</small></td><td>${c.input_tokens??'—'} / ${c.output_tokens??'—'}</td><td>${c.status==='settled'?yuan2(c.charged_yuan):c.status==='failed'?'¥0':'预留 '+yuan2(c.hold_yuan)}</td><td>${c.status==='pending'?liveDot(true,'进行中'):esc(state[c.status]||c.status)}</td>${d.summaries_enabled?`<td class="detail-summary">${esc(c.summary||'—')}</td>`:''}</tr>`).join('')}</tbody></table></div>`:'<p class="personal-model-empty">最近没有调用。</p>';
  const actions=`<div class="detail-actions">${on&&u?btn('调整额度','team-quota',`data-user="${esc(userId)}" data-name="${esc(name)}"`,'quiet'):''}${index>=0?btn('管理身份与部门','edit-member',`data-index="${index}"`,'quiet'):''}</div>`;
  return `<div class="member-detail"><div class="detail-head">${rolePill(p.role||u?.role)}<span class="live-pill ${on?'':'muted'}">${on?'已启用':'已停用'}</span><span>${esc(p.email||u?.email||'')}</span><span>部门：${esc(p.department||u?.department||'')||'未分组'}</span>${p.created_at?`<span>加入于 ${msTime(p.created_at)}</span>`:''}<span class="detail-refresh">每 20 秒自动刷新 · 更新于 ${new Date().toLocaleTimeString('zh-CN',{hourCycle:'h23'})}</span></div>${now}${quota}<section class="detail-block"><h3>近 30 天</h3><div class="detail-facts">${fact('调用',Number(u?.calls_30d||0).toLocaleString('zh-CN'))}${fact('Token',Number(u?.tokens_30d||0).toLocaleString('zh-CN'))}${fact('最近使用',u?.last_call_at?msTime(u.last_call_at):'尚未使用')}${fact('来源',d.clients.length?esc(d.clients.map(c=>c.client).join('、')):'—')}</div></section>${clients}${models}<section class="detail-block"><h3>名下 Key · ${keys.length}</h3>${keyTable(keys,{action:'team-key-revoke'})}</section><section class="detail-block"><h3>最近调用 <small>最近 30 次${d.summaries_enabled?' · 摘要只保留提问前 60 个字':' · 未开启调用摘要'}</small></h3>${callTable}</section>${actions}</div>`;
 }
 function openMemberDetail(userId){
  clearInterval(memberTimer);
  const name=lastOrg?.members.find(x=>x.user_id===userId)?.name||teamUsage?.members.find(x=>x.user_id===userId)?.name||'员工';
  dialog(esc(name)+' · 员工详情',`<div data-member-detail="${esc(userId)}">${memberDetailBody(userId,null)}</div>`);
  const box=()=>document.querySelector(`#config-dialog [data-member-detail="${CSS.escape(userId)}"]`);
  document.querySelector('#config-dialog')?.classList.add('wide-dialog');
  const load=async()=>{const el=box();if(!el||!document.querySelector('#config-dialog')?.open){clearInterval(memberTimer);return;}
   try{const d=await api('/api/employee-credit/team/members/'+encodeURIComponent(userId));const target=box();if(target)target.innerHTML=memberDetailBody(userId,d);}catch(e){const target=box();if(target)target.insertAdjacentHTML('afterbegin',note(e.message,true));clearInterval(memberTimer);}};
  load();memberTimer=setInterval(load,20000);
 }
 function managerOverview(hero,trend,connect,attention){
  const team=teamUsage,share=m=>Number(m.spent_yuan)/Math.max(Number(m.granted_yuan),0.01),tab=(t,text)=>`<button type="button" data-live="org-tab" data-tab="${t}">${text}</button>`;
  const members=team.members.filter(m=>m.status==='active').sort((a,b)=>share(b)-share(a)).slice(0,6);
  const quota=`<section class="personal-pilot-log mgr-quota"><div class="personal-section-title"><h2>员工额度使用</h2>${tab('people','全部员工')}</div><div class="mgr-quota-list">${members.map(m=>`<div class="mgr-quota-row"><span class="mgr-quota-name"><span class="mgr-quota-title"><button type="button" class="member-link" data-live="member-detail" data-user="${esc(m.user_id)}">${esc(m.name)}</button>${rolePill(m.role)}</span><small title="${esc(m.email)}">${esc(m.email)}</small></span><span class="mgr-quota-meter">${usageMeter(m.spent_yuan,m.granted_yuan)}</span>${usagePct(m.spent_yuan,m.granted_yuan)}<span class="mgr-quota-amount">${yuan2(m.spent_yuan)} / ${yuan2(m.granted_yuan)}</span>${btn('调整','team-quota',`data-user="${esc(m.user_id)}" data-name="${esc(m.name)}"`,'quiet')}</div>`).join('')||'<p class="personal-model-empty">暂无员工。</p>'}</div></section>`;
  const routed=employeeCredit.models||[],catalog=personalCatalog(),ids=[...new Set([...routed.map(m=>m.id),...(modelHealth?[...modelHealth.values()].filter(m=>m.status!=='paused').map(m=>m.model_id):[])])];
  const price=id=>{const r=routed.find(m=>m.id===id);return r?`¥${Number(r.input_yuan)} / ¥${Number(r.output_yuan)}`:'—';},name=id=>routed.find(m=>m.id===id)?.name||modelHealth?.get(id)?.name||catalog.find(m=>m.id===id)?.name||id;
  const checked=modelHealthAt?new Date(modelHealthAt).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'';
  const models=`<section class="personal-pilot-log mgr-models"><div class="personal-section-title"><h2>模型状态</h2>${healthBar()}</div><div class="ov-model-cards">${ids.map(id=>{const x=personalModelMeasurement(id);return `<button type="button" class="ov-model-card" data-live="org-tab" data-tab="models" title="${esc(x.time?`实测于 ${x.time}`:'尚无实测结果')} · 点击查看价格与接入"><span class="model-light ${modelLight(x)}" aria-hidden="true"></span><span class="ov-model-name"><b>${esc(name(id))}</b><small>${esc(id)}</small></span><span class="ov-model-state"><b class="personal-status ${x.tone}">${x.status}</b><small>${x.latency}</small></span></button>`;}).join('')||'<p class="personal-model-empty">暂无已接通的模型。</p>'}</div></section>`;
  return `<div class="overview-page mgr-overview">${hero}<div class="mgr-grid"><div class="mgr-col">${trend}${models}</div><div class="mgr-col">${quota}${attention}${connect}</div></div></div>`;
 }
 function overviewData(){
  const credit=creditActive(),team=credit&&panelOrg?.permissions?.manager?teamUsage:null;
  const failedCalls=rows=>rows.filter(c=>c.status==='failed').slice(0,3).map(c=>`<b>${esc(c.model_id)}</b> 调用失败${c.name?' · '+esc(c.name):''} · ${new Date(c.created_at).toLocaleString('zh-CN')}`);
  if(team){
   const t=team.totals,calls=team.models.reduce((n,m)=>n+m.calls,0),failed=team.models.reduce((n,m)=>n+m.failed,0);
   const low=team.members.filter(m=>m.status==='active'&&Number(m.granted_yuan)>0&&(Number(m.granted_yuan)-Number(m.spent_yuan)-Number(m.held_yuan))/Number(m.granted_yuan)<0.1).map(m=>`<b>${esc(m.name)}</b> 额度即将用完`);
   return {title:'员工额度余额',balance:Number(t.available_yuan),note:`${t.active_members} / ${t.members} 位员工最近 30 天有调用`,daily:team.daily,figures:[['本月消费',employeeYuan(t.month_yuan)],['30 天调用',calls.toLocaleString('zh-CN')],['成功率',calls?((calls-failed)/calls*100).toFixed(1)+'%':'—']],used:team.models.map(m=>m.model_id),attention:[...low,...failedCalls(team.recent_calls)],action:'recharge'};
  }
  if(credit){
   const e=employeeCredit;
   return {title:'我的公司额度',balance:Math.max(0,Number(e.available_yuan)),note:`发放 ${employeeYuan(e.granted_yuan)}，结算中 ${employeeYuan(e.held_yuan)}`,daily:e.daily||[],figures:[['本月消费',employeeYuan(e.month_yuan)],['30 天调用',Number(e.calls_30d||0).toLocaleString('zh-CN')],['成功率',e.calls_30d?((e.calls_30d-e.failed_30d)/e.calls_30d*100).toFixed(1)+'%':'—']],used:[...new Set((e.daily||[]).map(d=>d.model_id))],attention:[...(Number(e.granted_yuan)>0&&Number(e.available_yuan)/Number(e.granted_yuan)<0.1?['公司额度即将用完，请联系企业管理者追加']:[]),...failedCalls(e.recent_calls||[])],action:null};
  }
  if(panelOrg){const manager=Boolean(panelOrg.permissions?.manager);return {title:manager?'公司额度':'我的额度',balance:null,note:manager?'这个企业尚未开通公司额度':'你的企业尚未开通额度',daily:[],figures:manager?[['团队成员',String(panelOrg.members.filter(p=>p.status==='active').length)],['待审批',String((panelOrg.joinRequests||[]).length)],['模型调用','—']]:[['本月消费','—'],['30 天调用','—'],['成功率','—']],used:[],attention:[],action:null};}
  const pilot=personalPilot?.enabled?personalPilot:null,models=pilot?.usage_by_model||[],ok=models.reduce((n,m)=>n+Number(m.successful_calls||0),0),bad=models.reduce((n,m)=>n+Number(m.failed_calls||0),0);
  return {title:'实付金额',balance:Number(personalBilling?.list_credit_fen??personalBilling?.cash_balance_fen??0)/100,note:'按实际付款累计 · 不同模型按各自折扣换算可用额度',daily:[],figures:[['累计已用',personalMoney(personalBilling?.total_spent_fen)],['30 天调用',(ok+bad).toLocaleString('zh-CN')],['成功率',ok+bad?(ok/(ok+bad)*100).toFixed(1)+'%':'—']],used:models.map(m=>m.model_id),attention:failedCalls(pilot?.recent_calls||[]),action:'recharge'};
 }
 function purchaseEntry(place='usage',compact=false){
  if(companyEmployeeUi())return '';
  const org=panelOrg?.organization,manager=Boolean(panelOrg?.permissions?.manager);
  if(org&&!manager){
   if(compact)return '';
   return `<aside class="purchase-entry"><div><b>使用公司分配的额度</b><p>额度不足时请联系企业管理员；无需向个人账户充值。</p></div><a href="#organization/${esc(org.id)}/support">联系支持</a></aside>`;
  }
  const billing=org?(lastOrgBilling?.id===org.id?lastOrgBilling.data:null):personalBilling,href=org?'#billing/organization/'+esc(org.id):'#billing/personal';
  const available=org?null:paidCredit?Math.max(0,(Number(paidCredit.list_credit_fen)-Number(paidCredit.held_fen??0))/100):billing?Number(billing.list_credit_fen??billing.cash_balance_fen)/100:null;
  const enabled=Boolean(billing?.payments_enabled),label=org?'企业充值':enabled?'充值额度':'额度与账单';
  if(compact)return `<a class="pc-purchase-link" href="${href}">${label}</a>`;
  const low=available!==null&&available<=0,title=low?'可用额度已用完':place==='models'?'按用量付费，额度可用于已开放模型':place==='keys'?'Key 负责接入，额度用于调用':'查看消耗，随时补充额度';
  const detail=org?'充值进入当前企业账户，员工使用公司分配的额度。':low?'充值后继续使用现有 Key；创建 Key 或设置上限不会增加余额。':'充值进入当前个人账户，按实际调用扣除对应模型的可用额度。';
  return `<aside class="purchase-entry${low?' purchase-entry-low':''}"><div><b>${title}</b><p>${available===null?'':`可用实付 ¥${truncYuan(available)} · `}${detail}</p></div><a href="${href}">${label}</a></aside>`;
 }
// Red/green progress bar: dashed outline = historical maximum list total.
// Inside, left green (gift, expires in 180d) then red (paid cash, never expires),
// then the already-spent red as a transparent segment. Red is consumed first.
function creditBarBlock(){
const s=personalBilling?.credit_split;if(!s)return '';
const giftCode=BigInt(s.gift_code_fen||'0')>0n;
const total=giftCode?BigInt(s.max_face_fen||s.face_fen||0):BigInt(s.paid_fen||s.face_fen||0);
if(total<=0n)return '';
const max=total,green=giftCode?BigInt(s.green_fen||0):0n,red=BigInt(s.red_fen||0),spent=BigInt(s.spent_red_fen||0);
const pct=v=>Number(max)>0?Math.max(0,Math.min(100,Number(v)/Number(max)*100)):0;
const gw=pct(green),rw=pct(red),sw=pct(spent);
const policy=giftCode?'只退红色实付剩余、不收手续费；绿色赠送在退款时整条收回并关闭额度包。':'只退剩余实付、不收手续费；折扣兑换的额度按购买时的订单口径使用。';
const refund=panelOrg?'':`<div class="credit-bar-refund">当前可自助退 ${personalMoney(s.refundable_fen)}${BigInt(s.refundable_fen||0)>0n?`<a href="#${refundRoute}">去退款 →</a>`:''}<a href="#support">提交工单</a></div><p class="credit-bar-policy">${policy}首次 VIP 激活款、已开票金额及约定不可退款的优惠款项需提交工单；不可退实付仍可用于消费。</p>`;
const expired=giftCode&&s.expired_gift_fen&&BigInt(s.expired_gift_fen)>0n?`<p class="credit-bar-expired">已过期赠送 ${personalMoney(s.expired_gift_fen)}（赠送额度半年有效，过期自动作废，实付不受影响）</p>`:'';
const giftSeg=giftCode?`<i class="seg-green" style="width:${gw}%">${gw>=18?personalMoney(String(green)):''}</i>`:'';
const giftLegend=giftCode?`<span><i class="dot-green"></i>赠送 ${personalMoney(String(green))}</span>`:'';
return `<div class="credit-bar-block"><div class="credit-bar-head"><span>${giftCode?'实付与赠送':'实付进度'}</span><b>可用实付 ${personalMoney(String(red))} / 累计实付 ${personalMoney(String(total))}</b></div><div class="credit-bar-outline"><div class="credit-bar" role="img" aria-label="${giftCode?`赠送 ${personalMoney(String(green))}，`:''}实付剩余 ${personalMoney(String(red))}，已用实付 ${personalMoney(String(spent))}">${giftSeg}<i class="seg-red" style="width:${rw}%">${rw>=18?personalMoney(String(red)):''}</i><i class="seg-spent-red" style="width:${sw}%"></i></div></div><div class="credit-bar-legend">${giftLegend}<span><i class="dot-red"></i>实付剩余 ${personalMoney(String(red))}</span><span><i class="dot-spent"></i>已用实付 ${personalMoney(String(spent))}</span></div>${expired}${refund}</div>`;
}
