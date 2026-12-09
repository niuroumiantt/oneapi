-- Ignore expired promotion_trial_until when enabling pending VIP promo codes.
CREATE OR REPLACE FUNCTION enable_eligible_cw_promotions(target_partner uuid DEFAULT NULL)
RETURNS integer
LANGUAGE sql
AS $$
  WITH eligible AS (
    SELECT p.id,
           coalesce(
             greatest(
               CASE WHEN p.promotion_trial_until > statement_timestamp() THEN p.promotion_trial_until END,
               max(k.expires_at) FILTER (WHERE k.expires_at > statement_timestamp())
             ),
             statement_timestamp() + interval '10 years'
           ) AS expires_at
      FROM cw_partners p LEFT JOIN cw_contracts k ON k.partner_id=p.id
     WHERE p.status='active' AND (target_partner IS NULL OR p.id=target_partner)
     GROUP BY p.id, p.promotion_trial_until
  ), enabled AS (
    UPDATE cw_codes c SET status='active', starts_at=statement_timestamp(), ends_at=e.expires_at
      FROM eligible e
     WHERE c.partner_id=e.id AND c.status='pending' AND NOT c.is_self_code
       AND NOT EXISTS(SELECT 1 FROM discount_grants d WHERE upper(d.promo_code)=c.code)
       AND NOT EXISTS(SELECT 1 FROM vip_task_codes t WHERE t.code=c.code)
    RETURNING c.id
  )
  SELECT count(*)::int FROM enabled;
$$;
