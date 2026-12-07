(()=>{
 const $=s=>document.querySelector(s);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fmt=n=>{const x=Number(n);if(!Number.isFinite(x))return '—';if(Math.abs(x)>=1e8)return (x/1e8).toFixed(2)+' 亿';if(Math.abs(x)>=1e4)return (x/1e4).toFixed(1)+' 万';return String(Math.round(x*100)/100);};
 const yuan=v=>{const n=Number(v);return Number.isFinite(n)?'¥'+n.toFixed(4):'—';};
 const when=iso=>{if(!iso)return '—';try{return new Date(iso).toLocaleString('zh-CN',{hour12:false});}catch{return String(iso);}};
 const hostOf=url=>{try{return new URL(url).host;}catch{return url||'—';}};
 const bytes=n=>{const x=Number(n);if(!Number.isFinite(x))return '—';if(x>=1e9)return (x/1e9).toFixed(2)+' GB';if(x>=1e6)return (x/1e6).toFixed(1)+' MB';if(x>=1e3)return (x/1e3).toFixed(0)+' KB';return x+' B';};
 let data=null,zone='suppliers',supplierId=null,tool=null,labTab=null,sellPoolId=null,toastTimer;
 /** @type {{credentialId:string,supplierId:string,label:string,modelIds:string[],selected:string[],error:string|null}|null} */
 let registerWizard=null;
 let showDisabledKeys=false;
 const ZONE_OK=new Set(['upstream','suppliers','pool','downstream']);
 const ZONE_TOOLS={
  suppliers:new Set(['identity','compare','deep']),
  upstream:new Set(['monitor','billing','deep']),
  pool:new Set(['servers','capacity','routing','prices','deep']),
  downstream:new Set(['deep','billing'])
 };
 const TOOL_LAB={identity:'identity',compare:'compare',monitor:'monitor',billing:'billing',servers:'servers',capacity:'capacity',routing:'routing',prices:'prices'};
 const DEEP_DEFAULT={suppliers:'tests',upstream:'keys',pool:'routing',downstream:'billing'};
 const applyHashState=state=>{
  zone=state.zone;tool=state.tool;labTab=state.labTab;
  if(state.supplierId!==undefined)supplierId=state.supplierId;
 };
 const parseHash=()=>{
  const h=location.hash.slice(1)||'suppliers';
  const m=/^supplier\/([a-f0-9-]{36})$/i.exec(h);
  if(m)return {zone:'supplier',supplierId:m[1],tool:null,labTab:null};
  const parts=h.split('/').filter(Boolean);
  let z=parts[0]==='overview'?'suppliers':parts[0];
  if(!ZONE_OK.has(z))return {zone:'suppliers',supplierId:null,tool:null,labTab:null};
  let t=null,lt=null;
  if(parts[1]==='deep'){t='deep';lt=parts[2]||null;}
  else if(parts[1]&&(ZONE_TOOLS[z]||new Set()).has(parts[1])){t=parts[1];}
  return {zone:z,supplierId:z==='suppliers'?supplierId:null,tool:t,labTab:lt};
 };
 applyHashState(parseHash());
 const goSupplier=id=>{
  if(registerWizard&&registerWizard.supplierId!==id)registerWizard=null;
  zone='supplier';supplierId=id;tool=null;labTab=null;draw();
 };
 const parentSection=()=>zone==='supplier'||zone==='suppliers'?'suppliers':zone;
 const reportSection=()=>{
  const z=parentSection();
  if(tool==='deep')return z+'/deep'+(labTab?'/'+labTab:'');
  if(tool)return z+'/'+tool;
  return z;
 };
 const hashForState=()=>{
  if(zone==='supplier'&&supplierId&&!tool)return 'supplier/'+supplierId;
  const z=parentSection();
  if(tool==='deep')return z+'/deep'+(labTab?'/'+labTab:'');
  if(tool)return z+'/'+tool;
  return z;
 };
 const pickDefaultSupplier=()=>{
  const items=data?.vendors?.items||[];
  return (items.find(s=>s.total_keys>0)||items[0]||null)?.id||null;
 };
 const ensureSupplierZone=()=>{
  if(tool)return;
  if(zone==='suppliers'||(zone==='supplier'&&!supplierId)){
   const id=supplierId||pickDefaultSupplier();
   if(id){zone='supplier';supplierId=id;}
   else{zone='suppliers';supplierId=null;}
  }
 };
 const toast=msg=>{const el=$('#toast');el.textContent=msg;el.style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>{el.style.display='none';},3200);};
 const api=async(path,opts)=>{
  const r=await fetch(path,{credentials:'same-origin',...opts,headers:{'Content-Type':'application/json',...(opts?.headers||{})}});
  const body=await r.json().catch(()=>({}));
  if(r.status===401){location.href='/api/staff/login?next=gateway';throw Error('请先登录');}
  if(!r.ok)throw Error(body.error||body.message||('HTTP '+r.status));
  return body;
 };
 const purposeLabel=p=>p==='gateway_standby'?'官方备用':'KerAPI/采购';
 const actionsHtml=(list,extra='')=>`<div class="ops">${(list||[]).map(a=>{
  const href=a.href||'#';
  const local=href.startsWith('#');
  return local
   ?`<button type="button" class="btn" data-hash="${esc(href.slice(1))}">${esc(a.label)}</button>`
   :`<a class="btn" href="${esc(href)}">${esc(a.label)}</a>`;
 }).join('')}${extra}<button type="button" class="btn primary" data-refresh>刷新数据</button></div>`;
 const toolTabsHtml=(tabs,active)=>{
  return `<div class="tool-tabs" role="tablist">${tabs.map(([id,label])=>`<button type="button" role="tab" class="tab ${active===id?'active':''}" data-tool="${esc(id)}" aria-selected="${active===id?'true':'false'}">${esc(label)}</button>`).join('')}</div>`;
 };
 const supplierToolTabs=()=>toolTabsHtml([['board','看板'],['identity','验真'],['compare','对比'],['deep','深测']],tool||'board');
 const poolToolTabs=()=>toolTabsHtml([['board','采样 · 总闸'],['servers','服务器'],['capacity','容量'],['routing','路由'],['prices','定价'],['deep','深测']],tool||'board');
 const upstreamToolTabs=()=>toolTabsHtml([['board','看板'],['monitor','监测'],['billing','对账'],['deep','深测']],tool||'board');
 const labEmbedTab=()=>{
  if(tool==='deep')return labTab||DEEP_DEFAULT[parentSection()]||'tests';
  return TOOL_LAB[tool]||'tests';
 };
 const LAB_TITLES={identity:['验真 · 身份检测','对照官方：分词指纹与自报身份。'],compare:['型号对比','同题官方 vs 我们。'],monitor:['上游监测','持续探测成功率与延迟。'],billing:['逐笔对账','上游记账与我方结算对照。'],servers:['服务器明细','上海站主机与容器。'],capacity:['云成本与容量','并发占用与费用估算。'],routing:['路由与总闸','模型放行、熔断与限流。'],prices:['官方定价','对照官网公开价。'],deep:['深测工具','验收、压测、Agent/矩阵。'],tests:['深测 · 验收','任务验收与功能探针。'],keys:['深测 · Key','采购 Key 与探测。'],stress:['深测 · 压测','负载与限流验证。'],features:['深测 · 功能对比','功能探针。'],agents:['深测 · Agent','Agent 请求回放。'],agentcmp:['深测 · Agent 对比','双路盲评。'],matrix:['深测 · 矩阵','工具兼容性。'],evalkeys:['深测 · 评测 Key','官方对照 sk。'],transactions:['深测 · 逐笔','探测交易流水。'],handoff:['深测 · 验收交付','发布前验收包。'],releases:['深测 · 发布','放行与下架。'],upstream:['深测 · 上游日志','上游原始记录。']};
 let labWarmed=false,labReady=false,labWarmTimer=0,labDesiredTab=null;
 const labDock=()=>document.getElementById('labDock');
 const labFrame=()=>document.getElementById('labFrame');
 const labStatus=()=>document.getElementById('labStatus');
 const setLabStatus=text=>{const el=labStatus();if(el)el.textContent=text;};
 const markLabReady=()=>{
  labReady=true;
  labDock()?.classList.add('ready');
  setLabStatus('深测工具已就绪');
 };
 const navigateLabTab=tab=>{
  labDesiredTab=tab;
  const frame=labFrame();if(!frame)return;
  try{
   const win=frame.contentWindow;
   if(labReady&&win&&win.location&&win.location.pathname.includes('/lab/')){
    if(win.location.hash.slice(1)!==tab)win.location.hash=tab;
    else win.dispatchEvent(new Event('hashchange'));
    return;
   }
  }catch{/* cross-origin during about:blank */}
  const next='/api/staff/lab/view?embed=1#'+tab;
  if(frame.getAttribute('src')!==next)frame.setAttribute('src',next);
 };
 const warmLab=()=>{
  if(labWarmed)return;
  labWarmed=true;
  const frame=labFrame();if(!frame)return;
  setLabStatus('后台预热深测工具…');
  frame.onload=()=>{
   markLabReady();
   if(labDesiredTab)navigateLabTab(labDesiredTab);
  };
  if(!frame.getAttribute('src')||frame.getAttribute('src')==='about:blank'){
   frame.setAttribute('src','/api/staff/lab/view?embed=1#'+(labDesiredTab||'identity'));
  }
 };
 const scheduleLabWarm=()=>{
  clearTimeout(labWarmTimer);
  labWarmTimer=setTimeout(warmLab,400);
 };
 const showLabDock=visible=>{
  const dock=labDock();if(!dock)return;
  dock.classList.toggle('hidden',!visible);
  if(visible){
   warmLab();
   const tab=labEmbedTab();
   navigateLabTab(tab);
   if(!labReady)setLabStatus('正在打开 · '+((LAB_TITLES[tab]||LAB_TITLES.deep)[0])+'…');
  }
 };
 const renderLabChrome=()=>{
  const tab=labEmbedTab();
  const tip=LAB_TITLES[tab]||LAB_TITLES.deep;
  return `<section class="panel"><header><div><h2>${esc(tip[0])}</h2>
   <p>${esc(tip[1])} · ${labReady?'已预热，即时切换':'首次加载会稍慢，之后切换秒开'}</p></div>
   <button type="button" class="btn" data-tool="board">返回看板</button></header></section>`;
 };
 const applyToolNav=id=>{
  if(id==='board'||!id){tool=null;labTab=null;}
  else if(id==='deep'){tool='deep';labTab=labTab||DEEP_DEFAULT[parentSection()]||null;}
  else{tool=id;labTab=null;}
  if(zone==='supplier'&&tool)zone='suppliers';
  draw();
 };

 function tokenUsageHtml(k){
  const t=k.token_usage;
  if(!t||t.unavailable)return `<span class="pill warn">额度 —</span><div class="note" style="margin:2px 0 0">未返回 / 未同步</div>`;
  if(t.unlimited_quota)return `<span class="pill ok">无限额度</span><div class="note" style="margin:2px 0 0">同步 ${esc(when(k.token_usage_at))}</div>`;
  return `<div class="num">已用 ${fmt(t.total_used)} · 剩余 ${fmt(t.total_available)}</div>
   <div class="note" style="margin:2px 0 0">授权 ${fmt(t.total_granted)} · ${esc(when(k.token_usage_at))}</div>`;
 }

 function modelsHtml(k,{open=false}={}){
  // Prefer attached (mounted) models; annotate with 24h usage when present.
  // Old UI sliced models_24h to 5, so unused mounted models (e.g. kimi) looked "missing".
  // Default collapsed: Key 多时一屏塞不下，摘要在卡片正文，型号点开再看。
  const usage=new Map((k.models_24h||[]).map(m=>[m.model_id,m]));
  const attached=Array.isArray(k.attached_models)?k.attached_models.filter(Boolean):[];
  const ids=attached.length?attached:[...(usage.keys())];
  if(!ids.length)return '<p class="dense-note">尚未挂载型号；点「探测型号」勾选挂载。</p>';
  const rows=ids.map(id=>{
   const m=usage.get(id);
   const detail=m
    ?`<span title="24h 调用次数">${m.calls} 次</span> · <span title="24h 消耗">${yuan(m.amount)}</span>${m.share!=null?` · <span title="占本 Key 24h 消耗份额">${Math.round(m.share*100)}%</span>`:''}`
    :'24h 无调用';
   return `<li><span>${esc(id)}</span><span>${detail}</span></li>`;
  }).join('');
  return `<details class="key-models-fold"${open?' open':''}>
   <summary>已挂型号 ${ids.length} · 展开看 24h 调用 / 消耗 / 占比</summary>
   <p class="dense-note">右列：调用次数 · 消耗金额 · 占本 Key 24h 消耗比例（合计约 100%）。</p>
   <ul class="models-mini">${rows}</ul>
  </details>`;
 }

 function supplierNameOf(sid){
  return (data.vendors?.items||[]).find(s=>s.id===sid)?.name
   ||data.upstream.keys.find(k=>k.supplier_id===sid)?.supplier_name
   ||(data.upstream.suppliers||[]).find(s=>s.id===sid)?.name
   ||'当前厂商';
 }

 function registerWizardHtml(){
  if(!registerWizard||(supplierId&&registerWizard.supplierId!==supplierId))return '';
  const w=registerWizard;
  const boxes=w.modelIds.map(m=>{
   const on=w.selected.includes(m);
   return `<label><input type="checkbox" data-model-pick value="${esc(m)}" ${on?'checked':''}> ${esc(m)}</label>`;
  }).join('')||'<p class="note">探测未返回型号。</p>';
  return `<section class="panel" id="registerWizard"><header><div><h2>步骤 2 · 勾选挂载型号</h2>
   <p>Key「${esc(w.label)}」已入库。勾选要挂到本 Key 的型号（默认全选）。按模型发给客户请到「下游 Key」。</p></div></header>
   <div class="body">
    ${w.error?`<p class="note" style="color:var(--bad)">${esc(w.error)}</p>`:''}
    <div class="form-actions" style="margin-bottom:6px">
     <button type="button" class="btn" data-wizard-select="all">全选</button>
     <button type="button" class="btn" data-wizard-select="none">清空</button>
     <button type="button" class="btn" data-wizard-rediscover>重新探测</button>
     <button type="button" class="btn" data-wizard-cancel>取消</button>
    </div>
    <div class="model-pick">${boxes}</div>
    <div class="form-actions">
     <button type="button" class="btn primary" data-wizard-attach ${w.modelIds.length?'':'disabled'}>确认挂载 ${w.selected.length} 个型号</button>
     <span class="note" style="margin:0">未勾选的型号不会挂到本 Key；以后仍可再探测追加。</span>
    </div>
   </div></section>`;
 }

 function registerForm(lockedSupplierId){
  const u=data.upstream,sup=u.suppliers||[];
  const ready=data.meta.credential_ready!==false;
  const sid=lockedSupplierId||'';
  const name=sid?supplierNameOf(sid):'';
  const canSubmit=ready&&(sid||sup.length);
  if(registerWizard&&registerWizard.supplierId===(sid||registerWizard.supplierId))return registerWizardHtml();
  return `<details class="register-fold"${sid?'':' open'}><summary>+ 登记本厂 Key（探测 → 勾选挂载）</summary>
   <section class="panel"><div class="body">
    ${ready?'':`<p class="note" style="color:var(--bad)">凭据加密密钥未配置，无法登记。</p>`}
    <form id="upstreamKeyForm" class="formgrid" autocomplete="off">
     ${sid
       ?`<label><span>供应商</span><input type="text" value="${esc(name)}" disabled><input type="hidden" name="supplier_id" value="${esc(sid)}"></label>`
       :`<label><span>供应商</span><select name="supplier_id" required ${ready?'':'disabled'}>${sup.length?sup.map(s=>`<option value="${esc(s.id)}">${esc(s.name)}</option>`).join(''):'<option value="">暂无供应商</option>'}</select></label>`}
     <label><span>Key 别名</span><input name="label" maxlength="100" required placeholder="例如：KerAPI 生产" ${ready?'':'disabled'}></label>
     <label><span>API Base URL</span><input name="base_url" type="url" required value="${esc(u.default_base_url||'https://kerapi.cn')}" placeholder="https://kerapi.cn" ${ready?'':'disabled'}></label>
     <label class="wide"><span>API Key</span><input name="api_key" type="password" autocomplete="new-password" required maxlength="1000" placeholder="sk-… 或连接串 JSON" ${ready?'':'disabled'}></label>
     <div class="form-actions wide">
      <button type="submit" class="btn primary" ${canSubmit?'':'disabled'}>探测并继续</button>
      <span class="dense-note">入库后调对方 /models，再勾选挂载。</span>
     </div>
    </form>
   </div></section></details>`;
 }

 function keyCard(k,{ops=true}={}){
  const actions=k.disabled_at?'':`<div class="row-actions">
   ${k.kerapi?`<button type="button" class="btn" data-sync="${esc(k.id)}">同步用量</button>`:''}
   <button type="button" class="btn" data-discover="${esc(k.id)}">探测型号</button>
   <button type="button" class="btn" data-disable="${esc(k.id)}">停用</button>
  </div>`;
  const quota=(()=>{const t=k.token_usage;if(!t||t.unavailable)return '未同步';if(t.unlimited_quota)return '无限';return `剩余 ${fmt(t.total_available)}`;})();
  const mounted=Array.isArray(k.attached_models)?k.attached_models.filter(Boolean).length:Number(k.model_count||0);
  return `<article class="key-card">
   <h3><span>${esc(k.label)}</span>${k.disabled_at?'<span class="pill bad">停用</span>':'<span class="pill ok">有效</span>'}</h3>
   <div class="dense-note">供应商 ${esc(k.supplier_name||'—')} · ${esc(hostOf(k.base_url))}</div>
   <div class="dense-note">加入 ${esc(when(k.created_at))} · 上游同步 ${esc(when(k.last_sync_at))} · 用途 ${esc(purposeLabel(k.purpose))}</div>
   <div class="kv">
    <span>24h 调用 <b>${k.calls_24h}</b></span>
    <span>Token <b>${fmt(k.tokens_24h)}</b></span>
    <span>消耗 <b>${yuan(k.amount_24h)}</b></span>
    <span>额度 <b>${quota}</b></span>
    <span>已挂型号 <b>${mounted}</b></span>
    <span>探测 <b>${k.probes_7d} · ${k.success_rate_7d==null?'—':Math.round(k.success_rate_7d*100)+'%'}</b></span>
   </div>
   ${modelsHtml(k)}
   ${ops?actions:''}
  </article>`;
 }

 function keyRow(k,{showSupplier=true,showOpenSupplier=true,ops=true}={}){
  const labelHtml=showOpenSupplier
   ?`<button type="button" class="btn" style="padding:0;border:0;background:transparent;color:var(--accent);font-weight:700;text-align:left" data-open-supplier="${esc(k.supplier_id)}" data-key-label="${esc(k.label)}">${esc(k.label)}</button>`
   :`<strong>${esc(k.label)}</strong>`;
  const actions=k.disabled_at?'—':ops?`<div class="row-actions">
     ${k.kerapi?`<button type="button" class="btn" data-sync="${esc(k.id)}" title="用本 sk 拉对方用量/额度，刷新官方同步">同步对方用量</button>`:''}
     <button type="button" class="btn" data-discover="${esc(k.id)}" title="调用对方 /models，可追加未挂载型号">探测型号</button>
     <button type="button" class="btn" data-disable="${esc(k.id)}">停用</button>
    </div>`:`<button type="button" class="btn" data-open-supplier="${esc(k.supplier_id)}">去供应商操作</button>`;
  return `<tr>
   <td>${labelHtml}
    <div class="note" style="margin:2px 0 0">${showSupplier?`<button type="button" class="btn" style="padding:0;border:0;background:transparent;color:var(--muted)" data-open-supplier="${esc(k.supplier_id)}">${esc(k.supplier_name)}</button> · `:''}${esc(hostOf(k.base_url))} · ${esc(purposeLabel(k.purpose))} · 已挂型号 ${Array.isArray(k.attached_models)?k.attached_models.filter(Boolean).length:k.model_count}
    <br>加入 ${esc(when(k.created_at))} · 对方同步 ${esc(when(k.last_sync_at))} · 额度 ${(()=>{const t=k.token_usage;if(!t||t.unavailable)return '未同步';if(t.unlimited_quota)return '无限';return '剩余 '+fmt(t.total_available);})()}
    <br>指纹 ${esc(k.fingerprint)} · 探测 ${esc(when(k.last_test_at))}</div>
    ${k.disabled_at?'<span class="pill bad">已停用</span>':'<span class="pill ok">有效</span>'}
    ${modelsHtml(k)}
   </td>
   <td class="num">${k.calls_24h} 次<br>${fmt(k.tokens_24h)} tok<br>${yuan(k.amount_24h)}</td>
   <td>${tokenUsageHtml(k)}</td>
   <td class="num">${k.probes_7d}<div class="note" style="margin:0">${yuan(k.probe_cost_7d)}</div></td>
   <td class="num">${k.latency_avg_7d??'—'} / ${k.latency_p95_7d??'—'} ms
    <div class="note" style="margin:0">${k.success_rate_7d==null?'—':Math.round(k.success_rate_7d*100)+'%'}</div></td>
   <td>${actions}</td>
  </tr>`;
 }

 function renderUpstream(){
  const u=data.upstream,agg=u.aggregate_7d,a24=u.aggregate_24h||{calls:0,amount:'0'};
  const tokens24=u.keys.reduce((n,k)=>n+Number(k.tokens_24h||0),0);
  const vendors=data.vendors?.items||[];
  const vendorCards=vendors.filter(s=>s.total_keys>0).slice(0,8).map(s=>`<div class="stat" style="cursor:pointer" data-open-supplier="${esc(s.id)}">
   <small>${esc(s.name)}</small><b style="font-size:15px">${s.calls_24h} · ${yuan(s.amount_24h)}</b>
   <div class="note" style="margin:4px 0 0">${s.key_count} Key · ${fmt(s.tokens_24h)} tok</div>
  </div>`).join('');
  const rows=u.keys.length?`<div class="body" style="padding:0;overflow:auto"><table class="table"><thead><tr>
   <th>全量 Key</th><th>24h 用量</th><th>额度</th><th>7 日探测</th><th>延迟 / 成功率</th><th></th>
  </tr></thead><tbody>${u.keys.map(k=>keyRow(k,{ops:false})).join('')}</tbody></table></div>`
   :'<div class="body"><div class="empty">尚无上游 Key。到「供应商管理」登记 sk-。</div></div>';

  return `<section class="panel"><header><div><h2>上游 Key · 全量看板</h2><p>跨厂商总览健康与用量。登记、同步、停用请到供应商管理操作台。</p></div></header>
   <div class="body">
    <div class="grid">
     <div class="stat"><small>有效 Key</small><b>${u.active}</b></div>
     <div class="stat"><small>24h 调用</small><b>${a24.calls}</b></div>
     <div class="stat"><small>24h Token</small><b>${fmt(tokens24)}</b></div>
     <div class="stat"><small>24h 消耗</small><b>${yuan(a24.amount)}</b></div>
     <div class="stat"><small>7 日探测 · 延迟</small><b style="font-size:14px">${agg.probes} · ${agg.latency_avg??'—'}/${agg.latency_p95??'—'} ms</b></div>
     <div class="stat"><small>厂商数</small><b>${vendors.filter(s=>s.total_keys>0).length}</b></div>
    </div>
    ${vendorCards?`<div class="dash-section"><h3>按厂商（24h）</h3><div class="grid">${vendorCards}</div></div>`:''}
    <p class="note">点 Key 名或厂商卡片进入供应商管理操作。本页只观察，不改 Key。</p>
   </div>${rows}${actionsHtml(u.actions)}</section>`;
 }

 function renderSuppliersEmpty(){
  return `${vendorTabsHtml(null)}
   ${registerForm(null)}
   <section class="panel"><div class="body"><div class="empty">还没有可打开的供应商。先在业务台建档案，再在上方登记 sk-。</div></div></section>`;
 }

 function vendorTabsHtml(currentId){
  const items=data.vendors?.items||[];
  const withKeys=items.filter(s=>s.total_keys>0);
  const tabs=(withKeys.length?withKeys:items).slice(0,24);
  if(!tabs.length){
   if(!currentId)return '';
   const name=data.upstream.keys.find(k=>k.supplier_id===currentId)?.supplier_name||'当前厂商';
   return `<div class="vendor-tabs" role="tablist">
    <button type="button" class="tab active" role="tab" aria-selected="true">${esc(name)}</button>
   </div>`;
  }
  return `<div class="vendor-tabs" role="tablist">
   ${tabs.map(s=>`<button type="button" class="tab ${s.id===currentId?'active':''}" role="tab" aria-selected="${s.id===currentId?'true':'false'}" data-open-supplier="${esc(s.id)}">${esc(s.name)}${s.key_count?` · ${s.key_count}`:''}</button>`).join('')}
  </div>`;
 }

 function renderSupplierDetail(){
  const vendor=(data.vendors?.items||[]).find(s=>s.id===supplierId);
  const keys=(data.upstream.keys||[]).filter(k=>k.supplier_id===supplierId);
  if(!vendor&&!keys.length){
   return `${vendorTabsHtml(supplierId)}${registerForm(supplierId)}
    <section class="panel"><div class="body"><div class="empty">未找到该供应商档案，或尚未登记 Key。</div></div></section>`;
  }
  const name=vendor?.name||keys[0]?.supplier_name||'上游厂商';
  const reportedCalls=vendor?.calls_24h??keys.reduce((n,k)=>n+(k.calls_24h||0),0);
  const reportedTok=vendor?.tokens_24h??String(keys.reduce((n,k)=>n+Number(k.tokens_24h||0),0));
  const reportedAmt=vendor?.amount_24h??String(keys.reduce((n,k)=>n+Number(k.amount_24h||0),0));
  const models=vendor?.models_24h?.length?vendor.models_24h:(()=>{
   const map=new Map();
   for(const k of keys)for(const m of k.models_24h||[]){
    const cur=map.get(m.model_id)||{model_id:m.model_id,calls:0,amount:0};
    cur.calls+=m.calls||0;cur.amount+=Number(m.amount||0);map.set(m.model_id,cur);
   }
   const list=[...map.values()].sort((a,b)=>b.amount-a.amount||b.calls-a.calls).slice(0,12);
   const sum=list.reduce((n,m)=>n+m.amount,0);
   return list.map(m=>({model_id:m.model_id,calls:m.calls,amount:String(m.amount),share:sum>0?Number((m.amount/sum).toFixed(3)):null}));
  })();
  const probes=vendor?.probes_7d??keys.reduce((n,k)=>n+(k.probes_7d||0),0);
  const probeOk=vendor?.probes_ok_7d??keys.reduce((n,k)=>n+(k.probes_ok_7d||0),0);
  const probeCost=vendor?.probe_cost_7d??String(keys.reduce((n,k)=>n+Number(k.probe_cost_7d||0),0));
  const latencies=keys.map(k=>k.latency_avg_7d).filter(x=>x!=null);
  const avgLat=latencies.length?Math.round(latencies.reduce((a,b)=>a+b,0)/latencies.length):null;
  const p95s=keys.map(k=>k.latency_p95_7d).filter(x=>x!=null);
  const avgP95=p95s.length?Math.round(p95s.reduce((a,b)=>a+b,0)/p95s.length):null;
  const quotaBits=keys.map(k=>{
   const t=k.token_usage;if(!t||t.unavailable)return null;
   if(t.unlimited_quota)return {label:k.label,text:'无限额度'};
   return {label:k.label,text:`已用 ${fmt(t.total_used)} / 剩余 ${fmt(t.total_available)}`};
  }).filter(Boolean);
  const lastSync=vendor?.last_sync_at||keys.map(k=>k.last_sync_at).filter(Boolean).sort().at(-1);

  const modelChips=models.length
   ?`<div class="model-chips">${models.map(m=>`<span>${esc(m.model_id)}<b>${m.calls} · ${yuan(m.amount)}</b></span>`).join('')}</div>`
   :'<p class="dense-note">近 24h 尚无用量拆分；点「立即同步」拉取上游。</p>';

  const activeKeys=keys.filter(k=>!k.disabled_at);
  const disabledKeys=keys.filter(k=>k.disabled_at);
  const attachedUnion=[...new Set(activeKeys.flatMap(k=>k.attached_models||[]))];
  const keyGrid=activeKeys.length
   ?`<div class="key-cards">${activeKeys.map(k=>keyCard(k,{ops:true})).join('')}</div>`
   :'<div class="empty">此供应商还没有有效 Key。展开下方登记 sk-。</div>';
  const disabledBlock=`<details class="disabled-fold" ${showDisabledKeys?'open':''} id="disabledKeysFold" data-disabled-count="${disabledKeys.length}">
   <summary>已停用 ${disabledKeys.length} 把 · ${showDisabledKeys?'收起':'展开'}</summary>
   ${disabledKeys.length
     ?`<div class="key-cards" style="margin-top:8px">${disabledKeys.map(k=>keyCard(k,{ops:false})).join('')}</div>`
     :'<p class="dense-note" style="margin:8px 12px">当前厂商没有已停用 Key。</p>'}
  </details>`;
  const canSync=keys.some(k=>k.kerapi);
  const syncBtn=canSync
   ?`<button type="button" class="btn primary" data-upstream-refresh title="用已登记 sk 拉上游用量/额度">立即同步</button>`
   :`<button type="button" class="btn" disabled title="基址非 kerapi.cn，暂无用量同步">仅探测</button>`;
  const quotaBlock=quotaBits.length
   ?`<div class="dense-note">额度快照：${quotaBits.map(q=>`<b>${esc(q.label)}</b> ${esc(q.text)}`).join(' · ')}</div>`
   :`<div class="dense-note">额度未同步 · ${canSync?'点「立即同步」拉取':'登记可同步基址后可用'}</div>`;
  const healthBand=probes
   ?`<div class="band-grid">
      <div class="stat"><small>7 日探测</small><b>${probes}</b></div>
      <div class="stat"><small>成功率</small><b>${Math.round(probeOk/probes*100)}%</b></div>
      <div class="stat"><small>延迟 avg/p95</small><b style="font-size:14px">${avgLat??'—'} / ${avgP95??'—'} ms</b></div>
      <div class="stat"><small>探测费用</small><b>${yuan(probeCost)}</b></div>
     </div>`
   :`<p class="band-empty">7 日探测：未跑 · 成功率 / 延迟 — · 费用 ¥0 · 连通样本空时不占八格</p>`;

  return `${vendorTabsHtml(supplierId)}
   <section class="panel"><header><div><h2>${esc(name)} · Dashboard</h2>
   <p>${esc(vendor?.kind||'supplier')} · ${(vendor?.hosts||[]).map(esc).join(', ')||'—'} · 上次同步 ${esc(when(lastSync))}</p></div>
   <div class="row-actions">${syncBtn}</div></header>
   <div class="body">
    <div class="dash-bands">
     <div class="band band-up">
      <div class="band-head"><strong>上游用量</strong><span>已登记 sk · 同步窗口（≠ 官网整账户账单）</span></div>
      <div class="band-grid">
       <div class="stat"><small>24h 调用</small><b>${reportedCalls}</b></div>
       <div class="stat"><small>Token</small><b>${fmt(reportedTok)}</b></div>
       <div class="stat"><small>消耗</small><b>${yuan(reportedAmt)}</b></div>
       <div class="stat"><small>有效 Key</small><b>${activeKeys.length}</b></div>
      </div>
      <div class="band-sub"><strong>用量拆分（24h 有调用）</strong><span>完整已挂目录看下方 Key 卡 · 当前目录 ${attachedUnion.length} 个型号</span></div>
      ${modelChips}
      ${quotaBlock}
     </div>
     <div class="band band-health">
      <div class="band-head"><strong>连通探测</strong><span>Lab 探针（≠ 账单 · ≠ 上游官网 Dashboard）</span></div>
      ${healthBand}
     </div>
    </div>
    <p class="dense-note">口径：上游同步窗口 ≠ 官网整账户；探测 ≠ 账单。长期要对齐「官网 Dashboard」与「我们经这些 Key 打出去的用量」，需选定对齐起点后再双边记账看缺口。</p>
   </div></section>
   <section class="panel"><header><div><h2>本厂 Key · ${activeKeys.length}</h2>
    <p>默认折叠型号 · 摘要看供应商 / 加入日 / 用量额度</p></div></header>
   <div class="body">${keyGrid}${disabledBlock}</div>
   ${actionsHtml(data.vendors?.actions)}</section>
   ${registerForm(supplierId)}`;
 }

 function renderPool(){
  const p=data.pool,s=p.shanghai,set=p.settings,live=p.live;
  const sh=s?.status==='ok'||s?.status==='stale';
  const cpu=sh&&s.cpu_percent!=null?s.cpu_percent.toFixed(1)+'%':'—';
  const mem=sh&&s.memory_used_bytes!=null?bytes(s.memory_used_bytes)+' / '+bytes(s.memory_total_bytes):'—';
  const net=sh&&s.network?`↓${bytes(s.network.rx_bps)}/s ↑${bytes(s.network.tx_bps)}/s`:'—';
  const services=(s?.services||[]).map(x=>`<span class="pill ${x.status==='running'?(x.health==='unhealthy'?'warn':'ok'):'bad'}">${esc(x.name)} ${esc(x.status)}${x.health?' · '+x.health:''}</span>`).join(' ')||'<span class="pill warn">无采样</span>';
  const instanceLabel=i=>i.alive?'运行中':(i.stopped_at?'已停止':'心跳超时');
  const instances=p.instances.length?`<table class="table"><thead><tr><th>实例</th><th>状态</th><th>心跳</th></tr></thead><tbody>
   ${p.instances.map(i=>`<tr><td><strong>${esc(i.host)}</strong><div class="note" style="margin:0">${esc(i.id)}</div></td>
   <td><span class="pill ${i.alive?'ok':(i.stopped_at?'bad':'warn')}">${instanceLabel(i)}</span></td>
   <td class="num">${esc(when(i.seen_at))}</td></tr>`).join('')}</tbody></table>`:'<div class="empty">尚无网关实例心跳。</div>';

  return `<section class="panel"><header><div><h2>观察 · ${esc(p.site.name)} · ${esc(p.site.provider)}</h2>
   <p>服务器采样 + 我方总闸。本地预览通常读不到生产采集文件。</p></div>
   <span class="pill ${sh?(s.status==='stale'?'warn':'ok'):'bad'}">${sh?s.status:'unavailable'}</span></header>
   <div class="body">
    ${s?.error?`<p class="note">${esc(s.error)}</p>`:''}
    <div class="grid">
     <div class="stat"><small>CPU</small><b>${cpu}</b></div>
     <div class="stat"><small>内存</small><b style="font-size:14px">${mem}</b></div>
     <div class="stat"><small>网卡吞吐</small><b style="font-size:13px">${net}</b></div>
     <div class="stat"><small>采样年龄</small><b>${s?.age_seconds!=null?s.age_seconds+'s':'—'}</b></div>
    </div>
    <p class="note" style="margin-bottom:8px">容器服务 ${services}</p>
    <div class="grid">
     <div class="stat"><small>在途（本进程）</small><b>${live.active}</b></div>
     <div class="stat"><small>窗口 TPM（本进程）</small><b>${fmt(live.tpm)}</b></div>
     <div class="stat"><small>公司并发 / TPM 上限</small><b>${set.max_concurrent} / ${fmt(set.tpm)}</b></div>
     <div class="stat ${p.rejections_today?'warn':''}"><small>今日自有 429</small><b>${p.rejections_today}</b></div>
     <div class="stat"><small>企业默认并发 / TPM</small><b>${set.org_max_concurrent} / ${fmt(set.org_tpm)}</b></div>
     <div class="stat"><small>席位默认</small><b>${p.seat.max_concurrent} 路 / ${fmt(p.seat.tpm)}</b></div>
    </div>
    <p class="note">${esc(p.live_note||'在途与窗口 TPM 仅本进程内存计数。')}</p>
    <h3 style="font:13px var(--mono);margin:8px 0;color:var(--muted)">网关进程</h3>${instances}
   </div>${actionsHtml(p.actions)}</section>`;
 }

 const kindLabel=k=>k==='employee'?'员工':k==='customer_default'?'官网默认':'促销';
 function sellPoolTabsHtml(pools,activeId){
  if(!pools?.length)return '<div class="empty">暂无售卖池（请先跑迁移 102）。</div>';
  return `<div class="vendor-tabs" role="tablist">${pools.map(p=>`<button type="button" role="tab" data-sell-pool="${esc(p.id)}" aria-selected="${p.id===activeId?'true':'false'}" class="${p.id===activeId?'active':''}">${esc(p.name)}<small>${kindLabel(p.kind)} · ${p.status==='active'?'生效':'停用'} · 模型 ${(p.model_ids||[]).length}</small></button>`).join('')}<button type="button" data-sell-pool-new class="btn">+ 新建促销池</button></div>`;
 }
 function renderDownstream(){
  const d=data.downstream;
  const pools=d.pools||[];
  const preferred=pools.find(x=>x.kind==='customer_default')||pools[0];
  if(!sellPoolId||!pools.some(p=>p.id===sellPoolId))sellPoolId=preferred?.id||null;
  const p=pools.find(x=>x.id===sellPoolId)||null;
  const routable=d.routable_models||[];
  const selected=new Set(p?.model_ids||[]);
  const h=p?.last_24h||{tokens:0,calls:0,pending:0,charged_yuan:0};
  const top=p?.top_keys?.length?`<table class="table"><thead><tr><th>Key</th><th>24h 调用</th><th>Token</th><th>记账费用</th></tr></thead><tbody>
   ${p.top_keys.map(k=>`<tr>
    <td><strong>${esc(k.label)}</strong><div class="note" style="margin:0">${esc(k.owner_name)} · 尾号 ${esc(k.key_hint)}</div></td>
    <td class="num">${k.calls_24h}</td><td class="num">${fmt(k.tokens_24h)}</td><td class="num">${yuan(k.charged_24h)}</td>
   </tr>`).join('')}</tbody></table>`:'<div class="empty">近 24 小时无活跃 Key。</div>';
  const modelRows=routable.length?routable.map(m=>{
   const src=(m.sources||[]).map(s=>`${s.supplier_name} · ${s.credential_label}`).join('；')||'—';
   return `<label class="pool-model-row"><input type="checkbox" value="${esc(m.id)}" ${selected.has(m.id)?'checked':''}>
    <span><strong>${esc(m.name||m.id)}</strong><small>${esc(m.id)}</small>
    <small class="note" style="display:block;margin:2px 0 0">上游：${esc(src)}（${(m.sources||[]).length} 路）</small></span></label>`;
  }).join(''):'<p class="note">还没有可勾选型号。请先到「供应商管理」登记 sk- 并挂载型号。</p>';
  const orphan=p?(p.model_ids||[]).filter(id=>!routable.some(m=>m.id===id)):[];
  const orphanNote=orphan.length?`<p class="note">池内仍勾选但上游已无挂载：${esc(orphan.join('、'))}（保存时可取消，或回供应商管理重新挂载）</p>`:'';
  const modelPick=p?`<div class="model-pick" id="sellPoolModels">${modelRows}
   ${orphan.map(id=>`<label class="pool-model-row"><input type="checkbox" value="${esc(id)}" checked> <span><strong>${esc(id)}</strong><small class="note">上游暂无挂载</small></span></label>`).join('')}
   </div>
   <p class="note">只能从已挂通上游的型号里勾选；不能凭空增加。客户 Key 运行时跟随本池：你加减型号后，旧 Key 测 /v1/models 即见新目录，无需换 Key。</p>
   ${orphanNote}
   <div class="ops"><button type="button" class="btn primary" data-sell-pool-save="${esc(p.id)}">保存官网池型号</button>
   <button type="button" class="btn" data-zone="suppliers">去供应商挂型号</button>
   ${p.kind==='campaign'?`<button type="button" class="btn" data-sell-pool-toggle="${esc(p.id)}" data-status="${p.status==='active'?'disabled':'active'}">${p.status==='active'?'停用本池':'启用本池'}</button>`:''}</div>`:'';
  const promos=p?.kind==='campaign'?`<h3 style="font:13px var(--mono);margin:12px 0 6px;color:var(--muted)">推广码（卖码不卖明文 Key）</h3>
   <div class="ops" style="margin-bottom:8px"><button type="button" class="btn primary" data-sell-promo-new="${esc(p.id)}">生成推广码</button></div>
   ${(p.promos||[]).length?`<table class="table"><thead><tr><th>推广码</th><th>有效期</th><th>最低实付</th><th>状态</th><th></th></tr></thead><tbody>
   ${p.promos.map(c=>`<tr><td><strong>${esc(c.code)}</strong><div class="note" style="margin:0">${esc(c.benefit_copy||'')}</div></td>
    <td>${when(c.starts_at)} – ${when(c.ends_at)}</td><td class="num">¥${(Number(c.min_cash_fen)/100).toFixed(2)}</td>
    <td>${c.status==='active'?'生效':'停用'}</td>
    <td>${c.status==='active'?`<button type="button" class="btn" data-sell-promo-copy="${esc(c.code)}">复制</button> <button type="button" class="btn" data-sell-promo-disable="${esc(c.id)}" data-pool="${esc(p.id)}">停用</button>`:'—'}</td></tr>`).join('')}
   </tbody></table>`:'<div class="empty">还没有推广码。</div>'}`:'';
  const selectedSources=[...new Set(routable.filter(m=>selected.has(m.id)).flatMap(m=>(m.sources||[]).map(s=>s.supplier_name)))];
  const dash=p?`<div class="panel" style="margin:0"><header><div><h2>${esc(p.name)}</h2>
   <p>${kindLabel(p.kind)} · 池内型号 ${(p.model_ids||[]).length} · 有效下游 Key ${p.keys?.active??0} · 历史 ${p.keys?.total??0}${p.key_ttl_days?` · Key TTL ${p.key_ttl_days} 天`:''}</p></div>
   <span class="pill ${p.status==='active'?'ok':'warn'}">${p.status}</span></header>
   <div class="body">
    <div class="grid">
     <div class="stat"><small>24h Token</small><b>${fmt(h.tokens)}</b></div>
     <div class="stat"><small>24h 调用 / 在途</small><b>${h.calls} / ${h.pending}</b></div>
     <div class="stat"><small>24h 记账收入</small><b>${yuan(h.charged_yuan)}</b></div>
     <div class="stat"><small>覆盖供应商</small><b>${selectedSources.length||'—'}</b></div>
    </div>
    ${p.kind==='customer_default'?`<p class="note">这是官网客户登录充值后看到的默认模型铺。改这里 = 改全站客户可见目录；成本对照供应商管理里的上游 Key 用量。</p>`:''}
    ${p.benefit_copy?`<p class="note">${esc(p.benefit_copy)}</p>`:''}
    <h3 style="font:13px var(--mono);margin:12px 0 6px;color:var(--muted)">可挂进本池的型号（来自上游已挂载）</h3>${modelPick}
    ${promos}
    <h3 style="font:13px var(--mono);margin:12px 0 6px;color:var(--muted)">活跃下游 Key</h3>${top}
   </div></div>`:'<div class="empty">请选择售卖池。</div>';
  return `<section class="panel"><header><div><h2>售卖 Pool</h2><p>${esc(d.focus)}</p></div></header>
   <div class="body">
    <p class="note">${esc(d.gap_note)}</p>
    ${sellPoolTabsHtml(pools,sellPoolId)}
    ${dash}
   </div>${actionsHtml(d.actions)}</section>`;
 }

 const titles={
  upstream:['上游 Key','跨厂商全量看板：健康与用量；监测 / 对账挂本区。'],
  suppliers:['供应商管理','厂商 Tab + Dashboard；验真 / 对比 / 深测挂本区。'],
  supplier:['供应商管理','登记→探测→勾选挂载；操作台同步用量 / 再探测 / 停用。'],
  pool:['能力池 · 上海阿里云','采样、总闸；服务器 / 容量 / 路由挂本区。'],
  downstream:['官网默认池','跨供应商型号目录：勾选进池、观察用量；客户 Key 跟随本池。']
 };

 function draw(){
  if(!['upstream','suppliers','supplier','pool','downstream'].includes(zone)){zone='suppliers';supplierId=null;tool=null;labTab=null;}
  ensureSupplierZone();
  const nextHash=hashForState();
  if(location.hash.slice(1)!==nextHash)location.hash=nextHash;
  const titleKey=zone==='supplier'?'supplier':zone;
  const vendorName=zone==='supplier'?((data.vendors?.items||[]).find(s=>s.id===supplierId)?.name||data.upstream.keys.find(k=>k.supplier_id===supplierId)?.supplier_name):null;
  $('#banner').textContent=data.meta.note;
  $('#title').textContent=vendorName?('供应商管理 · '+vendorName):titles[titleKey][0];
  $('#subtitle').textContent=titles[titleKey][1];
  $('#meta').textContent=`SHA ${(data.meta.source_sha||'local').slice(0,12)} · ${when(data.meta.generated_at)}`;
  document.querySelectorAll('#nav button').forEach(b=>{
   const z=b.dataset.zone;
   b.classList.toggle('active',z===zone||(zone==='supplier'&&z==='suppliers')||(Boolean(tool)&&z===parentSection()));
  });
  const showTool=Boolean(tool);
  showLabDock(showTool);
  let body;
  if(showTool){
   const chrome=parentSection()==='pool'?poolToolTabs()
    :parentSection()==='upstream'?upstreamToolTabs()
    :parentSection()==='suppliers'?supplierToolTabs()
    :'';
   body=chrome+renderLabChrome();
  }else{
   body=zone==='upstream'?upstreamToolTabs()+renderUpstream()
    :zone==='supplier'?supplierToolTabs()+renderSupplierDetail()
    :zone==='suppliers'?supplierToolTabs()+renderSuppliersEmpty()
    :zone==='pool'?poolToolTabs()+renderPool()
    :renderDownstream();
  }
  $('#content').innerHTML=body;
  $('#content').classList.toggle('hidden',false);
  if(window.parent!==window)parent.postMessage({type:'workspace-position',section:reportSection()},location.origin);
 }

 async function load(){
  data=await api('/api/staff/gateway/overview');
  draw();
  scheduleLabWarm();
 }

 document.getElementById('nav').addEventListener('click',e=>{
  const b=e.target.closest('[data-zone]');if(!b)return;
  zone=b.dataset.zone;supplierId=null;tool=null;labTab=null;
  if(zone==='suppliers')supplierId=pickDefaultSupplier();
  draw();
 });
 document.addEventListener('click',async e=>{
  const toolBtn=e.target.closest('[data-tool]');
  if(toolBtn){e.preventDefault();applyToolNav(toolBtn.dataset.tool);return;}
  const hashBtn=e.target.closest('[data-hash]');
  if(hashBtn?.dataset.hash){
   e.preventDefault();
   location.hash=hashBtn.dataset.hash;
   applyHashState(parseHash());
   if(data)draw();
   return;
  }
  const open=e.target.closest('[data-open-supplier]');
  if(open?.dataset.openSupplier){e.preventDefault();goSupplier(open.dataset.openSupplier);return;}
  const zoneBtn=e.target.closest('button[data-zone]');
  if(zoneBtn&&!zoneBtn.closest('#nav')){
   zone=zoneBtn.dataset.zone;supplierId=zone==='suppliers'?pickDefaultSupplier():null;tool=null;labTab=null;draw();return;
  }
  if(e.target.closest('[data-refresh]')){e.target.disabled=true;try{await load();toast('已刷新');}catch(err){toast(err.message);}finally{e.target.disabled=false;}return;}
  const sellTab=e.target.closest('[data-sell-pool]');
  if(sellTab?.dataset.sellPool){sellPoolId=sellTab.dataset.sellPool;draw();return;}
  if(e.target.closest('[data-sell-pool-new]')){
   const name=prompt('促销售卖池名称（例如：圣诞一个月）');
   if(!name)return;
   const ttlRaw=prompt('Key 有效天数（默认 30）','30');
   const ttl=ttlRaw===null||ttlRaw===''?30:Number(ttlRaw);
   try{
    const r=await api('/api/staff/gateway/sell-pools',{method:'POST',body:JSON.stringify({name,kind:'campaign',key_ttl_days:Number.isFinite(ttl)?ttl:30,benefit_copy:'促销充值后可使用本池模型；请用推广码传播，勿发明文 Key。'})});
    await load();sellPoolId=r.pool.id;toast('已新建促销池');draw();
   }catch(err){toast(err.message);}
   return;
  }
  const savePool=e.target.closest('[data-sell-pool-save]');
  if(savePool){
   const box=$('#sellPoolModels');
   const model_ids=[...box.querySelectorAll('input[type=checkbox]:checked')].map(i=>i.value);
   savePool.disabled=true;
   try{
    await api('/api/staff/gateway/sell-pools/'+encodeURIComponent(savePool.dataset.sellPoolSave),{method:'PATCH',body:JSON.stringify({model_ids})});
    await load();toast('已保存模型白名单');
   }catch(err){toast(err.message);}
   finally{savePool.disabled=false;}
   return;
  }
  const togglePool=e.target.closest('[data-sell-pool-toggle]');
  if(togglePool){
   togglePool.disabled=true;
   try{
    await api('/api/staff/gateway/sell-pools/'+encodeURIComponent(togglePool.dataset.sellPoolToggle),{method:'PATCH',body:JSON.stringify({status:togglePool.dataset.status})});
    await load();toast(togglePool.dataset.status==='active'?'已启用':'已停用');
   }catch(err){toast(err.message);}
   finally{togglePool.disabled=false;}
   return;
  }
  const promoNew=e.target.closest('[data-sell-promo-new]');
  if(promoNew){
   const days=prompt('推广码有效天数（从今天起）','30');
   if(days===null)return;
   const n=Number(days)||30;
   const ends=new Date(Date.now()+n*864e5).toISOString();
   promoNew.disabled=true;
   try{
    const r=await api('/api/staff/gateway/sell-pools/'+encodeURIComponent(promoNew.dataset.sellPromoNew)+'/promos',{method:'POST',body:JSON.stringify({ends_at:ends,min_cash_fen:500})});
    await load();
    try{await navigator.clipboard.writeText(r.code.code);}catch{}
    toast('推广码 '+r.code.code+' 已生成并尝试复制');
   }catch(err){toast(err.message);}
   finally{promoNew.disabled=false;}
   return;
  }
  const promoCopy=e.target.closest('[data-sell-promo-copy]');
  if(promoCopy){
   try{await navigator.clipboard.writeText(promoCopy.dataset.sellPromoCopy);toast('已复制推广码');}
   catch{toast(promoCopy.dataset.sellPromoCopy);}
   return;
  }
  const promoOff=e.target.closest('[data-sell-promo-disable]');
  if(promoOff){
   promoOff.disabled=true;
   try{
    await api('/api/staff/gateway/sell-pools/'+encodeURIComponent(promoOff.dataset.pool)+'/promos/'+encodeURIComponent(promoOff.dataset.sellPromoDisable)+'/disable',{method:'POST',body:'{}'});
    await load();toast('推广码已停用');
   }catch(err){toast(err.message);}
   finally{promoOff.disabled=false;}
   return;
  }
  const refreshUp=e.target.closest('[data-upstream-refresh]');
  if(refreshUp){
   refreshUp.disabled=true;refreshUp.textContent='同步中…';
   try{
    const r=await api('/api/staff/gateway/upstream/refresh',{method:'POST',body:'{}'});
    await load();
    toast(`上游已刷新：成功 ${r.synced} · 失败 ${r.failed}`);
   }catch(err){toast(err.message);}
   finally{refreshUp.disabled=false;refreshUp.textContent='刷新上游';}
   return;
  }
  const fold=e.target.closest('#disabledKeysFold');
  if(fold&&e.target.closest('summary')){
   setTimeout(()=>{
    showDisabledKeys=fold.open;
    const n=Number(fold.dataset.disabledCount||fold.querySelectorAll('.key-card').length||0);
    const s=fold.querySelector('summary');
    if(s)s.textContent=`已停用 ${n} 把 · ${fold.open?'收起':'展开'}`;
   },0);
  }
  const sync=e.target.closest('[data-sync]');
  if(sync){
   sync.disabled=true;
   try{
    await api('/api/staff/lab/credentials/'+encodeURIComponent(sync.dataset.sync)+'/sync-usage',{method:'POST',body:'{}'});
    toast('已拉取对方用量/额度');await load();
   }catch(err){toast(err.message);sync.disabled=false;}
   return;
  }
  const discover=e.target.closest('[data-discover]');
  if(discover){
   discover.disabled=true;
   try{
    const id=discover.dataset.discover;
    const r=await api('/api/staff/lab/credentials/'+encodeURIComponent(id)+'/discover',{method:'POST',body:'{}'});
    if(r.error_code){toast('探测失败：'+r.error_code);discover.disabled=false;return;}
    const models=Array.isArray(r.model_ids)?r.model_ids:[];
    const key=(data.upstream.keys||[]).find(k=>k.id===id);
    registerWizard={credentialId:id,supplierId:key?.supplier_id||supplierId,label:key?.label||'Key',modelIds:models,selected:[...models],error:null};
    toast('发现 '+models.length+' 个型号，请勾选挂载');
    draw();
   }catch(err){toast(err.message);}
   finally{discover.disabled=false;}
   return;
  }
  const disable=e.target.closest('[data-disable]');
  if(disable){
   if(!confirm('停用这枚上游 Key？其下型号将不能再用于探测。'))return;
   disable.disabled=true;
   try{
    await api('/api/staff/lab/credentials/'+encodeURIComponent(disable.dataset.disable)+'/disable',{method:'POST',body:'{}'});
    toast('已停用');await load();
   }catch(err){toast(err.message);disable.disabled=false;}
   return;
  }
  if(e.target.closest('[data-wizard-cancel]')){registerWizard=null;draw();return;}
  const selAll=e.target.closest('[data-wizard-select]');
  if(selAll&&registerWizard){
   registerWizard.selected=selAll.dataset.wizardSelect==='all'?[...registerWizard.modelIds]:[];
   draw();return;
  }
  const rediscover=e.target.closest('[data-wizard-rediscover]');
  if(rediscover&&registerWizard){
   rediscover.disabled=true;
   try{
    const r=await api('/api/staff/lab/credentials/'+encodeURIComponent(registerWizard.credentialId)+'/discover',{method:'POST',body:'{}'});
    if(r.error_code){registerWizard.error='探测失败：'+r.error_code;draw();return;}
    const models=Array.isArray(r.model_ids)?r.model_ids:[];
    registerWizard={...registerWizard,modelIds:models,selected:[...models],error:null};
    toast('重新探测：'+models.length+' 个型号');draw();
   }catch(err){toast(err.message);}
   finally{rediscover.disabled=false;}
   return;
  }
  const attach=e.target.closest('[data-wizard-attach]');
  if(attach&&registerWizard){
   const picked=[...document.querySelectorAll('#registerWizard [data-model-pick]:checked')].map(el=>el.value);
   if(!picked.length){toast('请至少勾选一个型号');return;}
   attach.disabled=true;
   try{
    const r=await api('/api/staff/lab/credentials/'+encodeURIComponent(registerWizard.credentialId)+'/attach-models',{method:'POST',body:JSON.stringify({model_ids:picked})});
    toast(`已挂载 ${r.attached_count} · 已存在跳过 ${r.skipped_count}`);
    registerWizard=null;await load();
   }catch(err){toast(err.message);attach.disabled=false;}
   return;
  }
 });
 document.addEventListener('change',e=>{
  if(!(e.target instanceof HTMLInputElement)||!e.target.matches('[data-model-pick]')||!registerWizard)return;
  registerWizard.selected=[...document.querySelectorAll('#registerWizard [data-model-pick]:checked')].map(el=>el.value);
  const btn=document.querySelector('[data-wizard-attach]');
  if(btn)btn.textContent=`确认挂载 ${registerWizard.selected.length} 个型号`;
 });
 document.addEventListener('submit',async e=>{
  const form=e.target;if(form.id!=='upstreamKeyForm')return;
  e.preventDefault();
  const button=form.querySelector('[type=submit]');
  if(button)button.disabled=true;
  try{
   const body=Object.fromEntries(new FormData(form));
   if(!body.supplier_id&&supplierId)body.supplier_id=supplierId;
   const created=await api('/api/staff/lab/credentials',{method:'POST',body:JSON.stringify(body)});
   let discovery;
   try{
    discovery=await api('/api/staff/lab/credentials/'+encodeURIComponent(created.id)+'/discover',{method:'POST',body:'{}'});
   }catch(err){
    registerWizard={credentialId:created.id,supplierId:body.supplier_id,label:body.label||created.label,modelIds:[],selected:[],error:'入库成功，但探测失败：'+err.message};
    toast('Key 已入库，探测失败');draw();return;
   }
   if(discovery.error_code){
    registerWizard={credentialId:created.id,supplierId:body.supplier_id,label:body.label||created.label,modelIds:[],selected:[],error:'探测失败：'+discovery.error_code};
    toast('Key 已入库，探测失败');draw();return;
   }
   const models=Array.isArray(discovery.model_ids)?discovery.model_ids:[];
   registerWizard={credentialId:created.id,supplierId:body.supplier_id,label:body.label||created.label,modelIds:models,selected:[...models],error:null};
   toast('探测到 '+models.length+' 个型号，请勾选挂载');
   draw();
  }catch(err){toast(err.message);}
  finally{if(button)button.disabled=false;}
 });
 // Upstream connection blobs {"key":"sk-…","url":"https://…"} → split into fields.
 document.addEventListener('input',e=>{
  const f=e.target;if(!(f instanceof HTMLInputElement)||!['api_key','base_url'].includes(f.name))return;
  const form=f.form;if(!form||form.id!=='upstreamKeyForm')return;
  const v=f.value.trim();if(!v.startsWith('{'))return;
  let c;try{c=JSON.parse(v);}catch{return;}
  if(typeof c?.key!=='string'||!c.key)return;
  const keyField=form.querySelector('[name=api_key]'),urlField=form.querySelector('[name=base_url]');
  if(keyField)keyField.value=c.key;if(f!==keyField)f.value='';
  if(urlField&&typeof c.url==='string')urlField.value=c.url;
  toast(urlField?'已从连接串拆出地址和 Key':'已取出 Key');
 });
 window.addEventListener('hashchange',()=>{applyHashState(parseHash());if(data)draw();});
 window.addEventListener('message',e=>{
  if(e.origin!==location.origin)return;
  if(e.data?.type==='lab-ready'&&e.source===labFrame()?.contentWindow){
   markLabReady();
   if(labDesiredTab)navigateLabTab(labDesiredTab);
   return;
  }
  if(e.source!==parent||e.data?.type!=='workspace-navigate')return;
  const section=e.data.section;
  if(typeof section!=='string'||!section)return;
  // Accept zone, zone/tool, zone/deep/labTab, or legacy overview.
  location.hash=section==='overview'?'suppliers':section;
  applyHashState(parseHash());
  if(zone==='suppliers'&&!tool&&!supplierId)supplierId=pickDefaultSupplier();
  if(data)draw();
 });

 load().catch(err=>{$('#content').innerHTML=`<div class="empty">${esc(err.message)}</div>`;toast(err.message);});
})();
