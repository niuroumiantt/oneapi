// Downstream sell pools: model allowlists + campaign promo codes (never plaintext API secrets).
import {randomBytes} from 'node:crypto';
import {HttpError,id,text,audit} from './core.mjs';
import {OFFICIAL_MODELS,findOfficialModel} from './official-models.mjs';

export const POOL_KINDS=new Set(['employee','customer_default','campaign']);

export async function poolByKind(db,kind){
 return (await db.query(`SELECT * FROM sell_pools WHERE kind=$1 AND status='active' LIMIT 1`,[kind])).rows[0]||null;
}

export async function poolById(db,poolId){
 return (await db.query('SELECT * FROM sell_pools WHERE id=$1',[poolId])).rows[0]||null;
}

/**
 * Live allowlist for a downstream key: follow sell_pool.model_ids when the key is pool-bound.
 * Pool empty → fall back to key.model_ids / legacy so production keeps working until ops configures.
 */
export async function effectiveModelIds(db,key){
 if(!key?.sell_pool_id)return Array.isArray(key?.model_ids)?key.model_ids:null;
 const p=await poolById(db,key.sell_pool_id);
 if(p?.status==='active'&&Array.isArray(p.model_ids)&&p.model_ids.length)return p.model_ids;
 return Array.isArray(key?.model_ids)?key.model_ids:null;
}

export function modelAllowed(effectiveIds,modelId){
 if(!effectiveIds||!effectiveIds.length)return true;
 return effectiveIds.includes(modelId);
}

/**
 * Catalog of official models that already have at least one live upstream endpoint.
 * Ops can only select/deselect these for a sell pool — never invent models not attached upstream.
 */
export async function routablePoolCatalog(db){
 const rows=(await db.query(`SELECT e.model_id AS upstream_model,e.id AS endpoint_id,
   c.id AS credential_id,c.label AS credential_label,c.base_url,c.priority,
   coalesce(p.display_name,s.name) AS supplier_name,s.canonical_supplier_id AS supplier_id
   FROM supplier_lab_endpoints e
   JOIN supplier_lab_credentials c ON c.id=e.credential_id
   JOIN supplier_lab_suppliers s ON s.id=e.supplier_id
   LEFT JOIN suppliers p ON p.id=s.canonical_supplier_id
   WHERE e.disabled_at IS NULL AND e.catalog_stale_at IS NULL
     AND c.disabled_at IS NULL AND s.disabled_at IS NULL
     AND e.kind='supplier'
     AND NOT EXISTS(SELECT 1 FROM suppliers x WHERE x.id=s.canonical_supplier_id AND x.status='blocked')
   ORDER BY coalesce(p.display_name,s.name),c.priority NULLS LAST,c.created_at DESC`)).rows;
 const byId=new Map();
 for(const r of rows){
  const official=findOfficialModel(r.upstream_model)||OFFICIAL_MODELS.find(m=>m.upstreamModel===r.upstream_model);
  if(!official)continue;
  const familyLabel=official.family==='deepseek'?'DeepSeek':official.family==='glm'?'智谱 GLM':(official.family||'其他');
  const cur=byId.get(official.id)||{id:official.id,name:official.name,family:official.family||null,family_label:familyLabel,upstream_model:official.upstreamModel,sources:[]};
  if(!cur.sources.some(s=>s.credential_id===r.credential_id)){
   cur.sources.push({
    supplier_id:r.supplier_id,supplier_name:r.supplier_name,
    credential_id:r.credential_id,credential_label:r.credential_label,
    upstream_model:r.upstream_model,endpoint_id:r.endpoint_id
   });
  }
  byId.set(official.id,cur);
 }
 return [...byId.values()].sort((a,b)=>(a.family_label||'').localeCompare(b.family_label||'','zh')||a.id.localeCompare(b.id,'en'));
}

/** Active campaign entitlement for a billing account, if any (most recent first). */
export async function activeEntitlement(db,accountId){
 return (await db.query(`SELECT e.*,p.name AS pool_name,p.model_ids AS pool_model_ids,p.key_ttl_days,p.kind
  FROM sell_pool_entitlements e JOIN sell_pools p ON p.id=e.pool_id
  WHERE e.account_id=$1 AND e.expires_at>now() AND p.status='active'
  ORDER BY e.expires_at DESC,e.created_at DESC LIMIT 1`,[accountId])).rows[0]||null;
}

