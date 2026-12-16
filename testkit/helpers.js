process.env.NODE_ENV = 'test';
const request = require('supertest');
const app = require('../src/app');

let n = 0;
// Registers a fresh user and returns a tiny authed client: u.get('/tasks'), u.post('/tasks').send({...})
async function newUser() {
  n += 1;
  const email = `user${n}@example.com`;
  const r = await request(app).post('/auth/register').send({ email, name: `User ${n}`, password: 'supersecret1' });
  const token = r.body.token;
  const authed = (method) => (path) => request(app)[method](path).set('Authorization', `Bearer ${token}`);
  return { email, token, id: r.body.user.id, get: authed('get'), post: authed('post'), put: authed('put'), patch: authed('patch'), del: authed('delete') };
}
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (k) => new Date(Date.now() - k * 86400000).toISOString().slice(0, 10);

module.exports = { app, request, newUser, today, daysAgo };
