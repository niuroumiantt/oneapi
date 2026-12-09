 const yuanText=fen=>{const v=BigInt(fen||0);return `¥${v/100n}.${String(v%100n).padStart(2,'0')}`;};
 // 支付宝电脑网站支付 / 微信 Native：选金额 → 支付宝跳转收银台或微信出码 → 轮询，核验后刷新余额。
 const alipayLogo='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" class="alipay-brand-icon" aria-hidden="true" fill="currentColor" fill-rule="evenodd">\n  <path d="M512 64c247.424 0 448 200.576 448 448S759.424 960 512 960 64 759.424 64 512 264.576 64 512 64m32.493 168c-69.66 0-86.056 16.843-86.709 39.079l-.02 1.426v46.623H291.45c-9.92 0-14.28 23.053-14.27 39.31 0 2.696 2.08 4.923 4.77 4.923h175.814v58.301h-116.5c-9.96 0-14.3 23.76-14.271 39.473a4.772 4.772 0 0 0 4.77 4.76l233.448.003c-4.527 41.056-15.432 77.58-30.716 109.315l-1.224 2.494-.32-.275c-60.244-28.47-120.431-52.577-194.407-52.577l-2.61.017c-84.982 1.112-144.718 56.503-145.916 127.04l-.018 1.222.019 2.123c1.238 70.399 63.566 126.452 148.525 126.452 61.245-.008 116.372-16.85 163.457-45.017a138.579 138.579 0 0 0 14.068-7.962c18.09-12.116 34.892-25.955 50.304-41.156l9.452 6.344 12.456 8.322c57.527 38.257 113.763 72.617 169.856 79.27a142.62 142.62 0 0 0 18.314 1.157c43.017 0 54.991-52.68 57.387-95.508l.145-2.84c.392-8.463-6.197-15.595-14.648-15.863-75.468-2.365-136.452-22.043-192.008-46.11l-6.267-2.742c35.146-56.8 56.657-121.816 57.155-186.661l.082-1.083c.401-5.515-3.997-10.198-9.52-10.198H549.33v-58.301h165.732c9.92 0 14.28-22.117 14.27-39.311-.01-2.686-2.089-4.922-4.779-4.922H549.32v-82.35c0-2.656-2.175-4.778-4.827-4.778m-216.5 351.847c54.627 0 107.073 22.417 158.09 52.19l5.77 3.402c-103.575 119.837-247.172 95.903-261.724 26.37a66.89 66.89 0 0 1-1.138-9.83l-.057-2.336.013-.907c.969-40.113 45.337-68.89 99.045-68.89"/>\n</svg>';
