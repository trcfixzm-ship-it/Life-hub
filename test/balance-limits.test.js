const { test } = require('node:test');
const assert = require('node:assert');
const { newUser, today } = require('../testkit/helpers');

test('balance: check-in, upsert, report with auto signals and goals', async () => {
  const u = await newUser();
  const bad = await u.post('/balance/checkin').send({ scores: { health: 11 } });
  assert.strictEqual(bad.status, 400);
  assert.strictEqual((await u.post('/balance/checkin').send({ scores: {} })).status, 400);
  assert.strictEqual((await u.post('/balance/checkin').send({ scores: { luck: 5 } })).status, 400);

  const c = await u.post('/balance/checkin').send({ scores: { health: 4, rest: 3, career: 8 } });
  assert.strictEqual(c.status, 201);
  assert.strictEqual(c.body.scores.health, 4);
  await u.post('/balance/checkin').send({ scores: { health: 6 } }); // same week -> updates
  assert.strictEqual((await u.get('/balance/checkins')).body.items[0].scores.health, 6);

  // a finished habit and a finished task feed Health and Career
  const h = (await u.post('/habits').send({ name: 'Walk' })).body;
  await u.post(`/habits/${h.id}/checkin`).send({});
  const t = (await u.post('/tasks').send({ title: 'Ship', due_date: today() })).body;
  await u.patch(`/tasks/${t.id}`).send({ done: true });

  await u.post('/goals').send({ area: 'rest', target_score: 8, description: 'Less doom scrolling' });
  const r = (await u.get('/balance/report?range=week')).body;
  assert.ok(r.areas.health.auto, 'health has an auto score');
  assert.strictEqual(r.areas.career.auto.score, 10);
  assert.strictEqual(typeof r.areas.health.combined, 'number');
  assert.strictEqual(r.weakest[0].area, 'rest');
  assert.strictEqual(r.goals[0].gap, 5);
  assert.strictEqual((await u.get('/balance/report?range=year')).status, 400);
});

test('limits: usage drives ok -> warning -> exceeded, and lowers Rest', async () => {
  const u = await newUser();
  const lim = await u.post('/limits').send({ name: 'Social media', category: 'social_media', max_minutes: 45 });
  assert.strictEqual(lim.status, 201);
  assert.strictEqual((await u.post('/limits').send({ name: 'x', category: 'bad cat', max_minutes: 5 })).status, 400);

  let r = await u.post('/usage').send({ category: 'social_media', minutes: 20 });
  assert.strictEqual(r.body.limits[0].status, 'ok');
  r = await u.post('/usage').send({ category: 'social_media', minutes: 20 }); // 40/45 = 89%
  assert.strictEqual(r.body.limits[0].status, 'warning');
  assert.strictEqual(r.body.limits[0].action, 'notify');
  r = await u.post('/usage').send({ category: 'social_media', minutes: 10 }); // 50/45
  assert.strictEqual(r.body.limits[0].status, 'exceeded');
  assert.strictEqual(r.body.limits[0].action, 'delay_or_block');
  assert.strictEqual(r.body.limits[0].remaining_minutes, 0);

  const s = (await u.get('/limits/status')).body;
  assert.strictEqual(s.limits[0].used_minutes, 50);
  assert.strictEqual(s.limits[0].streak_days, 0);

  assert.strictEqual((await u.post('/usage').send({ category: 'social_media', minutes: 5, date: '2999-01-01' })).status, 400);
  const rest = (await u.get('/balance/report?range=week')).body.areas.rest.auto;
  assert.ok(rest && rest.score < 10, 'exceeding a limit lowers the Rest score');

  const other = await newUser();
  assert.strictEqual((await other.get('/limits/status')).body.limits.length, 0);
});

test('settings: quiet hours validation', async () => {
  const u = await newUser();
  assert.strictEqual((await u.put('/settings').send({ quiet_start: '22:00' })).status, 400);
  const ok = await u.put('/settings').send({ quiet_start: '00:00', quiet_end: '23:59', tz_offset_minutes: 0 });
  assert.strictEqual(ok.status, 200);
  await u.post('/limits').send({ name: 'Video', category: 'video', max_minutes: 60 });
  const s = (await u.get('/limits/status')).body;
  assert.strictEqual(s.quiet_hours.active, true);
  assert.strictEqual(s.limits[0].reason, 'quiet_hours');
  assert.strictEqual(s.limits[0].action, 'delay_or_block');
  assert.strictEqual((await u.put('/settings').send({ quiet_start: '25:00', quiet_end: '06:00' })).status, 400);
});
