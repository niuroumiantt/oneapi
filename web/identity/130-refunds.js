 const refundRoute='billing/personal/refunds', billingHistoryRoute='billing/personal/history', billingCodesRoute='billing/personal/codes';
 let focusRefundHeading=false;
 const personalBillingRoute=view=>['billing/personal','billing/personal/usage','billing/personal/invoices',refundRoute,billingHistoryRoute,billingCodesRoute].includes(view);
 const refundableAmount=pack=>BigInt(pack.refundable_fen??pack.net_fen??0);
 const canRefundPack=pack=>!pack.refund_id&&!pack.refund_request_status&&!pack.refund_blocked&&refundableAmount(pack)>0n;
 const refundableTotal=packs=>packs.reduce((total,pack)=>canRefundPack(pack)?total+refundableAmount(pack):total,0n);
 const refundChannelName=pack=>PAY_CHANNELS[pack.payment_provider]?.name||(pack.source_kind==='bank'?'对公转账':'原支付方式');
 const billingTime=value=>new Date(value).toLocaleString('zh-CN',{hourCycle:'h23',timeZone:'Asia/Shanghai'});
 const refundDate=pack=>billingTime(pack.paid_at||pack.created_at);

 function refundProgress(pack){
  const submitted=pack.refund_request_at||pack.refund_submitted_at;
  const processing=pack.refund_processing_at;
  const completed=pack.refund_completed_at;
  const succeeded=pack.refund_status==='succeeded',failed=pack.refund_status==='failed'&&pack.refund_request_status!=='requested';
  if(!submitted&&!pack.refund_status&&!pack.refund_request_status)return '';
  const waitingForFinance=pack.refund_request_status==='requested';
  const inChannel=!waitingForFinance&&(processing||pack.refund_request_status==='processing');
  const currentStep=succeeded||failed?2:inChannel?1:0;
  const steps=[
   [pack.refund_request_status==='requested'?'已提交，待财务处理':'已提交申请',submitted],
   [currentStep===1?'渠道处理中':'渠道处理',pack.refund_request_status==='requested'?null:processing],
   [failed?'退款未成功':succeeded?'已原路退回':'原路退回',failed||succeeded?completed:null]
  ];
  const stages=steps.map(([label,time],index)=>{
   const state=index<currentStep?'done':index===currentStep?(failed?'failed':'active'):'';
   return `<li class="${state}"${index===currentStep?' aria-current="step"':''}>
    <span>${label}</span>${time?`<time datetime="${esc(time)}">${billingTime(time)}</time>`:index===1&&index<currentStep?'<span>时间未记录</span>':''}
   </li>`;
  }).join('');
  return `<ol class="refund-progress" aria-label="退款进度（北京时间）">${stages}</ol>`;
 }

 function personalRefundContent(packs,compact=false,{ordersControl="",availableOnly=false}={}){
  const total=refundableTotal(packs);
  const rows=packs.map(pack=>{
   const amount=refundableAmount(pack),available=canRefundPack(pack);
   const pending=pack.refund_status==='pending'||pack.refund_request_status==='processing';
   const requested=pack.refund_request_status==='requested';
   const refunded=Boolean(pack.refund_id)&&!pending;
   const status=pending?(pack.refund_processing_at||pack.refund_request_status==='processing'?'退款处理中':'退款已提交'):requested?'退款申请待处理':pack.refund_status==='succeeded'?'已退款':refunded?'退款已登记':pack.refund_blocked||'无可退金额';
   const amountText=pending||refunded||requested?`${status} ${yuanText(pack.refund_amount_fen??amount)}`:available?`可退 ${yuanText(amount)}`:'暂不可退';
   const details=pending||requested?'请稍后刷新进度。':refunded?'款项请在原付款账户查看。':available?(BigInt(pack.bonus_fen||0)>0n?`退款后收回赠送额度 ${yuanText(pack.bonus_fen)}`:'退款后关闭可退部分。'):esc(status);
   return `<li class="refund-order">
    <div><strong>${refundChannelName(pack)}${pack.model_name?' · '+esc(pack.model_name):''}</strong><time datetime="${esc(pack.paid_at||pack.created_at)}">${refundDate(pack)}</time><span>实付 ${yuanText(pack.cash_fen)}</span></div>
    <div><strong>${amountText}</strong><span>${details}</span></div>
    ${available?btn('查看并退款','pack-refund',`type="button" data-id="${esc(pack.id)}" aria-label="查看并退款 ${yuanText(amount)}，${refundDate(pack)}"`):''}
    ${pack.manual_only?`<p class="refund-policy-note">不可自助退 ${yuanText(pack.non_refundable_fen)}：${(pack.refund_restrictions||[]).map(x=>esc(x.label)).join('、')}。仍可消费。<a href="#support">提交工单</a></p>`:''}
    ${refundProgress(pack)}
   </li>`;
  }).join('');
  return `<section class="billing-refunds" aria-labelledby="refund-heading">
   <div class="refund-heading">
    <div><h2 id="refund-heading" class="panel-title" tabindex="-1">申请退款</h2><p>选择一笔充值，只退红色实付剩余、不收手续费；绿色赠送整条收回并关闭该额度包。用量先扣红再扣绿；激活款、已开票、在途调用及约定不可退部分按规则处理。退款进度按北京时间显示。</p></div>
    <div class="refund-total"><span>${availableOnly?'当前可自助退款':compact?'本页可自助退款':packs.length>=100?'所列订单可自助退款':'当前可自助退款'}</span><strong>${yuanText(total)}</strong></div>
   </div>
   <div class="refund-list-heading"><h3>${availableOnly?"可退款订单":"充值订单"}</h3><div>${ordersControl}<button type="button" class="live-button quiet" data-live="refund-refresh">刷新进度</button></div></div>
   ${rows?`<ul class="refund-orders">${rows}</ul>`:'<p class="refund-empty">还没有充值订单。</p>'}
  </section>`;
 }

 // Personal billing keeps money paid, spendable credit and settled usage distinct.
