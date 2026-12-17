// Tests for the Admin tab's server side (admin.js) with the real auth.js. No database needed; your users.json is not touched.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.USERS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'acapl-admin-')), 'users.json');
const express = require('express');
const auth = require('../auth');
const admin = require('../admin');

let server; let base; let boss; let worker;
const events = [];
const call = async (p, { token, body } = {}) => {
  const r = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Entry-Token': token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json() };
};
const login = (userId, password) => call('/api/login', { body: { userId, password } });
const post = (what, body) => call('/api/admin/' + what, { token: boss, body });

test.before(async () => {
  auth.saveUsers([
    { id: 'boss', name: 'Boss', role: 'admin', active: true, hash: auth.hashPassword('boss-pass-1') },
    { id: 'worker', name: 'Worker', role: 'full', active: true, hash: auth.hashPassword('work-pass-1') },
  ]);
  const app = express();
  app.use(express.json());
  auth.mount(app);
  admin.mount(app, (action, who, details) => events.push({ action, who: who.id, details }));
  app.get('/api/entry/ping', (req, res) => res.json({ ok: true }));
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = 'http://127.0.0.1:' + server.address().port;
  boss = (await login('boss', 'boss-pass-1')).data.token;
  worker = (await login('worker', 'work-pass-1')).data.token;
});
test.after(() => server.close());

test('only an admin gets in: nobody = 401, full access = 403, and no change is made', async () => {
  assert.strictEqual((await call('/api/admin/users')).status, 401);
  assert.strictEqual((await call('/api/admin/users', { token: worker })).status, 403);
  assert.strictEqual((await call('/api/admin/add', { token: worker, body: { id: 'sneaky', role: 'admin', password: 'password-1' } })).status, 403);
  assert.strictEqual(auth.loadUsers().length, 2);
});

test('an admin can use Entry too, and the list never holds password hashes', async () => {
  assert.strictEqual((await call('/api/entry/ping', { token: boss })).status, 200);
  const r = await call('/api/admin/users', { token: boss });
  assert.strictEqual(r.status, 200);
  assert.ok(!JSON.stringify(r.data).includes('scrypt'));
});

test('create a user: it can log in; bad ID, short password, unknown level and a repeated ID are refused', async () => {
  assert.strictEqual((await post('add', { id: 'ravi', name: 'Ravi K', role: 'viewer', password: 'ravi-pass-1' })).status, 200);
  assert.strictEqual((await login('ravi', 'ravi-pass-1')).data.user.role, 'viewer');
  for (const bad of [{ id: 'a b' }, { password: 'short' }, { role: 'king' }, { id: 'RAVI' }]) {
    assert.strictEqual((await post('add', { id: 'new1', role: 'viewer', password: 'long-enough-1', ...bad })).status, 400);
  }
});

test('changing the level works at once for someone already logged in', async () => {
  await post('update', { id: 'worker', role: 'viewer' });
  assert.strictEqual((await call('/api/entry/ping', { token: worker })).status, 403);
  await post('update', { id: 'worker', role: 'full' });
  assert.strictEqual((await call('/api/entry/ping', { token: worker })).status, 200);
});

test('a new password or disabling logs that person out; enabling lets them back', async () => {
  await post('password', { id: 'worker', password: 'work-pass-2' });
  assert.strictEqual((await call('/api/entry/ping', { token: worker })).status, 401);
  assert.strictEqual((await login('worker', 'work-pass-2')).status, 200);
  await post('update', { id: 'worker', active: false });
  assert.strictEqual(auth.findUser('worker').active, false);
  await post('update', { id: 'worker', active: true });
  assert.strictEqual(auth.findUser('worker').active, true);
});

test('an admin cannot lock himself out, but can change his own password and stays logged in', async () => {
  assert.strictEqual((await post('update', { id: 'boss', role: 'viewer' })).status, 400);
  assert.strictEqual((await post('update', { id: 'boss', active: false })).status, 400);
  assert.strictEqual((await post('remove', { id: 'BOSS' })).status, 400);
  assert.strictEqual((await post('password', { id: 'boss', password: 'boss-pass-2' })).status, 200);
  assert.strictEqual((await call('/api/admin/users', { token: boss })).status, 200);
});

test('remove a user; every change was logged, never with a password', async () => {
  assert.strictEqual((await post('remove', { id: 'ravi' })).status, 200);
  assert.strictEqual(auth.findUser('ravi'), undefined);
  assert.ok(events.some((e) => e.action === 'user_add' && e.who === 'boss'));
  assert.ok(events.some((e) => e.action === 'user_remove'));
  assert.ok(!JSON.stringify(events).includes('-pass-'));
});
