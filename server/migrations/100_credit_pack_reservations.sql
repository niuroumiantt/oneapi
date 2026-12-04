-- NULL distinguishes historical open calls from a legitimate zero reservation.
ALTER TABLE customer_calls ADD COLUMN IF NOT EXISTS pack_reservation_version smallint;
ALTER TABLE customer_calls ADD COLUMN IF NOT EXISTS reservation_shortfall_fen numeric(30,10) NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS customer_call_pack_reservations (
 call_id uuid NOT NULL REFERENCES customer_calls(id),
 pack_id uuid NOT NULL REFERENCES credit_packs(id),
 paid_fen numeric(30,10) NOT NULL CHECK(paid_fen>=0),
 gift_fen numeric(30,10) NOT NULL CHECK(gift_fen>=0),
 PRIMARY KEY(call_id,pack_id), CHECK(paid_fen+gift_fen>0)
);
CREATE INDEX IF NOT EXISTS customer_pack_reservations_pack ON customer_call_pack_reservations(pack_id);
-- Exact principal consumption is separate from already recognised integer cash.
-- Never rewrite credit_consumptions.cash_fen or consumed_cash_fen on backfill.
ALTER TABLE credit_packs ADD COLUMN IF NOT EXISTS consumed_paid_fen numeric(30,10) CHECK(consumed_paid_fen>=0 AND consumed_paid_fen<=cash_fen);
UPDATE credit_packs SET consumed_paid_fen=least(cash_fen-refunded_cash_fen,
 CASE WHEN model_id IS NULL THEN greatest(0,face_fen-removed_face_fen-remaining_fen)
 ELSE greatest(cash_fen-refunded_cash_fen-remaining_fen,
  trunc(greatest(0,face_fen-removed_face_fen-remaining_fen)*cash_fen/face_fen,10)) END)
 WHERE consumed_paid_fen IS NULL;
ALTER TABLE credit_packs ALTER COLUMN consumed_paid_fen SET DEFAULT 0;
ALTER TABLE credit_packs ALTER COLUMN consumed_paid_fen SET NOT NULL;
