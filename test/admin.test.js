process.env.ADMIN_EMAIL = 'USER1@example.com';
const { test } = require('node:test');
const assert = require('node:assert');
const { newUser } = require('../testkit/helpers');

const DAY = 86400000;
const pay = { plan: 'personal', days: 10, amount: 50, method: 'cash' };

test('admin: access, approve, stack, revoke', async () => {
  const boss = await newUser();
  const u = await newUser();
  await u.get('/admin/users').expect(403);
  const users = (await boss.get('/admin/users').expect(200)).body;
  const { id } = users.find((x) => x.email === 'user2@example.com');

  const start = Date.now();
  const a = (await boss.post(`/admin/users/${id}/approve`).send(pay).expect(200)).body;
  assert.ok(Math.abs(Date.parse(a.paid_until) - start - 10 * DAY) < 5000);
  const b = (await boss.post(`/admin/users/${id}/approve`).send(pay).expect(200)).body;
  assert.strictEqual(Date.parse(b.paid_until) - Date.parse(a.paid_until), 10 * DAY);

  const r = (await boss.post(`/admin/users/${id}/revoke`).expect(200)).body;
  assert.ok(Math.abs(Date.parse(r.paid_until) - Date.now()) < 5000);
  process.env.BILLING_ENABLED = '1';
  for (const path of ['/tasks', '/export/tasks.csv']) await u.get(path).expect(402);
});
