// Everything for the Entry tab: add, change and delete projects.
// Safety rules used here:
//  - Writing is OFF unless ENTRY_PASSWORD is set in .env, and every request must send it.
//  - Table and column names are never taken from the page: the year picks a table from
//    config.js and the columns must be real columns of that table (checked with SHOW COLUMNS).
//  - Values always go to MySQL as "?" placeholders.
//  - Change/delete only happen when EXACTLY ONE row matches the ACA Ref No.
const crypto = require('crypto');
const config = require('./config');

class UserError extends Error {}
const bad = (message) => new UserError(message);
const q = (name) => '`' + String(name).replace(/`/g, '``') + '`';
const refCol = () => q(config.columns.acaRef);

// ---------- Password ----------
const sha = (text) => crypto.createHash('sha256').update(String(text)).digest();
const enabled = () => Boolean(process.env.ENTRY_PASSWORD);
const MAX_FAILS = 3;                                           // wrong passwords allowed
const LOCK_SECONDS = Number(process.env.ENTRY_LOCK_SECONDS) || 60; // lock time after that
let failures = 0;
let lockedUntil = 0;
const secondsLocked = () => Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));

function requireKey(req, res, next) {
  if (!enabled()) {
    return res.status(403).json({ error: 'Entry is switched off. Add ENTRY_PASSWORD=your_password to the .env file, then restart the server.' });
  }
  // The page must come from this same address (blocks other websites from sending requests).
  const origin = req.headers.origin;
  let originHost = '';
  try { originHost = origin ? new URL(origin).host : ''; } catch (e) { originHost = 'invalid'; }
  if (origin && originHost !== req.headers.host) {
    return res.status(403).json({ error: 'Request not allowed.' });
  }
  // While locked, nothing is accepted, not even the right password.
  if (secondsLocked() > 0) {
    return res.status(429).json({ error: 'Too many wrong passwords. Please wait.', retryAfter: secondsLocked() });
  }
  const given = String(req.headers['x-entry-key'] || '');
  if (!crypto.timingSafeEqual(sha(given), sha(process.env.ENTRY_PASSWORD))) {
    failures += 1;
    if (failures >= MAX_FAILS) {
      lockedUntil = Date.now() + LOCK_SECONDS * 1000;
      failures = 0;
      return res.status(429).json({ error: 'Wrong password 3 times.', retryAfter: LOCK_SECONDS });
    }
    return res.status(401).json({ error: `Wrong entry password. ${MAX_FAILS - failures} attempt${MAX_FAILS - failures === 1 ? '' : 's'} left.` });
  }
  failures = 0;
  next();
}

// ---------- Tables and columns ----------
function tableFor(year) {
  const entry = config.yearTables.find((t) => String(t.year) === String(year));
  if (!entry) throw bad('Please choose a valid year.');
  return entry.table;
}

function kindOf(type) {
  const t = String(type).toLowerCase();
  if (/^(tinyint|smallint|mediumint|int|bigint|decimal|numeric|float|double|real)/.test(t)) return 'number';
  if (t === 'date') return 'date';
  if (/^(datetime|timestamp)/.test(t)) return 'datetime';
  if (/text|blob/.test(t)) return 'long';
  const len = t.match(/\((\d+)\)/);
  if (/^(var)?char/.test(t) && len && Number(len[1]) >= 500) return 'long';
  return 'text';
}

async function getColumns(pool, year) {
  const [rows] = await pool.query(`SHOW COLUMNS FROM ${q(tableFor(year))}`);
  return rows
    .filter((r) => !/auto_increment|generated/i.test(r.Extra || '')) // MySQL fills these itself
    .map((r) => ({
      name: r.Field,
      kind: kindOf(r.Type),
      required: r.Field === config.columns.acaRef,
    }));
}

// Checks the values from the form against the real columns and turns them into SQL values.
function clean(columns, values) {
  const byName = new Map(columns.map((c) => [c.name, c]));
  const out = {};
  for (const [name, raw] of Object.entries(values || {})) {
    const col = byName.get(name);
    if (!col) continue; // unknown column names are ignored
    let v = raw === null || raw === undefined ? '' : String(raw).trim();
    if (v === '') { out[name] = null; continue; }
    if (v.length > 10000) throw bad(`"${name}" is too long.`);
    if (col.kind === 'number') {
      if (!Number.isFinite(Number(v))) throw bad(`"${name}" must be a number.`);
      v = Number(v);
    } else if (col.kind === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw bad(`"${name}" must be a date.`);
    } else if (col.kind === 'datetime') {
      v = v.replace('T', ' ');
      if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(v)) throw bad(`"${name}" must be a date and time.`);
    }
    out[name] = v;
  }
  return out;
}

