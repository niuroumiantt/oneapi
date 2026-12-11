import test from 'node:test';
import assert from 'node:assert/strict';
import {allocateCredit,fenUnits} from '../src/credit-pack-balances.mjs';

const pack=(id,created,paid,gift)=>({id,created:BigInt(created),paid:fenUnits(paid),gift:fenUnits(gift),cash:fenUnits(paid),face:fenUnits(paid)+fenUnits(gift),model_id:null,expires:null});
const state=packs=>({now:10n**15n,packs,holds:new Map(),reservations:new Map()});
const spent=plan=>Object.fromEntries([...plan.allocations].map(([id,part])=>[id,{paid:part.paid,gift:part.gift}]));

test('the oldest recharge is spent first, its paid part and then its gift part, before any newer recharge',()=>{
 const state1=state([pack('old',1,'1000','500'),pack('new',2,'1000','500')]);
 // 1,200 yuan-cents: all of the old recharge's paid 1,000 and 200 of its gift; the newer recharge is untouched.
 const plan=allocateCredit(state1,'any',fenUnits('1200'),10000);
 assert.deepEqual(spent(plan),{old:{paid:fenUnits('1000'),gift:fenUnits('200')}});
 assert.equal(plan.shortfall,0n);
});

test('a later recharge is reached only after the earlier one is completely used, gift included',()=>{
 const plan=allocateCredit(state([pack('old',1,'1000','500'),pack('new',2,'1000','500')]),'any',fenUnits('1700'),10000);
 assert.deepEqual(spent(plan),{old:{paid:fenUnits('1000'),gift:fenUnits('500')},new:{paid:fenUnits('200'),gift:0n}});
});

test('the same order holds when the price snapshot has no wallet price',()=>{
 const plan=allocateCredit(state([pack('old',1,'1000','500'),pack('new',2,'1000','500')]),'any',fenUnits('1200'));
 assert.deepEqual(spent(plan),{old:{paid:fenUnits('1000'),gift:fenUnits('200')}});
});

test('expired gift is skipped without letting later recharges jump the queue',()=>{
 const old=pack('old',1,'1000','500');old.expires=5n;
 const plan=allocateCredit(state([old,pack('new',2,'1000','500')]),'any',fenUnits('1200'),10000);
 assert.deepEqual(spent(plan),{old:{paid:fenUnits('1000'),gift:0n},new:{paid:fenUnits('200'),gift:0n}});
});