/**
 * Resolve which pool a customer key mint should use.
 * Campaign entitlement wins; otherwise customer_default.
 */
export async function resolveCustomerMintPool(db,accountId){
 const ent=await activeEntitlement(db,accountId);
 if(ent)return {pool:await poolById(db,ent.pool_id),entitlement:ent};
 const pool=await poolByKind(db,'customer_default');
 return {pool,entitlement:null};
}

export async function resolveEmployeeMintPool(db){
 return await poolByKind(db,'employee');
}

/**
 * Filter requested models against pool allowlist.
 * Empty pool.model_ids → fall back to `legacyAllowed` (current env/official list) so production
 * keeps working until ops configures the pool on the console.
 */
export function filterModelsForPool(requested,pool,legacyAllowed){
 const legacy=new Set(legacyAllowed||[]);
 const poolIds=Array.isArray(pool?.model_ids)?pool.model_ids:[];
 const allowed=poolIds.length?new Set(poolIds.filter(m=>legacy.has(m)||!legacy.size)):legacy;
 const models=[...new Set((requested||[]).map(String))];
 if(!models.length)throw new HttpError(400,'请选择已开放模型');
 if(models.some(m=>!allowed.has(m)))throw new HttpError(400,'请选择本售卖池已开放的模型');
 return models;
}

/** Key expiry from entitlement or pool TTL. */
export function keyExpiresAt(pool,entitlement){
 if(entitlement?.expires_at)return new Date(entitlement.expires_at);
 const days=pool?.key_ttl_days;
 if(days)return new Date(Date.now()+days*864e5);
 return null;
}

export async function grantEntitlement(db,{accountId,poolId,promoCodeId,paymentOrderId,expiresAt}){
 return (await db.query(`INSERT INTO sell_pool_entitlements(account_id,pool_id,promo_code_id,payment_order_id,expires_at)
  VALUES($1,$2,$3,$4,$5)
  ON CONFLICT(payment_order_id) WHERE payment_order_id IS NOT NULL DO NOTHING
  RETURNING *`,[accountId,poolId,promoCodeId||null,paymentOrderId||null,expiresAt])).rows[0]||null;
}

/**
 * Look up an active sell-pool promo code. Returns null if not found (caller may try discount_grants).
 * Throws if code matches but is outside window / disabled / pool inactive.
 */
export async function quoteSellPoolPromo(db,promo,faceFen,cashInput){
 if(!promo)return null;
 const row=(await db.query(`SELECT c.*,p.name AS pool_name,p.model_ids,p.key_ttl_days,p.kind,p.status AS pool_status,p.benefit_copy AS pool_benefit
  FROM sell_pool_promo_codes c JOIN sell_pools p ON p.id=c.pool_id
  WHERE upper(c.code)=$1 FOR UPDATE OF c`,[promo])).rows[0];
 if(!row)return null;
 if(row.status!=='active'||row.pool_status!=='active'||row.kind!=='campaign')
  throw new HttpError(400,'促销推广码未生效或所属售卖池已停用');
 const now=Date.now();
 if(now<new Date(row.starts_at).getTime()||now>=new Date(row.ends_at).getTime())
  throw new HttpError(400,'促销推广码不在有效期内');
 const amount=cashInput??faceFen;
 if(amount<Number(row.min_cash_fen||500))
  throw new HttpError(400,`本促销要求单笔实付至少 ¥${(Number(row.min_cash_fen)/100).toFixed(2)}`);
 const ttl=row.key_ttl_days||30;
 const copy=row.benefit_copy||row.pool_benefit||`充值后可使用「${row.pool_name}」售卖池模型；Key 有效期约 ${ttl} 天。`;
 const face=cashInput===null?faceFen:amount;
 const cash=amount;
 return {
  face_fen:face,
  amount_fen:cash,
  discount_snapshot:{
   percent:100,
   sell_pool_id:row.pool_id,
   sell_pool_promo_code_id:row.id,
   sell_pool_name:row.pool_name,
   promo_code:row.code,
   key_ttl_days:ttl,
   benefit_copy:copy,
   model_ids:row.model_ids||[],
   ...(cashInput===null?{}:{requested_cash_fen:cashInput})
  }
 };
}

