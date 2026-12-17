// Login for the Data Filtering app.
//  - Everybody can READ and EXPORT without logging in.
//  - Only a signed-in ID with role "full" or "admin" can use the Entry tab (add, edit, delete).
//  - Only role "admin" can use the Admin tab (create and manage IDs, see admin.js).
//  - IDs live in users.json (next to server.js). Add / change them with:  node add-user.js
// The password is never stored: only a scrypt hash of it (Node's built-in crypto, no extra package).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const USERS_FILE = process.env.USERS_FILE || path.join(__dirname, 'users.json');
const SESSION_MS = 30 * 60 * 1000;      // a signed-in person is logged out after 30 minutes without use
const MAX_TRIES = 4;                    // wrong passwords allowed in a row
const BLOCK_MS = 60 * 1000;             // then this computer is blocked for 60 seconds
const LONG_BLOCK_MS = 30 * 60 * 1000;   // a wrong password AFTER that first block: blocked for 30 minutes
const ROLES = ['admin', 'full', 'viewer']; // admin = full + manage IDs; full = add / edit / delete projects; viewer = read and export
const canWrite = (role) => role === 'admin' || role === 'full';

// ---------- password hashes ----------
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function checkPassword(password, stored) {
  const [kind, saltHex, hashHex] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !saltHex || !hashHex) return false;
  const want = Buffer.from(hashHex, 'hex');
  const got = crypto.scryptSync(String(password), Buffer.from(saltHex, 'hex'), want.length);
  return crypto.timingSafeEqual(got, want);
}
const DUMMY_HASH = hashPassword('not-a-real-password'); // an unknown ID costs the same time as a known one

