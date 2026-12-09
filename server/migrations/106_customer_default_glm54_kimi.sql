-- Expand customer_default / employee sell pools with newly mounted paid models.
-- Idempotent: appends only ids that are not already present.
-- Target set matches production CUSTOMER_PAID_MODELS (six callable models).

UPDATE sell_pools
SET model_ids = (
  SELECT array_agg(m ORDER BY ord)
  FROM (
    SELECT DISTINCT ON (m) m, ord
    FROM (
      SELECT u.m, u.ord
      FROM unnest(COALESCE(model_ids, '{}'::text[])) WITH ORDINALITY AS u(m, ord)
      UNION ALL
      SELECT * FROM (VALUES
        ('deepseek-flash', 1001),
        ('deepseek-flash-0910', 1002),
        ('glm-5.3', 1003),
        ('glm-5.3-flash', 1004),
        ('glm-5.4', 1005),
        ('kimi-k3.1-pro', 1006)
      ) AS v(m, ord)
    ) AS all_ids
    ORDER BY m, ord
  ) AS uniq
),
updated_at = now()
WHERE kind IN ('customer_default', 'employee');
