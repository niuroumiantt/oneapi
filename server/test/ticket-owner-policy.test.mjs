import test from 'node:test';
import assert from 'node:assert/strict';
import { ticketScope, preferredTicketOwner } from '../src/staff-policy.mjs';

test('ticketScope unions CRM owner and VIP partner owner', () => {
  const sql = ticketScope('t', '$1', '$2');
  assert.match(sql, /customers scope_customer/);
  assert.match(sql, /cw_partners scope_vip/);
  assert.match(sql, /scope_vip\.owner_subject=\$2/);
  assert.match(sql, /scope_customer\.owner_subject=\$2/);
  assert.match(sql, /scope_vip\.status<>'suspended'/);
});

test('preferredTicketOwner prefers VIP manager then CRM', async () => {
  const calls = [];
  const db = {
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('cw_partners')) {
        return { rows: [{ owner_subject: 'vip-owner' }] };
      }
      return { rows: [{ owner_subject: 'crm-owner' }] };
    }
  };
  assert.equal(await preferredTicketOwner(db, 'user-1'), 'vip-owner');
  assert.equal(calls.length, 1);

  const crmOnly = {
    query: async (sql) => {
      if (sql.includes('cw_partners')) return { rows: [] };
      return { rows: [{ owner_subject: 'crm-owner' }] };
    }
  };
  assert.equal(await preferredTicketOwner(crmOnly, 'user-2'), 'crm-owner');

  const none = {
    query: async () => ({ rows: [] })
  };
  assert.equal(await preferredTicketOwner(none, 'user-3'), null);
});
