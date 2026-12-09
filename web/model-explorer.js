/* Public discovery follows live upstream Key mounts (/api/public/models.available). */
(() => {
 'use strict';
 // Curated rich pages first; any other currently-available official model still appears in the selector.
 const curated=['deepseek-flash','glm-5.3','glm-5.3-flash'];
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const icon=n=>`<span data-icon="${n}" aria-hidden="true"></span>`;
 const brand=m=>{
  const id=String(m?.id||''),family=String(m?.family||'');
  if(family.startsWith('deepseek')||id.startsWith('deepseek'))return 'deepseek';
  if(family==='moonshot'||id.startsWith('kimi'))return 'moonshot';
  if(family.startsWith('glm')||id.startsWith('glm'))return 'zhipu';
  return family||'model';
 };
 const brandAlt={deepseek:'DeepSeek',zhipu:'智谱 BigModel',moonshot:'Kimi · 月之暗面'};
 const brandLogo=m=>{
  const b=brand(m);
  if(b==='deepseek'||b==='zhipu')return `<img src="assets/model-brands/${b}.svg" alt="${brandAlt[b]}" width="143" height="29">`;
  return `<span class="mx-brand-text" aria-label="${esc(brandAlt[b]||m.name||b)}">${esc(brandAlt[b]||m.name||b)}</span>`;
 };
 const profiles={
  'deepseek-flash':{label:'通用与代码',word:'Flash',lead:'日常写作、代码辅助与图像理解。',intro:'一个兼顾日常工作与开发任务的通用模型。按任务切换思考模式，从快速整理到多步分析。',scenes:[['写作与整理','整理会议记录、改写内容，提取长文中的重点。','把这份会议记录整理为决策、待办和负责人。'],['代码辅助','解释实现、检查边界条件，协助编写和修复代码。','检查这段代码的边界条件，给出最小修改与验证方法。'],['图像理解','读取截图和图表，结合文字问题提取信息。','提取截图中的关键字段，不确定的内容标记为待确认。']],limit:'支持理解图片，输出为文本；不生成图片。复杂任务请为思考和最终回答留足输出预算。'},
  'glm-5.3':{label:'复杂文本任务',word:'5.3',lead:'长文本分析、多步推理与工具协作。',intro:'面向复杂文本工作的旗舰型号。始终先思考再回答，适合把长文档、需求和多步任务放在一起处理。',scenes:[['长文分析','梳理多份文本的观点、假设和冲突，保留原文依据。','对比这两份方案，列出分歧、证据和还需要确认的问题。'],['开发规划','结合需求与现有实现，拆分修改步骤和验收条件。','阅读需求和代码，给出分阶段实施方案与验收清单。'],['工具协作','在应用提供的工具之间组织多步调用。','先检索相关记录，再汇总异常；缺失信息时不要猜测。']],limit:'仅接受文本。思考不可关闭，短回答也需要预留思考预算；长上下文上限不代表实际任务效果。'},
  'glm-5.3-flash':{label:'轻量与看图',word:'Flash',lead:'用更低的 Token 成本，处理日常任务。',intro:'面向高频文本与图像理解任务的轻量选择。支持调整思考强度，适合信息提取、内容整理和结构化输出。',scenes:[['信息提取','从截图与文字里提取字段，交给后续业务流程。','按指定 JSON 字段提取截图信息，缺失项保留为空。'],['内容整理','完成分类、摘要和改写等重复性文本任务。','将这些反馈按问题类型分类，每类用一句话概括。'],['应用助手','结合工具调用与结构化输出，接入业务应用。','根据用户需求选择可用工具，执行前确认必要参数。']],limit:'始终思考，可调整强度。平台已确认文本与图片输入；官方列出的其他输入形式需另行确认接入支持。'}
 };
 // Rich detail needs a written profile + background pack; other live models get a compact page.
 const hasPage=id=>Object.hasOwn(profiles,id)&&Object.hasOwn(window.SemiflyModelBackground||{},id);
 const getModel=id=>(window.SemiflyModels||[]).find(m=>m.id===id);
 const sections=[
  ['background','模型档案','cpu'], ['scenes','应用场景','layers'],
  ['specs','能力规格','settings'], ['history','版本历史','clock'],
  ['billing','计费说明','receipt-text'], ['compare','模型对比','arrow-left-right'],
  ['price','官方价格','receipt-text']
 ];
 let compareGroup='price';let scene=0;let current=curated[0],angle='background',period='auto',open=()=>false,feed=null,loading=false,missed='';
 // 广场只展示当前有上游 Key 活路的型号；过期 / EOL / 拿掉后 open()=false → 自动隐藏。
 const catalog=()=>{
  const live=(window.SemiflyModels||[]).filter(m=>open(m));
  const byId=new Map(live.map(m=>[m.id,m]));
  return [...curated.filter(id=>byId.has(id)).map(id=>byId.get(id)),...live.filter(m=>!curated.includes(m.id))];
 };
 const money=n=>'¥'+Number(n).toLocaleString('zh-CN',{maximumFractionDigits:4});
 const rateItems=[['输入未命中','miss'],['缓存命中','hit'],['输出','output']];
 const observation=m=>feed?.models?.find(x=>x.id===m.id);
 // DB-configured credit multiplier wins over the generated static catalog, so the public page
 // always shows the same rate the gateway charges with.
 const creditMultiplier=m=>{const live=Number(observation(m)?.credit_multiplier);return Number.isFinite(live)&&live>0?live:Number(m.creditMultiplier)>0?Number(m.creditMultiplier):1;};
 // Peak and off-peak prices are observed separately. The catalog peak is only a fallback for when the
 // official peak rows could not be read; nothing here derives a peak price by doubling another rate.
 const peakUnobserved=m=>m.price.kind==='timed'&&!observation(m)?.peak_rates;
 function pricing(m){
  const obs=observation(m),timed=m.price.kind==='timed';
  const live=feed && Date.now()-feed.receivedAt<120000;
  const selected=period==='auto'?(live?feed.current_period:null):period;
  const atPeak=timed&&selected==='peak';
  const base=atPeak?(obs?.peak_rates||m.price.peak):(obs?.rates|| (timed?m.price.offpeak:m.price.standard));
  const rates=Object.fromEntries(rateItems.map(([,key])=>[key,base[key]]));
  return {rates,selected,creditMult:creditMultiplier(m)};
 }
 function pricePanel(m){
  const {rates:r,selected,creditMult}=pricing(m),obs=observation(m);
  const atPeak=m.price.kind==='timed'&&selected==='peak';
  // Our price multiplier: effective charge = official price x this rate.
  const charge=r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,Number(v)*creditMult]));
  const charged=charge(r);
  const observed=atPeak?obs?.peak_rates:obs?.rates;
  const checked=observed&&obs.checked_at?new Date(obs.checked_at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):null;
  const freshness=observed?(obs.status==='fresh'?'官网已核对':'快照已过期，请核对官网'):atPeak?'高峰价暂为目录参考价 · 官网自动核对暂不可用':'目录参考价 · 官网自动核对暂不可用';
  return `<aside class="mx-price" aria-label="官方 API 价格">
   <header><div class="mx-price-heading">${icon('receipt-text')}<div><h3>官方 API 价格</h3><span>元 / 百万 Token</span></div></div><span class="mx-price-brand">${brandLogo(m)}</span></header>
   <table class="mx-rate-table" data-nosort>
    <thead><tr><th scope="col">计费项</th><th scope="col">官方 API 价</th><th scope="col">你的消耗</th></tr></thead>
    <tbody>${rateItems.map(([label,key])=>`<tr><th scope="row">${label}</th><td>${money(r[key])}</td><td>${money(charged[key])}</td></tr>`).join('')}</tbody>
   </table>
   <p class="mx-credit-note">算力倍率 ${creditMult}x${creditMult===1?'（按官价计费）':creditMult<1?`（约 ${Math.round(creditMult*100)} 折）`:'（高于官价）'} · 你的消耗 = 官价 × 倍率，从同一额度池扣除</p>
   <div class="mx-recharge"><p><strong>限时促销</strong></p><a href="#billing/personal">查看充值优惠 <span aria-hidden="true">→</span></a></div>
   ${m.price.kind==='timed'?`<div class="mx-period" aria-label="计价时段">${[['auto','当前时段'],['offpeak','空闲时段'],['peak','高峰时段']].map(([id,label])=>`<button data-mx-period="${id}" aria-pressed="${period===id}">${label}</button>`).join('')}</div><p class="mx-period-note">${period==='auto'?(selected?`北京时间 · 当前${selected==='peak'?'高峰':'空闲'}时段`:'当前时段未确认，暂列空闲参考价'):'正在查看'+(period==='peak'?'高峰':'空闲')+'时段价格'}</p>`:'<p class="mx-period-note">标准 API 价格 · 不分高峰 / 空闲</p>'}<div class="mx-price-source"><a href="${esc(m.price.source)}" target="_blank" rel="noopener noreferrer">官方计费文档 ↗</a><button data-mx-refresh ${loading?'disabled':''}>${loading?'刷新中…':'刷新价格'}</button></div><p class="mx-freshness">${freshness}${checked?`<br>最近核对 ${esc(checked)} · 北京时间`:''}</p></aside>`;
 }
 function comparison(){
  const models=catalog(),background=m=>window.SemiflyModelBackground[m.id];
  const groups=[['price','官方价格'],['capabilities','能力规格'],['parameters','参数规模'],['scenarios','适用场景']];
  const rows={
   price:rateItems.map(([label,key])=>[label,m=>money(pricing(m).rates[key])]),
   capabilities:[['上下文 / 最大输出',m=>m.context+' / '+m.maxOutput],['平台输入',m=>m.capabilities.input.includes('image')?'文本、图片':'文本'],['思考模式',m=>m.thinking==='switchable'?'可开启 / 关闭':'始终思考'],['工具调用',m=>m.capabilities.tool_calling?'支持':'未确认'],['结构化输出',m=>m.capabilities.json_schema?'JSON Schema':'JSON']],
   parameters:[['参数口径',m=>background(m)?.parameters||'—'],['激活参数',m=>background(m)?.active||'—'],['公开权重体积',m=>background(m)?.weights||'—']],
   scenarios:[['主要定位',m=>profiles[m.id]?.label||m.subtitle||'—'],['场景一',m=>profiles[m.id]?.scenes?.[0]?.[0]||'—'],['场景二',m=>profiles[m.id]?.scenes?.[1]?.[0]||'—'],['场景三',m=>profiles[m.id]?.scenes?.[2]?.[0]||'—']]
  }[compareGroup];
  const timed=models.find(m=>m.price.kind==='timed'),selected=timed&&pricing(timed).selected;
  const note=compareGroup==='price'?`元 / 百万 Token · DeepSeek ${selected==='peak'?'高峰':selected==='offpeak'?'空闲':'时段未确认，空闲参考价'}；GLM 为标准价。${models.some(m=>!observation(m)?.rates)?'含参考价，请核对官网。':models.some(m=>observation(m)?.status!=='fresh')?'含过期快照，请核对官网。':selected==='peak'&&models.some(peakUnobserved)?'空闲价已核对，高峰价暂为参考价，请核对官网。':'官网快照已核对。'}`:compareGroup==='parameters'?'参数统计口径不同，不直接代表性能；权重体积不等于运行显存。详见各模型档案。':compareGroup==='capabilities'?'上下文和最大输出为官方规格，其余为平台已确认能力；实际调用限制以工作台为准。':'按任务特点整理，非实测排名；选择后可在工作台验证实际效果。';
  return `<div class="mx-compare-panel"><nav class="mx-compare-groups" aria-label="对比维度">${groups.map(([id,label])=>`<button type="button" data-mx-compare="${id}" aria-pressed="${compareGroup===id}">${label}</button>`).join('')}</nav><table data-nosort aria-label="在售模型对比"><thead><tr><th scope="col">对比项目</th>${models.map(m=>`<th scope="col" class="${m.id===current?'mx-comp-selected':''}"><span class="mx-comp-logo">${brandLogo(m)}</span><span>${esc(m.name)}</span></th>`).join('')}</tr></thead><tbody>${rows.map(([label,value])=>`<tr><th scope="row">${label}</th>${models.map(m=>`<td class="${m.id===current?'mx-comp-selected':''}">${esc(value(m))}</td>`).join('')}</tr>`).join('')}</tbody></table><p class="mx-compare-note">${note}</p></div>`;
 }
 function pane(m){
  const p=profiles[m.id],c=m.capabilities,b=window.SemiflyModelBackground[m.id];
  if(angle==='compare')return comparison();
  if(angle==='price')return pricePanel(m);
  if(angle==='background')return `<dl class="mx-specs mx-background">${[['参数规模',b.parameters,'cpu'],['激活参数',b.active,'chart-no-axes-combined'],['模型架构',b.architecture,'brain-circuit'],['公开权重体积',b.weights,'server'],['权重精度',b.precision,'settings'],['预训练数据量',b.training,'layers']].map(([k,v,i])=>`<div><dt>${icon(i)}${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl><p class="mx-boundary">${b.note}</p><p class="mx-boundary">体积为官方仓库 Safetensors 文件合计（十进制 GB），不等于运行显存。B = 十亿参数；T = 万亿。<a href="${b.source}/tree/${b.revision}" target="_blank" rel="noopener">官方模型仓库 ↗</a></p>`;
  if(angle==='history')return `<div class="mx-history">${b.history.map(([date,title,body])=>`<section><small>${icon('clock')}${date}</small><h3>${title}</h3><p>${body}</p></section>`).join('')}</div><p class="mx-boundary">许可：${b.license} · 资料核对 2026-11-27。<a href="${b.historySource}" target="_blank" rel="noopener">官方版本资料 ↗</a></p>`;
  if(angle==='scenes')return `<nav class="mx-scene-tabs" aria-label="应用场景分页">${p.scenes.map(([title],i)=>`<button data-mx-scene="${i}" aria-pressed="${i===scene}">${title}</button>`).join('')}</nav><div class="mx-scenes">${p.scenes.map(([title,body,prompt],i)=>`<section class="${i===scene?'mx-scene-current':''}"><div class="mx-scene-art">${icon(['pencil-line','code-xml','layers'][i])}<span></span><span></span><span></span></div><h3>${title}</h3><p>${body}</p><small>试试这样提问</small><blockquote>${prompt}</blockquote></section>`).join('')}</div><p class="mx-boundary">${p.limit}</p>`;
  if(angle==='specs')return `<dl class="mx-specs">${[['官方上下文',m.context],['官方最大输出',m.maxOutput],['平台单次输出上限',c.max_output_tokens.toLocaleString()+' Token'],['思考模式',m.thinking==='switchable'?'默认开启，可关闭':'始终开启，可调整强度'],['平台输入 / 输出',c.input.includes('image')?'文本、图片 / 文本':'文本 / 文本'],['工具调用',c.tool_calling?'支持并行工具调用':'待确认'],['结构化输出',c.json_schema?'JSON / JSON Schema':'JSON'],['平台缓存能力',c.prompt_cache?'已支持':'未确认，勿按缓存价估算收益']].map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl><p class="mx-boundary">官方规格与平台调用上限分别列出。<a href="#realtesting">查看平台功能实测 ↗</a></p>`;
  const {rates:r,creditMult}=pricing(m),charged=Object.fromEntries(Object.entries(r).map(([k,v])=>[k,Number(v)*creditMult]));
  return `<div class="mx-billing"><section><h3>按实际 Token 用量计费</h3><p>费用 = 未命中输入 × 输入单价 + 缓存命中 × 缓存单价 + 输出 × 输出单价；各项均除以 1,000,000，再乘模型算力倍率 ${creditMult}x。所有模型共用同一额度池。</p><p>${m.price.kind==='timed'?'北京时间周一至周五 9:00–12:00、14:00–18:00 为高峰，中国法定节假日除外。其余时段为空闲。高峰与空闲单价分别以官网公布为准。':'官方缓存存储目前限时免费，免费期结束后的价格以官网为准。中断请求已产生的用量仍可能计费。'}</p><p>充值默认 1:1，输入有效折扣码才产生赠送额度。实际扣费 = 官价 × 高峰倍率 × 算力倍率，以调用时适用费率与账单为准。官网自动核对约每 6 小时一次，页面每分钟更新当前时段。</p></section><section class="mx-calculator"><h3>估算一次任务</h3><div class="mx-inputs">${[['miss','未命中输入',100000],['hit','缓存命中',0],['output','输出',5000]].map(([key,label,value])=>`<label>${label} Token<input type="number" min="0" max="10000000" step="1" data-mx-tokens="${key}" value="${value}"></label>`).join('')}</div><output id="mx-cost">${money((100000*charged.miss+5000*charged.output)/1e6)}</output><small>此处按当前时段官价 × ${creditMult}x 倍率估算，含思考的输出用量请计入。</small></section></div>`;
 }
 function compactDetail(m){
  const tags=(m.tags||[]).map(t=>`<span>${esc(t)}</span>`).join('');
  return `<div class="mx-showcase" data-brand="${brand(m)}" data-model="${m.id}"><div class="mx-workspace"><section class="mx-story"><div class="mx-story-copy"><div class="mx-vendor">${brandLogo(m)}<span>${esc(m.subtitle||m.family||'模型')}</span></div><h2>${esc(m.name)}</h2><p class="mx-lead">${esc(m.description||'')}</p><p class="mx-scale"><span>${esc(m.context||'—')} 上下文 · ${esc(m.maxOutput||'—')} 最大输出</span></p><div class="mx-tags" style="display:flex;flex-wrap:wrap;gap:6px;margin:10px 0">${tags}</div><button class="mx-use" data-action="model-personal" data-model-id="${m.id}">在工作台使用 <span aria-hidden="true">→</span></button><span class="mx-availability">线路已接通 · 由上游 Key 挂载</span></div></section>
  <nav class="mx-angles" aria-label="模型介绍角度"><button type="button" data-mx-angle="specs" aria-pressed="${angle==='specs'}">${icon('settings')}能力规格</button><button type="button" class="mx-price-tab" data-mx-angle="price" aria-pressed="${angle==='price'}">${icon('receipt-text')}官方价格</button><button type="button" data-mx-angle="billing" aria-pressed="${angle==='billing'}">${icon('receipt-text')}计费说明</button></nav>
  <div class="mx-reader" data-screen-local><div id="mx-pane" data-screen-local">${angle==='price'?pricePanel(m):angle==='billing'?paneBillingLite(m):paneSpecsLite(m)}</div></div></div><div id="mx-price-host" data-screen-local>${pricePanel(m)}</div></div>`;
 }
 function paneSpecsLite(m){
  const c=m.capabilities||{};
  return `<dl class="mx-specs">${[['官方上下文',m.context],['官方最大输出',m.maxOutput],['思考模式',m.thinking==='switchable'?'默认开启，可关闭':m.thinking==='always'?'始终开启':'—'],['平台输入',Array.isArray(c.input)?c.input.join('、'):'—'],['工具调用',c.tool_calling?'支持':'待确认']].map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v||'—')}</dd></div>`).join('')}</dl><p class="mx-boundary">本页为目录简版；详细场景文案仅对主力型号提供。</p>`;
 }
 function paneBillingLite(m){
  const {rates:r,creditMult}=pricing(m);
  return `<div class="mx-billing"><section><h3>按实际 Token 用量计费</h3><p>你的消耗 = 官价 × 算力倍率 ${creditMult}x${m.price?.kind==='timed'?'（DeepSeek 另计高峰）':''}，从同一额度池扣除。</p><p>输入未命中 ${money(r.miss)} · 缓存 ${money(r.hit)} · 输出 ${money(r.output)}（元 / 百万 Token）。</p></section></div>`;
 }
 function draw(){
  const list=catalog();
  // 显式点到未挂载型号时保留 missed 提示，不要静默跳到别的型号。
  let m=list.find(x=>x.id===current)||null;
  if(!m&&!missed)m=list[0]||null;
  current=m?.id||null;
  document.getElementById('model-grid').innerHTML=list.length?list.map(x=>`<a href="#market/${x.id}" class="mx-choice" ${x.id===current?'aria-current="true"':''}><span class="mx-choice-brand">${brandLogo(x)}</span><span class="mx-choice-copy"><strong>${esc(x.name)}</strong><span>${esc(profiles[x.id]?.label||x.subtitle||x.family||'可调用')}</span></span><span class="mx-choice-arrow">↗</span></a>`).join(''):'<p class="mx-route-notice" role="status">当前没有接通的上游型号。挂上 Key 并清除过期挂载后，这里会自动出现。</p>';
  readerObserver.disconnect();
  if(!m){
   document.getElementById('market-detail').innerHTML=`<p class="mx-route-notice" role="status">${missed||'暂无公开模型详情。'}</p>`;
   return;
  }
  if(!hasPage(m.id)){
   if(angle!=='price'&&angle!=='billing'&&angle!=='specs')angle='specs';
   document.getElementById('market-detail').innerHTML=compactDetail(m);
   readerObserver.observe(document.querySelector('.mx-reader'));
   fitReader();
   return;
  }
  const p=profiles[m.id],b=window.SemiflyModelBackground[m.id];
  document.getElementById('market-detail').innerHTML=`<div class="mx-showcase" data-brand="${brand(m)}" data-model="${m.id}"><div class="mx-workspace"><section class="mx-story"><div class="mx-story-copy"><div class="mx-vendor">${brandLogo(m)}<span>模型档案 / ${brand(m)==='deepseek'?'DEEPSEEK':brand(m)==='moonshot'?'KIMI':'GLM'}</span></div><h2>${m.name}</h2><p class="mx-lead">${p.lead}</p><p class="mx-scale">${b.scale} <span>· ${m.context} 上下文 · ${m.maxOutput} 最大输出</span></p><button class="mx-use" data-action="model-personal" data-model-id="${m.id}">在工作台使用 <span aria-hidden="true">→</span></button><span class="mx-availability">${open(m)?'线路已接通':'可用性以工作台为准'}</span></div><div class="mx-brand-art" aria-hidden="true"><div class="mx-orbit mx-orbit-one"></div><div class="mx-orbit mx-orbit-two"></div><div class="mx-art-core">${brandLogo(m)}</div><span class="mx-art-node node-code">${icon('code-xml')}</span><span class="mx-art-node node-think">${icon('brain-circuit')}</span><span class="mx-art-node node-file">${icon(m.capabilities.input.includes('image')?'scan-eye':'pencil-line')}</span><span class="mx-art-spark">✦</span></div></section><nav class="mx-angles" aria-label="模型介绍角度">${sections.map(([id,label,glyph])=>`<button type="button" class="${id==='price'?'mx-price-tab':''}" data-mx-angle="${id}" aria-pressed="${angle===id}">${icon(glyph)}${label}</button>`).join('')}</nav>
  <div class="mx-compact-nav"><select aria-label="选择模型栏目" data-mx-section>${sections.map(([id,label])=>`<option value="${id}" ${angle===id?'selected':''}>${label}</option>`).join('')}</select>
  <button type="button" data-mx-angle="price" aria-pressed="${angle==='price'}">${icon('receipt-text')}看价格</button></div>
  <div class="mx-reader" data-screen-local><div id="mx-pane" data-screen-local>${pane(m)}</div>
  <nav class="mx-reader-pager" aria-label="模型内容分页" hidden><button type="button" data-mx-page="-1">上一页</button><output aria-live="polite"></output><button type="button" data-mx-page="1">下一页</button></nav></div></div><div id="mx-price-host" data-screen-local>${pricePanel(m)}</div></div>`;
  readerObserver.observe(document.querySelector('.mx-reader'));
  fitReader();
 }
 function render(models,isOpen){open=isOpen;draw();}
 function route(id,isOpen){
  open=isOpen;
  const list=catalog();
  const found=Boolean(id)&&list.some(m=>m.id===id);
  const requested=id&&!found?(getModel(id)?.name||'该型号'):null;
  missed=requested?`「${esc(requested)}」当前未接通上游，或已从 Key 挂载中拿掉。`:'';
  current=found?id:null;
  draw();
  document.title=`${current&&hasPage(current)?profiles[current].label+' · ':''}模型广场 · semifly.ai`;
 }
 // The estimator does not round invalid quantities into a billable amount.
 function estimate(){
  const out=document.getElementById('mx-cost'),m=getModel(current);
  if(!out||!m)return;
  let sum=0,invalid=false;
  const priced=pricing(m),rates=priced.rates,creditMult=Number(priced.creditMult)>0?Number(priced.creditMult):1;
  const charged=Object.fromEntries(Object.entries(rates).map(([k,v])=>[k,Number(v)*creditMult]));
  for(const el of document.querySelectorAll('[data-mx-tokens]')){
   const count=Number(el.value),valid=!el.validity.badInput&&Number.isInteger(count)&&count>=0&&count<=1e7;
   el.setAttribute('aria-invalid',String(!valid));
   if(!valid)invalid=true;
   else sum+=count*charged[el.dataset.mxTokens];
  }
  out.textContent=invalid?'请输入 0–10,000,000 的整数 Token 数':money(sum/1e6);
 }
 async function refresh(){
  if(loading)return;loading=true;
  const update=()=>{const m=getModel(current);if(m&&document.getElementById('mx-price-host')){document.getElementById('mx-price-host').innerHTML=pricePanel(m);if(angle==='price'||(angle==='compare'&&compareGroup==='price'))updatePane(m);estimate();}};
  update();
  try{const r=await fetch('/api/public/official-prices',{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('unavailable');const data=await r.json();if(!Array.isArray(data.models))throw Error('invalid');feed={...data,receivedAt:Date.now()};}catch{feed=null;}finally{loading=false;update();}
 }
 // Keep the controls in their own row, outside the clipped reading area.
 const readerObserver=new ResizeObserver(fitReader);
 function fitReader(){
  const content=document.getElementById('mx-pane');
  if(!content?.clientHeight)return;
  const pager=content.nextElementSibling;
  const fullHeight=content.parentElement.clientHeight;
  const naturalHeight=content.scrollHeight;
  const paged=naturalHeight>(pager.hidden?content.clientHeight:fullHeight)+1;
  pager.hidden=!paged;
  if(!paged){content.scrollTop=0;return;}
  const step=Math.max(1,content.clientHeight-24);
  const end=content.scrollHeight-content.clientHeight;
  const pages=Math.ceil(end/step)+1;
  const currentPage=content.scrollTop>=end-1?pages:Math.floor(content.scrollTop/step)+1;
  pager.querySelector('output').textContent=`${currentPage} / ${pages}`;
  pager.firstElementChild.disabled=content.scrollTop<1;
  pager.lastElementChild.disabled=content.scrollTop>=end-1;
 }
 function updatePane(model,reset=false){
  const content=document.getElementById('mx-pane');
  if(!content||!model)return;
  content.innerHTML=hasPage(model.id)?pane(model):(angle==='price'?pricePanel(model):angle==='billing'?paneBillingLite(model):paneSpecsLite(model));
  if(reset)content.scrollTop=0;
  fitReader();
 }
 function selectSection(section){
  angle=section;
  for(const button of document.querySelectorAll('[data-mx-angle]')){
   button.setAttribute('aria-pressed',String(button.dataset.mxAngle===angle));
  }
  const select=document.querySelector('[data-mx-section]');
  if(select)select.value=angle;
  updatePane(getModel(current),true);
 }
 document.addEventListener('change',event=>{
  if(event.target.matches('[data-mx-section]'))selectSection(event.target.value);
 });
 document.addEventListener('scroll',event=>{
  if(event.target.id==='mx-pane')fitReader();
 },true);
 document.addEventListener('click',event=>{
  const button=event.target.closest('[data-mx-page],[data-mx-compare],[data-mx-scene],[data-mx-angle],[data-mx-period],[data-mx-refresh]');
  if(!button)return;
  const {mxPage,mxCompare,mxScene,mxAngle,mxPeriod}=button.dataset;
  const model=getModel(current);
  if(mxPage){
   const content=document.getElementById('mx-pane');
   const step=Math.max(1,content.clientHeight-24);
   const page=Math.ceil(content.scrollTop/step);
   content.scrollTop=mxPage==='1'?(Math.floor(content.scrollTop/step)+1)*step
     :Math.max(0,page-1)*step;
   fitReader();
  }else if(mxCompare || mxScene!==undefined){
   if(mxCompare)compareGroup=mxCompare;
   else scene=Number(mxScene);
   updatePane(model,true);
   const attr=mxCompare?'compare':'scene';
   document.querySelector(`[data-mx-${attr}="${mxCompare??mxScene}"]`)?.focus({preventScroll:true});
  }else if(mxAngle){
   selectSection(mxAngle);
  }else if(mxPeriod){
   period=mxPeriod;
   document.getElementById('mx-price-host').innerHTML=pricePanel(model);
   if(angle==='price'||angle==='compare')updatePane(model);
   const host=angle==='price'?'mx-pane':'mx-price-host';
   document.querySelector(`#${host} [data-mx-period="${period}"]`)?.focus({preventScroll:true});
   estimate();
  }else{
   void refresh();
  }
 });
 document.addEventListener('input',e=>{if(e.target.matches('[data-mx-tokens]'))estimate();});
 window.ModelExplorer={render,route};
 void refresh();setInterval(()=>{if(!document.hidden&&!document.getElementById('market-view')?.hidden)void refresh();},60000);
})();
