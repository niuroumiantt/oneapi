import { OFFICIAL_MODELS } from './official-models.mjs';

const catalog = new Map(OFFICIAL_MODELS.map(({ id, name }) => [id, name]));
export const modelPackName = id => catalog.get(id) || id;

// Reserve matching packs before shared credit. Other models reserve only their own
// packs and the shared credit they still need. Hold the account lock for allocation.
export async function availableForModel(db, accountId, modelId, excludeCallId = null, walletPrice = null, state = null) {
 // The caller holds the account lock; all open legacy calls must be snapshotted first.
 const {prepareCredit,availableCredit}=await import('./credit-pack-balances.mjs');
 return availableCredit(state||await prepareCredit(db,accountId),modelId,walletPrice,excludeCallId);
}

// Procurement estimates and legacy settlement prices are internal, never checkout data.
export function publicDiscount(snapshot) {
 if (!snapshot) return snapshot;
 let out=snapshot;
 if(snapshot.model_pack){
  const {cost_bps,settlement_bps,...model}=snapshot.model_pack;
  out={...snapshot,model_pack:model};
 }
 // Sell-pool promo snapshots are already customer-safe (no secrets); keep benefit fields.
 return out;
}