const isGiftRecharge=data=>{
 if(data?.gift_code===true||data?.gift_code==='true'||data?.discount?.gift_code===true||data?.discount?.gift_code==='true'||data?.discount_snapshot?.gift_code===true||data?.discount_snapshot?.promo_kind==='gift')return true;
 try{return BigInt(data?.face_fen??0)>BigInt(data?.amount_fen??data?.cash_fen??0);}catch{return false;}
};
const rechargeAmounts=data=>{
 const paid=BigInt(data.amount_fen??data.cash_fen),credit=BigInt(data.face_fen);
 if(!isGiftRecharge(data))return [['充值金额',yuanText(paid)],['到账额度',yuanText(paid)]];
 return [['充',yuanText(paid)],['送',yuanText(credit-paid)],['到账',yuanText(credit)]];
};
 const rechargeBreakdown=data=>`<dl class="recharge-breakdown">${rechargeAmounts(data).map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
 const wechatLogo='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" class="payment-brand-icon wechat-brand-icon" aria-hidden="true"><path fill="currentColor" d="M16 3C8.3 3 2 8.2 2 14.7c0 3.6 2 6.9 5.2 9L6 29l5.7-3.1c1.4.4 2.8.6 4.3.6 7.7 0 14-5.3 14-11.8S23.7 3 16 3Z"/><path fill="#fff" d="m9 12 5 3 11-7-10 13a1.5 1.5 0 0 1-2.5-.2Z"/></svg>';
 function alipayPanel(scopeKey,channels){
  const cnFiling=document.documentElement.dataset.icpFiling;
  const filingNumber=cnFiling||'沪ICP备2024050749号-2';
  const filingDomain=cnFiling?'semifly.cn':'glocalstorage.cn';
  const o=alipayPay?.scope===scopeKey?alipayPay.order:null,ch=PAY_CHANNELS[o?.status==='pending'&&!o.expired&&o.provider?o.provider:payChannel],wechat=ch.path==='wechat';
  if(o?.status==='pending'&&!o.expired&&(o.qr_svg||o.pay_url)){
   const body=o.qr_svg
    ?`<div class="alipay-qr" aria-label="${ch.name}付款码">${o.qr_svg}</div><div class="alipay-pay-info"><span class="billing-chip">${ch.name} · 待付款</span>${rechargeBreakdown(o)}${o.discount?.model_pack?`<p>仅限 ${esc(o.discount.model_pack.name)} 使用</p>`:""}<p>请用手机微信扫码付款。付款码 ${new Date(o.expires_at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})} 前有效。</p><p class="billing-pay-status" role="status" data-alipay-status>正在等待付款，支付后这里会自动更新，请勿重复付款。</p>${btn('我已付款，刷新状态','alipay-refresh','','')} ${btn('换个金额','alipay-reset','','')}</div>`
    :`<div class="alipay-pay-info"><span class="billing-chip">${ch.name} · 待付款</span>${rechargeBreakdown(o)}${o.discount?.model_pack?`<p>仅限 ${esc(o.discount.model_pack.name)} 使用</p>`:""}<p>已打开支付宝收银台。用支付宝扫码或登录付款；付完后回到本页，状态会自动更新。链接 ${new Date(o.expires_at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})} 前有效。</p><p class="billing-pay-status" role="status" data-alipay-status>正在等待付款，请勿重复付款。</p><p><a class="live-button primary" href="${esc(o.pay_url)}" target="_blank" rel="noopener">再次打开支付宝收银台</a></p>${btn('我已付款，刷新状态','alipay-refresh','','')} ${btn('换个金额','alipay-reset','','')}</div>`;
   return `<div class="alipay-pay" id="alipay-pay">${wechat?'':alipayLogo}${body}</div>`;
  }
  const done=o?.status==='paid'?`<section class="alipay-result ok" aria-label="充值成功"><p role="status">充值成功</p>${rechargeBreakdown(o)}${o.paid_at?`<time datetime="${esc(o.paid_at)}">${billingTime(o.paid_at)}（北京时间）</time>`:''}</section>`:o?`<p class="alipay-result" role="status">上一笔付款订单已失效。可以在资金记录查看到账情况。</p>`:'';
  const presets=[5000,10000,50000,100000];
  const pick=channels.length>1?`<div class="alipay-presets pay-channels" role="radiogroup" aria-label="支付方式">${channels.map(c=>`<button type="button" role="radio" aria-checked="${c===payChannel}" class="alipay-preset ${c===payChannel?'active':''}" data-live="pay-channel" data-channel="${c}">${c==='wechat_native'?wechatLogo:alipayLogo}${PAY_CHANNELS[c].name}</button>`).join('')}</div>`:'';
  return `${done}${pick}<div class="recharge-layout"><div class="recharge-entry"><label class="recharge-amount-label" for="alipay-yuan">充值金额（元）</label><div class="recharge-amount"><span aria-hidden="true">¥</span><input id="alipay-yuan" inputmode="decimal" autocomplete="off" maxlength="8" aria-describedby="recharge-amount-help" placeholder="最低 5 元" value="${(alipayFen/100).toFixed(2)}"></div><p id="recharge-amount-help" class="recharge-help">金额 ¥5–¥50,000。未输入促销码时充多少到账多少；输入五折码后按「充 N 送 N」展示（如充 50 送 50）。</p><div class="alipay-presets recharge-presets" aria-label="常用充值额度">${presets.map(f=>`<button type="button" aria-pressed="${alipayFen===f}" class="alipay-preset ${alipayFen===f?'active':''}" data-live="alipay-amount" data-fen="${f}">¥${f/100}</button>`).join('')}</div><details class="recharge-promo" ${cwInputCode?'open':''}><summary>有促销码？</summary><label for="pack-promo">促销码（可不填）</label><input id="pack-promo" autocomplete="off" maxlength="40" placeholder="公司码以 G 开头，VIP 码以 L 开头" value="${esc(cwInputCode)}"><p class="recharge-help" id="cw-offer-help">${cwOfferHelp()}</p></details><div id="live-form-message" role="status"></div></div><section class="recharge-payment" data-provider="${wechat?'wechat':'alipay'}" aria-label="付款方式"><div class="recharge-provider-row"><div class="recharge-provider">${wechat?wechatLogo:alipayLogo}<div><strong>${wechat?'微信支付':'支付宝'}</strong><span>已开通 · ${wechat?'本页扫码':'官方收银台付款'}</span></div></div><details class="recharge-filing"><summary><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg><span>网站已完成 ICP 备案</span></summary><div class="recharge-filing-info"><a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer" aria-label="${esc(filingNumber)}，打开工信部备案查询">${esc(filingNumber)}</a><p>备案域名：${esc(filingDomain)}<br>网站主办单位：上海艾泽可科技有限公司<br>支付收款方：深圳市格洛可半导体有限公司</p></div></details></div>${btn(wechat?'核对金额，继续微信付款':'核对金额，继续支付宝付款','alipay-create','type="button"','primary recharge-submit')}<details class="recharge-instructions"><summary>付款说明</summary><ol class="recharge-steps"><li>输入实付金额，核对赠送和到账额度</li><li>${wechat?'用微信扫描付款码':'在支付宝收银台扫码或登录付款'}</li><li>付款成功后返回，额度自动到账</li></ol></details><p class="recharge-help">点击后先确认金额，再进入付款。<br>收款方：深圳市格洛可半导体有限公司</p></section></div>`;
 }
 function alipayWatch(){
  clearInterval(alipayTimer);alipayTimer=null;
  if(alipayPay?.order?.status!=='pending')return;
  let ticks=0;
  alipayTimer=setInterval(async()=>{
   if(!host?.querySelector('#alipay-pay')||++ticks>400){clearInterval(alipayTimer);alipayTimer=null;return;}
   try{await alipayPoll(false);}catch{}
  },3000);
 }
 async function alipayPoll(manual){
  const payment=alipayPay;
  if(payment?.order?.status!=='pending')return;
  const r=await fetch('/api/billing/payment-orders/'+encodeURIComponent(payment.order.id),{credentials:'same-origin',cache:'no-store'});if(!r.ok){if(manual)throw Error('暂时无法查询订单，请稍后再试。');return;}
  const o=(await r.json()).order;
  if(payment!==alipayPay||payment.order.status!=='pending')return;
  payment.order=o;
  if(o.status==='paid'){navigationData.clear();clearInterval(alipayTimer);alipayTimer=null;lastOrgBilling=null;orgLoadedAt=0;panelDataAt=0;showToast(isGiftRecharge(o)?'充值成功，实付 '+yuanText(o.amount_fen)+'，赠送 '+yuanText(BigInt(o.face_fen)-BigInt(o.amount_fen))+'。':'充值成功，实付 '+yuanText(o.amount_fen)+'。');await route(current);return;}
  if(o.status!=='pending'||o.expired){clearInterval(alipayTimer);alipayTimer=null;if(panelRedraw)panelRedraw();return;}
  if(manual){const st=host?.querySelector('[data-alipay-status]');if(st)st.textContent='还未收到付款结果。支付完成后通常几秒内到账。';}
 }