async function countRef(pool, table, ref, exact) {
  const where = exact ? `COALESCE(${refCol()}, '') = ?` : `TRIM(${refCol()}) = TRIM(?)`;
  const [rows] = await pool.query(`SELECT COUNT(*) AS n FROM ${q(table)} WHERE ${where}`, [ref]);
  return Number(rows[0].n);
}

// ---------- Add, change, delete ----------
async function insertProject(pool, year, values) {
  const table = tableFor(year);
  const columns = await getColumns(pool, year);
  const data = clean(columns, values);
  const ref = data[config.columns.acaRef];
  if (!ref) throw bad('ACA Ref No is required.');
  if ((await countRef(pool, table, ref, false)) > 0) throw bad(`${ref} already exists in ${year}. Use a different ACA Ref No, or load it and update it.`);
  const names = Object.keys(data);
  if (names.length === 0) throw bad('Nothing to save.');
  await pool.query(
    `INSERT INTO ${q(table)} (${names.map(q).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
    names.map((n) => data[n])
  );
  console.log(`Entry: added ${ref} to ${table}`);
}

async function mustBeOne(pool, table, oldRef, action) {
  const n = await countRef(pool, table, oldRef, true);
  if (n === 0) throw bad(`${oldRef} was not found (it may have been changed or deleted already).`);
  if (n > 1) throw bad(`${oldRef} appears ${n} times in this year, so it is not safe to ${action} it from here. Fix the duplicate in MySQL first.`);
}

async function updateProject(pool, year, oldRef, values) {
  const table = tableFor(year);
  await mustBeOne(pool, table, oldRef, 'change');
  const columns = await getColumns(pool, year);
  const data = clean(columns, values);
  const newRef = data[config.columns.acaRef];
  if (!newRef) throw bad('ACA Ref No is required.');
  if (newRef.trim() !== String(oldRef).trim() && (await countRef(pool, table, newRef, false)) > 0) {
    throw bad(`${newRef} already exists in ${year}.`);
  }
  const names = Object.keys(data);
  await pool.query(
    `UPDATE ${q(table)} SET ${names.map((n) => q(n) + ' = ?').join(', ')} WHERE COALESCE(${refCol()}, '') = ? LIMIT 1`,
    [...names.map((n) => data[n]), oldRef]
  );
  console.log(`Entry: updated ${oldRef} in ${table}`);
}

async function deleteProject(pool, year, oldRef) {
  const table = tableFor(year);
  await mustBeOne(pool, table, oldRef, 'delete');
  await pool.query(`DELETE FROM ${q(table)} WHERE COALESCE(${refCol()}, '') = ? LIMIT 1`, [oldRef]);
  console.log(`Entry: deleted ${oldRef} from ${table}`);
}

// Plain-words messages for the common MySQL errors (null = not a known one).
function friendlyDbError(err) {
  const hints = {
    ER_TABLEACCESS_DENIED_ERROR: 'The MySQL user in .env is not allowed to change data. In MySQL, give it INSERT, UPDATE and DELETE on the year tables (or set DB_WRITE_USER and DB_WRITE_PASSWORD in .env).',
    ER_DBACCESS_DENIED_ERROR: 'The MySQL user in .env is not allowed to change data.',
    ER_DUP_ENTRY: 'That value already exists and must be unique.',
    ER_BAD_NULL_ERROR: 'A required field was left empty.',
    ER_DATA_TOO_LONG: 'One of the values is too long for its column.',
    ER_TRUNCATED_WRONG_VALUE: 'One of the values is not in the right format.',
    ER_TRUNCATED_WRONG_VALUE_FOR_FIELD: 'One of the values is not in the right format.',
    ER_WARN_DATA_OUT_OF_RANGE: 'One of the numbers is too big or small for its column.',
    WARN_DATA_TRUNCATED: 'One of the values is not allowed for its column.',
    ER_NO_DEFAULT_FOR_FIELD: 'A required field was left empty.',
  };
  return hints[err && err.code] || null;
}

module.exports = { UserError, enabled, secondsLocked, requireKey, getColumns, insertProject, updateProject, deleteProject, friendlyDbError };