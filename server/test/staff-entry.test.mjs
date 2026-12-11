import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('an expired staff session goes straight to company sign-in, with no interstitial buttons', () => {
  const portal = read('web/identity/100-staff-portal.js');
  assert.match(portal, /function staffSignIn\(/);
  assert.match(portal, /\/api\/staff\/login\?next=/);
  for (const text of ['切换公司账号', '员工会话已过期']) {
    assert.ok(!portal.includes(text), text);
    assert.ok(!read('web/staff.html').includes(text), text);
  }
  const router = read('web/identity/155-router.js');
  assert.match(router, /staffSignIn\('account'\)/);
  assert.match(router, /staffSignIn\(view\.startsWith\('boss\/'\)\?'owner':'team'\)/);
  assert.ok(!router.includes('if(e.status===401){staff=null;staffLogin();}'), 'no staff page may stop at the sign-in interstitial on a 401');
  assert.ok(!router.includes('me=null;staff=null;staffLogin();host.querySelector'), 'a staff 401 must not sign the customer out of the header');
});

test('company employees see 商务管理 before their first company sign-in', () => {
  assert.match(read('web/identity/080-panel-pages.js'), /me\?\.backoffice\?\.business\|\|me\?\.user\?\.company_employee/);
});

test('the boss page: one open link or one addressed link, both copied at once, one compact page', () => {
  const page = read('web/identity/090-organization.js');
  assert.match(page, /org-people-page/);
  assert.match(page, /生成邀请链接/);
  assert.match(page, /发送邀请邮件/);
  assert.ok(!page.includes('org-steps'));
  assert.match(read('web/identity/160-events.js'), /navigator\.clipboard\.writeText\(made\.url\)/);
});

test('boss sidebar lists 员工管理, 公司 API 用量, 商务工作台 and 财务工作台 together; no tabs in the top bar', () => {
  const nav = read('web/identity/078-boss.js');
  for (const label of ['员工管理', '客户管理', '公司 API 用量', '商务工作台', '财务工作台', '技术后台']) assert.ok(nav.includes(label), label);
  assert.ok(!read('web/identity/090-organization.js').includes('公司员工管理'));
  assert.ok(!read('web/identity/000-core.js').includes('公司员工管理'));
});
