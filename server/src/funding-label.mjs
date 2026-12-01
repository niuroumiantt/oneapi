// Trace a settled consumption back to the promotion/code that funded its pack.
// Display form is "CODE · promotion name" so both customers and staff can answer
// "which code paid for this call" without digging through four tables.
export const FUNDING_LABEL = `string_agg(DISTINCT trim(concat_ws(' · ',
  CASE
   WHEN nullif(o.discount_snapshot->>'promo_code','') IS NOT NULL THEN upper(o.discount_snapshot->>'promo_code')
   WHEN nullif(o.discount_snapshot->>'grant_id','') IS NOT NULL THEN '专属优惠'
   WHEN o.discount_snapshot->>'vip_default'='true' THEN 'VIP 折扣（历史）'
   ELSE '官价' END,
  coalesce(nullif(g.name,''),nullif(wc.name,''),nullif(vt.note,''))
)), '、')`;

export const FUNDING_LABEL_JOINS = `LEFT JOIN discount_grants g ON g.id::text=o.discount_snapshot->>'grant_id'
   LEFT JOIN cw_codes wc ON wc.id::text=o.discount_snapshot->'cw'->>'code_id'
   LEFT JOIN vip_task_codes vt ON vt.id::text=o.discount_snapshot->>'task_code'`;
