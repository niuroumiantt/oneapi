ALTER TABLE payment_refunds
  ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS payment_refunds_pending_retry
  ON payment_refunds(next_attempt_at,id) WHERE status='pending';
