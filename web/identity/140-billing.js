 let usageFrom='',usageTo='';
 const billingRowsPerPage=()=>window.innerWidth<=700?2:window.innerHeight<760?3:window.innerHeight<1000?5:8;
 let billingView='recharge',billingRecordPage=0,billingInvoicePage=0,billingRefundHistory=false,billingAmountDraft='100.00';
 const billingRoutesByView={recharge:'billing/personal',usage:'billing/personal/usage',history:billingHistoryRoute,codes:billingCodesRoute,refund:refundRoute,invoice:'billing/personal/invoices'};
 const billingQuotaMoney=(value,precision=6)=>{
  const [whole='0',fraction='']=String(value??0).split('.'),cents=BigInt(whole),negative=cents<0n,abs=negative?-cents:cents;
  const tail=(String(abs%100n).padStart(2,'0')+fraction).slice(0,precision).replace(/0+$/,'').padEnd(2,'0');
  if(abs===0n&&fraction.replace(/0/g,'')&&tail==='00')return '< ¥0.000001';
  return `${negative?'-':''}¥${abs/100n}.${tail}`;
 };
 const billingPager=(page,more,action='billing-record-page')=>page||more?`<nav class="pu-pages" aria-label="账单分页"><button type="button" data-live="${action}" data-page="${page-1}" aria-label="上一页" ${page===0?'disabled':''}>${ico('chevron-left')}</button><span>第 ${page+1} 页</span><button type="button" data-live="${action}" data-page="${page+1}" aria-label="下一页" ${more?'':'disabled'}>${ico('chevron-right')}</button></nav>`:'';
 function modelPackBalances(modelIndex=0){
  const models=personalBilling?.model_balances||[];
  const model=models[modelIndex];
  if(!model)return;
  const paid=personalScopeAmount({paid_fen:model.paid_fen}),gift=personalScopeAmount({gift_fen:model.gift_fen}),sum=paid+gift;
  const width=value=>sum?Number(value*10000n/sum)/100:0;
  dialog('模型余额',`<div class="model-pack-details">
   <div class="model-pack-picker"><strong>${esc(model.name)}</strong>${billingPager(modelIndex,modelIndex+1<models.length,'model-pack-balances')}</div>
   <dl class="refund-confirm"><div><dt>剩余额度</dt><dd>${personalScopeMoney(sum)}</dd></div><div><dt>实付 / 赠送</dt><dd>${personalMoney(model.paid_fen)} / ${personalMoney(model.gift_fen)}</dd></div></dl>
   <div class="pb-credit-track" aria-hidden="true"><span class="pb-credit-gift" style="width:${width(gift)}%"></span><span class="pb-credit-paid" style="width:${width(paid)}%"></span></div>
   <p class="live-small">仅限此模型使用，按购买批次的比例扣减。</p>
   ${btn('购买明细','model-pack-orders',`type="button" data-model-index="${modelIndex}"`)}
  </div>`);
 }
 async function modelPackOrders(modelIndex,page){
  const model=personalBilling?.model_balances?.[modelIndex];
  if(!model)return;
  const ticket=generation;
  const data=await api('/api/billing/personal/model-packs?model='+encodeURIComponent(model.model_id)+'&page='+page);
  if(ticket!==generation)return;
  const subtotal=data.subtotal;
  const balanceTrack=row=>{
   const face=Number(row.face_fen),remaining=Number(row.remaining_fen),paid=Number(row.paid_left_fen);
   const width=value=>face>0?Math.min(100,Math.max(0,value/face*100)):0;
   return `<div class="pb-estimate-track" aria-hidden="true"><span style="width:${width(remaining-paid)}%"></span><span style="width:${width(paid)}%"></span></div>`;
  };
  dialog(esc(model.name)+' · 购买明细',`<div class="model-pack-details">
   ${subtotal?`<div class="model-pack-picker"><strong>模型小计</strong><small>${subtotal.purchases} 笔充值</small></div>
   <dl class="model-pack-subtotal">${[['累计实付',subtotal.cash_fen],['官价到账',subtotal.face_fen],['官价已用',subtotal.used_face_fen],['官价剩余',subtotal.remaining_fen]].map(([label,value])=>`<div><dt>${label}</dt><dd>${personalMoney(value)}</dd></div>`).join('')}</dl>
   ${balanceTrack(subtotal)}`:''}
   ${data.items.map(row=>`<section class="model-pack-order">
    <div class="model-pack-picker"><strong>${billingTime(row.created_at)}</strong><span>实付 ${personalMoney(row.cash_fen)} → 官价到账 ${personalMoney(row.face_fen)}</span></div>
    ${balanceTrack(row)}
    <span>官价已用 ${personalMoney(row.used_face_fen)} · 剩余 ${personalMoney(row.remaining_fen)}${Number(row.refunded_cash_fen)>0?' · 已退实付 '+personalMoney(row.refunded_cash_fen):''}</span>
   </section>`).join('')||'<p>暂无购买记录。</p>'}
   <p class="live-small"><i class="model-pack-key model-pack-gift"></i>赠送剩余　<i class="model-pack-key model-pack-paid"></i>实付剩余　<i class="model-pack-key"></i>已扣减额度</p>
   <div class="model-pack-picker">${btn('返回模型余额','model-pack-balances',`type="button" data-page="${modelIndex}"`)}
   ${billingPager(page,data.has_more,'model-pack-orders').replace('<nav ',`<nav data-model-index="${modelIndex}" `)}</div></div>`);
 }
