import {audit, transaction} from './core.mjs';
import {isCompanyEmployeeEmail} from './company-identity.mjs';

export async function migrateStaffIdentity(pool, organizationId, {requireOwner=false, check=false}={}) {
 if(!organizationId){
  if(requireOwner)throw Error('员工认证切换需要配置 EMPLOYEE_CREDIT_ORG_ID');
  return {ownerReady:0, unbound:[]};
 }
 return transaction(pool,async db=>{
  if(check)await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const lock=check?'':' FOR UPDATE';
  const organization=await db.query('SELECT id FROM organizations WHERE id=$1'+lock,[organizationId]);
  if(!organization.rowCount){
   if(requireOwner)throw Error('员工认证切换找不到已配置的公司组织');
   return {ownerReady:0,unbound:[]};
  }
  const bindingColumn=(await db.query(`SELECT EXISTS (SELECT 1 FROM information_schema.columns
   WHERE table_schema=current_schema() AND table_name='staff_members' AND column_name='local_user_id') AS present`)).rows[0].present;
  const staff=(await db.query('SELECT subject,email,role,status,'+
   (bindingColumn?'local_user_id':'NULL::text AS local_user_id')+' FROM staff_members ORDER BY subject'+lock)).rows;
  const members=(await db.query(`SELECT u.id,u.email,u."emailVerified",m.role,m.status,u.disabled,u."phoneOnly",
   EXISTS (SELECT 1 FROM "account" a WHERE a."userId"=u.id AND a."providerId"='credential' AND a.password IS NOT NULL) AS credential
   FROM memberships m JOIN "user" u ON u.id=m.user_id
   WHERE m.organization_id=$1`,[organizationId])).rows;
  let ownerReady=0;
  const eligible=u=>u.emailVerified&&u.credential&&!u.disabled&&!u.phoneOnly;
  const unbound=[], assigned=new Set(staff.flatMap(s=>s.local_user_id?[s.local_user_id]:[]));
  const usedEmails=new Map();
  for(const member of staff){
   const email=member.email.toLowerCase();
   usedEmails.set(email,1+(usedEmails.get(email)||0));
  }
  const bindings=[];
  for(const member of staff){
   const email=member.email.toLowerCase(), owner=member.role==='platform_admin';
   // An approved invitation already establishes a stable account binding. The legacy
   // domain check only applies when inferring a binding for an old staff identity.
   const candidates=members.filter(u=>eligible(u)&&
    (member.local_user_id?u.id===member.local_user_id:isCompanyEmployeeEmail(u.email)&&email===u.email.toLowerCase())&&
    (owner?u.role==='owner'&&u.status==='active':member.status!=='active'||u.status==='active'));
   const user=candidates.length===1?candidates[0]:null;
   if(!user||(!member.local_user_id&&(usedEmails.get(email)!==1||assigned.has(user.id)))){
    if(member.status==='active')unbound.push({subject:member.subject,email:member.email,role:member.role});
    continue;
   }
   if(owner&&member.status==='active')ownerReady++;
   const promoteBasic=member.role==='pending'&&user.role==='member'&&user.status==='active';
   if(member.local_user_id&&!promoteBasic)continue;
   assigned.add(user.id);
   bindings.push([member,user]);
  }
  // Employees who already held a company membership without an external login keep basic access.
  const unresolvedEmails=new Set(staff.map(s=>s.email.toLowerCase()));
  for(const user of members){
   if(user.role!=='member'||user.status!=='active'||assigned.has(user.id))continue;
   if(!eligible(user)||!isCompanyEmployeeEmail(user.email)||unresolvedEmails.has(user.email.toLowerCase())){
    unbound.push({userId:user.id,email:user.phoneOnly?'':user.email,role:'member'});
    continue;
   }
   bindings.push([null,user]);
  }
  if(requireOwner&&(!ownerReady||unbound.length))throw Error(`员工认证迁移未就绪（可登录老板 ${ownerReady} 位，未绑定在职身份 ${unbound.length} 位）。请先运行员工迁移预检。`);
  if(!check)for(const [member,user] of bindings){
   if(member)await db.query(`UPDATE staff_members SET local_user_id=$2,
    role=CASE WHEN $3 THEN 'employee' ELSE role END,status=CASE WHEN $3 THEN 'active' ELSE status END WHERE subject=$1`,
    [member.subject,user.id,member.role==='pending'&&user.role==='member'&&user.status==='active']);
   else await db.query(`INSERT INTO staff_members(subject,email,name,role,status,local_user_id)
    SELECT 'local:'||id,email,name,'employee','active',id FROM "user" WHERE id=$1`,[user.id]);
   await audit(db,{kind:'system',id:'staff-migration'},'staff.local_identity_linked',organizationId,member?.subject||'local:'+user.id,{userId:user.id});
  }
  return {ownerReady,unbound,bindings:bindings.length};
 });
}
