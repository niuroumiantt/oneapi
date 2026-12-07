-- Downstream sell pools: employee / customer_default / campaign.
-- Promo codes bind to campaign pools (never distribute plaintext API secrets).

CREATE TABLE IF NOT EXISTS sell_pools (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
 kind text NOT NULL CHECK (kind IN ('employee','customer_default','campaign')),
 model_ids text[] NOT NULL DEFAULT '{}',
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
 key_ttl_days integer CHECK (key_ttl_days IS NULL OR key_ttl_days BETWEEN 1 AND 3660),
 ends_at timestamptz,
 benefit_copy text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);

-- At most one employee pool and one customer_default pool (active or not).
CREATE UNIQUE INDEX IF NOT EXISTS sell_pools_one_employee
 ON sell_pools ((kind)) WHERE kind = 'employee';
CREATE UNIQUE INDEX IF NOT EXISTS sell_pools_one_customer_default
 ON sell_pools ((kind)) WHERE kind = 'customer_default';
CREATE INDEX IF NOT EXISTS sell_pools_kind_status ON sell_pools(kind, status);

CREATE TABLE IF NOT EXISTS sell_pool_promo_codes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 pool_id uuid NOT NULL REFERENCES sell_pools(id) ON DELETE CASCADE,
 code text NOT NULL CHECK (char_length(code) BETWEEN 4 AND 40),
 starts_at timestamptz NOT NULL DEFAULT now(),
 ends_at timestamptz NOT NULL,
 min_cash_fen bigint NOT NULL DEFAULT 500 CHECK (min_cash_fen >= 500),
 benefit_copy text,
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (ends_at > starts_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS sell_pool_promo_code_upper ON sell_pool_promo_codes (upper(code));
CREATE INDEX IF NOT EXISTS sell_pool_promo_pool ON sell_pool_promo_codes(pool_id, status);

-- Account entitlement after paying with a sell-pool promo code.
CREATE TABLE IF NOT EXISTS sell_pool_entitlements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES billing_accounts(id),
 pool_id uuid NOT NULL REFERENCES sell_pools(id),
 promo_code_id uuid REFERENCES sell_pool_promo_codes(id),
 payment_order_id uuid REFERENCES payment_orders(id),
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sell_pool_entitlements_account
 ON sell_pool_entitlements(account_id, expires_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS sell_pool_entitlements_order
 ON sell_pool_entitlements(payment_order_id) WHERE payment_order_id IS NOT NULL;

ALTER TABLE employee_api_keys ADD COLUMN IF NOT EXISTS sell_pool_id uuid REFERENCES sell_pools(id);
ALTER TABLE customer_api_keys ADD COLUMN IF NOT EXISTS sell_pool_id uuid REFERENCES sell_pools(id);
CREATE INDEX IF NOT EXISTS employee_api_keys_sell_pool ON employee_api_keys(sell_pool_id) WHERE sell_pool_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS customer_api_keys_sell_pool ON customer_api_keys(sell_pool_id) WHERE sell_pool_id IS NOT NULL;

-- Seed three pools; models stay empty until ops picks them on the console.
INSERT INTO sell_pools(name, kind, status, benefit_copy)
 SELECT '内部员工','employee','active','公司员工自助生成 Key；模型由本池白名单控制。'
 WHERE NOT EXISTS (SELECT 1 FROM sell_pools WHERE kind='employee');
INSERT INTO sell_pools(name, kind, status, benefit_copy)
 SELECT '官网默认','customer_default','active','官网注册/VIP 无促销码时走本池模型白名单。'
 WHERE NOT EXISTS (SELECT 1 FROM sell_pools WHERE kind='customer_default');
INSERT INTO sell_pools(name, kind, status, key_ttl_days, benefit_copy)
 SELECT '促销示例','campaign','disabled',30,'示例促销池（默认停用）。配置推广码后对外售卖权益，不发明文 Key。'
 WHERE NOT EXISTS (SELECT 1 FROM sell_pools WHERE kind='campaign' AND name='促销示例');

UPDATE employee_api_keys k
SET sell_pool_id = p.id
FROM sell_pools p
WHERE p.kind='employee' AND k.sell_pool_id IS NULL AND k.purpose='api';

UPDATE customer_api_keys k
SET sell_pool_id = p.id
FROM sell_pools p
WHERE p.kind='customer_default' AND k.sell_pool_id IS NULL AND k.purpose='api';