// One recharge as one bar: red is its paid part, blue its gift part, the dashed frame the original size.
 // Credit is spent recharge by recharge, oldest first, paid part before gift part, so the bars empty in that order.
 function rechargeUsage(r){
  if(r.refund_status==='succeeded')return '<span class="pb-pack-note">已退款</span>';
  if(r.refund_id)return '<span class="pb-pack-note">退款处理中</span>';
  const face=wholeFen(r.face_fen),cash=wholeFen(r.cash_fen),gift=face-cash,paidLeft=wholeFen(r.paid_left_fen??'0'),giftLeft=wholeFen(r.gift_left_fen??'0');
  if(face<=0n)return '—';
  const pct=value=>(Number(value*10000n/face)/100).toFixed(2),done=paidLeft+giftLeft===0n;
  const note=done?'已用完':gift>0n&&r.gift_expired&&giftLeft===0n?'赠送已过期':'';
  const detail=`实付剩余 ${personalMoney(String(paidLeft))} / ${personalMoney(String(cash))}${gift>0n?`，赠送剩余 ${personalMoney(String(giftLeft))} / ${personalMoney(String(gift))}`:''}`;
  const lines=`<span>实付 ${personalMoney(String(paidLeft))} / ${personalMoney(String(cash))}</span>${gift>0n?`<span>赠送 ${personalMoney(String(giftLeft))} / ${personalMoney(String(gift))}</span>`:''}${note?`<span><b>${note}</b></span>`:''}`;
  return `<div class="pb-pack"><div class="pb-pack-track" role="img" aria-label="${detail}"><span class="pb-credit-paid" style="left:0;width:${pct(paidLeft)}%"></span>${gift>0n?`<span class="pb-credit-gift" style="left:${pct(cash)}%;width:${pct(giftLeft)}%"></span>`:''}</div><small>${lines}</small></div>`;
 }
 function personalBalanceBar(data,{overview=false}={}){
  const split=data.credit_split;
  const paid=BigInt(split?.red_fen??data.cash_balance_fen??'0'),balance=wholeFen(data.list_credit_exact_fen??data.list_credit_fen??'0');
  const giftCode=Boolean(split&&BigInt(split.gift_code_fen||'0')>0n);
  const gift=split?(giftCode?BigInt(split.green_fen||'0'):0n):(balance>paid?balance-paid:0n),total=paid+gift;
  const max=split?(giftCode?BigInt(split.max_face_fen||split.face_fen||'0'):BigInt(split.paid_fen||split.face_fen||'0')):total,scale=max>total?max:total;
  const width=v=>scale>0n?Number(v*10000n/scale)/100:0;
  const refund=split?.refundable_fen;
  return `<div class="pb-credit${overview?' ph-credit':''}"><div class="pb-credit-track" role="img" aria-label="实付剩余 ${personalMoney(String(paid))}${giftCode?`，赠送剩余 ${personalMoney(String(gift))}`:''}">${giftCode?`<span class="pb-credit-gift" style="width:${width(gift)}%"></span>`:''}<span class="pb-credit-paid" style="width:${width(paid)}%"></span></div><div class="pb-credit-legend"><span><i class="pb-credit-paid"></i>实付 ${personalMoney(String(paid))}</span>${giftCode?`<span><i class="pb-credit-gift"></i>赠送 ${personalMoney(String(gift))}</span>`:''}${overview?`<span class="ph-credit-spent">累计实付消费 ${personalMoney(data.total_spent_fen)}</span>`:`<a href="#${refundRoute}">${refund==null?'查看可退金额':'可退实付 '+personalMoney(refund)} ${ico('arrow-right')}</a>`}</div></div>`;
 }
 let rechargeEstimateTimer, rechargeEstimateVersion=0, rechargeEstimatePage=0, rechargeEstimate=null;
 // Recharge is 1:1 unless a valid discount code is entered (owner decision 2026-12-01).
 // VIP status no longer auto-applies a discount; model-specific promo packs were retired.
 const personalPromoHelp=()=>cwInputCode?cwOfferHelp():'未输入促销码：充多少到账多少。输入五折促销码后按「充 N 送 N」到账。';
 function rechargeAllocationBar(paid,total,{gift=true}={}){
  // Single slim track under the totals — numbers live only in the head line to avoid a second label bar.
  if(!gift){
   const value=personalMoney(paid);
   return `<div class="pb-allocation-track" role="img" aria-label="充值 ${value}，到账额度 ${value}"><span class="pb-allocation-paid" style="width:100%"></span></div>`;
  }
  const extra=Math.max(0,total-paid),giftWidth=total>0?Math.min(100,extra/total*100):0;
  return `<div class="pb-allocation-track" role="img" aria-label="充 ${personalMoney(paid)} 送 ${personalMoney(extra)}"><span class="pb-allocation-gift" style="width:${giftWidth}%"></span><span class="pb-allocation-paid" style="width:${100-giftWidth}%"></span></div><div class="pb-allocation-legend" aria-hidden="true"><span class="pb-allocation-gift-dot">送</span><span class="pb-allocation-paid-dot">充</span></div>`;
 }
 function initRechargeEstimate(container){
  if(container.firstElementChild)return;
  container.innerHTML=`<div class="pb-estimate-head"><h2>本次到账</h2><p hidden>充 <b>—</b> + 送 <b>—</b> = <b>—</b></p></div>
   <div class="pb-allocation-total" hidden></div>
   <div class="pb-estimate-models" hidden></div>
   <div class="pb-estimate-foot" hidden><p></p></div>
   <p class="pb-estimate-status" role="status" hidden></p>`;
 }
 function rechargeEstimateMessage(container,message){
  const status=container.querySelector('.pb-estimate-status');
  status.textContent=message;
  status.hidden=!message;
 }
 function drawRechargeEstimate(container){
  const quote=rechargeEstimate;
  if(!quote)return;
  const typedPromo=host.querySelector('#pack-promo')?.value.trim();
  const promotion=Boolean(quote.appliedPromo&&quote.appliedPromo===typedPromo);
  container.classList.toggle('pb-has-promotion',promotion);
  const received=Number(quote.face_fen),paid=Number(quote.amount_fen),gift=Math.max(0,received-paid);
  const models=quote.models||[];
  const grid=container.querySelector('.pb-estimate-models');
  const catalog=window.SemiflyModels||[];
  const layout=JSON.stringify(models.map(({id,name,credit_multiplier})=>[id,name,credit_multiplier]));
  if(grid.dataset.layout!==layout){
   grid.innerHTML=models.map(({id,name,credit_multiplier})=>{
    const mult=Number(credit_multiplier)>0?Number(credit_multiplier):1;
    const price=catalog.find(model=>model.id===id)?.price;
    const timed=price?.kind==='timed';
    const note=timed?'高峰：工作日 9:00–12:00、14:00–18:00（北京时间）':'同一额度池 · 按调用扣费';
    const rate=mult===1?'按官价扣费':mult<1?`${Math.round(mult*100)} 折扣费`:`${mult}x 扣费`;
    const brand=id.startsWith('deepseek')?'<img src="assets/model-brands/deepseek.svg" alt="">':id.startsWith('glm')?'<img src="assets/model-brands/zhipu.svg" alt="">':id.startsWith('kimi')||id.includes('moonshot')?'<span class="pb-model-brand-text">Kimi</span>':'';
    return `<section class="pb-estimate-model"><div class="pb-model-brand">${brand}</div><div class="pb-model-copy"><h3>${esc(name)}</h3><p>算力倍率 ${mult}x · ${rate}</p><small>${esc(note)}</small></div></section>`;
   }).join('');
   grid.dataset.layout=layout;
  }
  grid.hidden=!models.length;
  const setText=(element,value)=>{if(element.textContent!==value)element.textContent=value;};
  setText(container.querySelector('h2'),'本次到账');
  const totals=container.querySelector('.pb-estimate-head p');
  totals.hidden=false;
  const allocation=container.querySelector('.pb-allocation-total');
  allocation.hidden=false;
  // Left gift / right paid — same colors as overview; numbers stay in the head line only.
  allocation.innerHTML=rechargeAllocationBar(paid,received,{gift:gift>0});
  // No-code / 1:1 quotes must not pretend there is a gift line.
  if(gift>0)totals.innerHTML=`充 <b>${esc(personalMoney(paid))}</b> + 送 <b>${esc(personalMoney(gift))}</b> = <b>${esc(personalMoney(received))}</b>`;
  else totals.innerHTML=`到账 <b>${esc(personalMoney(received))}</b>（1:1）`;
  const foot=container.querySelector('.pb-estimate-foot');
  foot.hidden=false;
  const note=promotion?`促销已计入 · 全部进同一额度池`:'未用促销码 · 充多少到账多少 · 同一额度池';
  setText(foot.querySelector('p'),note+(quote.previewError?' · '+quote.previewError+'，现按 1:1 试算':''));
  rechargeEstimateMessage(container,'');
  const help=host.querySelector('#cw-offer-help');
  if(help){
   const promo=host.querySelector('#pack-promo')?.value.trim();
   setText(help,quote.previewError?'促销码未应用，已按 1:1 试算。':promotion?`已应用：充 ${personalMoney(paid)} 送 ${personalMoney(gift)}。`:promo?(container.getAttribute('aria-busy')==='true'?'正在验证促销码…':'促销码未应用。'):personalPromoHelp());
  }
 }
 function refreshRechargeEstimate(immediate=false){
  clearTimeout(rechargeEstimateTimer);
  const version=++rechargeEstimateVersion;
  const container=host?.querySelector('#pb-recharge-estimate');
  if(!container)return;
  initRechargeEstimate(container);
  const value=host.querySelector('#alipay-yuan').value.trim(),promo=host.querySelector('#pack-promo').value.trim();
  const cash=/^\d{1,5}(?:\.\d{1,2})?$/.test(value)?Math.round(Number(value)*100):0;
  const showUnavailable=message=>{
   rechargeEstimate=null;
   container.setAttribute('aria-busy','false');
   container.querySelectorAll('.pb-estimate-head p,.pb-allocation-total,.pb-estimate-track,.pb-estimate-period,.pb-estimate-models,.pb-estimate-foot').forEach(element=>{element.hidden=true;});
   rechargeEstimateMessage(container,message);
  };
  if(cash<500||cash>5000000){showUnavailable('输入 ¥5–¥50,000 的实付金额后查看换算。');return;}
  if(rechargeEstimate){
   const snapshot=rechargeEstimate.discount_snapshot,percent=Number(snapshot?.percent);
   const knownDiscount=snapshot?.promo_code||snapshot?.task_code;
   const face=knownDiscount&&percent>0&&percent<100?Math.floor(cash*100/percent):cash;
   rechargeEstimate={...rechargeEstimate,amount_fen:cash,face_fen:face,appliedPromo:null};drawRechargeEstimate(container);
  }
  container.setAttribute('aria-busy','true');
  rechargeEstimateMessage(container,container.querySelector('.pb-estimate-models').hidden?'正在换算…':'');
  rechargeEstimateTimer=setTimeout(async()=>{
   const active=()=>version===rechargeEstimateVersion&&container.isConnected;
   const request=promo_code=>api('/api/billing/quote',{cash_fen:cash,promo_code,include_model_prices:true});
   try{
    let result;
    try{result=await request(promo);}
    catch(error){
     if(!promo||![400,409].includes(error.status))throw error;
     if(!active())return;
     result={...await request(''),previewError:error.message};
    }
    if(active()){
     if(container.dataset.promo!==promo)rechargeEstimatePage=0;
     container.dataset.promo=promo;
     rechargeEstimate={...result,appliedPromo:promo&&!result.previewError&&String(result.discount_snapshot?.promo_code||'').normalize('NFKC').trim().toUpperCase()===promo.normalize('NFKC').toUpperCase()?promo:null};
     container.setAttribute('aria-busy','false');
     drawRechargeEstimate(container);
    }
   }catch(error){
    if(active())showUnavailable(error.message);
   }
  },immediate?0:240);
 }
 function personalRechargeCompact(data){
  const channels=(data.recharge?.channels||[]).filter(c=>PAY_CHANNELS[c]);
  if(!channels.length)return `<div class="pb-empty"><p>当前账户暂未开放在线充值。</p><a href="#support">联系支持 ${ico('arrow-up-right')}</a></div>`;
  if(!channels.includes(payChannel))payChannel=channels[0];
  const o=alipayPay?.scope==='personal'?alipayPay.order:null;
  const intent=readModelIntent(),next=intent?.scope==='personal'?'#personal/connect/'+esc(intent.id):'#personal/keys';
  if(o?.status==='pending'&&!o.expired&&(o.qr_svg||o.pay_url))return alipayPanel('personal',channels);
  if(o?.status==='paid')return `<div class="pb-paid"><h2>${ico('check')} 充值成功</h2>${rechargeBreakdown(o)}<p>${o.discount?.model_pack?`额度已到账，仅限 ${esc(o.discount.model_pack.name)} 使用。`:'额度已到账，可继续配置模型和 Key。'}</p><div><a class="live-button primary" href="${next}">继续接入</a>${btn('继续充值','alipay-reset')}</div></div>`;
  return `<div class="pb-checkout"><div class="pb-amount-entry"><label for="alipay-yuan">实付金额（元）</label><div class="recharge-amount"><span aria-hidden="true">¥</span><input id="alipay-yuan" inputmode="decimal" autocomplete="off" maxlength="8" aria-describedby="pb-amount-help" value="${esc(billingAmountDraft)}"></div><div class="alipay-presets recharge-presets" aria-label="常用充值金额">${[5000,10000,50000,100000].map(f=>`<button type="button" aria-pressed="${Number(billingAmountDraft)*100===f}" class="alipay-preset ${Number(billingAmountDraft)*100===f?'active':''}" data-live="alipay-amount" data-fen="${f}">¥${f/100}</button>`).join('')}</div><p id="pb-amount-help" class="pb-muted">实付 ¥5–¥50,000，下一步核对到账额度。</p><label class="pb-promo" for="pack-promo">促销码 <span>选填 · 有码才有赠送</span><input id="pack-promo" autocomplete="off" maxlength="40" placeholder="有促销码可在此填写" value="${esc(cwInputCode)}" aria-describedby="cw-offer-help"></label><p id="cw-offer-help" class="pb-muted" role="status">${esc(personalPromoHelp())}</p></div><div class="pb-pay-action"><span id="pb-channel-label">付款方式</span><div class="pb-payment-methods" role="group" aria-labelledby="pb-channel-label">${channels.map(c=>`<button type="button" class="pb-payment-method" data-live="pay-channel" data-channel="${c}" aria-label="${PAY_CHANNELS[c].name}" aria-pressed="${payChannel===c}">${c==='wechat_native'?'<img class="pb-wechat-logo" src="/assets/payments/wechat-pay.svg" alt="微信支付">':'<img class="pb-alipay-logo" src="/assets/payments/alipay.ico" alt="">支付宝'}<span class="pb-payment-check" aria-hidden="true">${payChannel===c?ico('check'):''}</span></button>`).join('')}</div><p class="pb-muted">充值金额即到账额度</p>${btn('核对金额，继续付款','alipay-create','type="button"','primary')}<p class="pb-payee">收款方：深圳市格洛可半导体有限公司</p><div id="live-form-message" role="status"></div></div></div>`;
 }
 const billingTabs=[['recharge','充值'],['usage','消费账单'],['history','充值记录'],['codes','优惠码明细']];
 let personalBillingNavigation=null;
 function billingCodeActivity(state,activity){
  if(!state.codes)return '<p class="pb-empty" role="status">正在读取优惠码…</p>';
  if(!state.codes.length)return '<div class="pb-empty"><h2>还没有优惠码记录</h2><p>使用优惠码充值成功后，可在这里按码核对付款、使用和退款。</p><a href="#billing/personal">前往充值</a></div>';
  const fields={paid:['实付金额','到账额度'],used:['实付消耗','额度消耗'],refund:['退款扣减','实际退回']};
  const labels=fields[state.type];
  const stats=activity?.totals;
  const rows=activity?.items||[];
  return `<section class="pb-code-activity" aria-label="按优惠码对账"><div class="pb-code-filters">
   <label>优惠码<select data-code-filter="code">${state.codes.map(c=>`<option value="${esc(c.id)}" ${c.id===state.code?'selected':''}>${esc(c.code)}</option>`).join('')}</select></label>
   <label>月份<input type="month" data-code-filter="month" value="${esc(state.month)}"></label>
   <button type="button" class="live-button quiet" data-code-action="all">全部时间</button></div>
   <dl class="pb-code-totals">${[['实付','paid_fen'],['已用额度','used_quota_fen'],['已退回','refund_received_fen']].map(([label,key])=>`<div><dt>${label}</dt><dd>${stats?esc(billingQuotaMoney(stats[key])):'—'}</dd></div>`).join('')}</dl>
   <nav class="pb-code-types" aria-label="优惠码记录类型">${[['paid','付款明细'],['used','使用明细'],['refund','退款明细']].map(([key,label])=>`<button type="button" data-code-action="${key}" aria-pressed="${state.type===key}">${label}</button>`).join('')}</nav>
   <div class="pb-code-records">${activity?.error?`<p role="alert">${esc(activity.error)}</p><button type="button" class="live-button quiet" data-code-action="retry">重新读取</button>`:!activity?'<p role="status">正在读取明细…</p>':rows.length?`<table class="pb-table pb-code-table" data-nosort><thead><tr><th>时间 / 订单</th><th>${labels[0]}</th><th>${labels[1]}</th></tr></thead><tbody>${rows.map(r=>`<tr><td><time>${billingTime(r.occurred_at)}</time><small>${esc(r.reference)}${r.model_id?' · '+esc(modelIntentNames[r.model_id]||r.model_id):''}</small></td><td>${esc(billingQuotaMoney(r.cash_fen))}</td><td>${esc(billingQuotaMoney(r.face_fen))}</td></tr>`).join('')}</tbody></table>`:'<p>所选期间暂无这类记录。</p>'}</div>
   ${activity?.count>state.size?`<div class="pb-code-pages"><button type="button" data-code-action="previous" ${state.page===0?'disabled':''}>上一页</button><span>${state.page+1} / ${Math.ceil(activity.count/state.size)}</span><button type="button" data-code-action="next" ${(state.page+1)*state.size>=activity.count?'disabled':''}>下一页</button></div>`:''}</section>`;
 }
 async function personalBillingPage(ticket,data){
  billingView=Object.keys(billingRoutesByView).find(k=>billingRoutesByView[k]===current)||'recharge';
  const billingRecordCache={};billingRecordPage=0;billingInvoicePage=0;billingRefundHistory=false;
  let invoiceData=null,invoiceLoading=false,shell,codeListError,loadingCodes=false;
  const codeState={code:'',month:new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit'}).format(new Date()),type:'paid',page:0,size:window.innerWidth<=700?2:3};
  const codeCache=new Map();
  const valid=()=>ticket===generation&&panelRedraw===draw;
  const codeQuery=()=>new URLSearchParams({month:codeState.month,type:codeState.type,page:codeState.page,size:codeState.size});
  const activityKey=()=>codeState.code+'?'+codeQuery();
  const updateCodes=()=>{
   if(!valid()||billingView!=='codes')return;
   const target=shell?.querySelector('#pb-codes');
   if(!target)return;
   const active=document.activeElement;
   const filter=target.contains(active)?active.dataset.codeFilter:null,action=target.contains(active)?active.dataset.codeAction:null;
   replacePanelContent(target,codeListError?`<p role="alert">${esc(codeListError)}</p><button type="button" class="live-button quiet" data-code-action="retry">重新读取</button>`:billingCodeActivity(codeState,codeCache.get(activityKey())));
   if(!target.contains(active)){
    if(filter)target.querySelector(`[data-code-filter="${filter}"]`)?.focus({preventScroll:true});
    if(action)target.querySelector(`[data-code-action="${action}"]:not(:disabled)`)?.focus({preventScroll:true});
   }
  };
  const loadCodes=()=>{
   if(!codeState.codes){
    if(loadingCodes||codeListError)return;
    loadingCodes=true;
    api('/api/code-activity/personal').then(({codes})=>{
     codeState.codes=codes;codeState.code=codes[0]?.id||'';
     loadCodes();
    },error=>{codeListError=error.message;}).finally(()=>{loadingCodes=false;updateCodes();});
    return;
   }
   if(!codeState.code)return;
   const query=codeQuery(),key=activityKey();
   if(codeCache.has(key))return;
   codeCache.set(key,null);
   api('/api/code-activity/customer/order/'+encodeURIComponent(codeState.code)+'?'+query).then(
    value=>codeCache.set(key,value),error=>codeCache.set(key,{error:error.message})
   ).finally(()=>{if(key===activityKey())updateCodes();});
  };
  const codeInteraction=event=>{
   const control=event.type==='change'?event.target.closest('[data-code-filter]'):event.target.closest('[data-code-action]');
   if(!control)return;
   const filter=control.dataset.codeFilter,action=control.dataset.codeAction;
   if(filter){codeState[filter]=control.value;codeState.page=0;}
   else if(action==='retry'){codeListError=null;codeCache.delete(activityKey());}
   else if(action==='all'){codeState.month='';codeState.page=0;}
   else if(action==='previous'||action==='next')codeState.page+=action==='next'?1:-1;
   else{codeState.type=action;codeState.page=0;}
   loadCodes();updateCodes();
   const selector=filter?`[data-code-filter="${filter}"]`:`[data-code-action="${action}"]`;
   shell.querySelector(selector)?.focus({preventScroll:true});
  };
  const draw=()=>{
   const sub=['refund','invoice','invoice-history'].includes(billingView),kind=billingView==='history'?'recharge':billingView,pageSize=kind==='usage'||kind==='recharge'?billingRowsPerPage():20,cacheKey=kind+':'+billingRecordPage+':'+pageSize+':'+usageFrom+':'+usageTo;
   const requestedView=billingView,requestedPage=billingRecordPage;
   const refundablePacks=billingView==='refund'?(data.packs||[]).filter(canRefundPack):[];
   const showRefundOrders=refundablePacks.length>0&&!billingRefundHistory;
   let records=billingRecordCache[cacheKey];
   if(['usage','recharge','refund'].includes(kind)&&billingView!=='recharge'&&!showRefundOrders&&!records){
    records=billingRecordCache[cacheKey]={loading:true};
    api(`/api/billing/personal/records?kind=${kind}&page=${billingRecordPage}&page_size=${pageSize}&from=${encodeURIComponent(usageFrom)}&to=${encodeURIComponent(usageTo)}`).then(r=>{billingRecordCache[cacheKey]=r;if(kind==='refund'&&valid())for(const p of r.items){data.packs=[...(data.packs||[]).filter(x=>x.id!==p.id),p];}},error=>{billingRecordCache[cacheKey]={failed:error.message};}).finally(()=>{if(valid()&&billingView===requestedView&&billingRecordPage===requestedPage)draw();});
   }
   if(billingView.startsWith('invoice')&&!invoiceData&&!invoiceLoading){invoiceLoading=true;api('/api/billing/personal/invoices').then(r=>{invoiceData=r;},error=>{invoiceData={failed:error.message};}).finally(()=>{invoiceLoading=false;if(valid())draw();});}
   let body='',foot='';
   if(billingView==='recharge')body=personalRechargeCompact(data);
   else if(billingView==='codes'){body='<div id="pb-codes"></div>';loadCodes();}
   else if(billingView.startsWith('invoice')){
    if(!invoiceData)body='<p class="pb-empty" role="status">正在读取发票…</p>';
    else if(invoiceData.failed)body=`<div class="pb-empty" role="alert"><p>${esc(invoiceData.failed)}</p>${btn('重新读取','billing-retry')}</div>`;
    else if(billingView==='invoice-history'){
     const rows=(invoiceData.items||[]).slice(billingInvoicePage*2,billingInvoicePage*2+2),states={requested:'待开票',issued:'已开具',rejected:'已退回',voided:'已作废',reversed:'已红冲'};
     body=`<div class="pb-subhead"><h2>开票记录</h2>${btn('申请发票','billing-subview','data-billing-view="invoice"','quiet')}</div>${rows.length?`<ul class="pb-invoices">${rows.map(r=>`<li><div><strong>${esc(r.title)}</strong><small>${billingTime(r.created_at)}</small></div><div><b>${personalMoney(r.amount_fen)}</b><small>${esc(states[r.status]||r.status)}${r.invoice_number?' · '+esc(r.invoice_number):''}</small></div>${r.note?`<p>${esc(r.note)}</p>`:''}</li>`).join('')}</ul>`:'<p class="pb-empty">还没有开票申请。</p>'}`;
     foot=`<span>显示最近 50 条申请</span>${billingPager(billingInvoicePage,(invoiceData.items||[]).length>(billingInvoicePage+1)*2,'billing-invoice-page')}`;
    }else{
     body=`<div class="pb-subhead"><h2>申请发票</h2>${btn('开票记录','billing-subview','data-billing-view="invoice-history"','quiet')}</div><p class="pb-muted">可开票 ${personalMoney(invoiceData.available_fen)} · 按实付金额开票，付款后 30 天内可申请。</p><form id="live-invoice" class="live-form pb-invoice-form" data-path="/api/billing/personal/invoices"><input type="hidden" name="invoice_type" value="general"><label>发票抬头<input name="title" required maxlength="160" autocomplete="off"></label><label>税号（个人抬头可不填）<input name="tax_number" maxlength="20" autocomplete="off"></label><label>开票金额（元）<input name="amount_yuan" required inputmode="decimal" placeholder="0.00"></label><label>收票邮箱<input name="email" type="email" required maxlength="254" value="${esc(me.user.email||'')}"></label><div class="pb-invoice-submit"><p class="pb-muted">电子普通发票发送至邮箱。已申请或已开票部分不可自助退款。</p><div id="live-form-message" role="status"></div><button class="live-button primary" type="submit" ${BigInt(invoiceData.available_fen||0)>0n?'':'disabled'}>提交开票申请</button></div></form>`;
    }
   }else if(showRefundOrders){
    body=personalRefundContent(refundablePacks,false,{availableOnly:true,ordersControl:btn('查看全部充值','billing-refund-history','type="button"','quiet')});
   }else if(records?.loading)body='<p class="pb-empty" role="status">正在读取账单…</p>';
   else if(records?.failed)body=`<div class="pb-empty" role="alert"><p>账单读取失败，请重试。</p>${btn('重新读取','billing-retry')}</div>`;
   else if(billingView==='refund'){
    body=personalRefundContent(records?.items||[],true,{ordersControl:refundablePacks.length?btn('返回可退款订单','billing-refund-available','type="button"','quiet'):''});
    foot=`<span>每页一笔充值，退款前可核对明细。</span>${billingPager(billingRecordPage,records?.has_more)}`;
   }else{
    const usage=billingView==='usage',rows=records?.items||[],giftVisible=rows.some(isGiftRecharge);
    const cell=(label,value)=>`<td data-label="${label}">${value}</td>`;
    const fmtMult=v=>{const n=Number(v);return Number.isFinite(n)&&n>0?n.toFixed(2).replace(/\.00$/,'').replace(/0$/,'')+'x':'—';};
    body=rows.length?`<table class="pb-table${usage?' pb-usage-table':''}" data-nosort><thead><tr>${usage?'<th>模型 / Key</th><th>调用来源</th><th>扣减额度</th><th>实付 / 赠送扣减</th><th>倍率</th><th>资金来源</th>':`<th>充值时间 / 方式</th><th>实付金额</th>${giftVisible?'<th>赠送额度</th>':''}<th>使用情况</th>`}</tr></thead><tbody>${rows.map(r=>`<tr>${cell(usage?'模型 / Key':'充值时间 / 方式',usage?`<strong>${esc(r.model_name)}</strong><small title="${esc(r.key_label)} · ${esc(r.key_hint)}">${esc(r.key_label)} · ${esc(r.key_hint)}</small><time>${billingTime(r.created_at)}</time><small>${r.input_tokens==null?'Token 未记录':Number(r.input_tokens).toLocaleString()+' 输入 / '+Number(r.output_tokens||0).toLocaleString()+' 输出 Token'}</small>`:`<strong>${billingTime(r.paid_at||r.created_at)}</strong><small>${esc(refundChannelName(r))} · ${esc(r.model_name||'通用额度')}${r.refund_status==='succeeded'?' · 已退款':r.refund_id?' · 退款处理中':''}</small>`)}${usage?[['调用来源',esc(r.client||'未记录')],['扣减额度',esc(billingQuotaMoney(r.quota_fen))],['实付 / 赠送扣减',esc(billingQuotaMoney(r.cash_fen))+`<small>赠送 ${r.gift_fen==null?'—':esc(billingQuotaMoney(r.gift_fen))}</small>`],['倍率',`${fmtMult(r.credit_multiplier)}${fmtMult(r.charge_multiplier)!=='—'&&fmtMult(r.charge_multiplier)!==fmtMult(r.credit_multiplier)?`<small>实扣 ${fmtMult(r.charge_multiplier)}</small>`:''}`],['资金来源',esc(r.funding_label||'官价')]].map(([label,value])=>cell(label,value)).join(''):[['实付金额',r.cash_fen],...(giftVisible?[['赠送额度',isGiftRecharge(r)?String(BigInt(r.face_fen)-BigInt(r.cash_fen)):'—']]:[])].map(([label,value])=>cell(label,label==='赠送额度'&&value==='—'?'—':personalMoney(value))).join('')+cell('使用情况',rechargeUsage(r))}</tr>`).join('')}</tbody></table>`:`<div class="pb-empty"><h2>${usage?'还没有消费记录':'还没有充值记录'}</h2><p>${usage?'模型调用结算后，扣减额度与实付费用会显示在这里。':'完成充值后，可在这里核对每笔到账金额。'}</p></div>`;
    foot=`<span>${usage?'实付费用按分累计结算，赠送不计费。仅列已结算消费。':'记录每笔实际付款；当前剩余额度见上方余额。'} 时间为北京时间。</span>${billingPager(billingRecordPage,records?.has_more)}`;
   }
   const filters=billingView==='usage'?`<div class="usage-filters" aria-label="消费明细筛选"><label>开始日期<input type="date" data-usage-from value="${esc(usageFrom)}"></label><label>结束日期<input type="date" data-usage-to value="${esc(usageTo)}"></label><button type="button" class="live-button quiet" data-live="usage-filter">查询</button><button type="button" class="live-button quiet" data-live="usage-filter-clear">全部时间</button><button type="button" class="live-button primary" data-live="usage-export">导出 CSV</button><small>按北京时间筛选，包含结束当天；导出所选时间内全部已结算明细。</small></div>`:'';
   const balance=data.list_credit_exact_fen??data.list_credit_fen??data.cash_balance_fen??'0';
   const header=`<header class="pb-heading"><h1>充值与账单</h1><nav aria-label="账单服务"><a href="#${refundRoute}">退款</a><a href="#billing/personal/invoices">发票</a></nav></header>`;
   const activeOrder=billingView==='recharge'&&alipayPay?.scope==='personal'&&['pending','paid'].includes(alipayPay.order?.status)&&!alipayPay.order?.expired;
   const balanceNote=BigInt(data.credit_split?.refundable_fen??0)>wholeFen(balance)
    ?`实际可调用额度 ${esc(billingQuotaMoney(balance,12))}。模型按小数分扣额度，实付消费累计到整分记账，因此可退实付可能高于显示的可调用额度。`
    :'退款按原订单退还剩余实付，手续费为零。';
   const summary=`<div class="pb-balance"><div><span>可调用额度</span><strong>${personalMoney(balance)}</strong></div></div>${personalBalanceBar(data)}${personalScopedBalance(data,{compact:true})}<p class="pb-explainer">${balanceNote}</p>`;
   const tabs=`<nav class="pu-tabs pb-tabs" aria-label="充值与账单">${billingTabs.map(([key,label])=>`<a href="#${billingRoutesByView[key]}" data-billing-tab="${key}">${label}</a>`).join('')}</nav>`;
   if(!shell?.isConnected){
    mount(panelPage(null,'billing',panelBody(`<section class="personal-api personal-billing pb-stable">${header}${tabs}<div class="pb-billing-grid"><aside class="pb-account-summary">${summary}</aside><div class="pb-view"></div></div></section>`)));
    shell=host.querySelector('.personal-billing');
    shell.addEventListener('click',codeInteraction);
    shell.addEventListener('change',codeInteraction);
   }
   shell.classList.toggle('pb-detail',sub);
   shell.dataset.billingView=billingView;
   shell.dataset.compactSection=personalCompactViews.billing;
   shell.querySelectorAll('[data-billing-tab]').forEach(tab=>{
    if(tab.dataset.billingTab===billingView)tab.setAttribute('aria-current','page');
    else tab.removeAttribute('aria-current');
   });
   const grid=shell.querySelector('.pb-billing-grid');
   grid.classList.toggle('pb-recharge-workspace',billingView==='recharge'&&!activeOrder);
   grid.classList.toggle('pb-billing-wide',sub||activeOrder);
   grid.dataset.compactSection=personalCompactViews.billing;
   const bodyPane=shell.querySelector('.pb-view');
   const estimates=billingView==='recharge'&&!activeOrder&&(data.recharge?.channels||[]).some(c=>PAY_CHANNELS[c]);
   replacePanelContent(bodyPane,`${billingView==='recharge'&&!activeOrder?compactSections('billing',[['payment','充值操作'],...(estimates?[['estimate','额度试算']]:[]),['balance','余额与账单']]):''}${filters}<div class="pb-content">${body}</div>${estimates?'<section id="pb-recharge-estimate" class="pb-estimate" aria-label="本次充值额度试算"></section>':''}${foot?`<footer class="pb-foot">${foot}</footer>`:''}`);
   if(billingView==='codes')updateCodes();
   if(billingView==='recharge')refreshRechargeEstimate(true);
   if(billingView==='refund'&&focusRefundHeading){host.querySelector('#refund-heading')?.focus();focusRefundHeading=false;}
   if(billingView==='recharge'&&alipayPay?.scope==='personal'&&!alipayTimer)alipayWatch();
  };
  panelRedraw=draw;
  personalBillingNavigation=view=>{
   if(!valid()||!shell?.isConnected)return false;
   billingView=Object.keys(billingRoutesByView).find(key=>billingRoutesByView[key]===view);
   billingRecordPage=0;billingInvoicePage=0;
   draw();
   return true;
  };
  draw();
 }

 async function billingPage(ticket,earlyBilling){
  const money=value=>{const cents=BigInt(value||0),negative=cents<0n,absolute=negative?-cents:cents;return `${negative?'-':''}¥${absolute/100n}.${String(absolute%100n).padStart(2,'0')}`;};
  const orgId=current.startsWith('billing/organization/')?current.slice('billing/organization/'.length):null;
  if(orgId){if(lastOrg?.organization?.id!==orgId)lastOrg=await api('/api/platform/organizations/'+encodeURIComponent(orgId));if(ticket!==generation)return;if(!lastOrg.permissions.manager){location.replace('#organization/'+orgId+'/overview');return;}}
  // Keep the real billing layout while refreshing; only blank on cold entry.
  if(!orgId&&personalBilling&&host?.querySelector('.personal-console'))personalBillingPage(ticket,personalBilling);
  else if(!orgId&&!navigationData.fresh('/api/billing/personal'))accountLoading('billing');
  const prefetched=earlyBilling?await earlyBilling:null;if(prefetched?.error)throw prefetched.error;
  const cachedBilling=orgId&&lastOrgBilling?.id===orgId&&Date.now()-lastOrgBilling.at<orgFreshMs?lastOrgBilling.data:null;
  const data=cachedBilling||await (orgId?api('/api/billing/organizations/'+encodeURIComponent(orgId)):navigationRead('/api/billing/personal',prefetched?Promise.resolve(prefetched.data):null));if(ticket!==generation)return;
  if(!orgId&&current===refundRoute)pageViews.billing='refund';
  else if(!orgId&&current===billingHistoryRoute)pageViews.billing='history';
  else if(!orgId&&['refund','history'].includes(pageViews.billing))pageViews.billing='recharge';
  if(orgId&&!cachedBilling)lastOrgBilling={id:orgId,data,at:Date.now()};
  const org=orgId?lastOrg.organization:null;panelOrg=org?lastOrg:null;if(!orgId){personalBilling=data;return personalBillingPage(ticket,data);}
  // Invoice requests load on first visit to the tab; submitting re-runs this page, which fetches them again.
  const invoicePath=(orgId?'/api/billing/organizations/'+encodeURIComponent(orgId):'/api/billing/personal')+'/invoices',invoiceStates={requested:'待开票',issued:'已开具',rejected:'已退回',voided:'已作废',reversed:'已红冲'};let invoiceData=null,invoiceLoading=false;
  const draw=()=>{
   const name=org?org.name:'个人',bank=data.bank_transfer,views=[['recharge','充值'],...(org?[['transfer','对公转账']]:[]),['history',`资金记录 · ${data.entries.length}`],...(!org?[['refund','退款']]:[]),['invoice','发票']],view=pageView('billing',views);
   if(view==='invoice'&&!invoiceData&&!invoiceLoading){invoiceLoading=true;api(invoicePath).then(value=>{invoiceData=value;},error=>{invoiceData={failed:error.message,items:[],available_fen:'0'};}).finally(()=>{invoiceLoading=false;if(ticket===generation&&panelRedraw===draw)draw();});}
   const refundNote=data.refund?.policy||'退款只退红色实付剩余、不收手续费；绿色赠送额度整条收回并关闭额度包。用量永远先扣红色实付，扣完才扣绿色。实付长期有效，赠送额度半年内有效、过期作废。已申请或已开具发票的部分不可自助退款，需先处理发票；对公转账走人工。';
   const invoiceNote=data.invoice?.policy||'充值即可按实付价格开票，已开票部分不可自助退款；未开票部分按退款约定处理，已用的实付仍可开票；付款后 30 天内均可申请。';
   const invoice=!invoiceData?panelLoading:invoiceData.failed?note(invoiceData.failed,true):`<div class="billing-pay-head"><div><h2 class="panel-title">申请发票</h2><p class="live-small">可开票金额 ${money(invoiceData.available_fen)}，按<strong>实际付款</strong>扣除退款和已申请/已开具发票计算（不是官价额度）。充值即可开票，已开票部分不可自助退款；付款后 30 天内均可申请。财务开具后发到收票邮箱。</p><p class="live-small">${esc(invoiceNote)}</p><p class="live-small">${esc(refundNote)}</p></div><span class="billing-chip">电子发票</span></div><form id="live-invoice" class="live-form panel-form" data-path="${esc(invoicePath)}"><label>发票类型<select name="invoice_type"><option value="general">增值税普通发票</option>${org?'<option value="special">增值税专用发票</option>':''}</select></label><label>发票抬头<input name="title" required maxlength="160" value="${org?esc(name):''}"></label><label>纳税人识别号${org?'':'（个人抬头可不填）'}<input name="tax_number" maxlength="20" ${org?'required':''}></label><label>开票金额（元）<input name="amount_yuan" required inputmode="decimal" placeholder="0.00"></label><label>收票邮箱<input name="email" type="email" required maxlength="254" value="${esc(me.user.email)}"></label><label>备注<input name="note" maxlength="500"></label><div id="live-form-message" role="status"></div><button class="live-button primary" type="submit" ${BigInt(invoiceData.available_fen)>0n?'':'disabled'}>提交开票申请</button></form>${invoiceData.items.length?`<div class="personal-table-wrap" style="margin-top:18px"><table><thead><tr><th>申请时间</th><th>抬头</th><th>金额</th><th>状态</th><th>发票号码</th></tr></thead><tbody>${invoiceData.items.map(item=>`<tr><td>${new Date(item.created_at).toLocaleString('zh-CN')}</td><td>${esc(item.title)}</td><td>${money(item.amount_fen)}</td><td>${invoiceStates[item.status]||esc(item.status)}${item.status==='rejected'&&item.note?' · '+esc(item.note):''}</td><td>${item.invoice_number?esc(item.invoice_number)+' · '+esc(item.issued_day):'—'}</td></tr>`).join('')}</tbody></table></div>`:'<p class="personal-model-empty">还没有开票申请。</p>'}`;
   const cell=(cls,icon,label,value)=>`<div class="${cls}">${ico(icon)}<span>${label}</span><strong>${value}</strong></div>`;
   const stats=`<div class="personal-console-stats">${cell('pc-stat-balance','server','可用额度',money(data.list_credit_fen??data.cash_balance_fen))}${cell('pc-stat-spent','receipt-text','累计已用',((data.usage_by_model||[]).some(x=>Number(x.charged_yuan)>0)&&BigInt(data.total_spent_fen||0)===0n?'不足 ¥0.01':money(data.total_spent_fen)))}${cell('pc-stat-calls','chart-no-axes-combined','累计实付',money(data.total_recharged_fen))}${cell('pc-stat-budget','building-2','资金账户',org?esc(name):'个人账户')}<span></span></div><details class="billing-policy"><summary>额度、发票与退款说明</summary><p>面板展示官价额度（按官网价可消费）。发票按实付金额申请。${esc(refundNote)}</p></details>`;
   const transferStates={submitted:'待核对到账',registered:'待财务复核',approved:'已入账',rejected:'已退回'};
   const transfer=`<div class="billing-pay-head"><div><h2 class="panel-title">对公转账</h2><p class="live-small">企业付款 → 提交转账信息 → 财务核对后入账。</p></div><button class="live-button" data-live="bank-refresh">刷新进度</button></div>${bank?.enabled?`<div class="billing-bank-fields"><div><span>收款户名</span><strong>${esc(bank.account_name)}</strong></div><div><span>开户银行及支行</span><strong>${esc(bank.bank_name)}</strong></div><div><span>银行账号</span><strong class="billing-bank-number">${esc(bank.account_number)}</strong><button class="live-button" data-live="copy-text" data-text="${esc(bank.account_number)}">复制账号</button></div></div><p class="billing-transfer-note">请使用企业账户付款，备注「${esc(name)}」及登录邮箱。保留银行回单；以财务核实的到账金额为准。</p><details class="billing-transfer-submit"><summary>我已转账，提交信息</summary><form id="live-bank-transfer" class="live-form panel-form" data-path="/api/billing/organizations/${esc(orgId)}/bank-transfers" data-key="${crypto.randomUUID()}"><label>付款户名<input name="payer_name" required maxlength="160" value="${esc(name)}" placeholder="与银行回单上的付款户名一致"></label><label>转账金额（元）<input name="cash_yuan" required inputmode="decimal" placeholder="0.00"></label><label>转账日期<input name="paid_on" type="date" required max="${new Date(Date.now()+8*3600000).toISOString().slice(0,10)}"></label><label>付款流水号<input name="payer_reference" required maxlength="120" placeholder="银行电子回单上的交易流水号"></label><label>备注（可选）<input name="note" maxlength="500" placeholder="如合同编号、付款说明"></label><p class="live-small">提交信息不代表到账，财务核对通过后才增加企业余额。</p><div id="live-form-message" role="status"></div><button class="live-button primary" type="submit">提交转账信息</button></form></details>`:'<p class="billing-transfer-pending">收款账户尚未核实，请暂勿转账。</p>'}<h3 class="billing-transfer-history">转账处理进度</h3>${bank?.notices?.length?`<div class="personal-table-wrap"><table><thead><tr><th>转账日期 / 付款户名</th><th>提交金额</th><th>付款流水号</th><th>处理进度</th></tr></thead><tbody>${bank.notices.map(n=>`<tr><td>${esc(n.paid_day)}<br>${esc(n.payer_name)}</td><td>${money(n.cash_fen)}</td><td>${esc(n.payer_reference)}</td><td>${esc(transferStates[n.status]||n.status)}${n.status==='approved'?`<br>实付 ${money(n.credited_cash_fen)} · 官价额度 ${money(n.credited_face_fen)}`:''}${n.review_note?'<br>'+esc(n.review_note):''}</td></tr>`).join('')}</tbody></table></div>`:'<p class="personal-model-empty">还没有转账信息。付款后可在上方提交，入账后也会显示在「资金记录」中。</p>'}`;
   const channels=(data.recharge?.channels||[]).filter(c=>PAY_CHANNELS[c]),alipayOn=channels.length>0,scopeKey=org?'org:'+org.id:'personal';
   if(alipayOn&&!channels.includes(payChannel))payChannel=channels[0];
   const channelStatus=data.recharge?.channel_status||{};
   const unavailableMethods=Object.entries(PAY_CHANNELS).filter(([key])=>!channels.includes(key)).map(([key,ch])=>`${ch.name}：${channelStatus[key]==='restricted'?'当前账户暂未开放':'暂未开放'}`).join(' · ');
   const limited=Object.values(channelStatus).includes('restricted');
   const recent=(data.packs||[]).find(p=>p.source_kind==='payment'&&p.paid_at);
   const activePayment=alipayPay?.scope===scopeKey&&alipayPay.order;
   const lastReceipt=!activePayment&&recent?`<section class="recharge-receipt" aria-label="最近一笔充值">
    <p><strong>最近一笔充值</strong> <time datetime="${esc(recent.paid_at)}">${billingTime(recent.paid_at)}（北京时间）</time></p>
    ${rechargeBreakdown(recent)}
   </section>`:'';
   const recharge=`<section class="recharge-checkout${org?'':' personal-recharge-flow'}"><div class="billing-pay-head"><div><h2 class="panel-title">充值到${org?esc(name):'个人'}账户</h2><p class="recharge-help">${alipayOn?'付款前可核对充值金额与到账额度。':limited?'在线支付已接入，当前账户暂未开放充值。':'当前暂无可用的在线支付方式。'}</p></div></div>${!org?personalRechargeNext(data):''}${alipayOn?alipayPanel(scopeKey,channels):`<p class="billing-pay-status" role="status">如需充值，请通过<a href="${org?'#organization/'+esc(org.id)+'/support':'#support'}">支持与工单</a>联系平台。</p>`}${unavailableMethods?`<p class="recharge-unavailable">${unavailableMethods}</p>`:''}${lastReceipt}</section>`;
   const packGiftVisible=(data.packs||[]).some(isGiftRecharge);
   const packs=`<div class="personal-table-wrap"><table><thead><tr><th>充值时间</th><th>实付</th>${packGiftVisible?'<th>赠送额度</th><th>赠送余额</th>':''}<th>实付剩余</th></tr></thead><tbody>${(data.packs||[]).map(p=>`<tr><td>${refundDate(p)}</td>${rechargeAmounts(p).map(([,value])=>`<td>${value}</td>`).join('')}${packGiftVisible?`<td>${money(p.refund_id?'0':p.bonus_fen)}</td>`:''}<td>${money(p.refund_id?'0':p.red_fen??p.net_fen)}</td></tr>`).join('')}</tbody></table></div>`;
   const history=data.entries.length?`<div class="personal-table-wrap"><table><thead><tr><th>时间</th><th>事项</th><th>金额</th><th>结余</th></tr></thead><tbody>${data.entries.map(entry=>`<tr><td>${new Date(entry.created_at).toLocaleString('zh-CN')}</td><td>${({recharge:'购包实付',usage:'模型使用',refund:'退款',reversal:'冲正'}[entry.kind]||'资金变动')}</td><td>${BigInt(entry.amount_fen)>0n?'+':''}${money(entry.amount_fen)}</td><td>${money(entry.balance_after_fen)}</td></tr>`).join('')}</tbody></table></div>`:'<p class="personal-model-empty">还没有真实资金记录。完成首次充值后，每笔付款和使用会列在这里。</p>';
   const records=`<div class="billing-records">${(data.packs||[]).length?`<section><div class="refund-list-heading"><h2>充值记录</h2>${org?'':'<a href="#'+refundRoute+'">办理退款 →</a>'}</div>${packs}</section>`:''}<section><div class="refund-list-heading"><h2>资金流水</h2>${org?'':'<a href="#'+refundRoute+'">自助退款 →</a>'}</div>${history}</section></div>`;
   const content={history:records,refund:view==='refund'?personalRefundContent(data.packs||[]):'',transfer,invoice,recharge};
   mount(panelPage(org,'billing',(view==='refund'?'':stats)+panelBody(tabbedPage('billing',views,content[view]))));
   if(view==='refund'&&focusRefundHeading){host.querySelector('#refund-heading')?.focus();focusRefundHeading=false;}
   if(alipayOn&&view==='recharge'&&alipayPay?.scope===scopeKey&&!alipayTimer)alipayWatch();
  };
  panelRedraw=draw;draw();
 }
