-- Model credit multiplier: a transparent price coefficient, not a point-system rate.
-- Effective charge = official token price x peak multiplier x credit multiplier.
-- 1.0 = official price; 0.5 = half price; 0.75 = 75% price.
-- Stored on model_catalog so staff can adjust per model without a code deploy.
ALTER TABLE model_catalog ADD COLUMN IF NOT EXISTS credit_multiplier numeric(10,4) NOT NULL DEFAULT 1.0000;
UPDATE model_catalog SET credit_multiplier=1.0000 WHERE credit_multiplier IS NULL;
