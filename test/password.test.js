// Change-password (auth.js): the old password is required. Uses a temporary users.json, not yours.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.USERS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'acapl-pass-')), 'users.json');
const express = require('express');
const auth = require('../auth');

let server; let base;
const call = async (p, { token, body } = {}) => {
  const r = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Entry-Token': token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json() };
};
const login = (password) => call('/api/login', { body: { userId: 'ravi', password } });
const change = (token, oldPassword, newPassword) => call('/api/password', { token, body: { oldPassword, newPassword } });

test.before(async () => {
  auth.saveUsers([{ id: 'ravi', name: 'Ravi', role: 'viewer', active: true, hash: auth.hashPassword('first-pass-1') }]);
  const app = express();
  app.use(express.json());
  auth.mount(app);
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => server.close());

test('without a login and without a user ID nothing can be changed', async () => {
  assert.strictEqual((await change('', 'first-pass-1', 'second-pass-2')).status, 400);
  assert.ok(auth.checkPassword('first-pass-1', auth.findUser('ravi').hash));
});

test('from the login box: needs the right ID and old password', async () => {
  const box = (oldPassword, newPassword) => call('/api/password', { body: { userId: 'ravi', oldPassword, newPassword } });
  assert.strictEqual((await box('wrong-pass', 'box-pass-12')).status, 401);
  assert.ok(auth.checkPassword('first-pass-1', auth.findUser('ravi').hash));
  assert.strictEqual((await box('first-pass-1', 'box-pass-12')).status, 200);
  assert.strictEqual((await login('box-pass-12')).status, 200);
  assert.strictEqual((await box('box-pass-12', 'first-pass-1')).status, 200); // back, for the tests below
});

test('a wrong old password, a short or unchanged new one: refused, the password stays', async () => {
  const token = (await login('first-pass-1')).data.token;
  assert.strictEqual((await change(token, 'wrong-pass', 'second-pass-2')).status, 400);
  assert.strictEqual((await change(token, 'first-pass-1', 'short')).status, 400);
  assert.strictEqual((await change(token, 'first-pass-1', 'first-pass-1')).status, 400);
  assert.ok(auth.checkPassword('first-pass-1', auth.findUser('ravi').hash));
});

test('the right old password changes it; other sessions end, this one stays', async () => {
  const here = (await login('first-pass-1')).data.token;
  const other = (await login('first-pass-1')).data.token;
  assert.strictEqual((await change(here, 'first-pass-1', 'second-pass-2')).status, 200);
  assert.ok((await call('/api/me', { token: here })).data.user);
  assert.strictEqual((await call('/api/me', { token: other })).data.user, null);
  assert.strictEqual((await login('first-pass-1')).status, 401);
  assert.strictEqual((await login('second-pass-2')).status, 200);
});

test('4 wrong old passwords block the change, even with the right one', async () => {
  const token = (await login('second-pass-2')).data.token;
  for (let i = 0; i < 4; i++) assert.strictEqual((await change(token, 'nope', 'third-pass-3')).status, 400);
  assert.strictEqual((await change(token, 'second-pass-2', 'third-pass-3')).status, 429);
});

test('wrong old passwords on the login box count like wrong logins: blocked', async () => {
  const box = () => call('/api/password', { body: { userId: 'ravi', oldPassword: 'nope', newPassword: 'whatever-123' } });
  for (let i = 0; i < 3; i++) assert.strictEqual((await box()).status, 401);
  assert.strictEqual((await box()).status, 429);
  assert.strictEqual((await login('second-pass-2')).status, 429);
});
