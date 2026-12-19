const { test } = require('node:test');
const assert = require('node:assert');
const { newUser, request, app, today } = require('../testkit/helpers');

const csvPost = (u, module, body) => request(app).post(`/import/${module}`).set('Authorization', `Bearer ${u.token}`).set('Content-Type', 'text/csv').send(body);

test('csv export + import round trip, formula safety, validation', async () => {
  const u = await newUser();
  await u.post('/tasks').send({ title: 'Plan, prioritise', notes: 'line1\nline2' });
  await u.post('/tasks').send({ title: '=SUM(1,1)' });

  const exp = await u.get('/export/tasks.csv');
  assert.strictEqual(exp.status, 200);
  assert.match(exp.headers['content-type'], /text\/csv/);
  assert.ok(exp.text.includes("'=SUM(1,1)"));

  // importing the export back changes nothing
  const again = await csvPost(u, 'tasks', exp.text);
  assert.strictEqual(again.body.unchanged, 2);
  assert.strictEqual(again.body.created, 0);

  // editing a row by id updates it; a row without id is created
  const first = (await u.get('/tasks')).body.items.find((t) => t.title.startsWith('Plan'));
  const edited = `id,title,done\n${first.id},Plan better,yes\n,Brand new task,no\n`;
  const res = await csvPost(u, 'tasks', edited);
  assert.strictEqual(res.body.updated, 1);
  assert.strictEqual(res.body.created, 1);
  const t = (await u.get(`/tasks/${first.id}`)).body;
  assert.strictEqual(t.title, 'Plan better');
  assert.strictEqual(t.done, true);

  // bad rows are reported with row numbers, good rows still import
  const mixed = await csvPost(u, 'expenses', 'amount,category,spent_on\n12.5,food,2026-12-01\nabc,food,2026-12-01\n5,transport,not-a-date\n');
  assert.strictEqual(mixed.body.created, 1);
  assert.deepStrictEqual(mixed.body.errors.map((e) => e.row), [3, 4]);

  // can't overwrite another user's row by guessing its id
  const other = await newUser();
  const hijack = await csvPost(other, 'tasks', `id,title\n${first.id},Mine now\n`);
  assert.strictEqual(hijack.body.created, 1);
  assert.strictEqual((await u.get(`/tasks/${first.id}`)).body.title, 'Plan better');

  assert.strictEqual((await u.get('/export/nope.csv')).status, 404);
  assert.strictEqual((await csvPost(u, 'tasks', 'foo,bar\n1,2\n')).status, 400);
});

test('google sheets endpoints fail clearly when not configured', async () => {
  const u = await newUser();
  const st = await u.get('/integrations/sheets/status');
  assert.strictEqual(st.body.connected, false);
  const bad = await u.post('/integrations/sheets/connect').send({ spreadsheet_id: 'x' });
  assert.strictEqual(bad.status, 400);
  const sync = await u.post('/integrations/sheets/sync').send({});
  assert.strictEqual(sync.status, 400); // not connected yet
});

test('insights: weekly summary and tips; coach falls back to rules without an API key', async () => {
  const u = await newUser();
  await u.post('/limits').send({ name: 'Social', category: 'social_media', max_minutes: 10 });
  await u.post('/usage').send({ category: 'social_media', minutes: 30 });
  await u.post('/balance/checkin').send({ scores: { health: 3 } });
  await u.post('/tasks').send({ title: 'Old', due_date: '2020-01-01' });

  const w = await u.get('/insights/weekly');
  assert.strictEqual(w.status, 200);
  assert.strictEqual(w.body.period.to, today());
  assert.ok(w.body.tips.length >= 1);
  assert.ok(w.body.tips.some((t) => /screen limit/.test(t)));
  assert.strictEqual(w.body.tasks.overdue, 1);

  const c = await u.get('/insights/coach');
  assert.strictEqual(c.status, 200);
  assert.strictEqual(c.body.source, 'rules');
});
