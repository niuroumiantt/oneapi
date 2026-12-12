 // ===== 老板的商务、财务、技术工作台：和个人控制台同一套侧栏，内容区装载对应后台。 =====
 const bossSpaces={
  commerce:{label:'商务工作台',icon:'briefcase-business',home:'home',sections:[['home','总览'],['customers','客户档案'],['tickets','工单与反馈'],['answers','快捷问答库'],['products','模型与产品'],['suppliers','上游供应商'],['discounts','促销与折扣']]},
  finance:{label:'财务工作台',icon:'receipt-text',home:'home',sections:[['home','总览'],['payments','收款与退款'],['transfers','对公入账'],['invoices','发票'],['payables','上游付款'],['pnl','经营损益']]},
  technical:{label:'技术后台',icon:'server',home:'suppliers',sections:[['suppliers','供应商管理'],['upstream','上游 Key'],['pool','能力池 · 上海'],['downstream','下游售卖 Pool']]}
 };
 // Which workbenches the boss has folded open or shut by hand; the one being viewed opens by default.
 const bossOpen=new Map();
 // Last answers, so a click on a boss page paints at once and refreshes quietly behind it.
 let bossStaff=null,bossCustomerRows=null,staffTeamCache=null;
 const bossParts=()=>{const [,space='commerce',...rest]=current.split('/');return {space,section:rest.join('/')};};
 // One sidebar for the boss, here and on the personal console: team, workbenches, access.
 const bossLink=(key,href,icon,label,active)=>`<a href="${href}" data-nav="${key}" class="${active===key?'active':''}" aria-current="${active===key?'page':'false'}">${ico(icon)}<span>${label}</span></a>`;
 // One sidebar for everyone who is the boss: the same list on the personal console and on every boss page.
 function bossNav(active,team=true){
  const link=(key,href,icon,label)=>bossLink(key,href,icon,label,active);
  const current=bossParts().section.split('/')[0];
  const grants=staff?.permissions||[];
  const groups=Object.entries(bossSpaces).filter(([key])=>team||(
   key==='finance'&&(me?.backoffice?.finance||grants.includes('finance'))||
   key==='technical'&&(me?.backoffice?.technical||grants.includes('technical'))
  )).map(([key,space])=>{
   const here=active==='boss-'+key,open=bossOpen.has(key)?bossOpen.get(key):here;
   const subs=space.sections.map(([id,label])=>`<a href="#boss/${key}/${id}" data-nav="boss-${key}:${id}" class="${here&&(current||space.home)===id?'active':''}">${label}</a>`).join('');
   return `<div class="pc-group">${link('boss-'+key,'#boss/'+key+'/'+space.home,space.icon,space.label)}<button type="button" class="pc-fold" data-live="boss-fold" data-group="${key}" aria-expanded="${open}" aria-label="${open?'折叠':'展开'}${space.label}">${ico('chevron-down')}</button><div class="pc-sub"${open?'':' hidden'}>${subs}</div></div>`;
  }).join('');
  return (team?bossLink('team','#staff-team','users-round','员工管理',staffCompany()&&active==='people'?'team':'')+link('boss-customers','#boss/customers','user-round','客户管理')+bossLink('team-usage','#staff-team/usage','chart-no-axes-combined','公司 API 用量',staffCompany()&&active==='usage'?'team-usage':''):'')+groups;
 }
 function bossFold(key){
  const fold=host.querySelector(`.pc-fold[data-group="${key}"]`),sub=fold?.parentElement.querySelector('.pc-sub');
  if(!sub)return;
  const open=sub.hidden;sub.hidden=!open;fold.setAttribute('aria-expanded',String(open));bossOpen.set(key,open);
 }
 // Keep the highlighted sidebar entry in step with the page shown inside the frame.
 function bossMark(space,section){
  for(const a of host.querySelectorAll('.pc-sidebar a[data-nav^="boss-"]')){
   const [key,sub]=a.dataset.nav.split(':');
   const on=sub?key==='boss-'+space&&sub===section:key==='boss-'+space;
   a.classList.toggle('active',on);a.setAttribute('aria-current',on?'page':'false');
  }
  const fold=host.querySelector(`.pc-fold[data-group="${space}"]`);
  if(fold){bossOpen.set(space,true);fold.parentElement.querySelector('.pc-sub').hidden=false;fold.setAttribute('aria-expanded','true');}
 }
 // Highlight the clicked entry before its data arrives; the sidebar never waits for the page.
 function bossPreview(view){
  if(!host)return;
  const [,space,...rest]=view.split('/'),named={'staff-team':'team','staff-team/usage':'team-usage','boss/customers':'boss-customers'}[view];
  if(!named&&bossSpaces[space]){bossMark(space,rest[0]||bossSpaces[space].home);return;}
  for(const a of host.querySelectorAll('.pc-sidebar a[data-nav]')){const on=a.dataset.nav===named;a.classList.toggle('active',on);a.setAttribute('aria-current',on?'page':'false');}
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
  // 旧的权限页已并入员工管理。
  if(name==='access'){location.replace('#staff-team');return;}
  // The boss signs in as staff; the header only needs who they are.
  // Ask who this is and what they may open at the same time; they do not depend on each other.
  const early=!bossStaff&&name!=='customers'?bossAccess():null;early?.catch(()=>{});
  if(!bossStaff){bossStaff=(await api('/api/staff/me')).staff;if(ticket!==generation)return;}
  else api('/api/staff/me').catch(error=>{if(error.status===401&&ticket===generation)staffSignInForRoute(view);});
  staff=bossStaff;me={user:{id:staff.subject,name:staff.name,email:staff.email},organizations:[],backoffice:{business:staff.role==='platform_admin'||staff.permissions?.includes('business'),finance:staff.finance_access,technical:staff.technical_access}};
  if(name==='customers'&&staff.role==='platform_admin')return bossCustomers(ticket);
  const key=bossSpaces[name]?name:'commerce',space=bossSpaces[key];
  const access=await(early||bossAccess());
  if(ticket!==generation)return;
  if(!access[key]){mount(panelPage(null,'boss-'+key,note('当前账号没有'+space.label+'权限。',true)));return;}
  let section=rest.join('/')||space.home;
  if(!space.sections.some(([id])=>id===section.split('/')[0]))section=space.home;
  const live=host.querySelector(`iframe[data-boss-frame="${key}"]`);
  if(live){
   document.body.classList.remove('identity-route-pending');
   live.contentWindow?.postMessage({type:'workspace-navigate',section},location.origin);
   bossMark(key,section.split('/')[0]);return;
  }
  bossOpen.set(key,true);
  const src=key==='technical'?'/api/staff/gateway/console?outer=1#'+section:'/api/staff/workspace/view?surface='+key+'&outer=1#'+section;
  // Paint the shell immediately; the iframe reports when its first screen is ready.
  mount(panelPage(null,'boss-'+key,`<div class="boss-stage" data-boss-loading="${key}"><div class="boss-loading" role="status">正在打开${space.label}…</div><iframe class="boss-frame" data-boss-frame="${key}" title="${space.label}" src="${src}"></iframe></div>`));
  const frame=host.querySelector(`iframe[data-boss-frame="${key}"]`);
  const clearLoading=()=>{const stage=host.querySelector(`.boss-stage[data-boss-loading="${key}"]`);if(stage){stage.removeAttribute('data-boss-loading');stage.querySelector('.boss-loading')?.remove();}};
  frame?.addEventListener('load',clearLoading,{once:true});
  setTimeout(clearLoading,8000);
 }
 // 客户管理：最近注册的客户账户，可停用或恢复。
 async function bossCustomers(ticket){
  const draw=()=>mount(panelPage(null,'boss-customers',`<div class="boss-customers">${customerAccountsHtml()}</div>`));
  if(bossCustomerRows){customers=bossCustomerRows;draw();}
  const rows=await api('/api/staff/customers');if(ticket!==generation)return;
  if(JSON.stringify(rows)!==JSON.stringify(bossCustomerRows)){bossCustomerRows=customers=rows;draw();}
 }
 window.addEventListener('message',event=>{
  if(event.origin!==location.origin||!host)return;
  if(event.data?.type==='workspace-auth'&&event.data.reason==='staff'){staffSignInForRoute(current);return;}
  const frame=host.querySelector('iframe[data-boss-frame]');
  if(!frame||event.source!==frame.contentWindow)return;
  const key=frame.dataset.bossFrame,message=event.data||{};
  if(message.type==='workspace-position'){
   const section=String(message.section||''),head=section.split('/')[0];
   if(!bossSpaces[key].sections.some(([id])=>id===head))return;
   current='boss/'+key+'/'+section;history.replaceState(null,'','#'+current);bossMark(key,head);
   const stage=host.querySelector(`.boss-stage[data-boss-loading="${key}"]`)||frame.closest('.boss-stage');
   if(stage){stage.removeAttribute('data-boss-loading');stage.querySelector('.boss-loading')?.remove();}
  }
  if(message.type==='workspace-switch'&&bossSpaces[message.workspace])location.hash='boss/'+message.workspace+(message.section?'/'+message.section:'');
 });
