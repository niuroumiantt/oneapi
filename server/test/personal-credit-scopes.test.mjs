import test from 'node:test';
import assert from 'node:assert/strict';
import {readCreditScopes} from '../src/billing.mjs';

test('scope totals cover all batches, protect account boundaries and exclude refunded and expired gifts',{skip:!process.env.TEST_DATABASE_URL},async()=>{
 const {default:pg}=await import('pg');
 assert.ok(new URL(process.env.TEST_DATABASE_URL).pathname.endsWith('_test'));
 const db=new pg.Client({connectionString:process.env.TEST_DATABASE_URL});await db.connect();await db.query('BEGIN');
 try{
  await db.query(`CREATE TEMP TABLE credit_packs(account_id text,model_id text,cash_fen bigint,consumed_cash_fen bigint,consumed_paid_fen numeric(30,10),refunded_cash_fen bigint,remaining_fen numeric(30,10),gift_expires_at timestamptz,refund_id text,source_kind text DEFAULT 'payment',source_id uuid);
   CREATE TEMP TABLE payment_orders(id uuid PRIMARY KEY,discount_snapshot jsonb);
   INSERT INTO payment_orders VALUES('00000000-0000-0000-0000-000000000001','{"gift_code":true}');
   INSERT INTO credit_packs(account_id,model_id,cash_fen,consumed_cash_fen,consumed_paid_fen,refunded_cash_fen,remaining_fen,gift_expires_at,refund_id)
    SELECT 'mine',NULL,100,1,0.0000000001,0,99.9999999999,NULL,NULL FROM generate_series(1,105);
   INSERT INTO credit_packs(account_id,model_id,cash_fen,consumed_cash_fen,consumed_paid_fen,refunded_cash_fen,remaining_fen,gift_expires_at,refund_id) VALUES
   ('mine','deepseek-flash',5000,2001,2000.1234567891,0,5999.8765432109,now()+interval '30 days',NULL),
   ('mine','deepseek-flash',100,100,100,0,0.0000000001,now()+interval '10 days',NULL),
   ('mine','glm-5.3',1000,101,100.0000000001,0,1799.9999999999,now()-interval '1 day',NULL),
   ('mine','glm-5.3',1000,1,0.0000000001,0,1999.9999999999,now(),NULL),
   ('mine','glm-5.3',1000,0,0,0,2000,NULL,'frozen'),
   ('other','deepseek-flash',99999,0,0,0,99999,NULL,NULL);
   UPDATE credit_packs SET source_id='00000000-0000-0000-0000-000000000001' WHERE account_id='mine' AND model_id='deepseek-flash';`);
  const rows=await readCreditScopes(db,'mine');
  assert.equal(rows.length,3);assert.equal(rows[0].model_id,null);assert.equal(rows[0].paid_fen,'10499.9999999895');
  assert.equal(rows[0].gift_fen,'0.0000000000');assert.equal(rows[0].list_credit_exact_fen,'10499.9999999895');
  const ds=rows.find(r=>r.model_id==='deepseek-flash');assert.equal(ds.paid_fen,'2999.8765432109');assert.equal(ds.gift_fen,'3000.0000000001');assert.ok(ds.next_gift_expires_at);
  assert.equal(ds.gift_code_fen,ds.gift_fen);assert.equal(ds.list_credit_exact_fen,'5999.8765432110');
  const glm=rows.find(r=>r.model_id==='glm-5.3');assert.equal(glm.paid_fen,'1899.9999999998');assert.equal(Number(glm.gift_fen),0);assert.equal(glm.next_gift_expires_at,null);
  assert.equal(glm.list_credit_exact_fen,glm.paid_fen);
  await db.query("INSERT INTO credit_packs(account_id,cash_fen,consumed_cash_fen,consumed_paid_fen,refunded_cash_fen,remaining_fen) VALUES('fractional',1000,88,88.854764,0,911.145236)");
  const [fractional]=await readCreditScopes(db,'fractional');
  assert.equal(fractional.paid_fen,'911.1452360000');
  assert.equal(fractional.paid_credit_fen,'911.1452360000');
  assert.equal(fractional.list_credit_exact_fen,'911.1452360000');
  assert.deepEqual(await readCreditScopes(db,'missing'),[]);
 }finally{await db.query('ROLLBACK');await db.end();}
});
