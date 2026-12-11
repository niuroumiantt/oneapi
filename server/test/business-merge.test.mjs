import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const moved = ['acquisition', 'direct', 'promotions', 'approvals', 'cw'];

test('boss console no longer lists promotion, VIP recruiting or approval pages', () => {
  const source = read('server/private/workspace.js');
  assert.match(source, /COMMERCE_NAV\.filter\(\(\[group\]\) => group !== '推广与合作'\)/);
  for (const page of moved) assert.match(source, new RegExp(`${page}:'/(customers|vip)'`));
  assert.match(source, /parent\.location\.replace\(target\)/);
});

test('console sends the moved boss pages to 商务管理', () => {
  const source = read('web/console.js');
  for (const page of moved) assert.match(source, new RegExp(`${page}:'/(customers|vip)'`));
  assert.match(source, /businessTabFor\(commerceMoved\[section\], true\)/);
});

test('商务管理 carries the approvals the old pages did', () => {
  const source = read('web/identity/075-business.js');
  for (const piece of ['function bizQueue()', 'function bizApplications(', "'/approve'", "'/reject'", "'/revoke'", 'discount_pending', 'activation_exception_pending'])
    assert.ok(source.includes(piece), piece);
  assert.ok(read('web/identity.js').includes('function bizApplications('), 'identity.js is rebuilt');
});

test('trial list tells the page who asked, so a boss can follow one employee', () => {
  assert.match(read('server/src/trial-credit.mjs'), /SELECT c\.id,c\.status,c\.requested_by,/);
});
