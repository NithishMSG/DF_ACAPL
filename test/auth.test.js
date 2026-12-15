// Tests for the login (auth.js): who may reach /api/entry, wrong-password locks, disabled IDs. No database needed.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'acapl-auth-')), 'users.json');
process.env.USERS_FILE = file;
const express = require('express');
const auth = require('../auth');

let server; let base;
const events = []; // what the server would write to the activity log
test.before(async () => {
  const app = express();
  app.use(express.json());
  auth.mount(app, (type, who) => events.push({ type, ...who }));
  app.get('/api/entry/ping', (req, res) => res.json({ ok: true }));
  app.get('/api/projects', (req, res) => res.json({ rows: [] })); // reading stays open
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => server.close());

const call = async (p, { token, body } = {}) => {
  const r = await fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Entry-Token': token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json() };
};
const login = (userId, password) => call('/api/login', { body: { userId, password } });

test('password hashes: right password passes, wrong fails, nothing readable is stored', () => {
  const h = auth.hashPassword('secret-123');
  assert.ok(auth.checkPassword('secret-123', h));
  assert.ok(!auth.checkPassword('secret-124', h));
  assert.ok(!h.includes('secret'));
  assert.ok(!auth.checkPassword('x', 'garbage'));
});

test('without a login: reading works, Entry is refused, nobody is signed in', async () => {
  assert.strictEqual((await call('/api/projects')).status, 200);
  const entry = await call('/api/entry/ping');
  assert.strictEqual(entry.status, 401);
  assert.strictEqual(entry.data.locked, true);
  assert.deepStrictEqual((await call('/api/me')).data, { user: null });
});

test('no users.json yet: login explains how to make the first ID', async () => {
  const r = await login('anyone', 'whatever1');
  assert.strictEqual(r.status, 503);
  assert.match(r.data.error, /add-user\.js/);
});

test('a full ID reaches Entry, /api/me knows it, logout ends it', async () => {
  events.length = 0;
  auth.saveUsers([
    { id: 'Boss', name: 'The Boss', role: 'full', active: true, hash: auth.hashPassword('boss-pass-1') },
    { id: 'viewer1', name: 'Viewer One', role: 'viewer', active: true, hash: auth.hashPassword('view-pass-1') },
    { id: 'old', name: 'Old', role: 'full', active: false, hash: auth.hashPassword('old-pass-1') },
  ]);
  const ok = await login('boss', 'boss-pass-1'); // the ID is not case-sensitive
  assert.strictEqual(ok.status, 200);
  assert.deepStrictEqual(ok.data.user, { id: 'Boss', name: 'The Boss', role: 'full' });
  assert.ok(!JSON.stringify(ok.data).includes('hash'));
  assert.strictEqual((await call('/api/entry/ping', { token: ok.data.token })).status, 200);
  assert.strictEqual((await call('/api/me', { token: ok.data.token })).data.user.role, 'full');
  await call('/api/logout', { token: ok.data.token, body: {} });
  assert.strictEqual((await call('/api/entry/ping', { token: ok.data.token })).status, 401);
  assert.deepStrictEqual(events.map((e) => e.type + ':' + e.id), ['login:Boss', 'logout:Boss']); // the activity log hears about both
  assert.ok(events.every((e) => !JSON.stringify(e).includes('pass')));
});

test('a viewer ID can log in but Entry is refused on the server (403)', async () => {
  const v = await login('viewer1', 'view-pass-1');
  assert.strictEqual(v.status, 200);
  assert.strictEqual(v.data.user.role, 'viewer');
  const r = await call('/api/entry/ping', { token: v.data.token });
  assert.strictEqual(r.status, 403);
  assert.strictEqual((await call('/api/projects', { token: v.data.token })).status, 200);
});

test('a disabled ID cannot log in; an invented token is refused', async () => {
  events.length = 0;
  assert.strictEqual((await login('old', 'old-pass-1')).status, 401);
  assert.deepStrictEqual(events.map((e) => e.type + ':' + e.id), ['login_failed:old']); // a wrong try is logged with the ID typed, never the password
  assert.strictEqual((await call('/api/entry/ping', { token: 'a'.repeat(64) })).status, 401);
});

test('disabling or removing an ID stops a session that is already open', async () => {
  const s = await login('Boss', 'boss-pass-1');
  assert.strictEqual((await call('/api/entry/ping', { token: s.data.token })).status, 200);
  const users = auth.loadUsers().map((u) => (u.id === 'Boss' ? { ...u, active: false } : u));
  auth.saveUsers(users);
  assert.strictEqual((await call('/api/entry/ping', { token: s.data.token })).status, 401);
  auth.saveUsers(users.map((u) => (u.id === 'Boss' ? { ...u, active: true } : u)));
});

test('wrong passwords: 4 tries, then 60 s block (even the right password is refused), lockstatus shows it', async () => {
  const left = [];
  for (let i = 0; i < 3; i++) { const r = await login('Boss', 'nope'); assert.strictEqual(r.status, 401); left.push(r.data.error); }
  assert.match(left[0], /3 attempts left/);
  assert.match(left[2], /1 attempt left/);
  const fourth = await login('Boss', 'nope');
  assert.strictEqual(fourth.status, 429);
  assert.strictEqual(fourth.data.retryAfter, 60);
  assert.strictEqual((await login('Boss', 'boss-pass-1')).status, 429);
  assert.ok((await call('/api/lockstatus')).data.retryAfter > 0);
});