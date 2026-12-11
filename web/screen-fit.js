/* Fits each page's main region to the window so long content scrolls natively with the wheel or trackpad.
 * There are no page-turning controls anywhere. On narrow screens the back-office section list folds into a select.
 */
(() => {
 'use strict';
 function init(){
 if(window.ScreenFit)return;
 let pending=0;
 const visible=el=>el.isConnected&&el.getClientRects().length&&!el.closest('[hidden],dialog:not([open])');
 const px=n=>Math.max(0,Math.round(n))+'px';
 function compactNavigation(){
  if(!document.documentElement.classList.contains('framed'))return;
  const nav=document.querySelector('aside #nav');if(!nav)return;
  let select=nav.parentElement.querySelector('.sp-nav-select');
  if(!select){select=document.createElement('select');select.className='sp-nav-select';select.setAttribute('aria-label','后台栏目');nav.before(select);select.addEventListener('change',()=>nav.querySelectorAll('button[data-tab]')[Number(select.value)]?.click());}
  const buttons=[...nav.querySelectorAll('button[data-tab]')],signature=buttons.map(b=>b.textContent).join('|');
  if(select.dataset.signature!==signature){select.replaceChildren(...buttons.map((b,i)=>{const option=document.createElement('option');option.value=i;option.textContent=b.textContent;return option;}));select.dataset.signature=signature;}
  const current=buttons.findIndex(b=>b.classList.contains('active'));if(current>=0)select.value=String(current);
 }
 function fitPrimary(){
  const candidates=document.querySelectorAll('#identity-view>.live-main,.lp-main,.rt-main,.skills-page>#app,html.framed .shell>main,html.framed .layout>.main,.testing-manual .wrap,body[data-screen-document]>main,body.compare-page>main,body.cw-applicant>main');
  for(const el of candidates){
   if(!visible(el)||el.closest?.('body.site-activity')||el.matches?.('body.site-activity>main'))continue;
   const r=el.getBoundingClientRect();const footer=document.querySelector('.site-footer');const bottom=footer&&visible(footer)?footer.getBoundingClientRect().height:0;const size=Math.max(120,innerHeight-r.top-bottom);el.style.maxHeight=px(size);el.style.minHeight='0';el.style.overflow='auto';
  }
 }
 function scan(){pending=0;compactNavigation();fitPrimary();}
 function schedule(){if(!pending)pending=requestAnimationFrame(scan);}
 new MutationObserver(changes=>{if(changes.some(c=>c.type==='childList'||['hidden','open'].includes(c.attributeName)))schedule();}).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','open']});
 addEventListener('resize',schedule);addEventListener('hashchange',schedule);document.addEventListener('toggle',schedule,true);document.addEventListener('click',schedule);document.fonts?.ready.then(schedule);
 window.ScreenFit={refresh:schedule};
 schedule();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
