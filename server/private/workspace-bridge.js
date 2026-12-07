(()=>{'use strict';
const gateway=location.pathname.includes('/gateway/');
const lab=location.pathname.includes('/lab/');
const technical=lab||gateway;
const surface=new URLSearchParams(location.search).get('surface');
const workspace=technical?'technical':surface==='finance'?'finance':(surface==='commerce'||surface==='owner')?'commerce':'business';
const defaultSection=gateway?'suppliers':'overview';
if(window.parent===window){
 location.replace('/#console/'+workspace+'/'+(location.hash.slice(1)||defaultSection)+(lab&&new URLSearchParams(location.search).get('supplier')?'?supplier='+encodeURIComponent(new URLSearchParams(location.search).get('supplier')):''));
 return;
}
document.documentElement.classList.add('framed');
if(gateway)document.documentElement.classList.add('gateway-console');
{const st=document.createElement('style');st.textContent='html.framed body>header{display:none!important}html.framed .shell,html.framed .layout{max-width:none;width:100%;height:100dvh;min-height:0;margin:0;grid-template-columns:220px minmax(0,1fr)}html.framed .side{min-height:0;height:100%;overflow:auto}html.framed .main{min-height:0;overflow:auto;padding:16px 24px}@media(max-width:800px){html.framed .shell,html.framed .layout{display:block;height:auto}html.framed .side{height:auto}html.framed .main{padding:12px 16px}}html.gateway-console .sp-controls{display:none!important}';document.head.append(st);}
// Gateway console uses native scrolling; keep screen-pages only for Lab / business shells.
if(!gateway){
 for(const [tag,file] of [['link','/screen-pages.css'],['script','/screen-pages.js']]){
  const el=document.createElement(tag);
  if(tag==='link'){el.rel='stylesheet';el.href=file;}else{el.src=file;el.defer=true;}
  document.head.append(el);
 }
}
function position(){parent.postMessage({type:'workspace-position',section:location.hash.slice(1)||defaultSection},location.origin);}
addEventListener('hashchange',position);addEventListener('workspace-position',position);
addEventListener('message',e=>{
 if(e.origin!==location.origin||e.source!==parent||e.data?.type!=='workspace-navigate')return;
 const section=e.data.section;
 if(typeof section==='string'&&/^[a-z]+$/.test(section)&&location.hash!=='#'+section)location.hash=section;
});
document.addEventListener('click',e=>{
 const a=e.target.closest('a[href]');if(!a)return;
 const u=new URL(a.href,location.href);if(u.origin!==location.origin)return;
 if(['/api/staff/lab/console','/api/staff/lab/view','/api/staff/gateway/console','/api/staff/workspace/console'].includes(u.pathname)){
  e.preventDefault();
  const toGateway=u.pathname.includes('/gateway/');
  const toLab=u.pathname.includes('/lab/');
  parent.postMessage({
   type:'workspace-switch',
   workspace:toLab||toGateway?'technical':'business',
   section:toGateway?(u.hash.slice(1)||'suppliers'):toLab?(u.hash.slice(1)||'lab'):u.hash.slice(1)||undefined,
   surface:toGateway?'gateway':toLab?'lab':undefined
  },location.origin);
 }else if(u.pathname==='/'&&!a.download){a.target='_top';}
});
position();
})();
