import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

// Keep the normal node --test command working without changing project flags.
if (!vm.SourceTextModule) {
  test('isolated index pool-error tests', () => {
    const child = spawnSync(process.execPath, [
      '--experimental-vm-modules', '--test', fileURLToPath(import.meta.url),
    ], { encoding: 'utf8', timeout: 30000 });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stdout + child.stderr);
  });
} else {
  const source = readFileSync(new URL('../src/index.mjs', import.meta.url), 'utf8');
  const secret = 'postgres://private-user:private-password@private-host/private-db';

  async function loadEntry({ readinessError, duringCreateApp } = {}) {
    const logs = [], intervals = [], signals = [], queries = [];
    let pool, listening = false, ended = false, connections = 0, expired = 0;
    class Pool extends EventEmitter {
      constructor() { super(); pool = this; }
      async connect() {
        assert.equal(ended, false, 'pool must remain available');
        connections++;
        return { release() {} };
      }
      async query(sql) {
        queries.push(sql);
        if (sql === 'SELECT 1' && readinessError) throw readinessError;
        const client = await this.connect();
        client.release();
        return { rows: [{ ok: true }] };
      }
      async end() { ended = true; }
    }
    const cfg = { databaseURL: secret, port: 0, source: 'test', cw: { enabled: false } };
    const noop = async () => {};
    const dependencies = {
      './vip-statements.mjs': { generateNextVipStatement: noop },
      './aliyun-readonly.mjs': { syncAliyun: noop },
      './wechatpay.mjs': { wechatpayClient: noop, wechatBillsConfigured: () => false },
      './wechat-bills.mjs': { syncDueWechatBills: noop },
      './alipay.mjs': { alipayClient: noop },
      './alipay-bills.mjs': { syncDueAlipayBills: noop },
      './customer-credit.mjs': { settleCustomerCalls: noop },
      './pack-ledger.mjs': { expirePackGifts: async () => { expired++; } },
      './employee-credit.mjs': { settleEmployeeCalls: noop },
      './usage-reconciliation.mjs': { syncKerapi: noop },
      './core.mjs': { vault: noop, config: () => cfg },
      './key-watch.mjs': { runKeyWatch: noop, WATCH_INTERVAL_MS: 1800000 },
      './official-price-watch.mjs': { runOfficialPriceWatch: noop, PRICE_WATCH_INTERVAL_MS: 21600000 },
      'pg': { default: { Pool } },
      './vip-notifications.mjs': { queueNextVipNotice: noop },
      './app.mjs': {
        createApp(p) {
          assert.equal(p.listenerCount('error'), 1, 'listener must precede the first pool consumer');
          duringCreateApp?.(p);
          return {
            app: { listen() { listening = true; return { close: noop }; } },
            mail: { ready: false, drain: noop },
          };
        },
      },
      './gateway-instance.mjs': {
        heartbeat: noop, markStopped: noop,
        releaseInterruptedCalls: async () => ({ released: 0 }), HEARTBEAT_MS: 10000,
      },
    };
    const context = vm.createContext({
      console: { log: (...args) => logs.push(args), error: (...args) => logs.push(args) },
      process: {
        env: {}, on: signal => signals.push(signal),
        exit: () => assert.fail('pool errors must not exit the process'),
      },
      setInterval: (callback, ms) => { intervals.push({ callback, ms }); return {}; },
      setTimeout: () => ({ unref() {} }), clearTimeout() {}, clearInterval() {},
    });
    const entry = new vm.SourceTextModule(source, { context });
    const modules = new Map();
    await entry.link(specifier => {
      assert.ok(Object.hasOwn(dependencies, specifier), `unmocked import: ${specifier}`);
      if (!modules.has(specifier)) {
        const exports = dependencies[specifier];
        modules.set(specifier, new vm.SyntheticModule(Object.keys(exports), function () {
          for (const [name, value] of Object.entries(exports)) this.setExport(name, value);
        }, { context }));
      }
      return modules.get(specifier);
    });
    return {
      entry, logs, intervals, signals, queries,
      get pool() { return pool; }, get listening() { return listening; },
      get ended() { return ended; }, get connections() { return connections; },
      get expired() { return expired; },
    };
  }

  test('real index handles repeated pool errors safely and keeps subsequent work running', async () => {
    const error = Object.assign(new Error(`connection failed: ${secret}`), {
      code: secret, detail: secret, connectionString: secret,
    });
    const client = { connectionParameters: { password: secret }, connectionString: secret };
    const harness = await loadEntry({ duringCreateApp: pool => pool.emit('error', error, client) });
    await harness.entry.evaluate();
    assert.equal(harness.listening, true);
    assert.equal(harness.queries[0], 'SELECT 1');
    assert.deepEqual(harness.signals, ['SIGTERM', 'SIGINT']);

    for (const value of [error, Object.assign(new Error(secret), { code: 'ECONNRESET' }), undefined]) {
      assert.doesNotThrow(() => assert.equal(harness.pool.emit('error', value, client), true));
    }
    assert.equal(harness.pool.listenerCount('error'), 1);
    assert.equal(harness.ended, false);
    const connectionsBefore = harness.connections;
    const nextClient = await harness.pool.connect();
    nextClient.release();
    assert.deepEqual(await harness.pool.query('SELECT 2'), { rows: [{ ok: true }] });
    await harness.intervals.find(timer => timer.ms === 600000).callback();
    assert.equal(harness.connections, connectionsBefore + 3);
    assert.equal(harness.expired, 1, 'scheduled DB work must still run');
    assert.equal(harness.ended, false);
    assert.deepEqual(harness.logs, Array.from({ length: 4 }, () => ['{"event":"db_pool_error"}']));
    assert.equal(JSON.stringify(harness.logs).includes(secret), false);
  });

  test('real index still rejects failed startup readiness instead of hiding it', async () => {
    const readinessError = new Error('database unavailable');
    const harness = await loadEntry({ readinessError });
    await assert.rejects(harness.entry.evaluate(), error => error === readinessError);
    assert.deepEqual(harness.queries, ['SELECT 1']);
    assert.equal(harness.listening, false);
    assert.deepEqual(harness.logs, []);
  });
}
