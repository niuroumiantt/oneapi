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
  assert.equal(router.split("staffSignIn('account')").length - 1 >= 6, true);
  assert.ok(!router.includes('if(e.status===401){staff=null;staffLogin();}'), 'no staff page may stop at the sign-in interstitial on a 401');
  assert.ok(!router.includes('me=null;staff=null;staffLogin();host.querySelector'), 'a staff 401 must not sign the customer out of the header');
});

test('company employees see 商务管理 before their first company sign-in', () => {
  assert.match(read('web/identity/080-panel-pages.js'), /me\?\.backoffice\?\.business\|\|me\?\.user\?\.company_employee/);
});

test('the boss page explains invite, approve, first company sign-in', () => {
  const page = read('web/identity/090-organization.js');
  assert.match(page, /org-steps/);
  assert.match(page, /用公司账号登录一次/);
});
