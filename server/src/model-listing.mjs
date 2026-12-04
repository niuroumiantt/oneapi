// Shared gateway / model market read. Cache each database pool independently for 60s.
// An empty (not yet seeded) catalog returns null: do not filter existing models.
const listingCaches = new WeakMap();
export async function listedIds(pool) {
  const cached = listingCaches.get(pool);
  if (cached && Date.now() - cached.at < 60000) return cached.ids;
  const { rows } = await pool.query('SELECT id FROM model_catalog WHERE listed');
  const total = (await pool.query('SELECT count(*)::int AS n FROM model_catalog')).rows[0].n;
  const ids = total === 0 ? null : new Set(rows.map(r => r.id));
  listingCaches.set(pool, { at: Date.now(), ids });
  return ids;
}
