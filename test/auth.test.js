const { test } = require('node:test');
const assert = require('node:assert');
const { request, app } = require('../testkit/helpers');

const user = { email: 'musonda@example.com', name: 'Musonda', password: 'supersecret1' };
let token;

test('register, duplicate, validation', async () => {
  const res = await request(app).post('/auth/register').send(user);
  assert.strictEqual(res.status, 201);
  assert.ok(res.body.token);
  assert.strictEqual(res.body.user.password_hash, undefined);
  assert.strictEqual((await request(app).post('/auth/register').send(user)).status, 409);
  assert.strictEqual((await request(app).post('/auth/register').send({ email: 'nope', name: 'X', password: '123' })).status, 400);
});

test('login, wrong password, /me', async () => {
  const ok = await request(app).post('/auth/login').send({ email: user.email, password: user.password });
  assert.strictEqual(ok.status, 200);
  token = ok.body.token;
  assert.strictEqual((await request(app).post('/auth/login').send({ email: user.email, password: 'wrongpass1' })).status, 401);
  assert.strictEqual((await request(app).get('/auth/me')).status, 401);
  const me = await request(app).get('/auth/me').set('Authorization', `Bearer ${token}`);
  assert.strictEqual(me.body.user.email, user.email);
});

test('health check and unknown routes', async () => {
  assert.strictEqual((await request(app).get('/health')).status, 200);
  assert.strictEqual((await request(app).get('/nope')).status, 404);
});
