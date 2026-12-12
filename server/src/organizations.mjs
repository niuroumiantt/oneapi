import {returnUnusedCredit} from './company-credit.mjs';
import { randomUUID } from 'node:crypto';
import { HttpError,id,text,email as normalizeEmail,token,hash,vault,transaction,audit,hasStaffPermission,requestedStaffPermissions } from './core.mjs';
import {isCompanyEmployeeEmail} from './company-identity.mjs';
import {accountEmail} from './email-template.mjs';
import {phoneAccountEmailDomain} from './sms-auth.mjs';
export const roles=['owner','admin','department_admin','billing','member'];
// Customer permissions are deliberately two-level: managers see and run the whole space, members see themselves.
export const managerRoles=['owner','admin','billing'];
export const isManager=role=>managerRoles.includes(role);
export function canManage(actor){return actor.status==='active'&&isManager(actor.role);}
/** Internal Glocal / Semifly staff identity — mutually exclusive with customer VIP badge. */
export {isCompanyEmployeeEmail};
export function isCompanyEmployee({email,staff,organizations=[],employeeOrgId}={}){
 if(staff)return true;
 if(employeeOrgId&&organizations.some(o=>o.id===employeeOrgId))return true;
 return isCompanyEmployeeEmail(email);
}
function desired(body){const role=body.role||'member';if(!roles.includes(role))throw new HttpError(400,'角色不正确');const department=typeof body.department==='string'?body.department.trim():'';if(department.length>80||role==='department_admin'&&!department)throw new HttpError(400,'部门管理员必须指定部门');return {role,department};}
export function organizationRoutes(app,pool,cfg,requireCustomer,mail=null){
 const prefix='/api/platform',linkVault=vault(cfg.secret),MAX_DEPARTMENTS=50;
 const departmentList=(db,org)=>db.query("SELECT d.id,d.name,count(m.id)::int AS members FROM organization_departments d LEFT JOIN memberships m ON m.organization_id=d.organization_id AND lower(m.department)=lower(d.name) AND m.status='active' WHERE d.organization_id=$1 GROUP BY d.id ORDER BY lower(d.name)",[org]).then(r=>r.rows);
 // Only names from the company's list are accepted; an empty value means 未分组.
 async function listedDepartment(db,org,value){
  const name=typeof value==='string'?value.trim():'';if(!name)return '';
  const row=(await db.query('SELECT name FROM organization_departments WHERE organization_id=$1 AND lower(name)=lower($2)',[org,name])).rows[0];
  if(!row)throw new HttpError(400,'请从企业的部门列表中选择');return row.name;
 }
 const isCompanyOrg=org=>org===cfg.employeeCredit?.organizationId;
 async function requireCompanyOwner(db,req,actor){
  if(!isCompanyOrg(actor.organization_id))return;
  if(actor.role!=='owner'||!req.staff||!(await db.query(
   "SELECT 1 FROM staff_members WHERE subject=$1 AND local_user_id=$2 AND role='platform_admin' AND status='active'",
   [req.staff.subject,actor.user_id]
  )).rowCount)throw new HttpError(403,'请用老板账号在员工管理中操作');
 }
 async function setEmployeeStatus(db,org,user,status){
  if(!isCompanyOrg(org))return;
  await db.query("UPDATE staff_members SET status=$2 WHERE local_user_id=$1 AND role<>'platform_admin'",[user,status]);
  if(status==='suspended')await db.query('UPDATE session SET "staffPasswordAt"=NULL WHERE "userId"=$1',[user]);
 }
 const departmentName=value=>{const name=text(value,'部门名称',40).trim();if(!name)throw new HttpError(400,'部门名称不能为空');return name;};
 async function manager(db,org,user){const actor=await member(db,org,user,true);if(!isManager(actor.role))throw new HttpError(403,'仅企业管理者可以管理部门');return actor;}
 async function member(db,org,user,lock=false){id(org);if(lock){const r=await db.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE',[org]);if(!r.rowCount)throw new HttpError(404,'企业不存在');}
  const m=(await db.query('SELECT * FROM memberships WHERE organization_id=$1 AND user_id=$2 AND status=\'active\'',[org,user])).rows[0];if(!m)throw new HttpError(403,'没有这个企业的访问权限');return m;
 }
 app.get(prefix+'/me',requireCustomer,async(req,res)=>{
  const orgs=(await pool.query('SELECT o.id,o.name,m.role,m.department FROM memberships m JOIN organizations o ON o.id=m.organization_id WHERE m.user_id=$1 AND m.status=\'active\' ORDER BY o.created_at',[req.customer.id])).rows;
  const staff=(await pool.query("SELECT s.role,s.status,s.permissions FROM staff_members s WHERE s.local_user_id=$1 AND s.status='active'",[req.customer.id])).rows[0];
  const upgrade=(await pool.query('SELECT status,reject_reason,organization_id,legal_name FROM account_upgrade_requests WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1',[req.customer.id])).rows[0]||null;
  const personalAssets=(await pool.query('SELECT EXISTS(SELECT 1 FROM billing_accounts WHERE owner_id=$1 AND cash_balance_fen>0) AS present',[req.customer.id])).rows[0].present;
  // VIP identity badge / workbench entry follows staff Approve (status=active), not interview-confirmed.
  const partnerVip=(await pool.query("SELECT 1 FROM cw_partners WHERE user_id=$1 AND status='active' LIMIT 1",[req.customer.id])).rowCount>0;
  const companyEmployee=isCompanyEmployee({email:req.customer.email,staff,organizations:orgs,employeeOrgId:cfg.employeeCredit?.organizationId});
  // Company staff may operate VIP / customer consoles, but their own identity is never VIP.
  const vip=partnerVip&&!companyEmployee;
  res.json({
   user:{...req.customer,vip,company_employee:companyEmployee},
   upgrade,personal_assets:personalAssets,
   organizations:orgs.map(o=>({...o,is_manager:isManager(o.role),company_workspace:o.id===cfg.employeeCredit?.organizationId?(o.role==='owner'?'owner':'employee'):undefined})),
   backoffice:{business:hasStaffPermission(staff,'business'),technical:hasStaffPermission(staff,'technical'),finance:hasStaffPermission(staff,'finance')},
   capabilities:{identity:true,payments:false,inference:false}
  });
 });
 app.get(prefix+'/join-links/preview',async(req,res)=>{const secret=text(req.query.token,'企业邀请链接',100);const row=(await pool.query("SELECT o.name AS organization_name,l.organization_id,l.status,l.expires_at,l.recipient_email IS NOT NULL AS addressed,EXISTS(SELECT 1 FROM \"user\" u WHERE lower(u.email)=lower(l.recipient_email)) AS has_account FROM organization_join_links l JOIN organizations o ON o.id=l.organization_id WHERE l.token_hash=$1",[hash(secret)])).rows[0];if(!row||row.status!=='active'||new Date(row.expires_at)<=new Date())throw new HttpError(400,'企业邀请链接已失效');const departments=isCompanyOrg(row.organization_id)?[]:(await departmentList(pool,row.organization_id)).map(d=>d.name);res.set('Cache-Control','no-store');res.json({organizationName:row.organization_name,expiresAt:row.expires_at,addressed:row.addressed,hasAccount:row.has_account,departments});});
 // Enterprises are created only by an approved personal-account upgrade.
 app.post(prefix+'/organizations',requireCustomer,()=>{throw new HttpError(403,'企业空间由平台开通，暂不支持自助创建');});
 app.get(prefix+'/organizations/:org',requireCustomer,async(req,res)=>{
  const m=await member(pool,req.params.org,req.customer.id),org=(await pool.query('SELECT id,name,region,created_at FROM organizations WHERE id=$1',[m.organization_id])).rows[0];
  const conditions=isManager(m.role)?'':' AND m.user_id=$2';
  const args=[m.organization_id];if(conditions)args.push(req.customer.id);
  const members=(await pool.query('SELECT m.id,m.user_id,m.role,m.department,m.status,m.created_at,u.name,u.email FROM memberships m JOIN "user" u ON u.id=m.user_id WHERE m.organization_id=$1'+conditions+' ORDER BY m.created_at',args)).rows;
  let joinLinks=[],joinRequests=[];if(isManager(m.role)){
   joinLinks=(await pool.query("SELECT id,token_secret,status,expires_at,created_at,recipient_email FROM organization_join_links WHERE organization_id=$1 AND status='active' AND expires_at>now() AND ($2::boolean=false OR recipient_email IS NOT NULL) ORDER BY created_at DESC",[m.organization_id,isCompanyOrg(m.organization_id)])).rows.map(({token_secret,...row})=>({...row,url:cfg.origin+'/#join/'+linkVault.open(token_secret)}));
   joinRequests=(await pool.query("SELECT r.id,r.user_id,r.display_name,r.department,r.status,r.created_at,u.email FROM organization_join_requests r JOIN \"user\" u ON u.id=r.user_id WHERE r.organization_id=$1 AND r.status='pending' ORDER BY r.created_at LIMIT 100",[m.organization_id])).rows;
  }
  if(req.staff?.role==='platform_admin'){
   const staff=(await pool.query(`SELECT local_user_id,status,role,permissions FROM staff_members WHERE local_user_id=ANY($1::text[])`,[members.map(person=>person.user_id)])).rows;
   for(const person of members){
    const matches=staff.filter(s=>s.local_user_id===person.user_id);
    person.workspace_status=matches.length===1?matches[0].status:'unconfigured';
    person.workspace_permissions=matches[0]?.permissions||[];
   }
  }
  const departments=await departmentList(pool,m.organization_id);
  res.json({organization:org,membership:m,members,departments,joinLinks,joinRequests,permissions:{manager:isManager(m.role),manageMembers:isManager(m.role),manageOwners:isManager(m.role),viewBilling:isManager(m.role)}});
 });
 app.post(prefix+'/organizations/:org/departments',requireCustomer,async(req,res)=>{const result=await transaction(pool,async db=>{
  await manager(db,req.params.org,req.customer.id);const name=departmentName(req.body?.name);
  if((await db.query('SELECT count(*)::int AS n FROM organization_departments WHERE organization_id=$1',[req.params.org])).rows[0].n>=MAX_DEPARTMENTS)throw new HttpError(409,`最多 ${MAX_DEPARTMENTS} 个部门`);
  const row=(await db.query('INSERT INTO organization_departments(organization_id,name) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id,name',[req.params.org,name])).rows[0];if(!row)throw new HttpError(409,'已有同名部门');
  await audit(db,req.actor,'department.created',req.params.org,row.id,{name});return row;
 });res.status(201).json(result);});
 // Renaming onto an existing name merges the two departments.
 app.patch(prefix+'/organizations/:org/departments/:department',requireCustomer,async(req,res)=>{const result=await transaction(pool,async db=>{
  await manager(db,req.params.org,req.customer.id);const name=departmentName(req.body?.name);
  const source=(await db.query('SELECT * FROM organization_departments WHERE id=$1 AND organization_id=$2 FOR UPDATE',[id(req.params.department),req.params.org])).rows[0];if(!source)throw new HttpError(404,'部门不存在');
  const target=(await db.query('SELECT * FROM organization_departments WHERE organization_id=$1 AND lower(name)=lower($2) AND id<>$3',[req.params.org,name,source.id])).rows[0];
  const finalName=target?target.name:name;
  await db.query('UPDATE memberships SET department=$3 WHERE organization_id=$1 AND lower(department)=lower($2)',[req.params.org,source.name,finalName]);
  await db.query("UPDATE organization_join_requests SET department=$3 WHERE organization_id=$1 AND status='pending' AND lower(department)=lower($2)",[req.params.org,source.name,finalName]);
  if(target)await db.query('DELETE FROM organization_departments WHERE id=$1',[source.id]);else await db.query('UPDATE organization_departments SET name=$2 WHERE id=$1',[source.id,name]);
  await audit(db,req.actor,target?'department.merged':'department.renamed',req.params.org,source.id,{from:source.name,to:finalName});return {id:target?target.id:source.id,name:finalName,merged:Boolean(target)};
 });res.json(result);});
 app.delete(prefix+'/organizations/:org/departments/:department',requireCustomer,async(req,res)=>{await transaction(pool,async db=>{
  await manager(db,req.params.org,req.customer.id);
  const row=(await db.query('DELETE FROM organization_departments WHERE id=$1 AND organization_id=$2 RETURNING name',[id(req.params.department),req.params.org])).rows[0];if(!row)throw new HttpError(404,'部门不存在');
  await db.query("UPDATE memberships SET department='' WHERE organization_id=$1 AND lower(department)=lower($2)",[req.params.org,row.name]);
  await db.query("UPDATE organization_join_requests SET department='' WHERE organization_id=$1 AND status='pending' AND lower(department)=lower($2)",[req.params.org,row.name]);
  await audit(db,req.actor,'department.deleted',req.params.org,req.params.department,{name:row.name});
 });res.json({ok:true});});
 app.post(prefix+'/organizations/:org/join-links',requireCustomer,async(req,res)=>{const result=await transaction(pool,async db=>{
  const actor=await member(db,req.params.org,req.customer.id,true);if(!isManager(actor.role))throw new HttpError(403,'仅企业管理者可生成邀请链接');
  await requireCompanyOwner(db,req,actor);
  const email=isCompanyOrg(actor.organization_id)?normalizeEmail(req.body?.email):null;
  if(email?.endsWith('@'+phoneAccountEmailDomain))throw new HttpError(400,'请输入可以收信的员工邮箱');
  if(email){
   const alreadyMember=await db.query(`SELECT 1 FROM memberships m JOIN "user" u ON u.id=m.user_id WHERE m.organization_id=$1 AND lower(u.email)=$2`,[req.params.org,email]);
   if(alreadyMember.rowCount)throw new HttpError(409,'该邮箱已经在员工名单中');
  }
  const existing=(await db.query(`SELECT id,token_secret,expires_at,recipient_email FROM organization_join_links
   WHERE organization_id=$1 AND recipient_email IS NOT DISTINCT FROM $2 AND status='active' AND expires_at>now()
   ORDER BY created_at DESC LIMIT 1`,[req.params.org,email])).rows[0];
  const orgName=(await db.query('SELECT name FROM organizations WHERE id=$1',[req.params.org])).rows[0]?.name||'公司';
  // A link addressed to one mailbox is also mailed there, so the boss never has to paste it anywhere. A repeat request mails it again.
  const send=async url=>{
   if(!email||!mail)return false;
   try{await mail.queue({to:email,...accountEmail({kind:'invite',url,organization:orgName})},db);return true;}catch{return false;}
  };
  if(existing){const {token_secret,...link}=existing,url=cfg.origin+'/#join/'+linkVault.open(token_secret);return {...link,url,emailed:await send(url)};}
  const secret=token(),row=(await db.query(`INSERT INTO organization_join_links(organization_id,created_by,token_hash,token_secret,expires_at,recipient_email)
   VALUES($1,$2,$3,$4,now()+interval '7 days',$5) RETURNING id,expires_at,recipient_email`,
   [req.params.org,req.customer.id,hash(secret),linkVault.seal(secret),email])).rows[0];
  await audit(db,req.actor,'join_link.created',req.params.org,row.id);const url=cfg.origin+'/#join/'+secret;return {...row,url,emailed:await send(url)};
 });res.status(201).json(result);});
 app.post(prefix+'/organizations/:org/join-links/:link/revoke',requireCustomer,async(req,res)=>{await transaction(pool,async db=>{
  const actor=await member(db,req.params.org,req.customer.id,true);if(!isManager(actor.role))throw new HttpError(403,'仅企业管理者可撤销邀请链接');
  await requireCompanyOwner(db,req,actor);
  const result=await db.query("UPDATE organization_join_links SET status='revoked' WHERE id=$1 AND organization_id=$2 AND status='active' RETURNING id",[id(req.params.link),req.params.org]);if(!result.rowCount)throw new HttpError(404,'有效邀请链接不存在');
  await audit(db,req.actor,'join_link.revoked',req.params.org,req.params.link);
 });res.json({ok:true});});
 app.post(prefix+'/join-requests',requireCustomer,async(req,res)=>{const secret=text(req.body.token,'企业邀请链接',100);const result=await transaction(pool,async db=>{
  const found=(await db.query('SELECT id,organization_id FROM organization_join_links WHERE token_hash=$1',[hash(secret)])).rows[0];if(!found)throw new HttpError(400,'企业邀请链接已失效');
  await db.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE',[found.organization_id]);
  const link=(await db.query('SELECT * FROM organization_join_links WHERE id=$1',[found.id])).rows[0];if(link.status!=='active'||new Date(link.expires_at)<=new Date())throw new HttpError(400,'企业邀请链接已失效');
  if(isCompanyOrg(link.organization_id)&&!link.recipient_email)throw new HttpError(403,'请向老板索取绑定指定邮箱的专属邀请');
  if(link.recipient_email!==null&&link.recipient_email!==req.customer.email.toLowerCase())throw new HttpError(403,'请使用老板指定的邮箱登录，再提交加入申请');
  const existing=await db.query('SELECT 1 FROM memberships WHERE organization_id=$1 AND user_id=$2',[link.organization_id,req.customer.id]);if(existing.rowCount)throw new HttpError(409,'你已是这家企业的成员');
  const prior=(await db.query('SELECT id,status,link_id FROM organization_join_requests WHERE organization_id=$1 AND user_id=$2',[link.organization_id,req.customer.id])).rows[0];if(prior?.status==='pending'&&prior.link_id===link.id)return {organizationId:link.organization_id,status:'pending'};
  const name=text(req.body.name||req.customer.name,'姓名',80),department=isCompanyOrg(link.organization_id)?'':await listedDepartment(db,link.organization_id,req.body.department);
  const row=(await db.query("INSERT INTO organization_join_requests(organization_id,link_id,user_id,display_name,department) VALUES($1,$2,$3,$4,$5) ON CONFLICT(organization_id,user_id) DO UPDATE SET link_id=excluded.link_id,display_name=excluded.display_name,department=excluded.department,status='pending',reviewed_by=NULL,reviewed_at=NULL,created_at=now() RETURNING id",[link.organization_id,link.id,req.customer.id,name,department])).rows[0];
  await audit(db,req.actor,prior?'join_request.reapplied':'join_request.created',link.organization_id,row.id,{previousStatus:prior?.status||null});return {organizationId:link.organization_id,status:'pending'};
 });res.status(202).json(result);});
 app.post(prefix+'/organizations/:org/join-requests/:request/:decision',requireCustomer,async(req,res)=>{const decision=req.params.decision;if(!['approve','reject'].includes(decision))throw new HttpError(404,'操作不存在');await transaction(pool,async db=>{
  const actor=await member(db,req.params.org,req.customer.id,true);if(!isManager(actor.role))throw new HttpError(403,'仅企业管理者可审核加入申请');
  await requireCompanyOwner(db,req,actor);
  const request=(await db.query('SELECT * FROM organization_join_requests WHERE id=$1 AND organization_id=$2 FOR UPDATE',[id(req.params.request),req.params.org])).rows[0];if(!request)throw new HttpError(404,'加入申请不存在');if(request.status!=='pending')throw new HttpError(409,'申请已处理');
  if(decision==='approve'){
   const invitation=(await db.query(`SELECT l.recipient_email,l.status,u.email,u."emailVerified" AS verified,u."phoneOnly"
    FROM organization_join_links l JOIN "user" u ON u.id=$2 AND NOT u.disabled WHERE l.id=$1`,
    [request.link_id,request.user_id])).rows[0];
   if(!invitation?.verified)throw new HttpError(409,'申请人的邮箱尚未验证或账号已停用');
   const company=isCompanyOrg(actor.organization_id);
   if(company&&(!invitation.recipient_email||invitation.phoneOnly))throw new HttpError(409,'请重新发出绑定指定邮箱的专属邀请');
   if(invitation.recipient_email&&(invitation.status!=='active'||invitation.recipient_email!==invitation.email.toLowerCase()))throw new HttpError(409,'邀请已撤销或邮箱已变更，请重新邀请');
   if(invitation.recipient_email)await db.query("UPDATE organization_join_links SET status='revoked' WHERE id=$1",[request.link_id]);
   const exists=await db.query('SELECT 1 FROM memberships WHERE organization_id=$1 AND user_id=$2',[req.params.org,request.user_id]);
   if(exists.rowCount)throw new HttpError(409,'申请人已是企业成员');
   const department=company?await listedDepartment(db,req.params.org,req.body?.department)
    :(await db.query('SELECT name FROM organization_departments WHERE organization_id=$1 AND lower(name)=lower($2)',[req.params.org,request.department||''])).rows[0]?.name||'';
   await db.query("INSERT INTO memberships(organization_id,user_id,role,department) VALUES($1,$2,'member',$3)",[req.params.org,request.user_id,department]);
   if(company)await db.query('INSERT INTO employee_credit_accounts(user_id,organization_id,granted_yuan) VALUES($1,$2,0) ON CONFLICT DO NOTHING',[request.user_id,req.params.org]);
   if(company){
    const permissions=requestedStaffPermissions(req.body?.permissions??[]);
    const member=(await db.query(`INSERT INTO staff_members(subject,email,name,role,status,permissions,local_user_id)
     VALUES('local:'||$1,$2,$3,'employee','active',$4,$1)
     ON CONFLICT(local_user_id) DO UPDATE SET status='active',permissions=excluded.permissions
     WHERE staff_members.role<>'platform_admin' RETURNING subject`,[request.user_id,invitation.email,request.display_name,permissions])).rows[0];
    if(!member)throw new HttpError(409,'该账号已绑定老板身份');
    await audit(db,req.actor,'staff.employee_approved',req.params.org,member.subject,{permissions,department});
   }
  }
  await db.query('UPDATE organization_join_requests SET status=$2,reviewed_by=$3,reviewed_at=now() WHERE id=$1',[request.id,decision==='approve'?'approved':'rejected',req.customer.id]);
  await audit(db,req.actor,'join_request.'+(decision==='approve'?'approved':'rejected'),req.params.org,request.id,{userId:request.user_id});
 });res.json({ok:true});});
 app.patch(prefix+'/organizations/:org/members/:member',requireCustomer,async(req,res)=>{await transaction(pool,async db=>{
  const actor=await member(db,req.params.org,req.customer.id,true),target=(await db.query('SELECT * FROM memberships WHERE id=$1 AND organization_id=$2 FOR UPDATE',[id(req.params.member),req.params.org])).rows[0];if(!target)throw new HttpError(404,'成员不存在');
  await requireCompanyOwner(db,req,actor);
  if(isCompanyOrg(actor.organization_id)&&target.role==='owner')throw new HttpError(403,'员工管理只能更改普通员工');
  const next=desired({role:req.body.role??target.role,department:req.body.department??target.department}),status=req.body.status??target.status;
  if(next.department!==target.department)next.department=await listedDepartment(db,req.params.org,next.department);
  if(next.role!==target.role&&(isCompanyOrg(actor.organization_id)||!['owner','member'].includes(next.role)))throw new HttpError(400,'当前只支持企业管理者与企业成员两种身份');
  if(!['active','suspended'].includes(status))throw new HttpError(400,'成员状态不正确');
  if(!canManage(actor,target)||!canManage(actor,next))throw new HttpError(403,'不能修改这个成员或授予该权限');
  if(isManager(target.role)&&target.status==='active'&&(!isManager(next.role)||status!=='active')){const count=Number((await db.query("SELECT count(*) FROM memberships WHERE organization_id=$1 AND role IN ('owner','admin','billing') AND status='active'",[req.params.org])).rows[0].count);if(count<=1)throw new HttpError(409,'企业必须保留至少一位管理者');}
  await db.query('UPDATE memberships SET role=$2,department=$3,status=$4 WHERE id=$1',[target.id,next.role,next.department,status]);
  if(status==='suspended'||status!==target.status)await setEmployeeStatus(db,req.params.org,target.user_id,status);
  if(isCompanyOrg(actor.organization_id)&&req.body.permissions!==undefined){
   const permissions=requestedStaffPermissions(req.body.permissions);
   const grant=(await db.query("UPDATE staff_members SET permissions=$2 WHERE local_user_id=$1 AND role<>'platform_admin' RETURNING subject",[target.user_id,permissions])).rows[0];
   if(!grant)throw new HttpError(409,'该成员尚未绑定已验证的员工账号');
   await audit(db,req.actor,'staff.permission_updated',req.params.org,grant.subject,{permissions});
  }
  if(status==='suspended')await db.query("UPDATE organization_join_links SET status='revoked' WHERE organization_id=$1 AND created_by=$2 AND status='active'",[req.params.org,target.user_id]);
  await audit(db,req.actor,'member.updated',req.params.org,target.id,{before:{role:target.role,department:target.department,status:target.status},after:{...next,status}});
 });res.json({ok:true});});
 app.delete(prefix+'/organizations/:org/members/:member',requireCustomer,async(req,res)=>{await transaction(pool,async db=>{
  const actor=await member(db,req.params.org,req.customer.id,true),target=(await db.query('SELECT * FROM memberships WHERE id=$1 AND organization_id=$2',[id(req.params.member),req.params.org])).rows[0];if(!target)throw new HttpError(404,'成员不存在');
  await requireCompanyOwner(db,req,actor);
  if(isCompanyOrg(actor.organization_id)&&target.role==='owner')throw new HttpError(403,'员工管理只能更改普通员工');
  if(target.user_id!==req.customer.id&&!canManage(actor,target))throw new HttpError(403,'不能移除这个成员');
  if(isManager(target.role)&&target.status==='active'){const count=Number((await db.query("SELECT count(*) FROM memberships WHERE organization_id=$1 AND role IN ('owner','admin','billing') AND status='active'",[req.params.org])).rows[0].count);if(count<=1)throw new HttpError(409,'请先把管理权限交给另一位成员');}
  await db.query("UPDATE organization_join_links SET status='revoked' WHERE organization_id=$1 AND created_by=$2 AND status='active'",[req.params.org,target.user_id]);
  const returnedYuan=await returnUnusedCredit(db,req.params.org,target.user_id,{remove:true});
  await setEmployeeStatus(db,req.params.org,target.user_id,'suspended');
  await audit(db,req.actor,'employee_credit.returned',req.params.org,target.user_id,{yuan:returnedYuan});
  await db.query('DELETE FROM memberships WHERE id=$1',[target.id]);await audit(db,req.actor,'member.removed',req.params.org,target.user_id,{role:target.role});
 });res.json({ok:true});});
 app.get(prefix+'/organizations/:org/audit',requireCustomer,async(req,res)=>{const m=await member(pool,req.params.org,req.customer.id);if(!isManager(m.role))throw new HttpError(403,'仅企业管理员可以查看完整审计');res.json((await pool.query('SELECT action,actor_id,subject_id,detail,created_at FROM audit_events WHERE organization_id=$1 ORDER BY id DESC LIMIT 100',[req.params.org])).rows);});
}
