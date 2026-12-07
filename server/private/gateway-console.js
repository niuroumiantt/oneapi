(()=>{
 const $=s=>document.querySelector(s);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fmt=n=>{const x=Number(n);if(!Number.isFinite(x))return '—';if(Math.abs(x)>=1e8)return (x/1e8).toFixed(2)+' 亿';if(Math.abs(x)>=1e4)return (x/1e4).toFixed(1)+' 万';return String(Math.round(x*100)/100);};
 const yuan=v=>{const n=Number(v);return Number.isFinite(n)?'¥'+n.toFixed(4):'—';};
 const when=iso=>{if(!iso)return '—';try{return new Date(iso).toLocaleString('zh-CN',{hour12:false});}catch{return String(iso);}};
 const hostOf=url=>{try{return new URL(url).host;}catch{return url||'—';}};
 const bytes=n=>{const x=Number(n);if(!Number.isFinite(x))return '—';if(x>=1e9)return (x/1e9).toFixed(2)+' GB';if(x>=1e6)return (x/1e6).toFixed(1)+' MB';if(x>=1e3)return (x/1e3).toFixed(0)+' KB';return x+' B';};
 let data=null,zone=location.hash.slice(1)||'upstream',toastTimer;
 const toast=msg=>{const el=$('#toast');el.textContent=msg;el.style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>{el.style.display='none';},3200);};
 const api=async(path,opts)=>{
  const r=await fetch(path,{credentials:'same-origin',...opts,headers:{'Content-Type':'application/json',...(opts?.headers||{})}});
  const body=await r.json().catch(()=>({}));
  if(r.status===401){location.href='/api/staff/login?next=gateway';throw Error('请先登录');}
  if(!r.ok)throw Error(body.error||body.message||('HTTP '+r.status));
  return body;
 };
 const purposeLabel=p=>p==='gateway_standby'?'官方备用':'KerAPI/采购';
 const actionsHtml=(list,extra='')=>`<div class="ops">${(list||[]).map(a=>`<a class="btn" href="${esc(a.href)}">${esc(a.label)}</a>`).join('')}${extra}<button type="button" class="btn primary" data-refresh>刷新数据</button></div>`;

 function tokenUsageHtml(k){
  const t=k.token_usage;
  if(!t||t.unavailable)return `<span class="pill warn">额度 —</span><div class="note" style="margin:2px 0 0">未返回 / 未同步</div>`;
  if(t.unlimited_quota)return `<span class="pill ok">无限额度</span><div class="note" style="margin:2px 0 0">同步 ${esc(when(k.token_usage_at))}</div>`;
  return `<div class="num">已用 ${fmt(t.total_used)} · 剩余 ${fmt(t.total_available)}</div>
   <div class="note" style="margin:2px 0 0">授权 ${fmt(t.total_granted)} · ${esc(when(k.token_usage_at))}</div>`;
 }

 function modelsHtml(k){
  const list=(k.models_24h||[]).slice(0,5);
  if(!list.length)return '';
  return `<ul class="models-mini">${list.map(m=>`<li><span>${esc(m.model_id)}</span><span>${m.calls} · ${yuan(m.amount)}${m.share!=null?' · '+Math.round(m.share*100)+'%':''}</span></li>`).join('')}</ul>`;
 }

 function registerForm(){
  const u=data.upstream,sup=u.suppliers||[];
  const ready=data.meta.credential_ready!==false;
  const opts=sup.length?sup.map(s=>`<option value="${esc(s.id)}">${esc(s.name)}${s.key_count?` · ${s.key_count} Key`:''}</option>`).join(''):'<option value="">暂无供应商，请先在业务台建立</option>';
  return `<section class="panel"><header><div><h2>操作 · 登记上游 Key</h2>
   <p>粘贴 kerapi.cn 控制台生成的 <code>sk-…</code>。不存网站用户名密码；Key 加密入库后用于同步用量与额度。</p></div></header>
   <div class="body">
    ${ready?'':`<p class="note" style="color:var(--bad)">凭据加密密钥未配置，无法登记。请先配置 SUPPLIER_LAB_SECRET。</p>`}
    <form id="upstreamKeyForm" class="formgrid" autocomplete="off">
     <label><span>供应商</span><select name="supplier_id" required ${ready?'':'disabled'}>${opts}</select></label>
     <label><span>Key 别名</span><input name="label" maxlength="100" required placeholder="例如：KerAPI 生产" ${ready?'':'disabled'}></label>
     <label><span>API Base URL</span><input name="base_url" type="url" required value="${esc(u.default_base_url||'https://kerapi.cn')}" placeholder="https://kerapi.cn" ${ready?'':'disabled'}></label>
     <label class="wide"><span>API Key</span><input name="api_key" type="password" autocomplete="new-password" required maxlength="1000" placeholder="sk-… 或粘贴 {&quot;key&quot;:&quot;…&quot;,&quot;url&quot;:&quot;…&quot;}" ${ready?'':'disabled'}></label>
     <div class="form-actions wide">
      <button type="submit" class="btn primary" ${ready&&sup.length?'':'disabled'}>加密登记</button>
      <span class="note" style="margin:0">登记后出现在下方操作表；点「刷新上游」拉取 KerAPI 用量与额度。</span>
     </div>
    </form>
   </div></section>`;
 }

 function renderUpstream(){
  const u=data.upstream,agg=u.aggregate_7d,a24=u.aggregate_24h||{calls:0,amount:'0'};
  const rows=u.keys.length?`<div class="body" style="padding:0;overflow:auto"><table class="table"><thead><tr>
   <th>Key / 上游</th><th>24h 用量</th><th>额度</th><th>7 日探测</th><th>延迟 / 成功率</th><th>确认</th><th>操作</th>
  </tr></thead><tbody>${u.keys.map(k=>`<tr>
   <td><strong>${esc(k.label)}</strong><div class="note" style="margin:2px 0 0">${esc(k.supplier_name)} · ${esc(hostOf(k.base_url))} · ${esc(purposeLabel(k.purpose))} · 型号 ${k.model_count}
    <br>指纹 ${esc(k.fingerprint)} · 最近探测 ${esc(when(k.last_test_at))} · 同步 ${esc(when(k.last_sync_at))}</div>
    ${k.disabled_at?'<span class="pill bad">已停用</span>':'<span class="pill ok">有效</span>'}
    ${modelsHtml(k)}
   </td>
   <td class="num">${k.calls_24h} 次<br>${fmt(k.tokens_24h)} tok<br>${yuan(k.amount_24h)}</td>
   <td>${tokenUsageHtml(k)}</td>
   <td class="num">${k.probes_7d}<div class="note" style="margin:0">${yuan(k.probe_cost_7d)}</div></td>
   <td class="num">${k.latency_avg_7d??'—'} / ${k.latency_p95_7d??'—'} ms
    <div class="note" style="margin:0">${k.success_rate_7d==null?'—':Math.round(k.success_rate_7d*100)+'%'}</div></td>
   <td><span class="pill ${k.tech_ok?'ok':'warn'}">技术 ${k.tech_ok?'✓':'待'}</span>
    <span class="pill ${k.business_ok?'ok':'warn'}">商务 ${k.business_ok?'✓':'待'}</span></td>
   <td>${k.disabled_at?'—':`<div class="row-actions">
     <button type="button" class="btn" data-confirm="tech" data-id="${esc(k.id)}" data-val="${k.tech_ok?'0':'1'}">${k.tech_ok?'撤销技术':'技术确认'}</button>
     <button type="button" class="btn" data-confirm="business" data-id="${esc(k.id)}" data-val="${k.business_ok?'0':'1'}">${k.business_ok?'撤销商务':'商务确认'}</button>
     ${k.kerapi?`<button type="button" class="btn" data-sync="${esc(k.id)}">同步用量</button>`:''}
     <button type="button" class="btn" data-discover="${esc(k.id)}">探测型号</button>
     <button type="button" class="btn" data-disable="${esc(k.id)}">停用</button>
    </div>`}</td>
  </tr>`).join('')}</tbody></table></div>`:'<div class="body"><div class="empty">尚无上游 Key。用上方表单登记采购 sk-；本台负责观察、同步与确认。</div></div>';

  const refreshBtn=`<button type="button" class="btn primary" data-upstream-refresh>刷新上游</button>`;
  return `${registerForm()}
   <section class="panel"><header><div><h2>观察 · 上游健康与用量</h2><p>${esc(u.focus)}</p></div></header>
   <div class="body">
    <div class="grid">
     <div class="stat"><small>有效 Key</small><b>${u.active}</b></div>
     <div class="stat"><small>24h 调用 / 消耗</small><b style="font-size:15px">${a24.calls} / ${yuan(a24.amount)}</b></div>
     <div class="stat"><small>7 日探测 · 延迟</small><b style="font-size:14px">${agg.probes} · ${agg.latency_avg??'—'}/${agg.latency_p95??'—'} ms</b></div>
     <div class="stat ${u.awaiting_tech||u.awaiting_business?'warn':''}"><small>待技术 / 待商务</small><b>${u.awaiting_tech} / ${u.awaiting_business}</b></div>
    </div>
    <p class="note">24h 用量与模型占比来自已同步的 KerAPI 调用记录；额度来自 <code>/api/usage/token</code>。非完整账户账单。</p>
   </div>${rows}${actionsHtml(u.actions,refreshBtn)}</section>`;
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

 function sideBlock(side){
  const h=side.last_24h;
  const top=side.top_keys?.length?`<table class="table"><thead><tr><th>Key</th><th>24h 调用</th><th>Token</th><th>记账费用</th></tr></thead><tbody>
   ${side.top_keys.map(k=>`<tr>
    <td><strong>${esc(k.label)}</strong><div class="note" style="margin:0">${esc(k.owner_name)} · 尾号 ${esc(k.key_hint)}</div></td>
    <td class="num">${k.calls_24h}</td><td class="num">${fmt(k.tokens_24h)}</td><td class="num">${yuan(k.charged_24h)}</td>
   </tr>`).join('')}</tbody></table>`:'<div class="empty">近 24 小时无活跃 Key。</div>';
  return `<div class="panel" style="margin:0"><header><div><h2>${esc(side.label)}</h2>
   <p>有效 ${side.keys.active} · 历史 ${side.keys.total}</p></div></header>
   <div class="body">
    <div class="grid">
     <div class="stat"><small>24h Token</small><b>${fmt(h.tokens)}</b></div>
     <div class="stat"><small>24h 调用 / 在途</small><b>${h.calls} / ${h.pending}</b></div>
     <div class="stat"><small>24h 记账费用</small><b>${yuan(h.charged_yuan)}</b></div>
    </div>${top}
   </div></div>`;
 }

 function renderDownstream(){
  const d=data.downstream;
  return `<section class="panel"><header><div><h2>观察 · 下游在运作</h2><p>${esc(d.focus)}</p></div></header>
   <div class="body">
    <p class="note">${esc(d.gap_note)}</p>
    <div class="split">${sideBlock(d.internal)}${sideBlock(d.external)}</div>
   </div>${actionsHtml(d.actions)}</section>`;
 }

 const titles={
  upstream:['上游 Key','登记采购 Key，观察延迟/用量/额度；技术/商务确认与同步。'],
  pool:['能力池 · 上海阿里云','看服务器采样、容器健康、公司总闸与实例心跳。'],
  downstream:['下游发出的 Key','内部分员工、外部分客户：在运作 Key、Token、本台费用。']
 };

 function draw(){
  if(!['upstream','pool','downstream'].includes(zone))zone='upstream';
  location.hash=zone;
  $('#banner').textContent=data.meta.note;
  $('#title').textContent=titles[zone][0];
  $('#subtitle').textContent=titles[zone][1];
  $('#meta').textContent=`SHA ${(data.meta.source_sha||'local').slice(0,12)} · ${when(data.meta.generated_at)}`;
  document.querySelectorAll('#nav button').forEach(b=>b.classList.toggle('active',b.dataset.zone===zone));
  $('#content').innerHTML=zone==='upstream'?renderUpstream():zone==='pool'?renderPool():renderDownstream();
  if(zone==='upstream'){
   const sel=$('#upstreamKeyForm [name=supplier_id]');
   const kerapi=(data.upstream.suppliers||[]).find(s=>/kerapi/i.test(s.name||''));
   if(sel&&kerapi&&!sel.value)sel.value=kerapi.id;
  }
  if(window.parent!==window)parent.postMessage({type:'workspace-position',section:zone},location.origin);
 }

 async function load(){
  data=await api('/api/staff/gateway/overview');
  draw();
 }

 document.getElementById('nav').addEventListener('click',e=>{
  const b=e.target.closest('[data-zone]');if(!b)return;zone=b.dataset.zone;draw();
 });
 document.addEventListener('click',async e=>{
  if(e.target.closest('[data-refresh]')){e.target.disabled=true;try{await load();toast('已刷新');}catch(err){toast(err.message);}finally{e.target.disabled=false;}return;}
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
  const sync=e.target.closest('[data-sync]');
  if(sync){
   sync.disabled=true;
   try{
    await api('/api/staff/lab/credentials/'+encodeURIComponent(sync.dataset.sync)+'/sync-usage',{method:'POST',body:'{}'});
    toast('用量已同步');await load();
   }catch(err){toast(err.message);sync.disabled=false;}
   return;
  }
  const discover=e.target.closest('[data-discover]');
  if(discover){
   discover.disabled=true;
   try{
    const r=await api('/api/staff/lab/credentials/'+encodeURIComponent(discover.dataset.discover)+'/discover',{method:'POST',body:'{}'});
    toast(r.error_code?'探测已记录：'+r.error_code:'发现 '+(r.model_ids?.length||0)+' 个型号');
    await load();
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
  const b=e.target.closest('[data-confirm]');if(!b)return;
  b.disabled=true;
  try{
   const body=b.dataset.confirm==='tech'?{tech_ok:b.dataset.val==='1'}:{business_ok:b.dataset.val==='1'};
   await api('/api/staff/gateway/credentials/'+encodeURIComponent(b.dataset.id)+'/confirm',{method:'POST',body:JSON.stringify(body)});
   toast('已更新确认（本进程）');await load();
  }catch(err){toast(err.message);b.disabled=false;}
 });
 document.addEventListener('submit',async e=>{
  const form=e.target;if(form.id!=='upstreamKeyForm')return;
  e.preventDefault();
  const button=form.querySelector('[type=submit]');
  if(button)button.disabled=true;
  try{
   const body=Object.fromEntries(new FormData(form));
   await api('/api/staff/lab/credentials',{method:'POST',body:JSON.stringify(body)});
   form.querySelector('[name=api_key]').value='';
   toast('Key 已加密登记');
   await load();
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
 window.addEventListener('hashchange',()=>{zone=location.hash.slice(1)||'upstream';if(data)draw();});
 window.addEventListener('message',e=>{
  if(e.origin!==location.origin||e.source!==parent||e.data?.type!=='workspace-navigate')return;
  const section=e.data.section;
  if(typeof section==='string'&&['upstream','pool','downstream','overview'].includes(section)){
   zone=section==='overview'?'upstream':section;if(data)draw();
  }
 });

 load().catch(err=>{$('#content').innerHTML=`<div class="empty">${esc(err.message)}</div>`;toast(err.message);});
})();
