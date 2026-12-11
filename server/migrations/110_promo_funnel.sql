-- Promotion funnel: who opened a promotion link (visit), and which new account that visitor became (signup).
-- Payment and activation already live in payment_orders / cw_partners; only the two earlier steps are new.
CREATE TABLE IF NOT EXISTS promo_touches (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK(kind IN ('direct','vip_code','invite')),
  code text NOT NULL CHECK(code ~ '^[A-Za-z0-9_-]{2,32}$'),
  owner_subject text REFERENCES staff_members(subject),
  visitor text NOT NULL CHECK(visitor ~ '^[a-f0-9]{32}$'),
  day date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Shanghai')::date),
  user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  attached_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(code,visitor,day)
);
-- A new account is credited to one promotion only: the first one it was attached to.
CREATE UNIQUE INDEX IF NOT EXISTS promo_touches_user_once ON promo_touches(user_id) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS promo_touches_owner_day ON promo_touches(owner_subject,day);
