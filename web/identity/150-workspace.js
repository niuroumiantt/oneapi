 const spaceKey='semifly.workspace.v1';
 // 登录后的唯一落点：优先上次选择的空间，否则进入所属企业，没有企业才是个人空间。
 function companyWorkspaceTarget(view,organizations=me?.organizations||[]){
  const match=/^(?:billing\/)?organization\/([^/]+)(?:\/([^/]+))?$/.exec(view);
  if(!match)return '';
  const [,id,section]=match;
  const role=organizations.find(org=>org.id===id)?.company_workspace;
  if(!role)return '';
  if(role==='owner'){
   if(section==='people')return 'staff-team';
   if(section==='usage')return 'staff-team/usage';
   if(section==='settings')return 'staff-account';
   if(section==='models')return 'console/technical/models';
   if(view.startsWith('billing/'))return 'console/finance/payments';
   return 'console/commerce/home';
  }
  // Company employees stay on the modern personal console for API; sales CRM stays under #console/business.
  if(section==='settings')return 'staff-account';
  if(section==='support'||section==='tickets')return typeof me!=='undefined'&&me?.backoffice?.business&&!me.backoffice.technical?'personal/business/feedback':'console/business/tickets';
  const target=new Map([['models','personal/models'],['keys','personal/keys'],['usage','personal/usage'],['compare','personal']]).get(section);
  return target||'personal';
 }
 function personalRedirect(view){
  if(view==='upgrade'&&customerOrganizations().length)return workspaceTarget('workspace');
  if(me?.user?.company_employee&&(personalBillingRoute(view)||view==='support'||view==='personal/compare'))return 'personal';
  if(personalVisible()||view==='personal/vip')return '';
  const home=workspaceTarget('workspace'),manager=me.organizations.find(o=>home==='organization/'+o.id)?.is_manager;
  if(personalBillingRoute(view))return manager?'billing/'+home:home;
  if(view.startsWith('personal/connect/'))return home+'/models';
  return {personal:home,'personal/models':home+'/models','personal/keys':home+'/keys','personal/usage':home+'/usage','personal/compare':home+'/compare',support:home+'/support',security:home+'/settings'}[view]||'';
 }
 function workspaceTarget(view,entry=false){
  const orgs=customerOrganizations();
  const intent=readModelIntent();
  if(view!=='enterprise'&&personalVisible()&&intent?.scope==='personal')return 'personal/connect/'+intent.id;
  if(view==='enterprise'&&!orgs.length)return 'upgrade';
  if(entry&&view!=='enterprise'&&me.user.vip&&!me.user.company_employee)return 'personal/vip';
  let saved='';try{saved=localStorage.getItem(spaceKey)||'';}catch{}
  if(view!=='enterprise'&&saved==='personal'&&personalVisible())return 'personal';
  const org=orgs.find(o=>saved==='organization/'+o.id)||orgs[0];if(!org)return 'personal';
  return 'organization/'+org.id;
 }
