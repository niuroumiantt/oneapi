-- Separate one-click customer codes from case-by-case requests that need owner approval.
ALTER TABLE discount_grants ADD COLUMN IF NOT EXISTS grant_mode text NOT NULL DEFAULT 'general';
UPDATE discount_grants SET grant_mode=CASE WHEN name='通用客户推广码' AND customer_price_percent=50 AND min_cash_fen=0 AND NOT non_refundable THEN 'quick' ELSE 'special' END WHERE business_line='direct';
