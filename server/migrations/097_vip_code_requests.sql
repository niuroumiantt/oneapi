-- VIP promotion-code special requests: customer submits, boss approves, then the
-- VIP's own account manager approves. Only after both approvals is a code issued.
-- One-click codes stay fully automatic (no row here) and always apply to all models.
CREATE TABLE IF NOT EXISTS vip_code_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id uuid NOT NULL REFERENCES cw_partners(id),
  reason text NOT NULL CHECK(length(reason) BETWEEN 5 AND 500),
  model_ids text[] NOT NULL DEFAULT '{}',
  customer_price_percent int NOT NULL DEFAULT 50 CHECK(customer_price_percent BETWEEN 1 AND 99),
  status text NOT NULL DEFAULT 'pending_boss'
    CHECK(status IN ('pending_boss','pending_owner','approved','rejected')),
  requested_by text REFERENCES "user"(id),
  boss_by text REFERENCES staff_members(subject),
  boss_at timestamptz,
  boss_note text,
  owner_by text REFERENCES staff_members(subject),
  owner_at timestamptz,
  owner_note text,
  issued_code_id uuid REFERENCES cw_codes(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(status<>'pending_boss' OR boss_at IS NULL),
  CHECK(status<>'pending_owner' OR (boss_at IS NOT NULL AND owner_at IS NULL)),
  CHECK(status<>'approved' OR (boss_at IS NOT NULL AND owner_at IS NOT NULL AND issued_code_id IS NOT NULL)),
  CHECK(status<>'rejected' OR boss_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS vip_code_requests_partner_idx ON vip_code_requests(partner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS vip_code_requests_status_idx ON vip_code_requests(status, created_at DESC);
