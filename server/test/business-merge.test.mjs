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
  assert.match(source, /bossMoved = new Set\(\['acquisition','direct','promotions','approvals','cw'\]\)/);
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

test('the boss opens 商务 / 财务 / 技术 and 员工权限 from the same sidebar as everyone, with no horizontal tabs or second shell', () => {
  const boss = read('web/identity/078-boss.js'), nav = read('web/identity/080-panel-pages.js'), consoleSource = read('web/console.js');
  for (const route of ['#boss/', '#staff-team', '#boss/access']) assert.ok(boss.includes(route), route);
  for (const label of ['商务工作台', '财务工作台', '技术后台', '员工权限']) assert.ok(boss.includes(label), label);
  assert.match(nav, /bossNav\(active,companyOwner\)/);
  assert.match(nav, /bossLink\('business','#personal\/business'/);
  assert.match(read('web/identity/155-router.js'), /bossPage\(view,ticket\)/);
  assert.match(read('web/identity/155-router.js'), /view==='admin'\|\|view\.startsWith\('ops\/'\)/);
  // The old console only keeps the staff-only employee workspace and sends the boss to #boss/*.
  assert.match(consoleSource, /location\.replace\('#boss\/'/);
  assert.doesNotMatch(consoleSource, /cs-tabs|data-console-tab|technicalRoute/);
  assert.ok(read('web/identity.js').includes('async function bossPage('), 'identity.js is rebuilt');
});

test('boss frames hide their own section list because the sidebar already shows it', () => {
  const bridge = read('server/private/workspace-bridge.js');
  assert.match(bridge, /get\('outer'\)==='1'/);
  assert.match(bridge, /html\.outer-nav aside\{display:none!important\}/);
  assert.match(read('web/identity/078-boss.js'), /surface='\+key\+'&outer=1/);
});
