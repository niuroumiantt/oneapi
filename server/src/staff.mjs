import {enforceStaffSurface,isBusinessOwner} from './staff-policy.mjs';
import { HttpError,transaction,audit,text,hasBusiness,hasStaffPermission,requestedStaffPermissions } from './core.mjs';
const vipPath = '/promotion/vip.html?staff=1';
const vipPartnerPrefix = vipPath + '&partner=';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const vipDestination = partner => typeof partner==='string' && uuid.test(partner) ? vipPartnerPrefix+partner : vipPath;
const accountDestination = '/#staff-account';
const consoleEntries = {owner:'home', commerce:'home', finance:'home', employee:'home', technical:'suppliers'};
const consolePaths = {owner:'commerce', commerce:'commerce', finance:'finance', employee:'business', technical:'technical'};
function loginDestination(next, section, partner) {
 if (next === 'vip') return vipDestination(partner);
 if (next === 'lab') return '/api/staff/lab/console';
 if (next === 'gateway') return '/#boss/technical/'+(typeof section==='string' && /^[a-z]{1,32}$/.test(section) ? section : 'suppliers');
 if (next === 'business') return '/api/staff/workspace/console';
 if (next === 'sales') return '/#personal/business';
 if (next === 'team') return section==='usage'?'/#staff-team/usage':'/#staff-team';
 if (next === 'customers') return '/#boss/customers';
 if (!Object.hasOwn(consoleEntries, next)) return accountDestination;
 const page = typeof section==='string' && /^[a-z]{1,32}$/.test(section) ? section : consoleEntries[next];
 // Boss workbenches live under #boss/*; keep #console/* only for the employee shell.
 if (next === 'technical' || next === 'owner' || next === 'commerce' || next === 'finance') {
  const space = next === 'owner' ? 'commerce' : consolePaths[next];
  return '/#boss/'+space+'/'+page;
 }
 return '/#console/'+consolePaths[next]+'/'+page;
}
function loginIntent(query) {
 const next = typeof query.next==='string' ? query.next : query.next===undefined ? 'auto' : 'account';
 const section = typeof query.section==='string' && /^[a-z]{1,32}$/.test(query.section) ? query.section : undefined;
 return {next,section,partner:query.partner};
}
function signInDestination(intent){
 const query=new URLSearchParams({next:intent.next});
 if(intent.section)query.set('section',intent.section);
 if(intent.next==='vip'&&typeof intent.partner==='string'&&uuid.test(intent.partner))query.set('partner',intent.partner);
 return '/#staff?'+query;
}
export function staffRoutes(app,pool,cfg,getSession){
 async function readIdentity(session){
  if(!session?.session?.id||!session.user)return null;
  const organizationId=cfg.employeeCredit?.organizationId||null;
  const row=(await pool.query(`SELECT s.subject,u.email,u.name,s.role,s.status,s.permissions,s.local_user_id,
    (m.user_id IS NOT NULL AND (s.role<>'platform_admin' OR m.role='owner')) AS admitted
   FROM session p JOIN "user" u ON u.id=p."userId"
   LEFT JOIN staff_members s ON u.id=s.local_user_id
   LEFT JOIN memberships m ON m.user_id=u.id AND m.organization_id=$3 AND m.status='active'
   WHERE p.id=$1 AND p."userId"=$2 AND p."staffPasswordAt">now()-interval '8 hours'
    AND u."emailVerified" AND NOT u.disabled AND NOT u."phoneOnly"`,[session.session.id,session.user.id,organizationId])).rows[0];
  return row||null;
 }
 async function requireStaff(req,res,next){
  const row=await readIdentity(await getSession(req));
  if(!row)throw new HttpError(401,'请用员工账号的邮箱和密码登录');
  if(!row.admitted||row.status!=='active'||row.role==='pending')throw new HttpError(403,'公司账号尚未批准或已停用');
  req.staff={...row,technical_access:hasStaffPermission(row,'technical'),finance_access:hasStaffPermission(row,'finance')};
  req.actor={kind:'staff',id:row.subject};
  enforceStaffSurface(req);
  next();
 }
 function administrator(req,res,next){
  if(!isBusinessOwner(req.staff))throw new HttpError(403,'仅老板可执行此操作');
  next();
 }
 app.get('/api/staff/login',async(req,res)=>{
  const intent=loginIntent(req.query);
  const member=req.query.relogin==='1'?null:await readIdentity(await getSession(req));
  if(!member)return res.redirect(signInDestination(intent));
  if(!member.admitted||member.status!=='active'||member.role==='pending')return res.redirect(accountDestination);
  const next=intent.next==='auto'?(member.role==='platform_admin'?'owner':'employee'):intent.next;
  return res.redirect(next==='employee'&&!hasBusiness(member)?'/#personal':loginDestination(next,intent.section,intent.partner));
 });
 app.get('/api/staff/me',requireStaff,async(req,res)=>res.json({staff:req.staff}));
 app.post('/api/staff/logout',async(req,res)=>{
  const session=await getSession(req);
  if(session?.session?.id)await pool.query('DELETE FROM session WHERE id=$1',[session.session.id]);
  res.json({ok:true});
 });
 app.get('/api/staff/members',requireStaff,administrator,async(req,res)=>res.json((await pool.query(
  'SELECT subject,email,name,role,status,permissions,local_user_id,created_at FROM staff_members ORDER BY created_at'
 )).rows.map(member=>({...member,technical_access:hasStaffPermission(member,'technical'),finance_access:hasStaffPermission(member,'finance')}))));
 app.patch('/api/staff/members/:subject',requireStaff,administrator,async(req,res)=>{
  const subject=text(req.params.subject,'员工标识',120),permissions=requestedStaffPermissions(req.body?.permissions);
  const organizationId=cfg.employeeCredit.organizationId;
  await transaction(pool,async db=>{
   await db.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE',[organizationId]);
   const actor=(await db.query(`SELECT 1 FROM staff_members s JOIN memberships m ON m.user_id=s.local_user_id
    WHERE s.subject=$1 AND s.role='platform_admin' AND s.status='active'
     AND m.organization_id=$2 AND m.role='owner' AND m.status='active'`,[req.staff.subject,organizationId])).rowCount;
   if(!actor)throw new HttpError(403,'老板权限已变化');
   const target=(await db.query(`SELECT s.role,s.status FROM staff_members s JOIN memberships m ON m.user_id=s.local_user_id
    WHERE s.subject=$1 AND m.organization_id=$2 AND m.status='active' FOR UPDATE OF s`,[subject,organizationId])).rows[0];
   if(!target||target.status!=='active')throw new HttpError(404,'员工尚未入职或已停用');
   if(target.role==='platform_admin')throw new HttpError(403,'老板权限由公司所有者身份决定');
   await db.query('UPDATE staff_members SET permissions=$2 WHERE subject=$1',[subject,permissions]);
   await audit(db,req.actor,'staff.permission_updated',organizationId,subject,{permissions});
  });
  res.json({ok:true});
 });
 app.get('/api/staff/audit',requireStaff,administrator,async(req,res)=>res.json((await pool.query('SELECT actor_kind,actor_id,action,subject_id,created_at FROM audit_events ORDER BY id DESC LIMIT 100')).rows));
 app.get('/api/staff/customers',requireStaff,async(req,res)=>{if(!hasBusiness(req.staff))throw new HttpError(403,'当前岗位没有客户管理权限');res.json((await pool.query('SELECT u.id,u.name,u.email,u."emailVerified",u.disabled,u."createdAt" FROM "user" u WHERE $1::boolean OR EXISTS (SELECT 1 FROM customers c WHERE c.user_id=u.id AND c.owner_subject=$2) ORDER BY u."createdAt" DESC LIMIT 100',[isBusinessOwner(req.staff),req.staff.subject])).rows);});
 app.post('/api/staff/customers/:user/status',requireStaff,administrator,async(req,res)=>{if(typeof req.body.disabled!=='boolean')throw new HttpError(400,'状态不正确');await transaction(pool,async db=>{await db.query("SELECT pg_advisory_xact_lock(148921,2)");if(!(await db.query("SELECT subject FROM staff_members WHERE subject=$1 AND role=\'platform_admin\' AND status=\'active\'",[req.staff.subject])).rowCount)throw new HttpError(403,"管理员权限已变化");const r=await db.query('UPDATE "user" SET disabled=$2 WHERE id=$1 RETURNING id',[req.params.user,req.body.disabled]);if(!r.rowCount)throw new HttpError(404,'客户不存在');await db.query('DELETE FROM session WHERE "userId"=$1',[req.params.user]);await audit(db,req.actor,'customer.status_updated',null,req.params.user,{disabled:req.body.disabled});});res.json({ok:true});});
 return {configured:Boolean(cfg.employeeCredit?.organizationId),requireStaff};
}
