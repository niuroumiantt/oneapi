import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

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

test('the boss opens 商务 / 财务 / 技术 from the shared workspace sidebar', () => {
  const boss = read('web/identity/078-boss.js'), nav = read('web/identity/080-panel-pages.js'), consoleSource = read('web/console.js');
  for (const route of ['#boss/', '#staff-team', '#boss/customers']) assert.ok(boss.includes(route), route);
  for (const label of ['员工管理', '客户管理', '公司 API 用量', '商务工作台', '财务工作台', '技术后台']) assert.ok(boss.includes(label), label);
  assert.ok(!boss.includes('员工权限'), '员工权限 is part of 员工管理 now');
  assert.match(nav, /bossNav\(active,owner\)/);
  assert.match(nav, /bossLink\('business','#personal\/business'/);
  assert.match(read('web/identity/155-router.js'), /bossPage\(view,ticket\)/);
  assert.match(read('web/identity/155-router.js'), /view==='admin'\|\|view\.startsWith\('ops\/'\)/);
  // The old console only keeps the staff-only employee workspace and sends the boss to #boss/*.
  assert.match(consoleSource, /location\.replace\('#boss\/'/);
  assert.doesNotMatch(consoleSource, /cs-tabs|data-console-tab|technicalRoute/);
  assert.ok(read('web/identity.js').includes('async function bossPage('), 'identity.js is rebuilt');
});

test('boss workspace and personal pages keep the same sidebar entries in the same order', () => {
  const context = {
    current: 'personal', staff: null,
    me: { organizations: [{ company_workspace: 'owner' }], backoffice: { business: true, technical: true, finance: true } },
    ico: () => '', staffCompany: () => /^(boss\/|staff-team)/.test(context.current)
  };
  const boss = read('web/identity/078-boss.js').split(' let bossAccessInfo')[0];
  const panel = read('web/identity/080-panel-pages.js').split(' let personalVipState')[0];
  const menu = runInNewContext(boss + panel + 'panelNav', context);
  const topLevel = html => [...html.matchAll(/data-nav="([^":]+)"/g)].map(([, name]) => name);
  const expected = ['personal', 'team', 'boss-customers', 'boss-commerce', 'boss-finance', 'boss-technical', 'business', 'team-usage'];
  assert.deepEqual(topLevel(menu(null, 'overview')), expected);
  for (const [route, active] of [['staff-team', 'people'], ['boss/customers', 'boss-customers'], ['boss/finance/payments', 'boss-finance']]) {
    context.current = route;
    context.staff = { role: 'platform_admin' };
    const html = menu(null, active);
    assert.deepEqual(topLevel(html), expected);
    assert.doesNotMatch(html, /返回个人/);
  }
});

test('opening one workbench closes the others, and changing the iframe section preserves a manual fold', () => {
  const groups = ['commerce', 'finance', 'technical'].map(group => {
    const sub = { hidden: true };
    const attrs = new Map();
    return { sub, attrs, dataset: { group }, parentElement: { querySelector: () => sub }, setAttribute: (key, value) => attrs.set(key, value) };
  });
  const host = { querySelectorAll: selector => selector.endsWith('.pc-fold') ? groups : [] };
  const source = read('web/identity/078-boss.js').split(' let bossAccessInfo')[0];
  const { bossFold, bossPreview, bossMark } = runInNewContext(source + '({ bossFold, bossPreview, bossMark })', { host });
  const expanded = () => groups.filter(group => !group.sub.hidden).map(group => group.dataset.group);
  bossFold('commerce');
  assert.deepEqual(expanded(), ['commerce']);
  bossFold('finance');
  assert.deepEqual(expanded(), ['finance']);
  bossPreview('boss/technical/upstream', 'boss/finance/home');
  assert.deepEqual(expanded(), ['technical']);
  assert.deepEqual(groups.map(group => group.attrs.get('aria-expanded')), ['false', 'false', 'true']);
  bossFold('technical');
  bossMark('technical', 'upstream');
  assert.deepEqual(expanded(), []);
});

test('boss frames hide their own section list because the sidebar already shows it', () => {
  const bridge = read('server/private/workspace-bridge.js');
  assert.match(bridge, /get\('outer'\)==='1'/);
  assert.match(bridge, /html\.outer-nav aside\{display:none!important\}/);
  assert.match(read('web/identity/078-boss.js'), /surface='\+key\+'&outer=1/);
});

test('员工管理 holds the staff permissions; 客户管理 holds the customer accounts; every sidebar shares one style', () => {
  const people = read('web/identity/090-organization.js'), portal = read('web/identity/100-staff-portal.js'), css = read('web/site-header.css'), boss = read('web/identity/078-boss.js');
  // Access is shown as a plain state; the workspace checkboxes live in the member's 设置 dialog.
  assert.match(people, /class=\"org-state /);
  assert.doesNotMatch(people, /btn\(text,'edit-staff'/);
  assert.match(read('web/identity/160-events.js'), /staffPermissionFields\(m\.workspace_permissions\)/);
  assert.doesNotMatch(people, /staffOnlyRows/);
  assert.match(people, /'staff-audit'/);
  assert.ok(!portal.includes('员工与权限</h2>'), 'the separate 员工与权限 table is gone');
  assert.match(portal, /customerAccountsHtml/);
  assert.match(boss, /name==='access'\)\{location\.replace\('#staff-team'\)/);
  // The sidebar rules do not depend on which workspace is open.
  assert.doesNotMatch(css.match(/\.pc-sidebar[^{]*\{/g).join('\n'), /data-workspace-scope/);
  // Every workbench folds the same way, including 技术后台 with its four zones.
  assert.match(boss, /technical:\{[^\n]*suppliers[^\n]*upstream[^\n]*pool[^\n]*downstream/);
  assert.match(read('web/identity/160-events.js'), /action==='boss-fold'/);
});
