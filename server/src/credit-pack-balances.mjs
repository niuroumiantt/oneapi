// Leaf module: decimal fen are fixed-point integers; no floating-point money math.
// Mutating callers hold billing_accounts FOR UPDATE, then lock calls, then packs.
export const FEN_SCALE=10000000000n;
export function fenUnits(value){
 const text=String(value),m=/^(\d+)(?:\.(\d*))?$/.exec(text);
 if(!m||m[2]?.slice(10).replace(/0/g,''))throw Error('INVALID_EXACT_FEN:'+text);
 return BigInt(m[1])*FEN_SCALE+BigInt((m[2]||'').slice(0,10).padEnd(10,'0'));
}
export function fenText(value){
 if(value<0n)throw Error('NEGATIVE_EXACT_FEN');
 return `${value/FEN_SCALE}.${String(value%FEN_SCALE).padStart(10,'0')}`;
}
const min=(a,b)=>a<b?a:b,max=(a,b)=>a>b?a:b;
const sum=rows=>rows.reduce((n,p)=>n+p.paid+p.gift,0n);
const price=value=>{const n=BigInt(value??10000);if(n<=0n)throw Error('INVALID_WALLET_PRICE');return n;};
const wallet=(official,bps)=>(official*bps+5000n)/10000n;
const official=(balance,bps)=>balance*10000n/bps;
// Inverse truncation advertises a conservative balance, but an already reserved
// target whose rounded debit fits must not lose one precision unit on settlement.
const affordable=(target,balance,bps)=>wallet(target,bps)<=balance?target:min(target,official(balance,bps));
const zero=()=>({paid:0n,gift:0n});
function add(map,id,paid,gift){const v=map.get(id)||zero();v.paid+=paid;v.gift+=gift;map.set(id,v);}
function buckets(state,{callId=null,at=state.now,createdBefore=null}={}){
 const own=state.reservations.get(callId)||new Map();
 return state.packs.filter(p=>createdBefore===null||p.created<=createdBefore).map(p=>{
  const held=state.holds.get(p.id)||zero(),reserved=own.get(p.id)||zero();
  const paid=p.paid-held.paid,gift=p.gift-held.gift;
  if(paid<0n||gift<0n)throw Error('CREDIT_RESERVATION_OVERDRAW:'+p.id);
  return {...p,paid,gift:p.expires===null||p.expires>at?gift:0n,ownPaid:reserved.paid,ownGift:reserved.gift};
 });
}
// Model packs retain their historical proportional split. When gift is unavailable,
// only actual remaining principal may be used; expiry never manufactures principal.
function takeModel(p,amount,allocations){
 const debit=min(amount,p.paid+p.gift);
 const paid=min(p.paid,max(debit-p.gift,debit*p.cash/p.face));
 const gift=debit-paid;
 p.paid-=paid;p.gift-=gift;add(allocations,p.id,paid,gift);return debit;
}
function takeShared(rows,amount,allocations){
 let left=amount;
 // One order everywhere: the oldest recharge is spent first, its paid (red) part and then its gift (blue) part,
 // and only then the next recharge. Gift is never saved up behind newer paid credit.
 const order=rows.flatMap(p=>['paid','gift'].map(kind=>[p,kind]));
 for(const [p,kind] of order){
  const debit=min(left,p[kind]);p[kind]-=debit;left-=debit;
  if(debit)add(allocations,p.id,kind==='paid'?debit:0n,kind==='gift'?debit:0n);
 }
 return left;
}
export function allocateCredit(state,modelId,target,walletPrice=null,options={}){
 const bps=price(walletPrice),free=buckets(state,options).filter(p=>p.model_id===null||p.model_id===modelId);
 const held=free.map(p=>({...p,paid:p.ownPaid,gift:p.ownGift}));
 const allocations=new Map();let left=target,modelDebit=0n;
 const models=rows=>rows.filter(p=>p.model_id!==null),shared=rows=>rows.filter(p=>p.model_id===null);
 for(const p of models(held)){const debit=takeModel(p,left,allocations);left-=debit;modelDebit+=debit;}
 // Spend this call's reserved wallet before acquiring additional model credit.
 const heldWallet=sum(shared(held)),unfunded=left-(heldWallet>0n?affordable(left,heldWallet,bps):0n);
 let modelNeed=unfunded;
 for(const p of models(free)){const debit=takeModel(p,modelNeed,allocations);left-=debit;modelNeed-=debit;modelDebit+=debit;}
 const sharedCapacity=heldWallet+sum(shared(free));
 const sharedOfficial=affordable(left,sharedCapacity,bps);
 const sharedDebit=wallet(sharedOfficial,bps);
 let remainder=takeShared(shared(held),sharedDebit,allocations);
 remainder=takeShared(shared(free),remainder,allocations);
 if(remainder!==0n||sharedDebit>sharedCapacity)throw Error('CREDIT_WALLET_CONSERVATION');
 const charge=modelDebit+sharedOfficial;
 const debit=[...allocations.values()].reduce((n,p)=>n+p.paid+p.gift,0n);
 if(debit!==modelDebit+wallet(charge-modelDebit,bps)||charge>target)throw Error('CREDIT_ALLOCATION_CONSERVATION');
 return {allocations,charge,shortfall:target-charge,debit};
}
export function availableCredit(state,modelId,walletPrice=null,callId=null){
 const rows=buckets(state,{callId}).filter(p=>p.model_id===null||p.model_id===modelId);
 const total=p=>p.paid+p.gift+p.ownPaid+p.ownGift;
 const model=rows.filter(p=>p.model_id!==null).reduce((n,p)=>n+total(p),0n);
 const shared=rows.filter(p=>p.model_id===null).reduce((n,p)=>n+total(p),0n);
 return fenText(model+official(shared,price(walletPrice)));
}
export async function saveReservation(db,state,callId,plan){
 for(const [packId,p] of plan.allocations)if(p.paid+p.gift>0n){
  await db.query('INSERT INTO customer_call_pack_reservations(call_id,pack_id,paid_fen,gift_fen) VALUES($1,$2,$3,$4)',[callId,packId,fenText(p.paid),fenText(p.gift)]);
  add(state.holds,packId,p.paid,p.gift);
 }
 state.reservations.set(callId,plan.allocations);
 await db.query('UPDATE customer_calls SET pack_reservation_version=1,reservation_shortfall_fen=$2 WHERE id=$1',[callId,fenText(plan.shortfall)]);
}
export async function prepareCredit(db,accountId){
 // Capture time once, AFTER the account lock, not the transaction's start time.
 const {at,us}=(await db.query('SELECT t::text AS at,trunc(extract(epoch FROM t)*1000000)::text AS us FROM (SELECT clock_timestamp() AS t) clock')).rows[0];
 const calls=(await db.query(`SELECT *,trunc(extract(epoch FROM created_at)*1000000)::text AS created_us,
  (hold_yuan*100)::text AS hold_fen FROM customer_calls WHERE account_id=$1 AND status IN ('pending','awaiting_bill') ORDER BY created_at,id FOR UPDATE`,[accountId])).rows;
 const rows=(await db.query(`SELECT *,trunc(extract(epoch FROM created_at)*1000000)::text AS created_us,
  trunc(extract(epoch FROM gift_expires_at)*1000000)::text AS expires_us
  FROM credit_packs WHERE account_id=$1 AND refund_id IS NULL AND remaining_fen>0 ORDER BY created_at,id FOR UPDATE`,[accountId])).rows;
 const state={accountId,at,now:BigInt(us),calls,holds:new Map(),reservations:new Map(),shortfalls:[],packs:rows.map(p=>{
  const remaining=fenUnits(p.remaining_fen),paid=min(remaining,max(0n,fenUnits(p.cash_fen)-fenUnits(p.refunded_cash_fen)-fenUnits(p.consumed_paid_fen)));
  return {...p,paid,gift:remaining-paid,cash:fenUnits(p.cash_fen),face:fenUnits(p.face_fen),created:BigInt(p.created_us),expires:p.expires_us===null?null:BigInt(p.expires_us)};
 })};
 const reservations=(await db.query(`SELECT r.* FROM customer_call_pack_reservations r JOIN customer_calls c ON c.id=r.call_id
  WHERE c.account_id=$1 AND c.status IN ('pending','awaiting_bill')`,[accountId])).rows;
 for(const r of reservations){
  const paid=fenUnits(r.paid_fen),gift=fenUnits(r.gift_fen);
  add(state.holds,r.pack_id,paid,gift);
  const own=state.reservations.get(r.call_id)||new Map();add(own,r.pack_id,paid,gift);state.reservations.set(r.call_id,own);
 }
 for(const c of calls){
  if(c.pack_reservation_version===null){
   const created=BigInt(c.created_us),plan=allocateCredit(state,c.model_id,fenUnits(c.hold_fen),c.price_snapshot?.shared_wallet_price_bps,{at:created,createdBefore:created});
   await saveReservation(db,state,c.id,plan);c.reservation_shortfall_fen=fenText(plan.shortfall);c.pack_reservation_version=1;
  }
  if(fenUnits(c.reservation_shortfall_fen)>0n)state.shortfalls.push({call_id:c.id,shortfall_fen:c.reservation_shortfall_fen});
 }
 return state;
}
export async function cleanExpiredCredit(db,state){
 let removed=0n;
 for(const p of state.packs){
  if(p.expires===null||p.expires>state.now)continue;
  const gift=p.gift-(state.holds.get(p.id)?.gift||0n);
  if(gift<0n)throw Error('CREDIT_RESERVATION_OVERDRAW:'+p.id);
  if(gift===0n)continue;
  await db.query('UPDATE credit_packs SET remaining_fen=remaining_fen-$2::numeric,removed_face_fen=removed_face_fen+$2::numeric WHERE id=$1',[p.id,fenText(gift)]);
  p.gift-=gift;removed+=gift;
 }
 if(removed)await db.query('UPDATE billing_accounts SET list_credit_fen=list_credit_fen-$2::numeric WHERE id=$1',[state.accountId,fenText(removed)]);
 return fenText(removed);
}
export function visibleCredit(state){
 const rows=buckets(state),free=sum(rows),held=[...state.holds.values()].reduce((n,p)=>n+p.paid+p.gift,0n);
 // Preserve the status contract: the UI subtracts held_fen from list_credit_fen.
 return {list_credit_fen:fenText(free+held),available_fen:fenText(free),unallocated_fen:String(free/FEN_SCALE),held_fen:fenText(held),reservation_shortfalls:state.shortfalls};
}
