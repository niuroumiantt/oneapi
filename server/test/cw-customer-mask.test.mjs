import test from 'node:test';
import assert from 'node:assert/strict';
import { maskCustomerIdentity } from '../src/cw-partners.mjs';

test('VIP customer labels hide real names and full contact details', () => {
  assert.deepEqual(maskCustomerIdentity({ user_id: 'abc12345xyz', email: 'larry@glocalstorage.com' }), {
    user_id: 'abc12345xyz',
    label: 'larry@***',
    hint: '邮箱',
  });
  assert.deepEqual(maskCustomerIdentity({ user_id: 'u1', phone_last_four: '5678' }), {
    user_id: 'u1',
    label: '****5678',
    hint: '手机',
  });
  assert.deepEqual(maskCustomerIdentity({ user_id: 'phoneuser', email: 'p_x@semifly.local', phone_only: true }), {
    user_id: 'phoneuser',
    label: '用户 · phoneuse',
    hint: '账号',
  });
  assert.doesNotMatch(maskCustomerIdentity({ user_id: 'x', email: 'niurou@example.com' }).label, /example\.com|牛肉|niurou@example/);
});
