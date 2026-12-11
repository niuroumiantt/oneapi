import {enforceStaffSurface,isBusinessOwner} from './staff-policy.mjs';
import * as oidc from 'openid-client';
import { HttpError,token,hash,vault,transaction,audit,text,hasBusiness } from './core.mjs';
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
 if (next === 'team') return '/#staff-team';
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
function retryDestination(intent) {
 const query = new URLSearchParams({error:'authentication_failed'});
 const next = intent?.next;
 if (next && (Object.hasOwn(consoleEntries, next) || ['lab','gateway','business','vip','sales','team'].includes(next))) {
  query.set('next',next);
  if (intent.section) query.set('section',intent.section);
  if (next==='vip' && typeof intent.partner==='string') query.set('partner',intent.partner);
 }
 return '/#staff?'+query;
}
export const staffRoles=['platform_admin','operations','supply','finance','support'];
export function staffRoutes(app,pool,cfg){
 const box=vault(cfg.secret),cookieName=cfg.production?'__Host-oneapi_staff':'oneapi_staff',bindingName=cfg.production?'__Host-oneapi_oidc':'oneapi_oidc';
 const cookieOptions={httpOnly:true,secure:cfg.production,sameSite:'lax',path:'/'};
 const cookie=(req,name)=>{try{return decodeURIComponent((req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(name+'='))?.slice(name.length+1)||'');}catch{return '';}};
 let discovery;
 const configured=!!(cfg.staffIssuer&&cfg.staffClientId&&cfg.staffClientSecret);
 async function client(){if(!configured)throw new HttpError(503,'员工身份服务尚未配置');if(!discovery)discovery=oidc.discovery(new URL(cfg.staffIssuer),cfg.staffClientId,cfg.staffClientSecret,undefined,cfg.production?undefined:{execute:[oidc.allowInsecureRequests]}).catch(e=>{discovery=null;throw e;});return discovery;}
 function approved(info){return typeof info.sub==='string'&&info.staff_approved===true;}
  // Asking the identity provider costs 0.3–1 s per call, so reads reuse a recent approval for a minute.
  // Anything that changes data, and every non-production run, still asks the provider every time.
  const checked=new Map();
  function verify(row,key,allowSoftTimeout){
   const recheckMs=cfg.staffRecheckMs??(cfg.production?60000:0),kept=checked.get(key);if(recheckMs&&kept&&kept.until>Date.now())return kept.verdict;
   // Identity provider calls must not hang the technical console; soft-timeout keeps a still-valid session readable.
   const verdict=(async()=>{
    try{
     const info=await Promise.race([
      oidc.fetchUserInfo(await client(),box.open(row.access_payload).accessToken,row.subject),
      new Promise((_,rej)=>setTimeout(()=>rej(Object.assign(new Error('idp_timeout'),{code:'idp_timeout'})),5000))
     ]);
     return approved(info)?'ok':'denied';
    }catch(error){
     if(error?.code==='idp_timeout'&&allowSoftTimeout)return 'ok';
     return 'invalid';
    }
   })();
   if(recheckMs){
    for(const [id,entry] of checked)if(entry.until<=Date.now())checked.delete(id);
    const entry={until:Date.now()+recheckMs,verdict};checked.set(key,entry);verdict.then(result=>{if(result!=='ok'&&checked.get(key)===entry)checked.delete(key);});
   }
   return verdict;
  }
 async function requireStaff(req,res,next){
  const value=cookie(req,cookieName);if(!value)throw new HttpError(401,'请先使用公司身份登录');
  const row=(await pool.query("SELECT s.*,m.email,m.name,m.role,m.status FROM staff_sessions s JOIN staff_members m ON m.subject=s.subject WHERE token_hash=$1 AND expires_at>now() AND last_seen>now()-interval '2 hours'",[hash(value)])).rows[0];
  if(!row)throw new HttpError(401,'员工会话已过期，请重新登录');
  const key=hash(value),read=req.method==='GET'||req.method==='HEAD';
  if(!read)checked.delete(key);
  const verdict=await verify(row,key,read);
  if(verdict==='invalid'){await pool.query('DELETE FROM staff_sessions WHERE token_hash=$1',[key]);throw new HttpError(401,'公司身份会话已失效，请重新登录');}
  if(verdict==='denied'){await pool.query('DELETE FROM staff_sessions WHERE token_hash=$1',[key]);throw new HttpError(403,'公司员工身份未获准访问');}
  if(row.status==='suspended')throw new HttpError(403,'员工权限已停用');
  req.staff={subject:row.subject,email:row.email,name:row.name,role:row.role,status:row.status,technical_access:isBusinessOwner(row),finance_access:isBusinessOwner(row)};req.actor={kind:'staff',id:row.subject};
  enforceStaffSurface(req);
  await pool.query('UPDATE staff_sessions SET last_seen=now() WHERE token_hash=$1',[hash(value)]);next();
 }
 function administrator(req,res,next){if(req.staff.role!=='platform_admin'||req.staff.status!=='active')throw new HttpError(403,'仅平台管理员可执行此操作');next();}
 app.get('/api/staff/login',async(req,res)=>{
  const c=await client(),state=oidc.randomState(),nonce=oidc.randomNonce(),verifier=oidc.randomPKCECodeVerifier(),binding=token();
  const intent=loginIntent(req.query);
  await pool.query('INSERT INTO staff_oidc_states(state_hash,binding_hash,payload) VALUES($1,$2,$3)',[hash(state),hash(binding),box.seal({state,nonce,verifier,intent})]);
  res.cookie(bindingName,binding,{...cookieOptions,maxAge:600000});
  const url=oidc.buildAuthorizationUrl(c,{redirect_uri:cfg.origin+'/api/staff/callback',scope:'openid profile email',code_challenge:await oidc.calculatePKCECodeChallenge(verifier),code_challenge_method:'S256',state,nonce,...(req.query.relogin==='1'?{prompt:'login'}:{})});
  res.redirect(url.toString());
 });
 app.get('/api/staff/callback',async(req,res)=>{
  let intent;
  try{
   const state=typeof req.query.state==='string'?req.query.state:'',binding=cookie(req,bindingName);if(!state||!binding)throw Error('Missing state binding');
   const saved=(await pool.query('DELETE FROM staff_oidc_states WHERE state_hash=$1 AND binding_hash=$2 AND expires_at>now() RETURNING payload',[hash(state),hash(binding)])).rows[0];if(!saved)throw Error('Invalid or replayed state');
   const flow=box.open(saved.payload);intent=flow.intent;
   const c=await client(),tokens=await oidc.authorizationCodeGrant(c,new URL(req.originalUrl,cfg.origin),{pkceCodeVerifier:flow.verifier,expectedState:flow.state,expectedNonce:flow.nonce,idTokenExpected:true});
   const claims=tokens.claims();if(!claims?.sub||!tokens.access_token)throw Error('Missing identity');
   const info=await oidc.fetchUserInfo(c,tokens.access_token,claims.sub);if(!approved(info))throw Error('Employee not approved');
   const value=token();const member=await transaction(pool,async db=>{
    if(cfg.employeeCredit?.organizationId)await db.query('SELECT id FROM organizations WHERE id=$1 FOR UPDATE',[cfg.employeeCredit.organizationId]);
    const previous=(await db.query('SELECT subject FROM staff_members WHERE subject=$1',[claims.sub])).rows[0];
    const bootstrap=!previous&&cfg.bootstrapSub&&claims.sub===cfg.bootstrapSub;
    await db.query('INSERT INTO staff_members(subject,email,name,role,status) VALUES($1,$2,$3,$4,$5) ON CONFLICT(subject) DO UPDATE SET email=EXCLUDED.email,name=EXCLUDED.name',[claims.sub,info.email||'',info.name||'公司员工',bootstrap?'platform_admin':'pending',bootstrap?'active':'pending']);
    if(cfg.employeeCredit?.organizationId)await db.query(`UPDATE staff_members s SET role='operations',status='active' WHERE s.subject=$1 AND s.role='pending' AND s.status='pending' AND EXISTS(SELECT 1 FROM "user" u JOIN memberships m ON m.user_id=u.id AND m.organization_id=$2 AND m.status='active' AND m.role='member' JOIN organization_join_requests r ON r.organization_id=m.organization_id AND r.user_id=u.id AND r.status='approved' WHERE lower(u.email)=lower(s.email) AND u."emailVerified" AND NOT coalesce(u.disabled,false))`,[claims.sub,cfg.employeeCredit.organizationId]);
    await db.query('INSERT INTO staff_sessions(token_hash,subject,access_payload,expires_at) VALUES($1,$2,$3,$4)',[hash(value),claims.sub,box.seal({accessToken:tokens.access_token}),new Date(Date.now()+Math.min(tokens.expires_in||300,8*3600)*1000)]);
    await audit(db,{kind:'staff',id:claims.sub},bootstrap?'staff.bootstrap':'staff.signed_in',null,claims.sub);
    return (await db.query('SELECT role,status FROM staff_members WHERE subject=$1',[claims.sub])).rows[0];
   });
   res.clearCookie(bindingName,cookieOptions);res.cookie(cookieName,value,{...cookieOptions,maxAge:8*3600*1000});
   // A login started before publication may still have the old destination in its state.
   const legacy = flow.destination;
   const legacyPartner = legacy?.startsWith(vipPartnerPrefix) ? legacy.slice(vipPartnerPrefix.length) : '';
   const legacyNext = legacy === vipDestination(legacyPartner) ? 'vip' : legacy === loginDestination('lab') ? 'lab' : legacy === loginDestination('gateway') ? 'gateway' : legacy === loginDestination('business') ? 'business' : 'auto';
   const requested = intent || {next:legacyNext,partner:legacyPartner};
   const next = requested.next==='auto' ? (member.role==='platform_admin'?'owner':'employee') : requested.next;
   const waiting = member.status!=='active' || member.role==='pending';
   res.redirect(waiting && (requested.next==='auto'||Object.hasOwn(consoleEntries,next)) ? accountDestination : loginDestination(next,requested.section,requested.partner));
  }catch{res.clearCookie(bindingName,cookieOptions);res.redirect(retryDestination(intent));}
 });
 app.get('/api/staff/me',requireStaff,async(req,res)=>res.json({staff:req.staff}));
 app.post('/api/staff/logout',async(req,res)=>{await pool.query('DELETE FROM staff_sessions WHERE token_hash=$1',[hash(cookie(req,cookieName))]);res.clearCookie(cookieName,cookieOptions);res.json({ok:true});});
 app.get('/api/staff/members',requireStaff,administrator,async(req,res)=>res.json((await pool.query('SELECT subject,email,name,role,status,created_at FROM staff_members ORDER BY created_at')).rows.map(member=>({...member,technical_access:isBusinessOwner(member),finance_access:isBusinessOwner(member)}))));
 app.patch('/api/staff/members/:subject',requireStaff,administrator,async(req,res)=>{const subject=text(req.params.subject,'员工标识',120),role=req.body.role,status=req.body.status;if(!(role==='pending'||staffRoles.includes(role))||!['active','suspended'].includes(status))throw new HttpError(400,'岗位或状态不正确');
  await transaction(pool,async db=>{
   await db.query('SELECT pg_advisory_xact_lock(148921,2)');
   // Re-check the actor inside the same lock used by all privilege mutations.
   const actor=(await db.query("SELECT * FROM staff_members WHERE subject=$1 AND role='platform_admin' AND status='active'",[req.staff.subject])).rows[0];if(!actor)throw new HttpError(403,'管理员权限已变化');
   const target=(await db.query('SELECT * FROM staff_members WHERE subject=$1 FOR UPDATE',[subject])).rows[0];if(!target)throw new HttpError(404,'请该员工先通过公司身份中心登录申请');
   if(target.role==='platform_admin'&&target.status==='active'&&(role!=='platform_admin'||status!=='active')){const count=Number((await db.query("SELECT count(*) FROM staff_members WHERE role='platform_admin' AND status='active'")).rows[0].count);if(count<=1)throw new HttpError(409,'必须保留一位有效平台管理员');}
   await db.query('UPDATE staff_members SET role=$2,status=$3 WHERE subject=$1',[subject,role,status]);await db.query('DELETE FROM staff_sessions WHERE subject=$1',[subject]);await audit(db,req.actor,'staff.permission_updated',null,subject,{role,status});
  });res.json({ok:true});
 });
 app.get('/api/staff/audit',requireStaff,administrator,async(req,res)=>res.json((await pool.query('SELECT actor_kind,actor_id,action,subject_id,created_at FROM audit_events ORDER BY id DESC LIMIT 100')).rows));
 app.get('/api/staff/customers',requireStaff,async(req,res)=>{if(!hasBusiness(req.staff))throw new HttpError(403,'当前岗位没有客户管理权限');res.json((await pool.query('SELECT u.id,u.name,u.email,u."emailVerified",u.disabled,u."createdAt" FROM "user" u WHERE $1::boolean OR EXISTS (SELECT 1 FROM customers c WHERE c.user_id=u.id AND c.owner_subject=$2) ORDER BY u."createdAt" DESC LIMIT 100',[isBusinessOwner(req.staff),req.staff.subject])).rows);});
 app.post('/api/staff/customers/:user/status',requireStaff,administrator,async(req,res)=>{if(typeof req.body.disabled!=='boolean')throw new HttpError(400,'状态不正确');await transaction(pool,async db=>{await db.query("SELECT pg_advisory_xact_lock(148921,2)");if(!(await db.query("SELECT subject FROM staff_members WHERE subject=$1 AND role=\'platform_admin\' AND status=\'active\'",[req.staff.subject])).rowCount)throw new HttpError(403,"管理员权限已变化");const r=await db.query('UPDATE "user" SET disabled=$2 WHERE id=$1 RETURNING id',[req.params.user,req.body.disabled]);if(!r.rowCount)throw new HttpError(404,'客户不存在');await db.query('DELETE FROM session WHERE "userId"=$1',[req.params.user]);await audit(db,req.actor,'customer.status_updated',null,req.params.user,{disabled:req.body.disabled});});res.json({ok:true});});
 return {configured,requireStaff};
}
