-- Catalog drift: attached model no longer returned by upstream GET /models.
ALTER TABLE supplier_lab_endpoints
  ADD COLUMN IF NOT EXISTS catalog_stale_at timestamptz;

CREATE INDEX IF NOT EXISTS supplier_lab_endpoints_stale_idx
  ON supplier_lab_endpoints(credential_id)
  WHERE catalog_stale_at IS NOT NULL AND disabled_at IS NULL;
