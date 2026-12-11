-- A VIP invite code may now be used any number of times: no max_uses means unlimited.
-- Existing codes keep the limit they were issued with.
ALTER TABLE vip_invite_codes ALTER COLUMN max_uses DROP NOT NULL;
ALTER TABLE vip_invite_codes ALTER COLUMN max_uses DROP DEFAULT;
