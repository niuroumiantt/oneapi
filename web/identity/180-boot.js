 let cwLookupVersion=0;
 async function lookupCWOffer(value){
  cwInputCode=value.trim();const version=++cwLookupVersion;cwOfferCode='';cwOfferKind='';cwOfferModel=null;
  try{
   const r=cwInputCode?await fetch('/api/cw/offers/'+encodeURIComponent(cwInputCode),{credentials:'same-origin'}):null;
   const offer=r?.ok?await r.json():null;
   if(version!==cwLookupVersion)return;
   if(offer){cwOfferCode=cwInputCode;cwOfferKind=offer.kind||'';if(offer.model_id)cwOfferModel={name:offer.model_name||(window.SemiflyModels||[]).find(m=>m.id===offer.model_id)?.name||offer.model_id,discount:Number(offer.model_price_bps)/1000};}
  }catch{}
  if(version!==cwLookupVersion)return;
  const help=document.querySelector('#cw-offer-help');
  if(help)help.textContent=cwOfferHelp();
}
 document.addEventListener('input',event=>{if(event.target.closest('#live-ticket')&&!panelOrg&&['subject','body','category'].includes(event.target.name))supportDraft[event.target.name]=event.target.value;});
 document.addEventListener('change',event=>{if(event.target.closest('#live-ticket')&&!panelOrg&&event.target.name==='category')supportDraft.category=event.target.value;});
 document.addEventListener('input',event=>{if(event.target.id==='pack-promo'&&host?.querySelector('.personal-billing')){cwInputCode=event.target.value;cwLookupVersion++;cwOfferCode='';cwOfferModel=null;const help=host.querySelector('#cw-offer-help');if(help)help.textContent=personalPromoHelp();refreshRechargeEstimate();}});
 document.addEventListener('change',event=>{if(event.target.matches('[data-usage-size]'))host.querySelector('[data-live="usage-filter"]')?.click();if(event.target.matches('[data-billing-channel]'))payChannel=event.target.value;if(event.target.id==='pack-promo'&&!host?.querySelector('#pb-recharge-estimate'))lookupCWOffer(event.target.value);});
 if(cwInputCode)lookupCWOffer(cwInputCode);
 window.IdentityUI={refreshPublic,chooseModelIntent,customerSignedIn,handles:v=>handles(v)||v.startsWith('staff?'),route,cancel:()=>{personalConnectIssued=null;host?.querySelector('.personal-connect')?.replaceChildren();generation++;lastOrg=null;lastOrgBilling=null;opsPageCache.clear();document.body.classList.remove('identity-route-pending');}};
 function syncQuota(source){
  const form=source.form,range=form?.querySelector('[data-quota-range]'),number=form?.querySelector('[data-quota-number]'),share=form?.querySelector('[data-quota-share]');if(!range||!number)return;
  if(source===range)number.value=Math.max(Number(range.min),Math.round(Number(range.value)*2)/2).toFixed(2);else if(number.value.trim()!==''&&Number.isFinite(Number(number.value)))range.value=number.value;
  const used=Number(range.dataset.used),total=Number(number.value);if(share)share.textContent=used>0&&total>0?`已用占新额度 ${Math.min(100,used/total*100).toFixed(1)}%`:'尚未使用';
 }
 document.addEventListener('input',e=>{if(e.target.matches?.('[data-quota-range],[data-quota-number]'))syncQuota(e.target);});
 // A new sort order starts again from page 1.
 document.addEventListener('table-sorted',e=>{const key=e.detail.group+':page';if((pageViews[key]||1)===1)return;pageViews[key]=1;if(panelRedraw)panelRedraw();else if(panelOrg&&lastOrg)organizationV2(lastOrg);else updatePersonalDashboard();});
 document.addEventListener('change',e=>{if(!e.target.matches('[data-workspace-select]'))return;try{localStorage.setItem(spaceKey,e.target.value);}catch{}location.hash=e.target.value;});
 // The left list can be dragged wider or narrower; the width is remembered on this browser.
 {
  const clamp=v=>Math.max(150,Math.min(420,Math.round(v)));
  const apply=(panel,w)=>{if(w){panel.style.setProperty('--pc-side-w',w+'px');panel.dataset.side='custom';}else{panel.style.removeProperty('--pc-side-w');delete panel.dataset.side;}try{if(w)localStorage.setItem('semifly.side-w',String(w));else localStorage.removeItem('semifly.side-w');}catch{}};
  document.addEventListener('pointerdown',e=>{
   const bar=e.target.closest?.('.pc-resizer');if(!bar||e.button>0)return;
   const panel=bar.closest('.personal-console');if(!panel)return;
   e.preventDefault();bar.setPointerCapture(e.pointerId);bar.classList.add('dragging');document.body.classList.add('pc-resizing');
   const left=panel.getBoundingClientRect().left;
   const move=ev=>apply(panel,clamp(ev.clientX-left));
   const stop=()=>{bar.classList.remove('dragging');document.body.classList.remove('pc-resizing');bar.removeEventListener('pointermove',move);bar.removeEventListener('pointerup',stop);bar.removeEventListener('pointercancel',stop);};
   bar.addEventListener('pointermove',move);bar.addEventListener('pointerup',stop);bar.addEventListener('pointercancel',stop);
  });
  document.addEventListener('dblclick',e=>{const bar=e.target.closest?.('.pc-resizer');if(bar)apply(bar.closest('.personal-console'),0);});
  document.addEventListener('keydown',e=>{
   const bar=e.target.closest?.('.pc-resizer');if(!bar||!['ArrowLeft','ArrowRight'].includes(e.key))return;
   const panel=bar.closest('.personal-console'),now=bar.parentElement.getBoundingClientRect().width;
   e.preventDefault();apply(panel,clamp(now+(e.key==='ArrowRight'?12:-12)));
  });
 }
