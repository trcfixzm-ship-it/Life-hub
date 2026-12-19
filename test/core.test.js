const { test } = require('node:test');
const assert = require('node:assert');
const { newUser, request, app, today, daysAgo } = require('../testkit/helpers');

test('auth: protected routes need a token; account deletion removes data', async () => {
  const res = await request(app).get('/tasks');
  assert.strictEqual(res.status, 401);
  const u = await newUser();
  await u.post('/tasks').send({ title: 'x' });
  const bad = await u.del('/auth/me').send({ password: 'wrongwrong1' });
  assert.strictEqual(bad.status, 401);
  const ok = await u.del('/auth/me').send({ password: 'supersecret1' });
  assert.strictEqual(ok.status, 204);
  const after = await u.get('/tasks');
  assert.strictEqual(after.status, 401); // the old token no longer works
});

test('tasks: CRUD, completion timestamps, filters, user isolation', async () => {
  const a = await newUser(), b = await newUser();
  const c = await a.post('/tasks').send({ title: 'Write report', due_date: today() });
  assert.strictEqual(c.status, 201);
  assert.strictEqual(c.body.done, false);
  assert.strictEqual(c.body.user_id, undefined);

  const done = await a.patch(`/tasks/${c.body.id}`).send({ done: true });
  assert.strictEqual(done.body.done, true);
  assert.ok(done.body.completed_at);
  const undone = await a.patch(`/tasks/${c.body.id}`).send({ done: false });
  assert.strictEqual(undone.body.completed_at, null);

  assert.strictEqual((await a.get('/tasks?done=true')).body.items.length, 0);
  assert.strictEqual((await a.get('/tasks?done=false')).body.items.length, 1);
  assert.strictEqual((await a.get('/tasks?due_before=bad')).status, 400);
  assert.strictEqual((await a.post('/tasks').send({ title: '' })).status, 400);

  // user B cannot see or touch user A's task
  assert.strictEqual((await b.get(`/tasks/${c.body.id}`)).status, 404);
  assert.strictEqual((await b.patch(`/tasks/${c.body.id}`).send({ title: 'hacked' })).status, 404);
  assert.strictEqual((await b.del(`/tasks/${c.body.id}`)).status, 404);
  assert.strictEqual((await b.get('/tasks')).body.items.length, 0);

  assert.strictEqual((await a.del(`/tasks/${c.body.id}`)).status, 204);
});

test('notes: create, search', async () => {
  const u = await newUser();
  await u.post('/notes').send({ title: 'Ideas', body: 'build a personal API' });
  await u.post('/notes').send({ title: 'Groceries', body: '100% oat milk' });
  assert.strictEqual((await u.get('/notes?q=personal')).body.items.length, 1);
  assert.strictEqual((await u.get('/notes?q=%25')).body.items.length, 1); // literal % is escaped, not a wildcard
});

test('expenses, budgets and monthly summary', async () => {
  const u = await newUser();
  await u.put('/budgets').send({ category: 'food', monthly_limit: 100 });
  await u.post('/expenses').send({ amount: 60.5, category: 'Food', note: 'lunch' });
  await u.post('/expenses').send({ amount: 50, category: 'food' });
  await u.post('/expenses').send({ amount: 20, category: 'transport' });
  assert.strictEqual((await u.post('/expenses').send({ amount: -3, category: 'x' })).status, 400);

  const s = await u.get('/expenses/summary');
  assert.strictEqual(s.status, 200);
  assert.strictEqual(s.body.total, 130.5);
  const food = s.body.by_category.find((c) => c.category === 'food');
  assert.strictEqual(food.total, 110.5);
  assert.strictEqual(food.status, 'over');
  assert.deepStrictEqual(s.body.over_budget, ['food']);
  assert.strictEqual((await u.get('/expenses/summary?month=nope')).status, 400);
  assert.strictEqual((await u.get('/expenses?month=' + today().slice(0, 7))).body.items.length, 3);
});

test('habits: check-in, streaks, undo, no future dates', async () => {
  const u = await newUser();
  const h = (await u.post('/habits').send({ name: 'Run' })).body;
  for (const d of [daysAgo(2), daysAgo(1), today()]) {
    assert.strictEqual((await u.post(`/habits/${h.id}/checkin`).send({ date: d })).status, 201);
  }
  const list = (await u.get('/habits')).body.items[0];
  assert.strictEqual(list.current_streak, 3);
  assert.strictEqual(list.done_today, true);
  assert.deepStrictEqual(list.last_7_days.slice(-3), [true, true, true]);

  const undo = await u.del(`/habits/${h.id}/checkin/${today()}`);
  assert.strictEqual(undo.body.done_today, false);
  assert.strictEqual(undo.body.current_streak, 2);

  const future = await u.post(`/habits/${h.id}/checkin`).send({ date: '2999-01-01' });
  assert.strictEqual(future.status, 400);

  const other = await newUser();
  assert.strictEqual((await other.post(`/habits/${h.id}/checkin`).send({})).status, 404);
});
