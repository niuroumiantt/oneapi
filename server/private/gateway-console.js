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
 /** @type {Set<string>} keep model folds open across reload (e.g. after 测连通) */
 const openModelKeys=new Set();
 /** @type {Map<string,string>} board matrix: keyId → selected model id for inline detail */
 const healthModelSel=new Map();
 const ZONE_OK=new Set(['upstream','suppliers','pool','downstream']);
 const ZONE_TOOLS={
  suppliers:new Set([]),
  upstream:new Set(['billing','tools','identity','compare','deep','stress']),
  pool:new Set(['servers','routing']),
  downstream:new Set(['deep','billing'])
 };
 const TOOL_LAB={identity:'identity',compare:'compare',billing:'billing',servers:'servers',capacity:'capacity',routing:'routing',prices:'prices'};
 const DEEP_DEFAULT={suppliers:'tests',upstream:'official',pool:'servers',downstream:'billing'};
 const POOL_LEGACY=new Set(['board','capacity','prices','deep','tools']);
 /** 工具主入口只留三件；其余 labTab 仍可深链，不进默认导航 */
 const UPSTREAM_TOOL_TABS=[['official','和官方比'],['stress','压测']];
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
  // Legacy: 验真/对比/深测曾挂在供应商区 → 迁到上游 Key · 工具
  if(z==='suppliers'&&parts[1]&&['identity','compare','deep','tools'].includes(parts[1])){
   z='upstream';
   if(parts[1]==='deep'||parts[1]==='tools'){let lt=parts[2]||DEEP_DEFAULT.upstream;if(lt==='identity'||lt==='compare')lt='official';return {zone:'upstream',supplierId:null,tool:'tools',labTab:lt};}
   {let lt=parts[1]==='identity'||parts[1]==='compare'?'official':parts[1];return {zone:'upstream',supplierId:null,tool:'tools',labTab:lt};}
  }
  if(!ZONE_OK.has(z))return {zone:'suppliers',supplierId:null,tool:null,labTab:null};
  let t=null,lt=null;
  if(z==='pool'){
   // 能力池只留服务器/路由；旧采样·容量·定价·深测 → 服务器
   const raw=parts[1];
   if(!raw||POOL_LEGACY.has(raw)||!(ZONE_TOOLS.pool.has(raw)))t='servers';
   else t=raw;
   return {zone:'pool',supplierId:null,tool:t,labTab:null};
  }
  // 旧监测 Tab → 看板；坏链 #upstream/verify/* → 工具·验真
  if(z==='upstream'&&parts[1]==='monitor')return {zone:'upstream',supplierId:null,tool:null,labTab:null};
  if(z==='upstream'&&parts[1]==='verify')return {zone:'upstream',supplierId:null,tool:'tools',labTab:parts[2]==='compare'||parts[2]==='identity'||!parts[2]?'official':parts[2]};
  if(parts[1]==='tools'||(parts[1]==='deep'&&z==='upstream')){
   t='tools';lt=parts[2]||DEEP_DEFAULT.upstream;
   if(lt==='identity'||lt==='compare')lt='official';
  }
  else if(parts[1]==='deep'){t='deep';lt=parts[2]||null;}
  else if(parts[1]==='official'||parts[1]==='identity'||parts[1]==='compare'){t='tools';lt='official';}
  else if(parts[1]==='stress'){t='tools';lt='stress';}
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
  if(tool==='tools'||(tool==='deep'&&z==='upstream'))return z+'/tools'+(labTab?'/'+labTab:'');
  if(tool==='deep')return z+'/deep'+(labTab?'/'+labTab:'');
  if(tool)return z+'/'+tool;
  return z;
 };
 const hashForState=()=>{
  if(zone==='supplier'&&supplierId&&!tool)return 'supplier/'+supplierId;
  const z=parentSection();
  if(tool==='tools'||(tool==='deep'&&z==='upstream'))return z+'/tools'+(labTab?'/'+labTab:'');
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
  const timeout=opts?.signal||AbortSignal.timeout(20000);
  const r=await fetch(path,{credentials:'same-origin',...opts,signal:timeout,headers:{'Content-Type':'application/json',...(opts?.headers||{})}});
  const body=await r.json().catch(()=>({}));
  if(r.status===401){
   // Ask the boss shell to re-login; do not navigate this iframe into OIDC by itself.
   if(window.parent!==window)parent.postMessage({type:'workspace-auth',reason:'staff'},location.origin);
   else location.href='/api/staff/login?next=gateway';
   throw Error('请先登录');
  }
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
 const supplierToolTabs=()=>'';
 const poolHealthStrip=()=>{
  const p=data?.pool;if(!p)return '';
  const s=p.shanghai,set=p.settings,live=p.live;
  const sh=s?.status==='ok'||s?.status==='stale';
  const cpu=sh&&s.cpu_percent!=null?s.cpu_percent.toFixed(1)+'%':'—';
  const mem=sh&&s.memory_used_bytes!=null?bytes(s.memory_used_bytes):'—';
  const alive=(p.instances||[]).filter(i=>i.alive).length;
  return `<p class="pool-strip dense-note">机房 ${esc(p.site?.name||'上海')} · CPU ${esc(cpu)} · 内存 ${esc(mem)} · 存活实例 ${alive} · 在途 ${live?.active??0} · 窗口 TPM ${fmt(live?.tpm)} · 总闸 ${set?.max_concurrent??'—'}/${fmt(set?.tpm)} · 今日自有 429 ${p.rejections_today??0}</p>`;
 };
 const poolToolTabs=()=>poolHealthStrip()+toolTabsHtml([['servers','服务器'],['routing','路由']],tool||'servers');
 const upstreamToolTabs=()=>{const on=tool==='billing'?'billing':((tool==='deep'||tool==='tools')?'official':(tool||'board'));const tabs=[['board','看板'],['official','和官方比']];if(tool==='billing')tabs.push(['billing','供应扣费核对']);return toolTabsHtml(tabs,on);};
 const labEmbedTab=()=>{
  if(tool==='tools'||tool==='deep'){
   let t=labTab||DEEP_DEFAULT[parentSection()]||'official';
   if(t==='identity'||t==='compare')t='official';
   return t;
  }
  return TOOL_LAB[tool]||'official';
 };
 const LAB_TITLES={official:['和官方比','尺子=评测 Key（官方 sk）。①是不是同款 ②谁答得好。'],identity:['和官方比','同「和官方比」· 是不是同款。'],compare:['和官方比','同「和官方比」· 谁答得好。'],billing:['供应扣费核对','逐笔：本网关探测调用 ↔ KerAPI 账单（不是测试总账，不是客户财务）。'],servers:['服务器明细','上海站主机与容器。'],capacity:['云成本与容量','并发占用与费用估算。'],routing:['路由与总闸','模型放行、熔断与限流。'],prices:['官方定价','对照官网公开价。'],tools:['和官方比','评测 Key 当尺子：同款检测 + 答得好不好。'],deep:['和官方比','评测 Key 当尺子：同款检测 + 答得好不好。'],tests:['验收','任务验收与功能探针。'],keys:['采购 Key','本厂采购 Key 与探测。'],stress:['压测','上架前加压：找从哪一档并发开始垮。'],features:['功能对比','功能探针。'],agents:['Agent','Agent 请求回放。'],agentcmp:['Agent 对比','真实任务双路盲评。'],matrix:['矩阵','工具兼容性。'],evalkeys:['评测 Key','登记官方对照 sk（尺子）；不进员工流量。'],transactions:['逐笔','探测交易流水。'],handoff:['验收交付','发布前验收包。'],releases:['发布','放行与下架。'],upstream:['上游日志','上游原始记录。']};
 let labWarmed=false,labReady=false,labWarmTimer=0,labDesiredTab=null;
 const labDock=()=>document.getElementById('labDock');
 const labFrame=()=>document.getElementById('labFrame');
 const labStatus=()=>document.getElementById('labStatus');
 const setLabStatus=text=>{const el=labStatus();if(el)el.textContent=text;};
 const markLabReady=()=>{
  labReady=true;
  labDock()?.classList.add('ready');
  setLabStatus('工具已就绪');
 };
 const navigateLabTab=tab=>{
  if(tab==='identity'||tab==='compare')tab='official';
  labDesiredTab=tab;
  const frame=labFrame();if(!frame)return;
  try{
   const win=frame.contentWindow;
   if(labReady&&win&&win.location&&win.location.pathname.includes('/lab/')){
    // Prefer hash-only switch (no iframe reload) so 压测/和官方比切换不整页重载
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
  setLabStatus('后台预热工具…');
  frame.onload=()=>{
   markLabReady();
   if(labDesiredTab)navigateLabTab(labDesiredTab);
  };
  if(!frame.getAttribute('src')||frame.getAttribute('src')==='about:blank'){
   frame.setAttribute('src','/api/staff/lab/view?embed=1#'+(labDesiredTab||'official'));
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
  const tip=LAB_TITLES[tab]||LAB_TITLES.official;
  const isUpstreamTools=parentSection()==='upstream'&&(tool==='tools'||tool==='deep'||tool==='billing');
  const mainIds=new Set(UPSTREAM_TOOL_TABS.map(([id])=>id));
  const showOfficial=tab==='official'||tab==='identity'||tab==='compare';
  const sub=isUpstreamTools&&tool!=='billing'
   ?`<div class="tool-tabs lab-tool-sub" role="tablist">${UPSTREAM_TOOL_TABS.map(([id,label])=>`<button type="button" role="tab" class="tab ${(id==='official'?showOfficial:tab===id)?'active':''}" data-lab-tool="${esc(id)}" aria-selected="${(id==='official'?showOfficial:tab===id)?'true':'false'}">${esc(label)}</button>`).join('')}
     ${tab==='evalkeys'?`<button type="button" role="tab" class="tab active" data-lab-tool="evalkeys" aria-selected="true">评测 Key</button>`:''}
     <button type="button" class="link" data-tool="billing" style="margin-left:auto">供应扣费核对</button>
    </div>
    ${tab==='evalkeys'?`<p class="dense-note lab-config-bar">官方对照 sk（尺子），<b>不进员工流量</b>。
     <button type="button" class="btn" data-lab-tool="official">返回和官方比</button></p>`:''}
    ${!mainIds.has(tab)&&tab!=='evalkeys'&&!showOfficial?`<p class="dense-note">当前是「${esc(tip[0])}」。
     <button type="button" class="btn" data-lab-tool="official">回和官方比</button></p>`:''}`
   :tool==='billing'?`<p class="dense-note lab-config-bar">逐笔核验本网关探测记录 ↔ KerAPI 账单；<b>不是</b>测试总花费，也不是客户财务。
     <button type="button" class="btn" data-tool="official">回和官方比</button>
     <button type="button" class="btn" data-tool="board">回看板</button></p>`:'';
   // 能力池不再走 lab 壳；上游工具才需要「返回看板」
   const back=`<button type="button" class="btn" data-tool="board">返回看板</button>`;
   return `<section class="panel"><header><div><h2>${esc(tip[0])}</h2>
   <p>${esc(tip[1])} · ${labReady?'已预热，即时切换':'首次加载会稍慢，之后切换秒开'}</p></div>
   ${back}</header>${sub}</section>`;
 };
 const applyToolNav=id=>{
  if(id==='board'||id==='monitor'||!id){
   if(parentSection()==='pool'||zone==='pool'){tool='servers';labTab=null;}
   else{tool=null;labTab=null;}
  }
  else if(id==='official'||id==='tools'||(id==='deep'&&parentSection()==='upstream')){tool='tools';labTab=id==='official'?'official':(labTab==='identity'||labTab==='compare'||!labTab?'official':labTab);}
  else if(id==='stress'){tool='tools';labTab='stress';}
  else if(id==='deep'&&zone==='pool'){tool='servers';labTab=null;}
  else if(id==='deep'){tool='deep';labTab=labTab||DEEP_DEFAULT[parentSection()]||null;}
  else if(zone==='pool'&&!ZONE_TOOLS.pool.has(id)){tool='servers';labTab=null;}
  else{tool=id;labTab=null;}
  if((zone==='supplier'||zone==='suppliers')&&tool)zone='upstream';
  draw();
 };

 function sortModelIds(ids,probes){
  // 通：延迟低→高；未测居中；失败沉底
  return [...ids].sort((a,b)=>{
   const pa=probes.get(a),pb=probes.get(b);
   const rank=p=>!p?1:(p.ok?0:2);
   const ra=rank(pa),rb=rank(pb);
   if(ra!==rb)return ra-rb;
   if(ra===0)return (Number(pa.ms)||1e9)-(Number(pb.ms)||1e9);
   return String(a).localeCompare(String(b),'en');
  });
 }

 function modelsHtml(k,{ops=false}={}){
  // Prefer attached (mounted) models; annotate with 24h usage + last light probe.
  // Expanded list scrolls (max-height) so one open card doesn't blow past one viewport.
  const usage=new Map((k.models_24h||[]).map(m=>[m.model_id,m]));
  const probes=new Map((Array.isArray(k.last_check_models)?k.last_check_models:[]).map(r=>[r.model,r]));
  const stale=new Set(k.stale_models||[]);
  const attached=Array.isArray(k.attached_models)?k.attached_models.filter(Boolean):[];
  const ids=sortModelIds(attached.length?attached:[...(usage.keys())],probes);
  if(!ids.length)return '<p class="dense-note">尚未挂载型号；点「同步目录」勾选挂载。</p>';
  const staleN=ids.filter(id=>stale.has(id)).length;
  const usedN=ids.filter(id=>usage.has(id)).length;
  const open=openModelKeys.has(k.id);
  const rows=ids.map(id=>{
   const m=usage.get(id);
   const p=probes.get(id);
   const usageCol=m
    ?`${m.calls}次 · ${yuan(m.amount)}${m.share!=null?` · ${Math.round(m.share*100)}%`:''}`
    :'24h 无调用';
   const probeCol=p
    ?`<span class="probe-dot ${p.ok?'ok':'bad'}" title="${p.ok?'已通':'不通'}${p.error?': '+esc(p.error):''}"></span>${p.ok?`${p.ms}ms`:'不通'}`
    :'<span class="probe-dot idle"></span>未测';
   const staleTag=stale.has(id)?' <span class="pill warn" title="上游 /models 已不返回">过期</span>':'';
   return `<li class="${stale.has(id)?'is-stale':''}"><span class="model-id" title="${esc(id)}">${esc(id)}${staleTag}</span><span class="usage-col">${usageCol}</span><span class="probe-col">${probeCol}</span></li>`;
  }).join('');
  const probeBtn=ops&&!k.disabled_at
   ?`<button type="button" class="btn primary" data-probe="${esc(k.id)}" title="对已挂型号各发一次极小请求，看通不通、慢不慢">测连通</button>`
   :'';
  const staleBtn=ops&&staleN
   ?`<button type="button" class="btn" data-disable-stale="${esc(k.id)}" title="只停用目录已不返回的挂载，不停 Key">清掉 ${staleN} 个过期型号</button>`
   :'';
  return `<details class="key-models-fold" data-key-fold="${esc(k.id)}"${open?' open':''}>
   <summary>已挂 ${ids.length} · 24h 有调用 ${usedN}${staleN?` · 过期 ${staleN}`:''} · 展开看型号 / 测连通</summary>
   <div class="model-split-head"><span>型号（已通↑快 · 不通↓）</span><span>用量（上游同步）</span><span>连通</span></div>
   <ul class="models-mini">${rows}</ul>
   <p class="dense-note">用量=本 sk 同步的上游窗口；连通点「测连通」才刷新。${k.last_check_at?`上次 ${esc(when(k.last_check_at))}`:''}</p>
   ${(probeBtn||staleBtn)?`<div class="row-actions" style="margin-top:4px">${probeBtn}${staleBtn}</div>`:''}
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
  const actions=ops&&!k.disabled_at?`<div class="row-actions">
   ${k.kerapi?`<button type="button" class="btn" data-sync="${esc(k.id)}" title="用本 sk 拉上游用量/余额窗口（不是抓官网）">同步用量</button>`:''}
   <button type="button" class="btn" data-discover="${esc(k.id)}" title="调用对方 /models，勾选挂载；标出目录漂移">同步目录</button>
  </div>`:'';
  const danger=ops&&!k.disabled_at?`<details class="key-danger" data-key-danger="${esc(k.id)}">
   <summary>危险 · 停用这把 Key</summary>
   <p class="dense-note">停用后：本 sk 下型号不能再探测，也不能再作为上游来源放进能力池/售卖池。与「清过期型号」不同，这是整把 Key。</p>
   <button type="button" class="btn danger" data-disable="${esc(k.id)}" data-label="${esc(k.label)}">停用 Key「${esc(k.label)}」…</button>
  </details>`:'';
  const quota=(()=>{const t=k.token_usage;if(!t||t.unavailable)return '余额未同步';if(t.unlimited_quota)return '不限余额';return `剩 ${fmt(t.total_available)}`;})();
  const mounted=Array.isArray(k.attached_models)?k.attached_models.filter(Boolean).length:Number(k.model_count||0);
  const staleN=(k.stale_models||[]).length;
  const probeTxt=k.last_check_at?((k.last_check_ok?'已通 ':'不通 ')+(k.last_check_ms??'—')+'ms'):'未测';
  return `<article class="key-card">
   <h3><span class="key-label">${esc(k.label)}</span>${k.disabled_at?'<span class="pill bad">停用</span>':staleN?`<span class="pill warn">${staleN} 过期</span>`:'<span class="pill ok">有效</span>'}</h3>
   <div class="meta-line" title="${esc(k.supplier_name||'')} · ${esc(hostOf(k.base_url))} · ${esc(purposeLabel(k.purpose))}">${esc(hostOf(k.base_url))} · 加入 ${esc(when(k.created_at))} · 同步 ${esc(when(k.last_sync_at))}</div>
   <div class="kv">
    <span>24h <b>${k.calls_24h}</b> · <b>${fmt(k.tokens_24h)}</b> tok · <b>${yuan(k.amount_24h)}</b></span>
    <span>${esc(quota)}</span>
    <span>已挂 <b>${mounted}</b>${staleN?` · 过期 ${staleN}`:''}</span>
    <span>探针 <b>${probeTxt}</b></span>
   </div>
   ${modelsHtml(k,{ops})}
   ${actions}
   ${danger}
  </article>`;
 }

 function groupKeysBySupplier(keys){
  const order=[],map=new Map();
  for(const k of keys){
   const sid=k.supplier_id||'_';
   if(!map.has(sid)){map.set(sid,{id:sid,name:k.supplier_name||'未归属厂商',keys:[]});order.push(sid);}
   map.get(sid).keys.push(k);
  }
  return order.map(id=>map.get(id));
 }

 function healthMatrixHtml(keys){
  const active=keys.filter(k=>!k.disabled_at);
  const groups=groupKeysBySupplier(active);
  const blocks=groups.map(g=>{
   const cards=g.keys.map(k=>{
    const usage=new Map((k.models_24h||[]).map(m=>[m.model_id,m]));
    const probes=new Map((Array.isArray(k.last_check_models)?k.last_check_models:[]).map(r=>[r.model,r]));
    const stale=new Set(k.stale_models||[]);
    const models=sortModelIds((k.attached_models||[]).filter(Boolean),probes);
    const sel=healthModelSel.get(k.id);
    if(sel&&!models.includes(sel))healthModelSel.delete(k.id);
    const pick=healthModelSel.get(k.id);
    const chips=models.length?models.map(id=>{
     const p=probes.get(id);
     const cls=stale.has(id)?'warn':p?(p.ok?'ok':'bad'):'idle';
     const text=p?(p.ok?`${p.ms}ms`:'不通'):'未测';
     const on=pick===id?' on':'';
     return `<button type="button" class="health-chip ${cls}${on}" data-health-pick="${esc(k.id)}" data-model="${esc(id)}" title="${esc(id)} · 点开看用量">${esc(id.length>18?id.slice(0,16)+'…':id)} · ${text}</button>`;
    }).join(''):'<span class="dense-note">未挂型号</span>';
    const quota=(()=>{const t=k.token_usage;if(!t||t.unavailable)return '余额未同步';if(t.unlimited_quota)return '不限';return '剩 '+fmt(t.total_available);})();
    const dash=`<div class="health-dash" title="本 Key 24h 用量（上游同步）">
      <span><b>${fmt(k.tokens_24h)}</b><small>tok</small></span>
      <span><b>${yuan(k.amount_24h)}</b><small>24h</small></span>
      <span><b>${k.calls_24h||0}</b><small>次</small></span>
      <span class="health-dash-muted">${esc(quota)}</span>
     </div>`;
    let detail='';
    if(pick){
     const m=usage.get(pick),p=probes.get(pick);
     const probeTxt=p?(p.ok?`已通 ${p.ms}ms`:'不通'+(p.error?' · '+p.error:'')):'未测连通';
     const usageTxt=m?`${m.calls} 次 · ${yuan(m.amount)}${m.share!=null?` · 占本 Key ${Math.round(m.share*100)}%`:''}`:'24h 无调用';
     const checkedAt=k.last_check_at?when(k.last_check_at):'—';
     const syncAt=k.last_sync_at||k.token_usage_at?when(k.last_sync_at||k.token_usage_at):'未同步';
     const deep=k.probes_7d?`近 7 日深测 ${k.probes_7d} 次`:'近 7 日未深测';
     detail=`<div class="health-detail">
       <div><strong>${esc(pick)}</strong>${stale.has(pick)?' <span class="pill warn">过期</span>':''}
        <span class="dense-note">再点芯片收起</span></div>
       <dl><div><dt>连通</dt><dd>${esc(probeTxt)}</dd></div>
        <div><dt>24h 用量</dt><dd>${esc(usageTxt)}</dd></div>
        <div><dt>上次连通</dt><dd>${esc(checkedAt)}</dd></div>
        <div><dt>用量同步</dt><dd>${esc(syncAt)}</dd></div>
        <div><dt>深测</dt><dd>${esc(deep)}</dd></div></dl>
      </div>`;
    }
    return `<div class="health-key${pick?' is-open':''}">
     <div class="health-key-h"><button type="button" class="btn key-label" style="padding:0;border:0;background:transparent" data-open-supplier="${esc(k.supplier_id)}" title="进该供应商操作台">${esc(k.label)}</button>${dash}
      <small>${k.last_check_at?when(k.last_check_at):'未测连通'}</small></div>
     <div class="health-chips">${chips}</div>${detail}</div>`;
   }).join('');
   return `<div class="vendor-block bare">
    <div class="vendor-block-h"><button type="button" class="btn vendor-block-name" data-open-supplier="${esc(g.id)}">${esc(g.name)}</button>
     <span class="dense-note">${g.keys.length} 把 Key · 点厂商名或 Key 名进操作台 · 点型号展开/再点收起</span></div>
    <div class="health-grid">${cards}</div>
   </div>`;
  }).join('');
  const disabled=keys.filter(k=>k.disabled_at);
  const dead=disabled.length?`<details class="disabled-fold"><summary>已停用 ${disabled.length} 把</summary>
   <ul class="dense-note" style="margin:8px 0 0;padding-left:18px">${disabled.map(k=>`<li><span class="key-label">${esc(k.label)}</span> · ${esc(k.supplier_name||'')} · ${esc(when(k.disabled_at))}</li>`).join('')}</ul></details>`:'';
  return `<div class="dash-section"><h3>按厂商 · Key × 型号</h3>
   <p class="dense-note">通不通看芯片；右边是本 Key 的 tok / 金额 / 次数 / 余额。点型号看该型号用量；再点同一芯片收起。同步用量与测连通在供应商操作台。</p>
   ${blocks||'<p class="dense-note">暂无有效上游 Key。到「供应商管理」登记 sk-。</p>'}${dead}</div>`;
 }

 function renderUpstream(){
  const u=data.upstream,agg=u.aggregate_7d,a24=u.aggregate_24h||{calls:0,amount:'0'};
  const tokens24=u.keys.reduce((n,k)=>n+Number(k.tokens_24h||0),0);
  const vendors=data.vendors?.items||[];
  const withKeys=vendors.filter(s=>s.total_keys>0);
  const lightChecked=u.keys.filter(k=>!k.disabled_at&&k.last_check_at).length;
  const vendorCards=withKeys.slice(0,8).map(s=>`<div class="stat vendor-stat" style="cursor:pointer" data-open-supplier="${esc(s.id)}">
   <small>${esc(s.name)}</small><b style="font-size:15px">${s.calls_24h} · ${yuan(s.amount_24h)}</b>
   <div class="note" style="margin:4px 0 0">${s.key_count} Key · ${fmt(s.tokens_24h)} tok</div>
  </div>`).join('');

  return `<section class="panel bare"><header><div><h2>上游 Key · 健康看板</h2>
   <p>${u.active} 把有效 Key · 分属 ${withKeys.length} 家供应商 · 24h 调用 ${a24.calls} 次</p></div>
   <div class="row-actions"><button type="button" class="btn primary" data-refresh>刷新</button></div></header>
   <div class="body">
    <p class="dense-note">一页看完：厂商 → Key → 型号。真伪/答得好坏在「和官方比」；供应扣费核对是次要入口；同步与测连通点蓝字进操作台。</p>
    <div class="grid muted-stats">
     <div class="stat"><small>有效 Key（跨厂合计）</small><b>${u.active}</b></div>
     <div class="stat"><small>供应商数</small><b>${withKeys.length}</b></div>
     <div class="stat"><small>24h 调用合计</small><b>${a24.calls}</b></div>
     <div class="stat"><small>24h Token / 消耗</small><b style="font-size:14px">${fmt(tokens24)} · ${yuan(a24.amount)}</b></div>
     <div class="stat"><small>已做连通检查</small><b>${lightChecked}/${u.active}</b></div>
     <div class="stat"><small>深测 7日</small><b style="font-size:14px">${agg.probes||0}${agg.probes?` · ${agg.latency_avg??'—'}/${agg.latency_p95??'—'} ms`:' · 还没压过'}</b></div>
    </div>
    ${vendorCards?`<div class="dash-section"><h3>按厂商 · 24h 用量（点进操作台）</h3><div class="grid">${vendorCards}</div></div>`:''}
    ${healthMatrixHtml(u.keys)}
   </div></section>`;
 }

  function renderSuppliersEmpty(){
   return `${vendorTabsHtml(null)}
   ${registerForm(null)}
   <section class="panel bare"><div class="body"><div class="empty">还没有可打开的供应商。先在业务台建档案，再在上方登记 sk-。</div></div></section>`;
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
    <section class="panel bare"><div class="body"><div class="empty">未找到该供应商档案，或尚未登记 Key。</div></div></section>`;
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
   if(t.unlimited_quota)return {label:k.label,text:'不限余额'};
   return {label:k.label,text:`已用 ${fmt(t.total_used)} / 剩余 ${fmt(t.total_available)}`};
  }).filter(Boolean);
  const lastSync=vendor?.last_sync_at||keys.map(k=>k.last_sync_at).filter(Boolean).sort().at(-1);

  const activeKeys=keys.filter(k=>!k.disabled_at);
  const disabledKeys=keys.filter(k=>k.disabled_at);
  const attachedUnion=[...new Set(activeKeys.flatMap(k=>k.attached_models||[]))];
  const modelChips=models.length
   ?`<div class="model-chips">${models.map(m=>`<span>${esc(m.model_id)}<b>${m.calls} · ${yuan(m.amount)}</b></span>`).join('')}</div>`
   :'<p class="dense-note">近 24h 尚无调用拆分；点「立即同步」用本厂 sk 拉上游接口（不是官网 HTML 抓取）。</p>';
  const n=Math.min(Math.max(activeKeys.length,1),8);
  const keyGrid=activeKeys.length
   ?`<div class="key-cards" data-count="${n}">${activeKeys.map(k=>keyCard(k,{ops:true})).join('')}</div>`
   :'<div class="empty">此供应商还没有有效 Key。展开下方登记 sk-。</div>';
  const disabledBlock=`<details class="disabled-fold" ${showDisabledKeys?'open':''} id="disabledKeysFold" data-disabled-count="${disabledKeys.length}">
   <summary>已停用 ${disabledKeys.length} 把 · ${showDisabledKeys?'收起':'展开'}</summary>
   ${disabledKeys.length
     ?`<div class="key-cards" data-count="${Math.min(disabledKeys.length,4)}" style="margin-top:8px">${disabledKeys.map(k=>keyCard(k,{ops:false})).join('')}</div>`
     :'<p class="dense-note" style="margin:8px 12px">当前厂商没有已停用 Key。</p>'}
  </details>`;
  const canSync=keys.some(k=>k.kerapi);
  const syncBtn=canSync
   ?`<button type="button" class="btn primary" data-upstream-refresh title="用已登记 sk 调上游用量 API，不是抓官网 HTML">立即同步</button>`
   :`<button type="button" class="btn" disabled title="基址非 kerapi.cn，暂无用量同步">仅探测</button>`;
  const quotaBlock=quotaBits.length
   ?`<div class="dense-note">上游余额：${quotaBits.map(q=>`<b>${esc(q.label)}</b> ${esc(q.text)}`).join(' · ')}</div>`
   :'';
  // Per-key 连通检查（测连通 / 巡检），不是厂商级一次测完
  const probeRows=activeKeys.map(k=>{
   const checked=k.last_check_at?when(k.last_check_at):'未测';
   const modelsList=Array.isArray(k.last_check_models)?k.last_check_models:[];
   const okN=modelsList.filter(r=>r.ok).length;
   const chips=modelsList.length
    ?modelsList.slice(0,8).map(r=>`<span class="health-chip ${r.ok?'ok':'bad'}">${esc((r.model||'').length>14?(r.model||'').slice(0,12)+'…':r.model)} ${r.ok?r.ms+'ms':'不通'}</span>`).join('')
    :`<span class="dense-note">${k.last_check_at?(k.last_check_ok?'已通':'不通')+' · '+(k.last_check_ms??'—')+'ms · 明细未存': '点 Key 卡「测连通」按型号打极小请求'}</span>`;
   return `<div class="band-probe-row"><strong class="key-label">${esc(k.label)}</strong><span class="dense-note">${esc(checked)}${modelsList.length?` · ${okN}/${modelsList.length}`:''}</span><span class="health-chips">${chips}</span></div>`;
  }).join('');
  const healthBand=activeKeys.length
   ?`<div class="band-probe-keys">${probeRows}</div>
     ${probes?`<p class="dense-note" style="margin-top:4px">另有 7 日深测 ${probes} 次 · 成功 ${probeOk} · avg/p95 ${avgLat??'—'}/${avgP95??'—'} ms · ${yuan(probeCost)}（≠ 上面连通检查）</p>`:''}`
   :`<p class="band-empty">无有效 Key，无法做连通检查。</p>`;

  return `${vendorTabsHtml(supplierId)}
   <section class="panel bare"><header><div><h2>${esc(name)}</h2>
   <p>${(vendor?.hosts||[]).map(esc).join(', ')||'—'} · 同步 ${esc(when(lastSync))}</p></div>
   <div class="row-actions">${syncBtn}</div></header>
   <div class="body">
    <div class="dash-bands">
     <div class="band band-up">
      <div class="band-head"><strong>上游用量</strong><span>本厂 sk → 上游 API 同步 · 非官网抓取 · 非我方自测流量</span></div>
      <div class="band-grid">
       <div class="stat"><small>24h 调用</small><b>${reportedCalls}</b></div>
       <div class="stat"><small>Token</small><b>${fmt(reportedTok)}</b></div>
       <div class="stat"><small>消耗</small><b>${yuan(reportedAmt)}</b></div>
       <div class="stat"><small>有效 Key</small><b>${activeKeys.length}</b></div>
      </div>
      <div class="band-sub"><strong>24h 有调用 ${models.length} 个</strong><span>已挂目录 ${attachedUnion.length} 个（含无调用）；拆分只列有调用的</span></div>
      ${modelChips}
      ${quotaBlock}
     </div>
     <div class="band band-health">
      <div class="band-head"><strong>连通检查</strong><span>按 Key×型号 · 「测连通」或巡检 · 不是厂商级一次测完</span></div>
      ${healthBand}
     </div>
    </div>
   </div></section>
   <section class="panel bare"><header><div><h2>本厂 Key · ${activeKeys.length}</h2>
    <p>同步用量/目录 · 展开型号后测连通 · 停用在卡片底部危险区</p></div></header>
   <div class="body">${keyGrid}${disabledBlock}</div></section>
   <p class="supplier-foot">和官方比 → <button type="button" data-hash="upstream/tools/official">上游 · 和官方比</button>
    · 供应扣费核对（逐笔，非测试总账）→ <button type="button" data-hash="upstream/billing">打开</button></p>
   ${registerForm(supplierId)}`;
 }

 /** @type {{channels?:any[],limits?:any,error?:string}|null} */
 let poolRouting=null;
 let poolRoutingLoading=false;
 const loadPoolRouting=async()=>{
  if(poolRoutingLoading)return;
  poolRoutingLoading=true;
  try{
   const [channels,limits]=await Promise.all([
    api('/api/staff/lab/channels'),
    api('/api/staff/lab/gateway-limits')
   ]);
   poolRouting={channels,limits};
  }catch(e){poolRouting={error:e.message};}
  finally{
   poolRoutingLoading=false;
   if(zone==='pool'&&tool==='routing')draw();
  }
 };

 function renderPoolServers(){
  const p=data?.pool;
  if(!p)return '<div class="empty">能力池数据未加载。</div>';
  const s=p.shanghai,set=p.settings,live=p.live;
  const sh=s?.status==='ok'||s?.status==='stale';
  const pct=(a,b)=>a==null||!b?'—':((a/b)*100).toFixed(1)+'%';
  const services=Array.isArray(s?.services)?s.services:[];
  const names={api:'OneAPI 应用',database:'数据库',edge:'网站入口'};
  const alive=(p.instances||[]).filter(i=>i.alive);
  const staleNote=s?.status==='unavailable'
   ?`<p class="dense-note">${esc(s.error||'上海站主机采样暂不可用；总闸与网关实例仍可读。')}</p>`
   :(s?.status==='stale'?`<p class="dense-note">主机采样已过期（${when(s.collected_at)}），数字仅供参考。</p>`:'');
  const hostStats=`<div class="grid muted-stats">
   <div class="stat"><small>CPU</small><b>${sh&&s.cpu_percent!=null?s.cpu_percent.toFixed(1)+'%':'—'}</b></div>
   <div class="stat"><small>内存</small><b>${sh?bytes(s.memory_used_bytes):'—'}</b><small>${sh?pct(s.memory_used_bytes,s.memory_total_bytes)+' · '+(s.cpu_cores??'—')+' 核':''}</small></div>
   <div class="stat"><small>磁盘</small><b>${sh?pct(s.disk_used_bytes,s.disk_total_bytes):'—'}</b><small>${sh?bytes(s.disk_used_bytes)+' / '+bytes(s.disk_total_bytes):''}</small></div>
   <div class="stat"><small>在途 / 窗口 TPM</small><b>${live?.active??0} / ${fmt(live?.tpm)}</b></div>
   <div class="stat"><small>总闸 并发/TPM</small><b>${set?.max_concurrent??'—'} / ${fmt(set?.tpm)}</b></div>
   <div class="stat"><small>今日自有 429</small><b>${p.rejections_today??0}</b></div>
  </div>`;
  const svcRows=services.length
   ?services.map(x=>`<tr><td>${esc(names[x.name]||x.name)}</td><td>${esc(x.status)} / ${esc(x.health||'未配置')}</td><td class="num">${x.restarts??'—'}</td><td>${when(x.started_at)}</td></tr>`).join('')
   :'<tr><td colspan="4">本机服务明细需主机采样；采样恢复后自动出现。</td></tr>';
  const instRows=alive.length
   ?alive.map(i=>`<tr><td><code>${esc(i.id)}</code></td><td>${esc(i.host||'—')}</td><td><span class="pill ok">存活</span></td><td>${when(i.seen_at)}</td></tr>`).join('')
   :'<tr><td colspan="4">最近 24h 没有存活网关实例心跳。</td></tr>';
  return `<section class="panel bare"><header><div><h2>服务器明细</h2>
   <p>${esc(p.site?.name||'上海站')} · ${esc(p.site?.provider||'阿里云')} · 只看机房健康与存活实例，不跳售卖铺。</p></div>
   <button type="button" class="btn" data-refresh>刷新</button></header>
   <div class="body">
    ${staleNote}
    ${hostStats}
    <p class="dense-note" style="margin-top:8px">${esc(p.live_note||'在途与窗口 TPM 仅本进程计数。')} 采样 ${sh?when(s.collected_at):'—'}${s?.deployment?.api_sha?` · API SHA ${s.deployment.api_sha.slice(0,12)}`:''}</p>
    <h3 style="font:12px var(--mono);margin:12px 0 4px;color:var(--muted)">本机服务</h3>
    <table class="table"><thead><tr><th>服务</th><th>状态</th><th class="num">重启</th><th>本次启动</th></tr></thead><tbody>${svcRows}</tbody></table>
    <h3 style="font:12px var(--mono);margin:12px 0 4px;color:var(--muted)">网关实例（存活）</h3>
    <table class="table"><thead><tr><th>实例</th><th>主机</th><th>状态</th><th>最近心跳</th></tr></thead><tbody>${instRows}</tbody></table>
    <p class="dense-note">业务铺（员工/官网/促销）在侧栏「下游售卖 Pool」；定价与深测不在本区。</p>
   </div></section>`;
 }

 function renderPoolRouting(){
  if(!poolRouting&&!poolRoutingLoading)void loadPoolRouting();
  if(poolRoutingLoading&&!poolRouting)return `<section class="panel bare"><header><div><h2>路由与总闸</h2><p>读取通道与限额…</p></div></header><div class="body"><div class="empty">加载中…</div></div></section>`;
  if(poolRouting?.error)return `<section class="panel bare"><header><div><h2>路由与总闸</h2><p>读取失败</p></div>
   <button type="button" class="btn" data-pool-routing-reload>重试</button></header>
   <div class="body"><div class="empty">${esc(poolRouting.error)}</div></div></section>`;
  const lim=poolRouting?.limits,ch=poolRouting?.channels||[];
  const s=lim?.settings||data?.pool?.settings||{};
  const live=lim?.live||data?.pool?.live||{};
  const field=(name,label,value)=>`<label class="field"><span>${label}</span><input name="${name}" inputmode="numeric" pattern="[0-9]*" value="${esc(String(value??''))}"></label>`;
  const orgs=(lim?.organizations||[]).map(o=>`<tr>
   <td><b>${esc(o.name)}</b></td>
   <td>${o.max_concurrent==null&&o.tpm==null?'默认':'单独'}</td>
   <td class="num">${o.effective?.max_concurrent??'—'}<small>现在 ${o.active??0}</small></td>
   <td class="num">${fmt(o.effective?.tpm)}<small>近 1 分 ${fmt(o.tpm_now)}</small></td>
   <td><button type="button" class="btn" data-pool-org-limits="${esc(o.id)}">调整</button></td>
  </tr>`).join('')||'<tr><td colspan="5">暂无企业限额行。</td></tr>';
  const rows=Array.isArray(ch)?ch.map(m=>`<tr>
   <td><b>${esc(m.name||m.id)}</b><div class="note" style="margin:0">${esc(m.upstream_model||'')}</div></td>
   <td>${esc(m.upstream||'—')}</td>
   <td>${m.paused?`已暂停<div class="note" style="margin:0">${esc(m.reason||'')}</div>`:(m.routed?'运行中':'无可用上游')}</td>
   <td class="num">${m.calls??'—'}</td>
   <td class="num">${m.failed??'—'}</td>
   <td class="num">${m.p95_ms==null?'—':Math.round(m.p95_ms)+' ms'}</td>
   <td><button type="button" class="btn" data-pool-channel="${esc(m.id)}" data-paused="${m.paused?'0':'1'}">${m.paused?'恢复':'暂停'}</button></td>
  </tr>`).join():'<tr><td colspan="7">暂无通道数据。</td></tr>';
  return `<section class="panel bare"><header><div><h2>路由与总闸</h2>
   <p>模型通道放行 / 熔断；全平台与企业并发·TPM。现在同时 ${live.active??0} · 近 1 分 TPM ${fmt(live.tpm)}</p></div>
   <button type="button" class="btn" data-pool-routing-reload>刷新路由</button></header>
   <div class="body">
    <form id="poolGatewayLimits" class="formgrid" style="margin-bottom:10px">
     ${field('max_concurrent','全平台同时请求数',s.max_concurrent)}
     ${field('tpm','全平台每分钟 Token',s.tpm)}
     ${field('org_max_concurrent','企业默认同时请求数',s.org_max_concurrent)}
     ${field('org_tpm','企业默认每分钟 Token',s.org_tpm)}
     <div class="form-actions"><button type="submit" class="btn primary">保存总闸</button></div>
    </form>
    <p class="dense-note">超限新请求 429；进行中的请求不受影响。改动立即生效并写操作记录。</p>
    <h3 style="font:12px var(--mono);margin:12px 0 4px;color:var(--muted)">企业限额</h3>
    <table class="table"><thead><tr><th>企业</th><th>来源</th><th class="num">同时请求</th><th class="num">TPM</th><th></th></tr></thead><tbody>${orgs}</tbody></table>
    <h3 style="font:12px var(--mono);margin:12px 0 4px;color:var(--muted)">模型通道</h3>
    <table class="table"><thead><tr><th>模型</th><th>上游</th><th>状态</th><th class="num">30 天调用</th><th class="num">失败</th><th class="num">P95</th><th></th></tr></thead><tbody>${rows}</tbody></table>
   </div></section>`;
 }

 function renderPool(){
  // 无 tool 时的兜底；正常走 servers / routing 原生页
  return renderPoolServers();
 }

 const kindLabel=k=>k==='employee'?'员工':k==='customer_default'?'官网默认':'促销';
 /** 系统预置池不可隐藏：员工、官网默认、促销示例 */
 const poolProtected=p=>p.kind==='employee'||p.kind==='customer_default'||(p.kind==='campaign'&&p.name==='促销示例');
 const poolCanHide=p=>p.kind==='campaign'&&!poolProtected(p);
 function sellPoolTabsHtml(pools,activeId){
  if(!pools?.length)return '<div class="empty">暂无售卖池（请先跑迁移 102）。</div>';
  const visible=pools.filter(p=>p.status==='active'||poolProtected(p));
  const hidden=pools.filter(p=>p.status==='disabled'&&poolCanHide(p));
  const tabs=visible.map(p=>{
   const n=(p.model_ids||[]).length;
   const st=p.status==='active'?'生效':'停用';
   const kindClass=p.kind==='employee'||p.kind==='customer_default'||p.kind==='campaign'?` pool-${p.kind}`:'';
   return `<button type="button" role="tab" data-sell-pool="${esc(p.id)}" aria-selected="${p.id===activeId?'true':'false'}" class="tab${kindClass}${p.id===activeId?' active':''}">${esc(p.name)}<small>${kindLabel(p.kind)} · ${st} · 型号 <b class="pool-model-n">${n}</b></small></button>`;
  }).join('');
  const hiddenBlock=hidden.length?`<details class="pool-hidden-fold"><summary>已隐藏促销池 ${hidden.length}</summary>
   <div class="pool-hidden-list">${hidden.map(p=>`<button type="button" class="btn" data-sell-pool="${esc(p.id)}">${esc(p.name)} · 型号 <b class="pool-model-n">${(p.model_ids||[]).length}</b></button>
    <button type="button" class="btn" data-sell-pool-toggle="${esc(p.id)}" data-status="active">取消隐藏</button>`).join('')}</div></details>`:'';
  return `<div class="vendor-tabs" role="tablist">${tabs}<button type="button" data-sell-pool-new class="btn">+ 新建促销池</button></div>${hiddenBlock}`;
 }

 /** Group by 原厂家族 (DeepSeek / 智谱)；组内字母序。线路供应商写在型号副行。 */
 function groupRoutableByFamily(routable){
  const groups=new Map();
  for(const m of routable){
   const label=m.family_label
    ||(String(m.id).startsWith('deepseek')||String(m.family)==='deepseek'?'DeepSeek'
     :(String(m.id).startsWith('glm')||String(m.family)==='glm'?'智谱 GLM':'其他'));
   if(!groups.has(label))groups.set(label,[]);
   groups.get(label).push(m);
  }
  return [...groups.entries()]
   .sort((a,b)=>a[0].localeCompare(b[0],'zh'))
   .map(([name,models])=>({name,models:models.sort((a,b)=>String(a.id).localeCompare(String(b.id),'en'))}));
 }

 function renderDownstream(){
  const d=data.downstream;
  const pools=d.pools||[];
  const preferred=pools.find(x=>x.kind==='employee')||pools.find(x=>x.kind==='customer_default')||pools[0];
  if(!sellPoolId||!pools.some(p=>p.id===sellPoolId))sellPoolId=preferred?.id||null;
  const p=pools.find(x=>x.id===sellPoolId)||null;
  const routable=d.routable_models||[];
  const selected=new Set(p?.model_ids||[]);
  const h=p?.last_24h||{tokens:0,calls:0,pending:0,charged_yuan:0};
  const groups=groupRoutableByFamily(routable);
  const groupHtml=groups.length?groups.map(g=>{
   const rows=g.models.map(m=>{
    const n=(m.sources||[]).length;
    const src=(m.sources||[]).map(s=>`${s.supplier_name} · ${s.credential_label}`).join('；')||'—';
    const via=n?`经 ${(m.sources||[]).map(s=>s.supplier_name).filter((v,i,a)=>a.indexOf(v)===i).join(' / ')} · ${n} 路`:'无线路';
    return `<label class="pool-model-row" title="${esc(src)}">
     <input type="checkbox" value="${esc(m.id)}" ${selected.has(m.id)?'checked':''}>
     <span><strong>${esc(m.id)}</strong>${m.name&&m.name!==m.id?` <small>${esc(m.name)}</small>`:''}
     <small class="note">${esc(via)}</small></span></label>`;
   }).join('');
   return `<div class="pool-vendor-group"><div class="pool-vendor-h"><strong>${esc(g.name)}</strong><span class="dense-note">${g.models.length} 个型号</span></div>
    <div class="pool-model-grid">${rows}</div></div>`;
  }).join(''):'<p class="dense-note">还没有可勾选型号。请先到「供应商管理」登记 sk- 并挂载。</p>';
  const orphan=p?(p.model_ids||[]).filter(id=>!routable.some(m=>m.id===id)):[];
  const orphanNote=orphan.length?`<p class="dense-note">池内仍在白名单但上游已无挂载：${esc(orphan.join('、'))}（更新前可取消勾选）</p>`:'';
  const orphanRows=orphan.map(id=>`<label class="pool-model-row"><input type="checkbox" value="${esc(id)}" checked>
   <span><strong>${esc(id)}</strong><small class="note">上游暂无挂载</small></span></label>`).join('');
  const hideBtn=poolCanHide(p)
   ?(p.status==='active'
     ?`<button type="button" class="btn" data-sell-pool-toggle="${esc(p.id)}" data-status="disabled">隐藏本池</button>`
     :`<button type="button" class="btn" data-sell-pool-toggle="${esc(p.id)}" data-status="active">取消隐藏</button>`)
   :'';
  const modelPick=p?`<div class="form-actions" style="margin:6px 0">
    <button type="button" class="btn" data-pool-pick="all">一键全选</button>
    <button type="button" class="btn" data-pool-pick="none">一键清空</button>
    <span class="dense-note">更新=整表覆盖白名单；需三次确认</span>
   </div>
   <div class="model-pick pool-pick" id="sellPoolModels">${groupHtml}
    ${orphanRows?`<div class="pool-vendor-group"><div class="pool-vendor-h"><strong>孤儿型号</strong></div><div class="pool-model-grid">${orphanRows}</div></div>`:''}
   </div>
   <p class="dense-note">按原厂家族分组（DeepSeek / 智谱…）；副行写经哪家供应商 Key。若只有 KerAPI 一把上游，家族仍分开，线路都写「经 KerAPI」。勾选单位是官方型号 id。</p>
   ${orphanNote}
   <div class="ops"><button type="button" class="btn primary" data-sell-pool-save="${esc(p.id)}" data-pool-name="${esc(p.name)}">更新本池型号</button>
   <button type="button" class="btn" data-zone="suppliers">去供应商挂型号</button>
   ${hideBtn}</div>`:'';
  const promos=p?.kind==='campaign'?`<h3 style="font:12px var(--mono);margin:10px 0 4px;color:var(--muted)">推广码</h3>
   <div class="ops" style="margin-bottom:8px"><button type="button" class="btn primary" data-sell-promo-new="${esc(p.id)}">生成推广码</button></div>
   ${(p.promos||[]).length?`<table class="table"><thead><tr><th>推广码</th><th>有效期</th><th>最低实付</th><th>状态</th><th></th></tr></thead><tbody>
   ${p.promos.map(c=>`<tr><td><strong>${esc(c.code)}</strong><div class="note" style="margin:0">${esc(c.benefit_copy||'')}</div></td>
    <td>${when(c.starts_at)} – ${when(c.ends_at)}</td><td class="num">¥${(Number(c.min_cash_fen)/100).toFixed(2)}</td>
    <td>${c.status==='active'?'生效':'停用'}</td>
    <td>${c.status==='active'?`<button type="button" class="btn" data-sell-promo-copy="${esc(c.code)}">复制</button> <button type="button" class="btn" data-sell-promo-disable="${esc(c.id)}" data-pool="${esc(p.id)}">停用</button>`:'—'}</td></tr>`).join('')}
   </tbody></table>`:'<div class="empty">还没有推广码。</div>'}`:'';
  const selectedSources=[...new Set(routable.filter(m=>selected.has(m.id)).flatMap(m=>(m.sources||[]).map(s=>s.supplier_name)))];
  const kindHint=p?.kind==='employee'?'内部员工可见目录。改勾选并保存后，员工 Key 立刻跟随本池。'
   :p?.kind==='customer_default'?'官网客户默认模型铺。改这里 = 改全站客户可见目录。'
   :'促销池：有有效推广码的客户走本池目录。';
  const dash=p?`<div class="vendor-block bare">
   <div class="vendor-block-h"><strong>${esc(p.name)}</strong>
    <span class="dense-note">${kindLabel(p.kind)}${p.key_ttl_days?` · TTL ${p.key_ttl_days}d`:''}</span>
    <span class="pill ${p.status==='active'?'ok':'warn'}">${p.status}</span></div>
   <div class="body">
    <div class="grid muted-stats">
     <div class="stat"><small>本池型号</small><b>${(p.model_ids||[]).length}</b></div>
     <div class="stat"><small>Key 活跃 / 总计</small><b>${p.keys?.active??0} / ${p.keys?.total??0}</b></div>
     <div class="stat"><small>24h Token</small><b>${fmt(h.tokens)}</b></div>
     <div class="stat"><small>24h 调用 / 在途</small><b>${h.calls} / ${h.pending}</b></div>
     <div class="stat"><small>24h 记账</small><b>${yuan(h.charged_yuan)}</b></div>
     <div class="stat"><small>覆盖供应商</small><b>${selectedSources.length||'—'}</b></div>
    </div>
    <p class="dense-note" style="margin-top:6px">${kindHint}</p>
    ${p.benefit_copy?`<p class="dense-note">${esc(p.benefit_copy)}</p>`:''}
    <h3 style="font:12px var(--mono);margin:10px 0 4px;color:var(--muted)">可挂进本池的型号（按供应商）</h3>${modelPick}
    ${promos}
   </div></div>`:'<div class="empty">请选择售卖池。</div>';
  return `<section class="panel bare"><header><div><h2>售卖 Pool</h2><p>${esc(d.focus)}</p></div></header>
   <div class="body">
    <p class="dense-note">${esc(d.gap_note)}</p>
    ${sellPoolTabsHtml(pools,sellPoolId)}
    ${dash}
   </div>${actionsHtml(d.actions)}</section>`;
 }

 const titles={
  upstream:['上游 Key','看板看通不通；和官方比看真伪/质量；供应扣费核对比对账单。'],
  suppliers:['供应商管理','厂商登记、挂载目录、用量摘要。验真/对比请进「上游 Key → 工具」。'],
  supplier:['供应商管理','登记→同步目录→勾选挂载；同步用量 / 测连通 / 停用过期残留。'],
  pool:['能力池 · 上海','服务器与路由总闸；业务铺在下游售卖。'],
  downstream:['下游售卖 Pool','员工 / 官网 / 促销铺：勾选型号白名单 + 聚合用量。']
 };

 function draw(){
  if(!['upstream','suppliers','supplier','pool','downstream'].includes(zone)){zone='suppliers';supplierId=null;tool=null;labTab=null;}
  ensureSupplierZone();
  if(zone==='pool'&&(!tool||!ZONE_TOOLS.pool.has(tool))){tool='servers';labTab=null;}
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
  // 能力池 servers/routing 本页原生渲染；lab iframe 只给上游工具/扣费等用
  const showTool=Boolean(tool)&&parentSection()!=='pool';
  showLabDock(showTool);
  let body;
  if(zone==='pool'){
   body=poolToolTabs()+(tool==='routing'?renderPoolRouting():renderPoolServers());
  }else if(showTool){
   const chrome=parentSection()==='upstream'?upstreamToolTabs()
    :parentSection()==='suppliers'?supplierToolTabs()
    :'';
   body=chrome+renderLabChrome();
  }else{
   body=zone==='upstream'?upstreamToolTabs()+renderUpstream()
    :zone==='supplier'?supplierToolTabs()+renderSupplierDetail()
    :zone==='suppliers'?supplierToolTabs()+renderSuppliersEmpty()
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
  if(zone==='pool')tool='servers';
  draw();
 });
 document.addEventListener('click',async e=>{
  const labTool=e.target.closest('[data-lab-tool]');
  if(labTool){
   e.preventDefault();
   tool='tools';labTab=labTool.dataset.labTool;zone='upstream';
   draw();return;
  }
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
   zone=zoneBtn.dataset.zone;supplierId=zone==='suppliers'?pickDefaultSupplier():null;tool=zone==='pool'?'servers':null;labTab=null;draw();return;
  }
  if(e.target.closest('[data-refresh]')){e.target.disabled=true;try{await load();toast('已刷新');}catch(err){toast(err.message);}finally{e.target.disabled=false;}return;}
  if(e.target.closest('[data-pool-routing-reload]')){
   e.target.disabled=true;poolRouting=null;try{await loadPoolRouting();toast('路由已刷新');}catch(err){toast(err.message);}finally{e.target.disabled=false;}return;
  }
  const poolCh=e.target.closest('[data-pool-channel]');
  if(poolCh){
   const pause=poolCh.dataset.paused==='1';
   const reason=pause?prompt('暂停原因（员工调用会立即停止）'):'';
   if(pause&&!reason)return;
   poolCh.disabled=true;
   try{
    await api('/api/staff/lab/channels/'+encodeURIComponent(poolCh.dataset.poolChannel),{method:'POST',body:JSON.stringify({paused:pause,reason:reason||''})});
    poolRouting=null;await loadPoolRouting();toast(pause?'已暂停通道':'已恢复通道');
   }catch(err){toast(err.message);}
   finally{poolCh.disabled=false;}
   return;
  }
  const orgLim=e.target.closest('[data-pool-org-limits]');
  if(orgLim){
   const o=(poolRouting?.limits?.organizations||[]).find(x=>x.id===orgLim.dataset.poolOrgLimits);
   if(!o)return;
   const defMax=poolRouting?.limits?.settings?.org_max_concurrent;
   const defTpm=poolRouting?.limits?.settings?.org_tpm;
   const max=prompt(`${o.name} 同时请求数（留空用默认 ${defMax}）`,o.max_concurrent??'');
   if(max===null)return;
   const tpm=prompt(`${o.name} 每分钟 Token（留空用默认 ${defTpm}）`,o.tpm??'');
   if(tpm===null)return;
   orgLim.disabled=true;
   try{
    await api('/api/staff/lab/gateway-limits/organizations/'+encodeURIComponent(o.id),{method:'POST',body:JSON.stringify({max_concurrent:max,tpm})});
    poolRouting=null;await loadPoolRouting();toast('已更新 '+o.name);
   }catch(err){toast(err.message);}
   finally{orgLim.disabled=false;}
   return;
  }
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
  const poolPick=e.target.closest('[data-pool-pick]');
  if(poolPick){
   const on=poolPick.dataset.poolPick==='all';
   document.querySelectorAll('#sellPoolModels input[type=checkbox]').forEach(i=>{i.checked=on;});
   return;
  }
  if(savePool){
   const box=$('#sellPoolModels');
   const model_ids=[...new Set([...box.querySelectorAll('input[type=checkbox]:checked')].map(i=>i.value))];
   const poolName=savePool.dataset.poolName||'本池';
   if(!confirm(`① 即将整表覆盖「${poolName}」型号白名单（勾选 ${model_ids.length} 个）。\n客户/员工 Key 会立刻跟随新目录。继续？`))return;
   const typed=prompt(`② 高风险操作：请输入「更新本池型号」四个字确认（勿随意改官网/员工池）：`);
   if(typed!=='更新本池型号'){toast(typed==null?'已取消':'确认文案不正确，未更新');return;}
   if(!confirm(`③ 最后确认：立即更新「${poolName}」为 ${model_ids.length} 个型号？`))return;
   savePool.disabled=true;
   try{
    await api('/api/staff/gateway/sell-pools/'+encodeURIComponent(savePool.dataset.sellPoolSave),{method:'PATCH',body:JSON.stringify({model_ids})});
    await load();toast('已更新本池型号');
   }catch(err){toast(err.message);}
   finally{savePool.disabled=false;}
   return;
  }
  const togglePool=e.target.closest('[data-sell-pool-toggle]');
  if(togglePool){
   const hide=togglePool.dataset.status==='disabled';
   if(hide&&!confirm('隐藏后主标签不再显示本促销池（可从「已隐藏」恢复）。确定隐藏？'))return;
   togglePool.disabled=true;
   try{
    await api('/api/staff/gateway/sell-pools/'+encodeURIComponent(togglePool.dataset.sellPoolToggle),{method:'PATCH',body:JSON.stringify({status:togglePool.dataset.status})});
    await load();toast(hide?'已隐藏':'已取消隐藏');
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
  const healthPick=e.target.closest('[data-health-pick]');
  if(healthPick){
   const kid=healthPick.dataset.healthPick,mid=healthPick.dataset.model;
   if(kid&&mid){
    if(healthModelSel.get(kid)===mid)healthModelSel.delete(kid);
    else healthModelSel.set(kid,mid);
    draw();
   }
   return;
  }
  const modelFold=e.target.closest('[data-key-fold]');
  if(modelFold&&e.target.closest('summary')){
   setTimeout(()=>{
    const id=modelFold.dataset.keyFold;
    if(modelFold.open)openModelKeys.add(id);else openModelKeys.delete(id);
   },0);
  }
  const sync=e.target.closest('[data-sync]');
  if(sync){
   sync.disabled=true;
   try{
    await api('/api/staff/lab/credentials/'+encodeURIComponent(sync.dataset.sync)+'/sync-usage',{method:'POST',body:'{}'});
    toast('已拉取对方用量/余额');await load();
   }catch(err){toast(err.message);sync.disabled=false;}
   return;
  }
  const discover=e.target.closest('[data-discover]');
  if(discover){
   discover.disabled=true;
   try{
    const id=discover.dataset.discover;
    const r=await api('/api/staff/lab/credentials/'+encodeURIComponent(id)+'/discover',{method:'POST',body:'{}'});
    if(r.error_code){toast('同步目录失败：'+r.error_code);discover.disabled=false;return;}
    const models=Array.isArray(r.model_ids)?r.model_ids:[];
    const stale=r.stale_count||0;
    const key=(data.upstream.keys||[]).find(k=>k.id===id);
    registerWizard={credentialId:id,supplierId:key?.supplier_id||supplierId,label:key?.label||'Key',modelIds:models,selected:[...models],error:null};
    toast('目录 '+models.length+' 个型号'+(stale?` · ${stale} 个挂载已过期`:'')+'，请勾选挂载');
    await load();
   }catch(err){toast(err.message);}
   finally{discover.disabled=false;}
   return;
  }
  const probe=e.target.closest('[data-probe]');
  if(probe){
   const kid=probe.dataset.probe;
   openModelKeys.add(kid);
   probe.disabled=true;probe.textContent='探测中…';
   try{
    const r=await api('/api/staff/lab/credentials/'+encodeURIComponent(kid)+'/check',{method:'POST',body:'{}'});
    toast(r.ok?`连通检查通过 ${r.passed} · ${r.latency_ms} ms`:`连通不通 ${r.passed}${r.error?' · '+r.error:''}`);
    await load();
   }catch(err){toast(err.message);probe.disabled=false;probe.textContent='测连通';}
   return;
  }
  const disableStale=e.target.closest('[data-disable-stale]');
  if(disableStale){
   if(!confirm('只停用该 Key 下「上游目录已不返回」的过期挂载？不停用整把 Key。'))return;
   disableStale.disabled=true;
   try{
    const r=await api('/api/staff/lab/credentials/'+encodeURIComponent(disableStale.dataset.disableStale)+'/disable-stale',{method:'POST',body:'{}'});
    toast(`已清掉 ${r.disabled_count} 个过期型号`);await load();
   }catch(err){toast(err.message);disableStale.disabled=false;}
   return;
  }
  const disable=e.target.closest('[data-disable]');
  if(disable){
   const label=disable.dataset.label||'这把 Key';
   if(!confirm(`① 停用上游 Key「${label}」？\n挂在它上面的型号将不能再探测，也不能再作为上游来源。`))return;
   if(!confirm(`② 再确认：能力池 / 售卖池若依赖此 Key 上的型号，会受影响。\n确定继续？`))return;
   if(!confirm(`③ 最后确认：立即停用「${label}」。此操作需重新登记才能恢复。`))return;
   disable.disabled=true;
   try{
    await api('/api/staff/lab/credentials/'+encodeURIComponent(disable.dataset.disable)+'/disable',{method:'POST',body:'{}'});
    toast('已停用 Key');await load();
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
  const form=e.target;
  if(form.id==='poolGatewayLimits'){
   e.preventDefault();
   const button=form.querySelector('[type=submit]');
   if(button)button.disabled=true;
   try{
    const body=Object.fromEntries(new FormData(form));
    await api('/api/staff/lab/gateway-limits',{method:'POST',body:JSON.stringify(body)});
    poolRouting=null;await loadPoolRouting();await load();
    toast('网关总闸已保存');
   }catch(err){toast(err.message);}
   finally{if(button)button.disabled=false;}
   return;
  }
  if(form.id!=='upstreamKeyForm')return;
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
  // Lab iframe 内点「评测 Key」等深链：同步外壳标题与返回条
  if(e.data?.type==='lab-tab'&&e.source===labFrame()?.contentWindow&&typeof e.data.tab==='string'){
   if(parentSection()==='upstream'){
    let t=e.data.tab;if(t==='identity'||t==='compare')t='official';
    tool=t==='billing'?'billing':'tools';labTab=t==='billing'?null:t;labDesiredTab=t==='billing'?'billing':t;draw();
   }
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

 load().catch(err=>{
  const timed=err?.name==='TimeoutError'||/aborted|timeout/i.test(String(err?.message||err));
  $('#banner').textContent=timed?'读取超时':'读取失败';
  $('#content').innerHTML=`<div class="empty">${esc(timed?'技术后台数据读取超时，请点刷新重试。':(err.message||'读取失败'))}</div><p style="text-align:center"><button type="button" class="btn primary" data-refresh>重试</button></p>`;
  toast(err.message||'读取失败');
 });
})();
