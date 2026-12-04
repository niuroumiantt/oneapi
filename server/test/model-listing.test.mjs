import test from 'node:test';
import assert from 'node:assert/strict';
import { listedIds } from '../src/model-listing.mjs';

function catalog(ids, total = ids.length) {
  return { ids, total, calls: 0, async query(sql) {
    this.calls++;
    if (sql === 'SELECT id FROM model_catalog WHERE listed') return { rows: this.ids.map(id => ({ id })) };
    assert.equal(sql, 'SELECT count(*)::int AS n FROM model_catalog');
    return { rows: [{ n: this.total }] };
  } };
}

test('listing cache is isolated per pool, including concurrent databases and empty catalogs', async () => {
  const first = catalog(['first']), second = catalog(['second']), empty = catalog([]), offline = catalog([], 2);
  const results = await Promise.all([first, second, empty, offline].map(listedIds));
  assert.deepEqual(results, [new Set(['first']), new Set(['second']), null, new Set()]);
  for (const [i, pool] of [first, second, empty, offline].entries()) {
    assert.equal(await listedIds(pool), results[i]);
    assert.equal(pool.calls, 2);
  }
});

test('same-pool listing cache expires at 60 seconds without expiring other pools', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 });
  const first = catalog(['before']), second = catalog(['other']);
  assert.deepEqual(await listedIds(first), new Set(['before']));
  first.ids = ['after'];
  t.mock.timers.tick(30000);
  await listedIds(second);
  t.mock.timers.tick(29999);
  assert.deepEqual(await listedIds(first), new Set(['before']));
  assert.equal(first.calls, 2);
  t.mock.timers.tick(1);
  assert.deepEqual(await listedIds(first), new Set(['after']));
  assert.equal(first.calls, 4);
  await listedIds(second);
  assert.equal(second.calls, 2);
});

test('failed listing or count queries do not populate a successful cache entry', async () => {
  for (const failAt of [1, 2]) {
    const pool = catalog(['model']), query = pool.query;
    let calls = 0;
    pool.query = async function (sql) {
      if (++calls === failAt) throw Error('database unavailable');
      return query.call(this, sql);
    };
    await assert.rejects(listedIds(pool), /database unavailable/);
    assert.deepEqual(await listedIds(pool), new Set(['model']));
    const reads = calls;
    await listedIds(pool);
    assert.equal(calls, reads);
  }
});
