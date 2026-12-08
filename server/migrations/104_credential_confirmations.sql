-- Staff dual-ack on upstream keys: tech / business confirmation (durable + audited).
ALTER TABLE supplier_lab_credentials
  ADD COLUMN IF NOT EXISTS tech_ok boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS business_ok boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tech_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS business_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS tech_confirmed_by text,
  ADD COLUMN IF NOT EXISTS business_confirmed_by text,
  ADD COLUMN IF NOT EXISTS confirm_updated_at timestamptz;
