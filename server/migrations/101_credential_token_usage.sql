-- Snapshot of KerAPI /api/usage/token for upstream ops console (per vaulted key).
ALTER TABLE supplier_lab_credentials ADD COLUMN IF NOT EXISTS last_token_usage jsonb;
ALTER TABLE supplier_lab_credentials ADD COLUMN IF NOT EXISTS last_token_usage_at timestamptz;
