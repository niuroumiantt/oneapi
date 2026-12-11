-- Trial credit: a small, time-boxed, free credit that sales request for a registered prospect and the boss approves.
-- Paid packs keep the rule that cash must be positive; only a trial pack may be free.
-- It is a pure gift pack (cash_fen = 0): never refundable, never invoiced, forfeited when it expires.
ALTER TABLE credit_packs DROP CONSTRAINT IF EXISTS credit_packs_check;
ALTER TABLE credit_packs ADD CONSTRAINT credit_packs_check CHECK (cash_fen <= face_fen AND (cash_fen > 0 OR source_kind = 'trial'));
ALTER TABLE credit_packs DROP CONSTRAINT IF EXISTS credit_packs_source_kind_check;
ALTER TABLE credit_packs ADD CONSTRAINT credit_packs_source_kind_check CHECK (source_kind IN ('payment','bank','trial'));

CREATE TABLE IF NOT EXISTS trial_credits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id text NOT NULL REFERENCES "user"(id),
 requested_by text NOT NULL REFERENCES staff_members(subject),
 reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
 face_fen bigint NOT NULL CHECK (face_fen > 0),
 days integer NOT NULL CHECK (days BETWEEN 1 AND 30),
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
 decided_by text REFERENCES staff_members(subject),
 decision_note text,
 decided_at timestamptz,
 pack_id uuid REFERENCES credit_packs(id),
 expires_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((status='approved') = (pack_id IS NOT NULL))
);
-- One trial per person, ever: a rejected request may be asked again, an open or approved one may not.
CREATE UNIQUE INDEX IF NOT EXISTS trial_credits_one_per_user ON trial_credits(user_id) WHERE status IN ('pending','approved');
CREATE INDEX IF NOT EXISTS trial_credits_requested_by ON trial_credits(requested_by, created_at DESC);