export function publicSellPoolDiscount(snapshot){
 if(!snapshot?.sell_pool_id)return null;
 return {
  sell_pool_id:snapshot.sell_pool_id,
  sell_pool_name:snapshot.sell_pool_name||null,
  promo_code:snapshot.promo_code||null,
  key_ttl_days:snapshot.key_ttl_days||null,
  benefit_copy:snapshot.benefit_copy||null,
  model_ids:snapshot.model_ids||[]
 };
}

function randomPromoCode(){
 const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
 const bytes=randomBytes(8);
 let out='';
 for(const b of bytes)out+=alphabet[b%alphabet.length];
 return out;
}

export function sellPoolStaffRoutes(app,pool,requireStaff,access){
 app.get('/api/staff/gateway/sell-pools',requireStaff,async(req,res)=>{
  access(req);
  const pools=(await pool.query(`SELECT p.*,
    (SELECT count(*)::int FROM sell_pool_promo_codes c WHERE c.pool_id=p.id AND c.status='active') AS promo_count
    FROM sell_pools p ORDER BY
    CASE p.kind WHEN 'employee' THEN 0 WHEN 'customer_default' THEN 1 ELSE 2 END, p.created_at`)).rows;
  res.json({pools});
 });

 app.post('/api/staff/gateway/sell-pools',requireStaff,async(req,res)=>{
  access(req);
  const b=req.body||{};
  const name=text(b.name,'售卖池名称',80);
  const kind=String(b.kind||'campaign');
  if(kind!=='campaign')throw new HttpError(400,'仅可新建促销（campaign）售卖池；员工与官网默认池已预置');
  const models=Array.isArray(b.model_ids)?[...new Set(b.model_ids.map(String).filter(Boolean))]:[];
  if(models.length>200)throw new HttpError(400,'模型过多');
  const ttl=b.key_ttl_days===undefined||b.key_ttl_days===null||b.key_ttl_days===''?null:Number(b.key_ttl_days);
  if(ttl!==null&&(!Number.isInteger(ttl)||ttl<1||ttl>3660))throw new HttpError(400,'Key 有效天数须为 1–3660');
  const copy=b.benefit_copy===undefined||b.benefit_copy===null||b.benefit_copy===''?null:text(b.benefit_copy,'权益说明',500);
  const row=(await pool.query(`INSERT INTO sell_pools(name,kind,model_ids,key_ttl_days,benefit_copy,status)
   VALUES($1,'campaign',$2,$3,$4,'active') RETURNING *`,[name,models,ttl,copy])).rows[0];
  await audit(pool,req.actor,'sell_pool.created',null,row.id,{kind:'campaign',models});
  res.status(201).json({pool:row});
 });

 app.patch('/api/staff/gateway/sell-pools/:id',requireStaff,async(req,res)=>{
  access(req);
  const poolId=id(req.params.id);
  const b=req.body||{};
  const before=(await pool.query('SELECT * FROM sell_pools WHERE id=$1',[poolId])).rows[0];
  if(!before)throw new HttpError(404,'售卖池不存在');
  const name=b.name===undefined?before.name:text(b.name,'售卖池名称',80);
  let models=b.model_ids===undefined?before.model_ids
   :[...new Set((Array.isArray(b.model_ids)?b.model_ids:[]).map(String).filter(Boolean))];
  if(models.length>200)throw new HttpError(400,'模型过多');
  // Customer/employee pools may only include models already attached on some live upstream key.
  if(b.model_ids!==undefined&&(before.kind==='customer_default'||before.kind==='employee'||before.kind==='campaign')){
   const catalog=await routablePoolCatalog(pool);
   const ok=new Set(catalog.map(m=>m.id));
   const bad=models.filter(m=>!ok.has(m));
   if(bad.length)throw new HttpError(400,`这些型号上游尚未挂载，不能进池：${bad.join('、')}。请先到供应商管理挂载。`);
  }
  let ttl=before.key_ttl_days;
  if(b.key_ttl_days!==undefined){
   if(b.key_ttl_days===null||b.key_ttl_days==='')ttl=null;
   else{ttl=Number(b.key_ttl_days);if(!Number.isInteger(ttl)||ttl<1||ttl>3660)throw new HttpError(400,'Key 有效天数须为 1–3660');}
  }
  const status=b.status===undefined?before.status:String(b.status);
  if(status!=='active'&&status!=='disabled')throw new HttpError(400,'状态无效');
  if((before.kind==='employee'||before.kind==='customer_default')&&status==='disabled')
   throw new HttpError(400,'员工池与官网默认池不可隐藏/停用，可改模型白名单');
  if(before.kind==='campaign'&&before.name==='促销示例'&&status==='disabled')
   throw new HttpError(400,'系统预置「促销示例」不可隐藏');
  const copy=b.benefit_copy===undefined?before.benefit_copy
   :(b.benefit_copy===null||b.benefit_copy===''?null:text(b.benefit_copy,'权益说明',500));
  const row=(await pool.query(`UPDATE sell_pools SET name=$2,model_ids=$3,key_ttl_days=$4,status=$5,benefit_copy=$6,updated_at=now()
   WHERE id=$1 RETURNING *`,[poolId,name,models,ttl,status,copy])).rows[0];
  await audit(pool,req.actor,'sell_pool.updated',null,poolId,{before,after:row});
  res.json({pool:row});
 });

 app.get('/api/staff/gateway/sell-pools/:id/promos',requireStaff,async(req,res)=>{
  access(req);
  const poolId=id(req.params.id);
  const p=(await pool.query('SELECT id,kind FROM sell_pools WHERE id=$1',[poolId])).rows[0];
  if(!p)throw new HttpError(404,'售卖池不存在');
  const codes=(await pool.query(`SELECT id,code,starts_at,ends_at,min_cash_fen,benefit_copy,status,created_at
   FROM sell_pool_promo_codes WHERE pool_id=$1 ORDER BY created_at DESC LIMIT 100`,[poolId])).rows;
  res.json({pool_id:poolId,kind:p.kind,codes});
 });

 app.post('/api/staff/gateway/sell-pools/:id/promos',requireStaff,async(req,res)=>{
  access(req);
  const poolId=id(req.params.id);
  const p=(await pool.query('SELECT * FROM sell_pools WHERE id=$1',[poolId])).rows[0];
  if(!p)throw new HttpError(404,'售卖池不存在');
  if(p.kind!=='campaign')throw new HttpError(400,'仅促销售卖池可生成推广码');
  const b=req.body||{};
  let code=String(b.code||'').trim().toUpperCase();
  if(!code)code=randomPromoCode();
  if(!/^[A-Z0-9_-]{4,40}$/.test(code))throw new HttpError(400,'推广码须为 4–40 位字母数字');
  const starts=b.starts_at?new Date(b.starts_at):new Date();
  const ends=b.ends_at?new Date(b.ends_at):new Date(Date.now()+(p.key_ttl_days||30)*864e5);
  if(!(ends>starts))throw new HttpError(400,'结束时间须晚于开始时间');
  const minCash=b.min_cash_fen===undefined?500:Number(b.min_cash_fen);
  if(!Number.isSafeInteger(minCash)||minCash<500)throw new HttpError(400,'最低实付至少 ¥5.00');
  const copy=b.benefit_copy===undefined||b.benefit_copy===null||b.benefit_copy===''
   ?(p.benefit_copy||null):text(b.benefit_copy,'权益说明',500);
  try{
   const row=(await pool.query(`INSERT INTO sell_pool_promo_codes(pool_id,code,starts_at,ends_at,min_cash_fen,benefit_copy,status)
    VALUES($1,$2,$3,$4,$5,$6,'active') RETURNING *`,[poolId,code,starts.toISOString(),ends.toISOString(),minCash,copy])).rows[0];
   await audit(pool,req.actor,'sell_pool.promo_created',null,row.id,{pool_id:poolId,code});
   res.status(201).json({code:row});
  }catch(err){
   if(String(err.message||'').includes('sell_pool_promo_code_upper'))throw new HttpError(409,'推广码已存在');
   throw err;
  }
 });

 app.post('/api/staff/gateway/sell-pools/:id/promos/:promoId/disable',requireStaff,async(req,res)=>{
  access(req);
  const poolId=id(req.params.id),promoId=id(req.params.promoId);
  const row=(await pool.query(`UPDATE sell_pool_promo_codes SET status='disabled' WHERE id=$1 AND pool_id=$2 AND status='active' RETURNING id`,[promoId,poolId])).rows[0];
  if(!row)throw new HttpError(404,'推广码不存在或已停用');
  await audit(pool,req.actor,'sell_pool.promo_disabled',null,promoId,{pool_id:poolId});
  res.json({ok:true});
 });
}
