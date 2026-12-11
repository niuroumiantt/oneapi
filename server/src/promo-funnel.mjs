import {HttpError,hasBusiness} from './core.mjs';

// Two early funnel steps for promotion links: a visitor opens the link, then a new account is attached to it.
// Payment and VIP activation are read from the records that already exist.
const CODE=/^[A-Z0-9_-]{2,32}$/;
const VISITOR=/^[a-f0-9]{32}$/;
const PERIODS=new Set(['today','month','all']);

export async function resolvePromoCode(db,raw){
 const code=String(raw??'').trim().toUpperCase();
 if(!CODE.test(code))return null;
 const direct=(await db.query("SELECT created_by FROM discount_grants WHERE upper(promo_code)=$1 AND business_line='direct' LIMIT 1",[code])).rows[0];
 if(direct)return {kind:'direct',code,owner:direct.created_by};
 const vip=(await db.query('SELECT p.owner_subject FROM cw_codes k JOIN cw_partners p ON p.id=k.partner_id WHERE k.code=$1 AND NOT k.is_self_code LIMIT 1',[code])).rows[0];
 if(vip)return {kind:'vip_code',code,owner:vip.owner_subject};
 const invite=(await db.query('SELECT created_by FROM vip_invite_codes WHERE code=$1',[code])).rows[0];
 if(invite)return {kind:'invite',code,owner:invite.created_by};
 return null;
}

export function promoFunnelRoutes(app,pool,requireCustomer,requireStaff){
 const hits=new Map();
 // A visit is public and unauthenticated, so keep one address from filling the table.
 function allowed(ip){
  const now=Date.now(),entry=hits.get(ip);
  if(!entry||entry.reset<=now){hits.set(ip,{count:1,reset:now+60000});if(hits.size>5000)for(const [key,value] of hits)if(value.reset<=now)hits.delete(key);return true;}
  entry.count+=1;
  return entry.count<=60;
 }
 const visitorOf=value=>{if(typeof value!=='string'||!VISITOR.test(value))throw new HttpError(400,'访客标识不正确');return value;};

 app.post('/api/public/promo-touch',async(req,res)=>{
  if(!allowed(req.ip||'unknown'))throw new HttpError(429,'请求过于频繁');
  const visitor=visitorOf(req.body?.visitor),target=await resolvePromoCode(pool,req.body?.code);
  if(target)await pool.query('INSERT INTO promo_touches(kind,code,owner_subject,visitor) VALUES($1,$2,$3,$4) ON CONFLICT(code,visitor,day) DO NOTHING',[target.kind,target.code,target.owner,visitor]);
  // Unknown codes look the same as known ones: a visitor cannot probe which codes exist.
  res.status(204).end();
 });

 app.post('/api/promo/attach',requireCustomer,async(req,res)=>{
  const visitor=visitorOf(req.body?.visitor),target=await resolvePromoCode(pool,req.body?.code);
  const fresh=(await pool.query('SELECT "createdAt">now()-interval \'48 hours\' AS fresh FROM "user" WHERE id=$1',[req.customer.id])).rows[0]?.fresh;
  // Only a brand-new account counts as a sign-up; an old customer opening a link is not.
  if(!target||!fresh)return res.json({attached:false});
  if((await pool.query('SELECT 1 FROM promo_touches WHERE user_id=$1',[req.customer.id])).rowCount)return res.json({attached:false});
  const updated=await pool.query(`UPDATE promo_touches SET user_id=$1,attached_at=now() WHERE id=(
   SELECT id FROM promo_touches WHERE code=$2 AND visitor=$3 AND user_id IS NULL ORDER BY created_at DESC LIMIT 1)`,[req.customer.id,target.code,visitor]);
  if(!updated.rowCount)await pool.query('INSERT INTO promo_touches(kind,code,owner_subject,visitor,user_id,attached_at) VALUES($1,$2,$3,$4,$5,now()) ON CONFLICT DO NOTHING',[target.kind,target.code,target.owner,visitor,req.customer.id]);
  res.json({attached:true});
 });

 app.get('/api/staff/business/funnel',requireStaff,async(req,res)=>{
  if(!hasBusiness(req.staff))throw new HttpError(403,'需要业务运营权限');
  const period=PERIODS.has(req.query.period)?req.query.period:'month';
  let admin=req.staff.role==='platform_admin'&&req.staff.status==='active',subject=req.staff.subject;
  // The boss can look at one employee's funnel; the page then reads exactly like that employee's own.
  const owner=typeof req.query.owner==='string'?req.query.owner:'';
  if(admin&&owner==='self')admin=false;
  else if(admin&&owner&&owner!=='all'){
   if(!(await pool.query("SELECT 1 FROM staff_members WHERE subject=$1 AND status='active' AND role<>'pending'",[owner])).rowCount)throw new HttpError(404,'找不到这位员工');
   admin=false;subject=owner;
  }
  const start=`CASE $3 WHEN 'today' THEN (now() AT TIME ZONE 'Asia/Shanghai')::date
   WHEN 'month' THEN date_trunc('month',now() AT TIME ZONE 'Asia/Shanghai')::date ELSE date '2000-01-01' END`;
  const [touches,invites,codes]=await Promise.all([pool.query(`
   SELECT t.kind,count(DISTINCT t.visitor)::int AS visitors,count(t.user_id)::int AS registered,
    count(*) FILTER (WHERE t.user_id IS NOT NULL AND EXISTS (SELECT 1 FROM billing_accounts a JOIN payment_orders o ON o.account_id=a.id
     WHERE a.owner_id=t.user_id AND o.status='paid'))::int AS paid
   FROM promo_touches t WHERE ($1 OR t.owner_subject=$2) AND t.day>=${start} GROUP BY t.kind`,[admin,subject,period]),
   // A VIP candidate applies with the employee-issued invite code, so the application itself is the sign-up step.
   pool.query(`
   SELECT count(*) FILTER (WHERE (p.created_at AT TIME ZONE 'Asia/Shanghai')::date>=${start})::int AS applied,
    count(*) FILTER (WHERE p.activated_at IS NOT NULL AND (p.activated_at AT TIME ZONE 'Asia/Shanghai')::date>=${start})::int AS activated
   FROM cw_partners p JOIN vip_invite_codes i ON i.id=p.invite_code_id WHERE $1 OR i.created_by=$2`,[admin,subject,period]),
   // The same three steps for each code, so every code can be followed from open to payment.
   pool.query(`
   SELECT t.code,count(DISTINCT t.visitor)::int AS visitors,count(t.user_id)::int AS registered,
    count(*) FILTER (WHERE t.user_id IS NOT NULL AND EXISTS (SELECT 1 FROM billing_accounts a JOIN payment_orders o ON o.account_id=a.id
     WHERE a.owner_id=t.user_id AND o.status='paid'))::int AS paid
   FROM promo_touches t WHERE ($1 OR t.owner_subject=$2) AND t.day>=${start} GROUP BY t.code`,[admin,subject,period])]);
  const pick=kind=>touches.rows.find(row=>row.kind===kind)||{visitors:0,registered:0,paid:0};
  const invite=pick('invite'),counts=invites.rows[0]||{applied:0,activated:0};
  const byCode=Object.fromEntries(codes.rows.map(({code,...row})=>[code,row]));
  res.set('Cache-Control','no-store').json({period,by_code:byCode,customer:pick('direct'),vip_customer:pick('vip_code'),
   vip_invite:{visitors:invite.visitors,registered:counts.applied,activated:counts.activated}});
 });
}
