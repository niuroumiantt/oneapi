 // ===== 老板的商务、财务、技术工作台：和个人控制台同一套侧栏，内容区装载对应后台。 =====
 const bossSpaces={
  commerce:{label:'商务工作台',icon:'briefcase-business',home:'home',sections:[['home','总览'],['customers','客户档案'],['upgrades','企业认证审核'],['tickets','工单与反馈'],['answers','快捷问答库'],['products','模型与产品'],['suppliers','上游供应商'],['discounts','促销与折扣']]},
  finance:{label:'财务工作台',icon:'receipt-text',home:'home',sections:[['home','总览'],['payments','收款与退款'],['transfers','对公入账'],['invoices','发票'],['payables','上游付款'],['overview','经营概况'],['pnl','经营损益']]},
  technical:{label:'技术后台',icon:'server',home:'suppliers',sections:[]}
 };
 const bossParts=()=>{const [,space='commerce',...rest]=current.split('/');return {space,section:rest.join('/')};};
 // One sidebar for the boss, here and on the personal console: team, workbenches, access.
 const bossLink=(key,href,icon,label,active)=>`<a href="${href}" data-nav="${key}" class="${active===key?'active':''}" aria-current="${active===key?'page':'false'}">${ico(icon)}<span>${label}</span></a>`;
 function bossNav(active,team=true){
  const link=(key,href,icon,label)=>bossLink(key,href,icon,label,active);
  const {section}=bossParts();
  const spaces=Object.entries(bossSpaces).map(([key,space])=>{
   const open=active==='boss-'+key&&space.sections.length;
   const subs=open?`<div class="pc-sub">${space.sections.map(([id,label])=>`<a href="#boss/${key}/${id}" data-nav="boss-${key}:${id}" class="${(section||space.home)===id?'active':''}">${label}</a>`).join('')}</div>`:'';
   return link('boss-'+key,'#boss/'+key+'/'+space.home,space.icon,space.label)+subs;
  }).join('');
  return (team?bossLink('team','#staff-team','users-round','员工管理',staffCompany()&&active==='people'?'team':'')+bossLink('team-usage','#staff-team/usage','chart-no-axes-combined','公司 API 用量',staffCompany()&&active==='usage'?'team-usage':''):'')+spaces+link('boss-access','#boss/access','shield-check','员工权限');
 }
 // Keep the highlighted sidebar entry in step with the page shown inside the frame.
 function bossMark(space,section){
  for(const a of host.querySelectorAll('.pc-sidebar a[data-nav^="boss-"]')){
   const [key,sub]=a.dataset.nav.split(':');
   const on=sub?key==='boss-'+space&&sub===section:key==='boss-'+space;
   a.classList.toggle('active',on);a.setAttribute('aria-current',on?'page':'false');
  }
 }
 let bossAccessInfo=null;
 async function bossAccess(){
  if(bossAccessInfo)return bossAccessInfo;
  const response=await fetch('/api/staff/workspace/access',{credentials:'same-origin'});
  if(!response.ok)throw Object.assign(new Error(response.status===401?'员工登录已过期，请重新登录。':'你的员工账户没有后台权限。'),{status:response.status});
  return bossAccessInfo=await response.json();
 }
 async function bossPage(view,ticket){
  const [,name='commerce',...rest]=view.split('/');
  // The boss signs in as staff; the header only needs who they are.
  const info=await api('/api/staff/me');if(ticket!==generation)return;
  staff=info.staff;me={user:{id:staff.subject,name:staff.name,email:staff.email},organizations:[],backoffice:{}};
  if(name==='access')return bossPermissions(ticket);
  const key=bossSpaces[name]?name:'commerce',space=bossSpaces[key];
  const access=await bossAccess();
  if(ticket!==generation)return;
  if(!access.owner){mount(panelPage(null,'boss-'+key,note(space.label+'仅对老板账号开放。',true)));return;}
  let section=rest.join('/')||space.home;
  if(space.sections.length&&!space.sections.some(([id])=>id===section))section=space.home;
  const live=host.querySelector(`iframe[data-boss-frame="${key}"]`);
  if(live){
   document.body.classList.remove('identity-route-pending');
   live.contentWindow?.postMessage({type:'workspace-navigate',section},location.origin);
   bossMark(key,section);return;
  }
  const src=key==='technical'?'/api/staff/gateway/console#'+section:'/api/staff/workspace/view?surface='+key+'&outer=1#'+section;
  mount(panelPage(null,'boss-'+key,`<div class="boss-stage"><iframe class="boss-frame" data-boss-frame="${key}" title="${space.label}" src="${src}"></iframe></div>`));
 }
 // Who may open the back office: staff roles and the customer accounts, moved here from the old staff-account page.
 async function bossPermissions(ticket){
  [staffList,customers]=await Promise.all([api('/api/staff/members'),api('/api/staff/customers')]);if(ticket!==generation)return;
  mount(panelPage(null,'boss-access',`<div class="boss-access">${staffAccessHtml()}</div>`));
 }
 window.addEventListener('message',event=>{
  if(event.origin!==location.origin||!host)return;
  const frame=host.querySelector('iframe[data-boss-frame]');
  if(!frame||event.source!==frame.contentWindow)return;
  const key=frame.dataset.bossFrame,message=event.data||{};
  if(message.type==='workspace-position'){
   const section=String(message.section||'');
   if(bossSpaces[key].sections.length&&!bossSpaces[key].sections.some(([id])=>id===section))return;
   current='boss/'+key+'/'+section;history.replaceState(null,'','#'+current);bossMark(key,section);
  }
  if(message.type==='workspace-switch'&&bossSpaces[message.workspace])location.hash='boss/'+message.workspace+(message.section?'/'+message.section:'');
 });
