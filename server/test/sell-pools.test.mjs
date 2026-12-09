import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {filterModelsForPool,keyExpiresAt,modelAllowed,publicSellPoolDiscount} from '../src/sell-pools.mjs';
import {HttpError} from '../src/core.mjs';

test('migration 102 and migrate.mjs register sell_pools',()=>{
 const sql=readFileSync(new URL('../migrations/102_sell_pools.sql',import.meta.url),'utf8');
 assert.match(sql,/CREATE TABLE IF NOT EXISTS sell_pools/);
 assert.match(sql,/sell_pool_promo_codes/);
 assert.match(sql,/sell_pool_entitlements/);
 assert.match(sql,/sell_pool_id/);
 assert.match(sql,/内部员工|官网默认|促销示例/);
 assert.match(readFileSync(new URL('../src/migrate.mjs',import.meta.url),'utf8'),/102_sell_pools\.sql/);
});

test('migration 106 expands default pools with glm-5.4 and kimi',()=>{
 const sql=readFileSync(new URL('../migrations/106_customer_default_glm54_kimi.sql',import.meta.url),'utf8');
 assert.match(sql,/glm-5\.4/);
 assert.match(sql,/kimi-k3\.1-pro/);
 assert.match(sql,/customer_default/);
 assert.match(readFileSync(new URL('../src/migrate.mjs',import.meta.url),'utf8'),/106_customer_default_glm54_kimi\.sql/);
});

test('filterModelsForPool uses pool allowlist when set',()=>{
 assert.deepEqual(filterModelsForPool(['a'],{model_ids:['a','c']},['a','b','c']),['a']);
 assert.throws(()=>filterModelsForPool(['a','b'],{model_ids:['a','c']},['a','b','c']),HttpError);
 assert.throws(()=>filterModelsForPool(['b'],{model_ids:['a']},['a','b']),HttpError);
});

test('filterModelsForPool falls back to legacy when pool models empty',()=>{
 assert.deepEqual(filterModelsForPool(['a'],{model_ids:[]},['a','b']),['a']);
 assert.deepEqual(filterModelsForPool(['a'],null,['a','b']),['a']);
});

test('keyExpiresAt prefers entitlement then pool TTL',()=>{
 const ent={expires_at:'2030-01-01T00:00:00.000Z'};
 assert.equal(keyExpiresAt({key_ttl_days:7},ent).toISOString(),'2030-01-01T00:00:00.000Z');
 const fromTtl=keyExpiresAt({key_ttl_days:1},null);
 assert.ok(fromTtl instanceof Date);
 assert.equal(keyExpiresAt({},null),null);
});

test('publicSellPoolDiscount exposes benefit fields without secrets',()=>{
 assert.equal(publicSellPoolDiscount({}),null);
 const p=publicSellPoolDiscount({
  sell_pool_id:'x',sell_pool_name:'圣诞',promo_code:'XMAS',key_ttl_days:30,
  benefit_copy:'充5元一个月',model_ids:['deepseek-flash']
 });
 assert.equal(p.promo_code,'XMAS');
 assert.equal(p.key_ttl_days,30);
 assert.deepEqual(p.model_ids,['deepseek-flash']);
});

test('modelAllowed follows live pool list',()=>{
 assert.equal(modelAllowed(null,'a'),true);
 assert.equal(modelAllowed([],'a'),true);
 assert.equal(modelAllowed(['a','b'],'a'),true);
 assert.equal(modelAllowed(['a','b'],'c'),false);
});
