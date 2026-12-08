// Shared by the system tests: the real .env + config.js, a MySQL pool, a way to start your REAL server.js on a spare port
// (each test file gets its own copy, so the server you normally run is never touched), and a small web client.
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
require('dotenv').config({ path: path.join(ROOT, '.env'), quiet: true });
const config = require(path.join(ROOT, 'config'));
const mysql = require('mysql2/promise');

const q = (name) => '`' + String(name).replace(/`/g, '``') + '`';

function makePool(database = process.env.DB_NAME) {
  return mysql.createPool({
    host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, database,
    dateStrings: true, connectionLimit: 4,
  });
}

// Starts `node server.js` in the project folder on `port`. `env` = extra environment (DB_NAME, ENTRY_PASSWORD ...).
// `cfg` = changes to config.js for this run only (the AI is OFF unless asked), e.g. { ai: { enabled: true, url: '...' }, cacheSeconds: 0 }.
async function startServer({ port, env = {}, cfg = { ai: { enabled: false } } } = {}) {
  const child = spawn(process.execPath, ['--require', path.join(__dirname, 'preload.js'), 'server.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', ...env, SYS_CONFIG: JSON.stringify(cfg) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const logs = [];
  const onData = (d) => logs.push(String(d));
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('The server did not start within 45 seconds:\n' + logs.join(''))); }, 45000);
    child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`The server stopped while starting (code ${code}):\n` + logs.join(''))); });
    child.stdout.on('data', () => {
      if (/Connected to MySQL/.test(logs.join(''))) { clearTimeout(timer); child.removeAllListeners('exit'); resolve(); }
    });
  });
  return {
    base: `http://127.0.0.1:${port}`, port, logs, child,
    stop: () => new Promise((resolve) => { if (child.exitCode !== null) return resolve(); child.once('exit', resolve); child.kill(); setTimeout(resolve, 3000); }),
  };
}

// A small web client: every call returns { status, headers, json, text, buf, ms }.
function client(base) {
  async function call(method, url, body, headers = {}) {
    const started = performance.now();
    const hasBody = body !== undefined;
    const res = await fetch(base + url, {
      method,
      headers: hasBody ? { 'Content-Type': 'application/json', ...headers } : headers,
      body: hasBody ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    });
    const buf = Buffer.from(await res.arrayBuffer());
    const text = buf.toString('utf8');
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* not JSON (a file, or a page) */ }
    return { status: res.status, headers: Object.fromEntries(res.headers), json, text, buf, ms: performance.now() - started };
  }
  return { get: (u, h) => call('GET', u, undefined, h), post: (u, b, h) => call('POST', u, b, h) };
}

// GET with the path exactly as written (fetch would tidy "../" away).
const rawGet = (port, rawPath) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path: rawPath, method: 'GET' }, (res) => {
    let body = '';
    res.on('data', (d) => { body += d; });
    res.on('end', () => resolve({ status: res.statusCode, body }));
  });
  req.on('error', reject);
  req.end();
});

// A stand-in for Ollama. handler(req, res, bodyText). Returns { url, close }.
function fakeOllama(handler) {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => handler(req, res, body));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done) => { if (server.closeAllConnections) server.closeAllConnections(); server.close(done); }),
  })));
}

// Reads one file of an .xlsx (zip) Buffer by name.
function zipEntry(buf, wanted) {
  let at = 0;
  while ((at = buf.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), at)) !== -1) {
    const method = buf.readUInt16LE(at + 8);
    const size = buf.readUInt32LE(at + 18);
    const nameLen = buf.readUInt16LE(at + 26);
    const extraLen = buf.readUInt16LE(at + 28);
    const name = buf.toString('utf8', at + 30, at + 30 + nameLen);
    const start = at + 30 + nameLen + extraLen;
    if (name === wanted) { const raw = buf.subarray(start, start + size); return (method === 8 ? zlib.inflateRawSync(raw) : raw).toString('utf8'); }
    at = start + size;
  }
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
module.exports = { ROOT, config, q, makePool, startServer, client, rawGet, fakeOllama, zipEntry, sleep };
