// SYSTEM TEST 3 - SECURITY AND LOCKOUT. Runs its OWN copy of server.js (port 3983) with a known Entry password, so the
// lockout only affects that copy: your normal server is never blocked. Reads only; the Entry tab is only logged in to.
// NOT tested: the 30-minute session expiry (it would need a 30-minute wait).
const os = require('os');
const net = require('net');
const test = require('node:test');
const assert = require('node:assert/strict');
const { makePool, startServer, client, rawGet, sleep } = require('./helpers');

const PASSWORD = 'SysTest-Pass-1';
let srv, api, pool;
const asToken = (t) => ({ 'X-Entry-Token': t });
test.before(async () => { pool = makePool(); srv = await startServer({ port: 3983, env: { ENTRY_PASSWORD: PASSWORD } }); api = client(srv.base); });
test.after(async () => { await srv.stop(); await pool.end(); });

test('security headers are on every answer, also on errors and files', async () => {
  for (const url of ['/', '/api/config', '/api/nothing-here', '/react-app.js']) {
    const h = (await api.get(url)).headers;
    assert.equal(h['x-frame-options'], 'DENY', url);
    assert.equal(h['x-content-type-options'], 'nosniff', url);
    const csp = h['content-security-policy'] || '';
    // /api/... answers (also a 404) are data, not pages: the server gives them the stricter default-src 'none', which is fine.
    if (url.startsWith('/api/')) { assert.match(csp, /default-src '(self|none)'/, url); continue; }
    assert.match(csp, /default-src 'self'/, url);
    assert.match(csp, /frame-ancestors 'none'/, url);
    assert.match(csp, /script-src 'self'(;|$)/, url + ' scripts may only come from this server');
  }
});
test('the server cannot be reached from other computers (only from this PC)', async (t) => {
  const lan = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal);
  if (!lan.length) return t.skip('this PC has no network address');
  for (const i of lan) {
    const reached = await new Promise((resolve) => {
      const s = net.connect({ host: i.address, port: srv.port });
      s.setTimeout(3000);
      s.on('connect', () => { s.destroy(); resolve(true); });
      s.on('error', () => resolve(false));
      s.on('timeout', () => { s.destroy(); resolve(false); });
    });
    assert.equal(reached, false, `the server answered on ${i.address}: anyone on the office network could open it (is HOST=0.0.0.0 set in .env?)`);
  }
});
test('project files and secrets are not served as web pages', async () => {
  const paths = ['/.env', '/config.js', '/server.js', '/queries.js', '/ask.js', '/skills.js', '/excel.js', '/package.json', '/node_modules/express/package.json',
    '/vendor/../../package.json', '/vendor/%2e%2e/%2e%2e/.env', '/%2e%2e/config.js', '/..%2fconfig.js', '/public/../.env', '/system/helpers.js', '/create_views.sql'];
  for (const p of paths) {
    const r = await rawGet(srv.port, p);
    assert.ok(!/DB_PASSWORD|DB_USER|module\.exports|ENTRY_PASSWORD|createPool/.test(r.body), `${p} leaked file contents`);
    assert.notEqual(r.status === 200 && !/<div id="root">/.test(r.body) && r.body.length > 0, true, `${p} answered 200 with something that is not the page`);
  }
});
test('Entry: no token, a made-up token or a malformed one is refused on every Entry route', async () => {
  const routes = [['get', '/api/entry/columns?year=2026-27'], ['get', '/api/entry/load?year=2026-27&acaRef=x'], ['post', '/api/entry/add', { year: '2026-27', values: { Job_Code_No: 'ACAPL/999/26-27' } }],
    ['post', '/api/entry/update', {}], ['post', '/api/entry/delete', {}]];
  for (const token of [undefined, '', 'abc', 'a'.repeat(64), "' OR 1=1 --"]) {
    for (const [method, url, body] of routes) {
      const r = await api[method](url, ...(method === 'post' ? [body, token === undefined ? {} : asToken(token)] : [token === undefined ? {} : asToken(token)]));
      assert.equal(r.status, 401, `${method} ${url} with token ${JSON.stringify(token)}`);
      assert.equal(r.json.locked, true);
    }
  }
});
test('Entry: the right password gives a working token, and logging out ends it', async () => {
  const login = await api.post('/api/entry/login', { password: PASSWORD });
  assert.equal(login.status, 200);
  assert.match(login.json.token, /^[0-9a-f]{64}$/);
  assert.equal((await api.get('/api/entry/columns?year=' + encodeURIComponent((await api.get('/api/config')).json.years[0]), asToken(login.json.token))).status, 200);
  assert.equal((await api.post('/api/entry/logout', {}, asToken(login.json.token))).status, 200);
  assert.equal((await api.get('/api/entry/columns?year=2026-27', asToken(login.json.token))).status, 401, 'the token must stop working after logout');
});
test('SQL injection: hostile text in every filter, question and export field changes nothing in MySQL', async () => {
  const before = Number((await pool.query('SELECT COUNT(*) AS n FROM sample'))[0][0].n);
  const evil = ["' OR '1'='1", "'; DROP TABLE sample; --", '" OR ""="', '`; DROP TABLE sample; --', "%' UNION SELECT password FROM mysql.user -- ", "1; DELETE FROM sample", '\\', "x' AND SLEEP(5) -- "];
  for (const e of evil) {
    const f = await api.post('/api/projects', { customer: [e], incharge: [e], year: [e], segment: [e], acaRef: [e], procStatus: [e], amountColumn: e, amountMin: e, expiryFrom: e });
    assert.ok(f.status < 500, 'projects ' + e);
    assert.equal(f.json.count, 0);
    assert.ok(f.ms < 4000, 'a SLEEP() payload must not run: ' + Math.round(f.ms) + ' ms');
    assert.ok((await api.post('/api/options', { customer: [e], year: [e] })).status < 500);
    assert.ok((await api.get('/api/project?year=' + encodeURIComponent(e) + '&acaRef=' + encodeURIComponent(e))).status < 500);
    assert.ok((await api.post('/api/report', { question: e + ' customer and value', fresh: true })).status < 500, 'question ' + e);
    assert.ok((await api.post('/api/export/report', { filters: { customer: [e] }, columns: ['Customer Name', e], group: e, sort: { column: e, dir: e }, limit: e })).status < 500, 'export ' + e);
  }
  assert.equal(Number((await pool.query('SELECT COUNT(*) AS n FROM sample'))[0][0].n), before, 'the table must be unchanged');
});
test('errors never show MySQL details, file paths or stack traces to the browser', async () => {
  const bodies = [
    (await api.post('/api/report', '{ broken json', {})).text,
    (await api.post('/api/entry/login', 'not json')).text,
    (await api.get('/api/project?year=nope&acaRef=nope')).text,
    (await api.post('/api/export/report', { filters: {}, columns: [] })).text,
    (await api.get('/api/does-not-exist')).text,
  ];
  for (const b of bodies) assert.ok(!/ER_[A-Z_]+|at \S+ \(|node_modules|C:\\|\/home\/|mysql2|SELECT |sqlMessage/i.test(b), 'leaked: ' + b.slice(0, 200));
});
test('a request that is too big or broken is a clear 4xx, not a crash', async () => {
  const big = await api.post('/api/report', JSON.stringify({ question: 'x'.repeat(6 * 1024 * 1024) }));
  assert.equal(big.status, 413);
  assert.match(big.json.error, /too big/i);
  const bad = await api.post('/api/report', '{ broken');
  assert.equal(bad.status, 400);
  assert.equal((await api.get('/api/config')).status, 200, 'the server must still answer');
});
// ---- LAST: these block Entry (in this test copy only) ----
test('Entry lockout: 4 wrong passwords = 60 s block, a right password does not get through, a wrong one after the block = 30 minutes', { timeout: 150000 }, async () => {
  const wrong = () => api.post('/api/entry/login', { password: 'definitely wrong' });
  for (let left = 3; left >= 1; left--) {
    const r = await wrong();
    assert.equal(r.status, 401);
    assert.match(r.json.error, new RegExp(`${left} attempt`));
  }
  const fourth = await wrong();
  assert.equal(fourth.status, 429);
  assert.ok(fourth.json.retryAfter > 50 && fourth.json.retryAfter <= 60, 'retryAfter ' + fourth.json.retryAfter);
  const during = await api.post('/api/entry/login', { password: PASSWORD });
  assert.equal(during.status, 429, 'the RIGHT password must also be refused during the block');
  assert.ok((await api.get('/api/entry/lockstatus')).json.retryAfter > 0, 'lockstatus (the countdown after a reload)');
  await sleep(61000);
  const after = await wrong();
  assert.equal(after.status, 429);
  assert.match(after.json.error, /30 minutes/);
  assert.equal(after.json.retryAfter, 1800);
  assert.equal((await api.post('/api/entry/login', { password: PASSWORD })).status, 429, 'still blocked for the full 30 minutes');
});