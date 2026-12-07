(()=>{
 const $=s=>document.querySelector(s);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fmt=n=>{const x=Number(n);if(!Number.isFinite(x))return '—';if(Math.abs(x)>=1e8)return (x/1e8).toFixed(2)+' 亿';if(Math.abs(x)>=1e4)return (x/1e4).toFixed(1)+' 万';return String(Math.round(x*100)/100);};
 const yuan=v=>{const n=Number(v);return Number.isFinite(n)?'¥'+n.toFixed(4):'—';};
 const when=iso=>{if(!iso)return '—';try{return new Date(iso).toLocaleString('zh-CN',{hour12:false});}catch{return String(iso);}};
 const hostOf=url=>{try{return new URL(url).host;}catch{return url||'—';}};
 const bytes=n=>{const x=Number(n);if(!Number.isFinite(x))return '—';if(x>=1e9)return (x/1e9).toFixed(2)+' GB';if(x>=1e6)return (x/1e6).toFixed(1)+' MB';if(x>=1e3)return (x/1e3).toFixed(0)+' KB';return x+' B';};
 let data=null,zone=location.hash.slice(1)||'upstream',toastTimer;
 const toast=msg=>{const el=$('#toast');el.textContent=msg;el.style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>{el.style.display='none';},2800);};
 const api=async(path,opts)=>{
  const r=await fetch(path,{credentials:'same-origin',...opts,headers:{'Content-Type':'application/json',...(opts?.headers||{})}});
  const body=await r.json().catch(()=>({}));
  if(r.status===401){location.href='/api/staff/login?next=gateway';throw Error('请先登录');}
  if(!r.ok)throw Error(body.error||body.message||('HTTP '+r.status));
  return body;
 };
 const purposeLabel=p=>p==='gateway_standby'?'官方备用':'KerAPI/采购';
 const actionsHtml=(list)=>`<div class="ops">${(list||[]).map(a=>`<a class="btn" href="${esc(a.href)}">${esc(a.label)}</a>`).join('')}<button type="button" class="btn primary" data-refresh>刷新数据</button></div>`;

 function renderUpstream(){
  const u=data.upstream,agg=u.aggregate_7d;
  const rows=u.keys.length?`<div class="body" style="padding:0;overflow:auto"><table class="table"><thead><tr>
   <th>Key / 上游</th><th>7 日探测</th><th>延迟 avg / p95</th><th>成功率</th><th>探测费用</th><th>确认</th><th>操作</th>
  </tr></thead><tbody>${u.keys.map(k=>`<tr>
   <td><strong>${esc(k.label)}</strong><div class="note" style="margin:2px 0 0">${esc(k.supplier_name)} · ${esc(hostOf(k.base_url))} · ${esc(purposeLabel(k.purpose))} · 型号 ${k.model_count}
    <br>指纹 ${esc(k.fingerprint)} · 最近探测 ${esc(when(k.last_test_at))}</div>
    ${k.disabled_at?'<span class="pill bad">已停用</span>':'<span class="pill ok">有效</span>'}
   </td>
   <td class="num">${k.probes_7d}</td>
   <td class="num">${k.latency_avg_7d??'—'} / ${k.latency_p95_7d??'—'} ms</td>
   <td class="num">${k.success_rate_7d==null?'—':Math.round(k.success_rate_7d*100)+'%'}</td>
   <td class="num">${yuan(k.probe_cost_7d)}</td>
   <td><span class="pill ${k.tech_ok?'ok':'warn'}">技术 ${k.tech_ok?'✓':'待'}</span>
    <span class="pill ${k.business_ok?'ok':'warn'}">商务 ${k.business_ok?'✓':'待'}</span></td>
   <td>${k.disabled_at?'—':`<div class="row-actions">
     <button type="button" class="btn" data-confirm="tech" data-id="${esc(k.id)}" data-val="${k.tech_ok?'0':'1'}">${k.tech_ok?'撤销技术':'技术确认'}</button>
     <button type="button" class="btn" data-confirm="business" data-id="${esc(k.id)}" data-val="${k.business_ok?'0':'1'}">${k.business_ok?'撤销商务':'商务确认'}</button>
    </div>`}</td>
  </tr>`).join('')}</tbody></table></div>`:'<div class="body"><div class="empty">尚无上游 Key。先在业务台建供应商并登记采购 Key；本台负责观察与确认。</div></div>';

  return `<section class="panel"><header><div><h2>观察 · 上游健康</h2><p>${esc(u.focus)}</p></div></header>
   <div class="body">
    <div class="grid">
     <div class="stat"><small>有效 Key</small><b>${u.active}</b></div>
     <div class="stat"><small>7 日探测次数</small><b>${agg.probes}</b></div>
     <div class="stat"><small>7 日延迟 avg / p95</small><b>${agg.latency_avg??'—'} / ${agg.latency_p95??'—'} ms</b></div>
     <div class="stat ${u.awaiting_tech||u.awaiting_business?'warn':''}"><small>待技术 / 待商务</small><b>${u.awaiting_tech} / ${u.awaiting_business}</b></div>
    </div>
    <p class="note">定时探测与厂商专页后续迁入；此刻先把现有 Key 的延迟、成功率、探测费用和确认动作放在一张操作表里。</p>
   </div>${rows}${actionsHtml(u.actions)}</section>`;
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
  upstream:['上游 Key','观察延迟、成功率与探测费用；技术/商务确认与同步操作。'],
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
  const b=e.target.closest('[data-confirm]');if(!b)return;
  b.disabled=true;
  try{
   const body=b.dataset.confirm==='tech'?{tech_ok:b.dataset.val==='1'}:{business_ok:b.dataset.val==='1'};
   await api('/api/staff/gateway/credentials/'+encodeURIComponent(b.dataset.id)+'/confirm',{method:'POST',body:JSON.stringify(body)});
   toast('已更新确认（本进程）');await load();
  }catch(err){toast(err.message);b.disabled=false;}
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