// ---------- users.json (re-read whenever the file changes, so no restart is needed) ----------
let cache = { mtime: -1, users: [] };
function loadUsers() {
  try {
    const stat = fs.statSync(USERS_FILE);
    if (stat.mtimeMs !== cache.mtime) {
      const data = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
      cache = { mtime: stat.mtimeMs, users: Array.isArray(data.users) ? data.users : [] };
    }
  } catch (err) {
    cache = { mtime: -1, users: [] }; // no file yet = no IDs yet
  }
  return cache.users;
}
const findUser = (id) => loadUsers().find((u) => String(u.id).toLowerCase() === String(id || '').trim().toLowerCase());
function saveUsers(users) { // written to a temporary file first, so a crash can never leave half a users.json
  const temp = USERS_FILE + '.tmp';
  fs.writeFileSync(temp, JSON.stringify({ users }, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(temp, USERS_FILE);
  cache = { mtime: -1, users: [] };
}
const publicUser = (u) => ({ id: u.id, name: u.name || u.id, role: u.role });

// ---------- sessions and the wrong-password counter (in memory: a restart clears both) ----------
const sessions = new Map();   // secret code -> { id, last }
const attempts = new Map();   // computer address -> { count, until, last, strikes }
const wrongOld = new Map();   // ID -> { count, until }: wrong OLD passwords on the change-password screen

function waitText(seconds) {
  if (seconds < 120) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  return `${Math.ceil(seconds / 60)} minutes`;
}

// The signed-in person behind a request, or null. Disabled / removed / changed IDs stop working at once.
function whoIs(req) {
  const token = req.get('x-entry-token') || '';
  const s = sessions.get(token);
  const now = Date.now();
  if (!s) return null;
  const user = findUser(s.id);
  if (now - s.last > SESSION_MS || !user || user.active === false) { sessions.delete(token); return null; }
  s.last = now;
  return publicUser(user);
}

// Logs an ID out everywhere (after its password was changed). keepToken = the one session that may stay.
function endSessions(id, keepToken) {
  const want = String(id).toLowerCase();
  for (const [token, s] of sessions) { if (token !== keepToken && String(s.id).toLowerCase() === want) sessions.delete(token); }
}

// onEvent(type, { id, name, ip }) is called for 'login', 'login_failed', 'logout', 'password_change' and 'password_failed' (the server writes them to the activity log).
function mount(app, onEvent) {
  const tell = (type, who) => { try { if (onEvent) onEvent(type, who); } catch (err) { /* the log never blocks a login */ } };
  // ID + password from somebody who is not logged in (login, and change password on the login box). Both share ONE
  // wrong-password counter, so neither can be used to get around the block of the other. Returns the user, or null (answered).
  function checkLogin(req, res, id, password, failedEvent) {
    const now = Date.now();
    const who = req.ip;
    const record = attempts.get(who) || { count: 0, until: 0, last: 0, strikes: 0 };
    const refuse = (status, body) => { res.status(status).json(body); return null; };
    if (now - record.last > 10 * 60 * 1000) record.count = 0; // old wrong tries are forgotten
    if (record.until > now) {
      const wait = Math.ceil((record.until - now) / 1000);
      return refuse(429, { error: `Too many wrong passwords. Try again in ${waitText(wait)}.`, retryAfter: wait });
    }
    if (!loadUsers().length) {
      return refuse(503, { error: 'No login IDs exist yet. On the computer that runs the server, open a command window in the DF_ACAPL folder and run:  node add-user.js add yourname' });
    }
    if (!id.trim() || !password) return refuse(400, { error: 'Type the user ID and the password.' });
    const user = findUser(id);
    const good = checkPassword(password, user ? user.hash : DUMMY_HASH) && user && user.active !== false;
    if (!good) {
      tell(failedEvent, { id: id.trim().slice(0, 64) || '(empty)', name: null, ip: req.ip });
      record.last = now;
      attempts.set(who, record);
      if (record.strikes >= 1) { // a wrong password after the first block has ended
        record.until = now + LONG_BLOCK_MS; record.count = 0; record.strikes += 1;
        return refuse(429, { error: 'Wrong ID or password again. Login is blocked for 30 minutes.', retryAfter: LONG_BLOCK_MS / 1000 });
      }
      record.count += 1;
      if (record.count >= MAX_TRIES) {
        record.until = now + BLOCK_MS; record.count = 0; record.strikes = 1;
        return refuse(429, { error: 'Too many wrong passwords.', retryAfter: BLOCK_MS / 1000 });
      }
      const left = MAX_TRIES - record.count;
      return refuse(401, { error: `Wrong ID or password. ${left} attempt${left === 1 ? '' : 's'} left.` });
    }
    attempts.delete(who);
    return user;
  }
  const textOf = (v) => (typeof v === 'string' ? v : '');
  const bodyOf = (req) => (req.body && typeof req.body === 'object' ? req.body : {});
  // Is the new password acceptable? Returns '' or what is wrong with it.
  const newPasswordProblem = (oldPassword, newPassword) => (newPassword.length < 8 || newPassword.length > 200 ? 'The new password must have 8 to 200 characters.'
    : newPassword === oldPassword ? 'The new password must be different from the old one.' : '');
  const storePassword = (user, newPassword) => saveUsers(loadUsers().map((u) => (u.id === user.id ? { ...u, hash: hashPassword(newPassword) } : u)));

  app.post('/api/login', (req, res) => {
    const body = bodyOf(req);
    const user = checkLogin(req, res, textOf(body.userId), textOf(body.password), 'login_failed');
    if (!user) return;
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, { id: user.id, last: Date.now() });
    tell('login', { id: user.id, name: user.name || user.id, ip: req.ip });
    res.json({ token, user: publicUser(user) });
  });

  // Lets the page show the countdown even after it was reloaded during a block.
  app.get('/api/lockstatus', (req, res) => {
    const record = attempts.get(req.ip);
    res.json({ retryAfter: record && record.until > Date.now() ? Math.ceil((record.until - Date.now()) / 1000) : 0 });
  });

  // Who is signed in right now ({ user: null } when nobody). Used when the page is reloaded.
  app.get('/api/me', (req, res) => res.json({ user: whoIs(req) }));

  app.post('/api/logout', (req, res) => {
    const was = whoIs(req);
    if (was) tell('logout', { id: was.id, name: was.name, ip: req.ip });
    sessions.delete(req.get('x-entry-token') || '');
    res.json({ ok: true });
  });

  // CHANGE MY PASSWORD: the old password is always needed. Logged in: 4 wrong old passwords block the change for
  // 30 minutes, so somebody who finds an unlocked PC cannot keep guessing.
  app.post('/api/password', (req, res) => {
    const me = whoIs(req);
    const body = bodyOf(req);
    const oldPassword = textOf(body.oldPassword);
    const newPassword = textOf(body.newPassword);
    if (!me) { // from the login box: the user ID and the OLD password prove who it is
      const user = checkLogin(req, res, textOf(body.userId), oldPassword, 'password_failed');
      if (!user) return;
      const problem = newPasswordProblem(oldPassword, newPassword);
      if (problem) return res.status(400).json({ error: problem });
      storePassword(user, newPassword);
      endSessions(user.id);
      tell('password_change', { id: user.id, name: user.name || user.id, ip: req.ip });
      return res.json({ ok: true });
    }
    const who = { id: me.id, name: me.name, ip: req.ip };
    const now = Date.now();
    const key = me.id.toLowerCase();
    const record = wrongOld.get(key) || { count: 0, until: 0 };
    if (record.until > now) return res.status(429).json({ error: `Too many wrong old passwords. Try again in ${waitText(Math.ceil((record.until - now) / 1000))}.` });
    const user = findUser(me.id);
    if (!checkPassword(oldPassword, user.hash)) {
      tell('password_failed', who);
      record.count += 1;
      if (record.count >= MAX_TRIES) { record.count = 0; record.until = now + LONG_BLOCK_MS; }
      wrongOld.set(key, record);
      const left = MAX_TRIES - record.count;
      return res.status(400).json({ error: record.until > now ? 'The old password is wrong. Password change is blocked for 30 minutes.' : `The old password is wrong. ${left} attempt${left === 1 ? '' : 's'} left.` });
    }
    wrongOld.delete(key);
    const problem = newPasswordProblem(oldPassword, newPassword);
    if (problem) return res.status(400).json({ error: problem });
    storePassword(user, newPassword);
    endSessions(user.id, req.get('x-entry-token')); // logged out everywhere else
    tell('password_change', who);
    res.json({ ok: true });
  });

  // Everything under /api/entry (add, edit, delete) needs a signed-in ID with role "full" or "admin".
  // This is checked HERE, on the server; hiding buttons in the page is only a convenience.
  app.use('/api/entry', (req, res, next) => {
    const user = whoIs(req);
    if (!user) return res.status(401).json({ error: 'Please log in with a full-access ID to use Entry.', locked: true });
    req.user = user; // the routes below write this person into the activity log
    if (!canWrite(user.role)) return res.status(403).json({ error: 'Your ID can read and export only. Log in with a full-access ID to add, edit or delete.' });
    next();
  });
}

module.exports = { mount, currentUser: whoIs, hashPassword, checkPassword, loadUsers, saveUsers, findUser, endSessions, canWrite, USERS_FILE, ROLES, SESSION_MS };