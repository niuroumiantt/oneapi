// Shared gateway / model market read. Cache each database pool independently for 60s.
// An empty (not yet seeded) catalog returns null: do not filter existing models.
import { OFFICIAL_MODELS } from './official-models.mjs';

const listingCaches = new WeakMap();
export function clearListedCache(pool) {
  if (pool) listingCaches.delete(pool);
}
export async function listedIds(pool) {
  const cached = listingCaches.get(pool);
  if (cached && Date.now() - cached.at < 60000) return cached.ids;
  const { rows } = await pool.query('SELECT id FROM model_catalog WHERE listed');
  const total = (await pool.query('SELECT count(*)::int AS n FROM model_catalog')).rows[0].n;
  const ids = total === 0 ? null : new Set(rows.map(r => r.id));
  listingCaches.set(pool, { at: Date.now(), ids });
  return ids;
}

/**
 * 模型广场 / 网关上下线跟随上游 Key 挂载：
 * - KerAPI 官方型号：至少一路未停用、未过期（catalog_stale_at IS NULL）的挂载 → listed=true
 * - 过期 / EOL / 清掉挂载后无活路 → listed=false（广场隐藏）
 * - 非 KerAPI 线路（如官方 DeepSeek 直连）不自动改 listed
 */
export async function syncMarketListingFromMounts(pool) {
  const mounted = (await pool.query(`SELECT DISTINCT e.model_id AS upstream_model
    FROM supplier_lab_endpoints e
    JOIN supplier_lab_credentials c ON c.id=e.credential_id
    JOIN supplier_lab_suppliers s ON s.id=e.supplier_id
    WHERE e.disabled_at IS NULL AND e.catalog_stale_at IS NULL
      AND c.disabled_at IS NULL AND s.disabled_at IS NULL AND e.kind='supplier'
      AND NOT EXISTS(SELECT 1 FROM suppliers x WHERE x.id=s.canonical_supplier_id AND x.status='blocked')`)).rows;
  const liveUpstream = new Set(mounted.map(r => r.upstream_model));
  const shouldList = new Set();
  for (const m of OFFICIAL_MODELS) {
    if (m.upstream !== 'kerapi') continue;
    if (liveUpstream.has(m.upstreamModel) || (m.aliases || []).some(a => liveUpstream.has(a))) shouldList.add(m.id);
  }
  const rows = (await pool.query(`SELECT id, listed FROM model_catalog
    WHERE id = ANY($1::text[])`, [OFFICIAL_MODELS.filter(m => m.upstream === 'kerapi').map(m => m.id)])).rows;
  let changed = 0;
  for (const row of rows) {
    const want = shouldList.has(row.id);
    if (Boolean(row.listed) === want) continue;
    await pool.query(
      `UPDATE model_catalog SET listed=$2,
        listed_at=CASE WHEN $2 THEN coalesce(listed_at, now()) ELSE listed_at END,
        updated_at=now() WHERE id=$1`,
      [row.id, want]
    );
    changed += 1;
  }
  clearListedCache(pool);
  return { listed: [...shouldList].sort(), changed };
}
