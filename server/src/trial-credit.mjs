import {HttpError,hasBusiness,id,text,transaction,audit} from './core.mjs';
import {accountFor} from './pack-ledger.mjs';
import {assertNoCompanyWallet} from './company-identity.mjs';
import {isBusinessOwner} from './staff-policy.mjs';

// A trial is one fixed offer: ¥5 of free credit for 7 days. Sales ask for it for a prospect who signed up through
// their own link; the boss approves it. The credit is a gift-only pack, so it can never be refunded or invoiced.
const optional=(value,label,max)=>{if(value===undefined||value===null||value==='')return null;return text(value,label,max);};
export const TRIAL_FACE_FEN=500;
export const TRIAL_DAYS=7;

export function trialCreditRoutes(app,pool,requireStaff){
 const business=req=>{if(!hasBusiness(req.staff))throw new HttpError(403,'需要业务运营权限');};
 const owner=req=>isBusinessOwner(req.staff);

 app.get('/api/staff/business/trials',requireStaff,async(req,res)=>{
  business(req);
  const admin=owner(req);
  const [prospects,trials]=await Promise.all([
   // People who signed up through my links and have not paid: the only ones a trial makes sense for.
   pool.query(`SELECT DISTINCT ON (u.id) u.id AS user_id,u.name,u.email,u."createdAt" AS registered_at,t.code,
     (SELECT status FROM trial_credits c WHERE c.user_id=u.id AND c.status IN ('pending','approved') LIMIT 1) AS trial_status
    FROM promo_touches t JOIN "user" u ON u.id=t.user_id
    WHERE ($1 OR t.owner_subject=$2) AND NOT u.disabled
     AND NOT EXISTS(SELECT 1 FROM billing_accounts a JOIN payment_orders o ON o.account_id=a.id WHERE a.owner_id=u.id AND o.status='paid')
    ORDER BY u.id,t.created_at DESC`,[admin,req.staff.subject]),
   pool.query(`SELECT c.id,c.status,c.requested_by,c.face_fen,c.days,c.reason,c.decision_note,c.created_at,c.decided_at,c.expires_at,
     u.name,u.email,r.name AS requested_by_name,d.name AS decided_by_name,
     (SELECT remaining_fen FROM credit_packs p WHERE p.id=c.pack_id) AS remaining_fen
    FROM trial_credits c JOIN "user" u ON u.id=c.user_id JOIN staff_members r ON r.subject=c.requested_by
    LEFT JOIN staff_members d ON d.subject=c.decided_by
    WHERE $1 OR c.requested_by=$2 ORDER BY (c.status='pending') DESC,c.created_at DESC LIMIT 200`,[admin,req.staff.subject])]);
  res.set('Cache-Control','no-store').json({administrator:admin,offer:{face_fen:TRIAL_FACE_FEN,days:TRIAL_DAYS},
   prospects:prospects.rows.sort((a,b)=>new Date(b.registered_at)-new Date(a.registered_at)),trials:trials.rows});
 });

 app.post('/api/staff/business/trials',requireStaff,async(req,res)=>{
  business(req);
  const userId=text(req.body?.user_id,'客户',200),reason=text(req.body?.reason,'申请理由',500);
  const row=await transaction(pool,async db=>{
   const user=(await db.query('SELECT id,disabled FROM "user" WHERE id=$1',[userId])).rows[0];
   if(!user||user.disabled)throw new HttpError(404,'没有找到这位客户');
   // Only people who came in through the requester's own link; the boss may help anyone.
   if(!owner(req)&&!(await db.query('SELECT 1 FROM promo_touches WHERE user_id=$1 AND owner_subject=$2',[userId,req.staff.subject])).rowCount)
    throw new HttpError(403,'只能为通过你的推广链接注册的客户申请试用额度');
   await assertNoCompanyWallet(db,userId);
   if((await db.query("SELECT 1 FROM billing_accounts a JOIN payment_orders o ON o.account_id=a.id WHERE a.owner_id=$1 AND o.status='paid'",[userId])).rowCount)
    throw new HttpError(409,'这位客户已经付过款，不需要试用额度');
   if((await db.query("SELECT 1 FROM trial_credits WHERE user_id=$1 AND status IN ('pending','approved')",[userId])).rowCount)
    throw new HttpError(409,'这位客户已经申请或领取过试用额度');
   const made=(await db.query('INSERT INTO trial_credits(user_id,requested_by,reason,face_fen,days) VALUES($1,$2,$3,$4,$5) RETURNING id,status',[userId,req.staff.subject,reason,TRIAL_FACE_FEN,TRIAL_DAYS])).rows[0];
   await audit(db,req.actor,'trial_credit.requested',null,made.id,{user_id:userId,face_fen:TRIAL_FACE_FEN,days:TRIAL_DAYS,reason});
   return made;
  });
  res.status(201).json(row);
 });

 app.post('/api/staff/business/trials/:trial/decision',requireStaff,async(req,res)=>{
  if(!owner(req))throw new HttpError(403,'试用额度需要老板批准');
  const trialId=id(req.params.trial),action=req.body?.action;
  if(action!=='approve'&&action!=='reject')throw new HttpError(400,'操作格式不正确');
  const note=action==='reject'?text(req.body?.note,'驳回原因',500):optional(req.body?.note,'备注',500);
  const row=await transaction(pool,async db=>{
   const cur=(await db.query('SELECT * FROM trial_credits WHERE id=$1 FOR UPDATE',[trialId])).rows[0];
   if(!cur)throw new HttpError(404,'申请不存在');
   if(cur.status!=='pending')throw new HttpError(409,'这条申请已经处理过');
   if(action==='reject'){
    const done=(await db.query("UPDATE trial_credits SET status='rejected',decided_by=$2,decision_note=$3,decided_at=now() WHERE id=$1 RETURNING id,status",[trialId,req.staff.subject,note])).rows[0];
    await audit(db,req.actor,'trial_credit.rejected',null,trialId,{note});
    return done;
   }
   // Same lock order as every other credit change: the account first, then its packs.
   const account=await accountFor(db,cur.user_id,null,{create:true});
   await db.query('SELECT id FROM billing_accounts WHERE id=$1 FOR UPDATE',[account.id]);
   const pack=(await db.query(`INSERT INTO credit_packs(account_id,source_kind,source_id,face_fen,cash_fen,remaining_fen,gift_expires_at)
    VALUES($1,'trial',$2,$3::bigint,0,$3::numeric,now()+make_interval(days=>$4)) RETURNING id,gift_expires_at`,[account.id,cur.id,cur.face_fen,cur.days])).rows[0];
   await db.query('UPDATE billing_accounts SET list_credit_fen=list_credit_fen+$2 WHERE id=$1',[account.id,cur.face_fen]);
   const done=(await db.query("UPDATE trial_credits SET status='approved',decided_by=$2,decision_note=$3,decided_at=now(),pack_id=$4,expires_at=$5 WHERE id=$1 RETURNING id,status,expires_at",[trialId,req.staff.subject,note,pack.id,pack.gift_expires_at])).rows[0];
   await audit(db,req.actor,'trial_credit.approved',null,trialId,{user_id:cur.user_id,face_fen:String(cur.face_fen),days:cur.days,pack_id:pack.id,note});
   return done;
  });
  res.json(row);
 });
}
