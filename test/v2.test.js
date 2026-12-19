const { test } = require('node:test');
const assert = require('node:assert');
const { newUser, request, app } = require('../testkit/helpers');

test('child rule of 0 blocks, and only admin can set it', async () => {
  const a = await newUser(); const c = await newUser();
  const code = (await a.post('/family').send({})).body.code;
  await c.post('/family/join').send({ code }).expect(201);
  await c.put(`/family/members/${a.id}/rules`).send({ category: 'video', max_minutes: 0 }).expect(403);
  await a.put(`/family/members/${c.id}/rules`).send({ category: 'video', max_minutes: 0 }).expect(200);
  const s = (await c.get('/limits/status')).body.limits[0];
  assert.equal(s.action, 'delay_or_block');
});

test('expired users are blocked when billing is on', async () => {
  const u = await newUser();
  require('../src/db').prepare("UPDATE users SET created_at = '2020-01-01 00:00:00' WHERE id = ?").run(u.id);
  process.env.BILLING_ENABLED = '1';
  await u.get('/tasks').expect(402);
  await u.get('/export/tasks').expect(402);
  delete process.env.BILLING_ENABLED;
});
