#!/usr/bin/env node
// Builds the TRAINING DATA: thousands of (question -> filled form) pairs.
//
//   node make_dataset.js                                   -> data/train.jsonl, data/val.jsonl, data/test.jsonl  (safe: made-up names only)
//   node make_dataset.js --n 4000 --seed 11                -> a smaller / different set
//   node make_dataset.js --real real_examples.jsonl        -> adds YOUR real questions (see TRAINING_GUIDE.md), 20% are kept for testing
//   node make_dataset.js --test-only --names names.local.json --config config.shared.json --no-synthetic --out data_local
//                                                          -> a TEST set that uses your REAL names. Stays on your PC: never upload data_local.
//
// Every question is built FROM a form, so the answer (label) is exact by construction, not guessed. Questions get spelling mistakes,
// short forms, different word orders and several conditions at once. Names are copied into the form exactly as they were typed.
'use strict';
const fs = require('fs');
const path = require('path');
const { buildPrompt, emptyForm, formJson } = require('./prompt');

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf('--' + name); if (i < 0) return def; const v = argv[i + 1]; return v === undefined || v.startsWith('--') ? true : v; };
const N = Number(opt('n', 8000));
const SEED = Number(opt('seed', 7));
const OUT = String(opt('out', 'data'));
const NAMES_FILE = opt('names', null);
const CONFIG_FILE = opt('config', null);
const REAL_FILE = opt('real', null);
const TEST_ONLY = opt('test-only', false) === true;
const NO_SYN = opt('no-synthetic', false) === true;
const EXPORT_Q = opt('export-questions', null); // writes a plain list of questions + answers (jsonl and csv) and stops
const EXTRA_FILE = opt('extra', null);          // adds questions written like real_examples.jsonl, as ordinary training data

// ---------- random numbers (same seed = same data) ----------
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rnd = mulberry32(SEED);
const chance = (p) => rnd() < p;
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const wpick = (pairs) => { const total = pairs.reduce((t, p) => t + p[1], 0); let x = rnd() * total; for (const [v, w] of pairs) { x -= w; if (x < 0) return v; } return pairs[pairs.length - 1][0]; };
const shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const sample = (arr, n) => shuffle(arr).slice(0, n);
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

// ---------- dates ----------
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monthStart = (y, m) => new Date(y, m, 1);
const monthEnd = (y, m) => new Date(y, m + 1, 0);
const fyLabel = (startYear) => `${startYear}-${pad((startYear + 1) % 100)}`;

// ---------- names ----------
const DEFAULT_COLUMNS = ['Job_Code_No', 'Project Manager', 'Customer Name', 'Segment', 'Order Amt.', 'Billed Amt.', 'Un-Billed Amt.', 'Due Date', 'Procurement Status'];
const DEFAULT_STATUSES = ['Not set', 'Completed', 'ORDER CANCELLED', 'In progress'];
const DEFAULT_SEGMENTS = ['Power', 'Steel', 'Oil and Gas', 'Cement', 'Mining', 'Water', 'Chemicals', 'Railways', 'Infrastructure', 'Fertilizers', 'Paper', 'Refinery'];

function syntheticCustomers(n) {
  const pre = ['VANTRA', 'KELMAR', 'DORVIK', 'ZENTAL', 'MORAVA', 'TILVEN', 'QUORAL', 'BRENTA', 'SOLVIK', 'NARDEN', 'PELIOR', 'CASTRA', 'LUMEN', 'OSTREL', 'FARNEX', 'HELVIN', 'JORMA', 'KESTRA', 'ULTRAN', 'ZAVIRA', 'MIRANTA', 'BELCO', 'TAVERN', 'RUNDAL', 'KOVEX', 'ASTRIM', 'PENVOR', 'GALDEN', 'SIRTEC', 'YARLEN'];
  const kind = ['STEEL', 'POWER', 'CEMENT', 'CHEMICALS', 'ENGINEERING', 'INDUSTRIES', 'INFRA', 'ENERGY', 'METALS', 'PAPER MILLS', 'FERTILIZERS', 'REFINERY', 'MINING', 'ALLOYS', 'TEXTILES'];
  const suf = ['LIMITED', 'PVT LTD', 'LTD', 'INDIA LIMITED', '', 'LIMITED'];
  const out = new Set();
  let guard = 0;
  while (out.size < n && guard++ < n * 20) out.add([pick(pre), ...(chance(0.15) ? [pick(pre)] : []), pick(kind), pick(suf)].filter(Boolean).join(' '));
  return [...out];
}
function syntheticManagers(n) {
  const first = ['RAVI', 'ANIL', 'SUNIL', 'MEERA', 'KAVITHA', 'SURESH', 'RAJESH', 'PRIYA', 'ARUN', 'DEEPA', 'MANOJ', 'LAKSHMI', 'VIKRAM', 'NEHA', 'SANJAY', 'ANITA', 'KARTHIK', 'SELVAM', 'PRAKASH', 'GEETHA', 'NAVEEN', 'ROHINI', 'DINESH', 'USHA'];
  const last = ['KUMAR', 'SHARMA', 'REDDY', 'NAIR', 'IYER', 'PATEL', 'SINGH', 'RAO', 'MENON', 'DAS', 'JOSHI', 'MISHRA', 'PILLAI', 'VERMA', 'GUPTA', 'G', 'M', 'S', 'R', 'K'];
  const out = new Set();
  let guard = 0;
  while (out.size < n && guard++ < n * 20) out.add(`${pick(first)} ${pick(last)}`);
  return [...out];
}
function syntheticJobCodes(n) {
  const out = new Set();
  while (out.size < n) { const yy = int(14, 27); out.add(`ACAPL/${int(1, 450)}/${yy}-${yy + 1}`); }
  return [...out];
}

function loadNames() {
  let f = {};
  if (NAMES_FILE) f = JSON.parse(fs.readFileSync(NAMES_FILE, 'utf8'));
  let c = {};
  if (CONFIG_FILE) c = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  const names = {
    customers: f.customers || [], managers: f.managers || [], segments: f.segments || [], jobCodes: f.jobCodes || [],
    statuses: c.statuses || f.statuses || DEFAULT_STATUSES, columns: c.columns || f.columns || DEFAULT_COLUMNS,
  };
  if (!NO_SYN) {
    if (names.customers.length < 40) names.customers = [...new Set([...names.customers, ...syntheticCustomers(160)])];
    if (names.managers.length < 25) names.managers = [...new Set([...names.managers, ...syntheticManagers(80)])];
    if (names.jobCodes.length < 40) names.jobCodes = [...new Set([...names.jobCodes, ...syntheticJobCodes(200)])];
    if (names.segments.length < 6) names.segments = [...new Set([...names.segments, ...DEFAULT_SEGMENTS])];
  }
  ['customers', 'managers', 'segments', 'jobCodes'].forEach((k) => { if (!names[k].length) throw new Error(`names file has no "${k}" and --no-synthetic was used`); });
  return names;
}
const NAMES = loadNames();

// ---------- spelling mistakes ----------
const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const NEAR = {};
ROWS.forEach((row, r) => [...row].forEach((ch, i) => { NEAR[ch] = [row[i - 1], row[i + 1], (ROWS[r - 1] || '')[i], (ROWS[r + 1] || '')[i]].filter(Boolean); }));
function typoWord(w) {
  if (w.length < 4 || /[^A-Za-z]/.test(w)) return w;
  const i = int(1, w.length - 2);
  const op = wpick([['swap', 30], ['drop', 30], ['double', 15], ['near', 25]]);
  if (op === 'swap') return w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2);
  if (op === 'drop') return w.slice(0, i) + w.slice(i + 1);
  if (op === 'double') return w.slice(0, i) + w[i] + w.slice(i);
  const near = NEAR[w[i].toLowerCase()];
  return near && near.length ? w.slice(0, i) + pick(near) + w.slice(i + 1) : w;
}
function typoText(text) {
  const words = text.split(' ');
  const ok = words.map((w, i) => (w.length >= 4 && !/[^A-Za-z]/.test(w) ? i : -1)).filter((i) => i >= 0);
  if (!ok.length) return text;
  const i = pick(ok);
  words[i] = typoWord(words[i]);
  return words.join(' ');
}
const P_NAME_TYPO = 0.18; // a typed name / status / column word has a spelling mistake

// ---------- typed forms of names (how a person really writes them) ----------
const caseOf = (s) => wpick([[s.toLowerCase(), 55], [s, 20], [s.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase()), 25]]);
const maybeTypo = (s) => (chance(P_NAME_TYPO) ? typoText(s) : s);
function typedCustomer(full) {
  const words = full.split(/\s+/);
  const core = words.filter((w) => !/^(LIMITED|LTD|PVT|PRIVATE|INDIA|THE)$/i.test(w));
  const base = wpick([[full, 25], [core.join(' ') || full, 25], [words[0], 30], [words.slice(0, 2).join(' '), 20]]);
  return maybeTypo(caseOf(base));
}
function typedManager(full) {
  const words = full.split(/\s+/);
  const base = wpick([[full, 35], [words[0], 50], [words[words.length - 1].length > 2 ? words[words.length - 1] : words[0], 15]]);
  return maybeTypo(caseOf(base));
}
const typedJob = (code) => (chance(0.3) ? code.toLowerCase() : code);
const typedSegment = (s) => maybeTypo(caseOf(s));

const STATUS_WORDS = {
  completed: ['completed', 'complete', 'done', 'finished', 'closed'],
  'in progress': ['in progress', 'inprogress', 'ongoing', 'running', 'wip', 'in-progress'],
  'not set': ['not set', 'not started', 'no status'],
  'order cancelled': ['cancelled', 'canceled', 'order cancelled', 'cancelled orders'],
};
function typedStatus(name) {
  const low = name.toLowerCase();
  return maybeTypo(pick(STATUS_WORDS[low] || [low]));
}

// words for the columns (the form keeps the person's own words)
const COLS = {
  customer: ['customer', 'customers', 'customer name', 'client', 'company'],
  manager: ['manager', 'project manager', 'incharge', 'pm', 'manager name'],
  value: ['value', 'order value', 'po value', 'order amt', 'amount', 'order amount'],
  billed: ['billed', 'billed amt', 'billed amount', 'billed value'],
  unbilled: ['unbilled', 'un-billed', 'unbilled amt', 'unbilled value', 'un billed'],
  status: ['status', 'procurement status'],
  due: ['due date', 'po expiry date', 'expiry date', 'expiry', 'po expiry'],
  segment: ['segment', 'sector'],
  job: ['job code', 'job code no', 'aca ref no', 'job-code no'],
};
const typedCol = (key) => maybeTypo(pick(COLS[key]));
const LABEL_RX = { customer: /customer|client|company/i, manager: /manager|incharge/i, value: /^(?!.*bill).*(order|value|amt|amount)/i, billed: /^(?!.*un).*bill/i, unbilled: /un.?bill/i, status: /status/i, due: /due|expiry/i, segment: /segment/i, job: /job|ref/i };
const labelFor = (key) => NAMES.columns.find((c) => LABEL_RX[key].test(c)) || key;

// ---------- amounts ----------
function amount() {
  const kind = wpick([['lakh', 45], ['crore', 25], ['k', 12], ['plain', 18]]);
  if (kind === 'lakh') { const n = pick([1, 2, 2.5, 3, 4, 5, 7.5, 10, 12, 15, 20, 25, 30, 40, 50, 75, 90]); return { v: Math.round(n * 1e5), text: `${n} ${pick(['lakh', 'lakhs', 'lac', 'l'])}`.replace(/ l$/, 'l') }; }
  if (kind === 'crore') { const n = pick([0.5, 1, 1.5, 2, 2.5, 3, 5, 7, 10, 25, 50]); return { v: Math.round(n * 1e7), text: `${n} ${pick(['crore', 'crores', 'cr'])}` }; }
  if (kind === 'k') { const n = pick([5, 10, 25, 50, 75, 100, 500]); return { v: n * 1000, text: `${n}${pick(['k', ' thousand'])}` }; }
  const n = pick([10000, 25000, 50000, 100000, 250000, 500000, 750000, 1000000, 2500000, 5000000]);
  return { v: n, text: chance(0.4) ? n.toLocaleString('en-IN') : String(n) };
}

// ---------- tokens: { s: text, fixed: true = a value that is copied into the form (never spelled wrong on purpose here) } ----------
const T = (s) => s.split(' ').filter(Boolean).map((x) => ({ s: x, fixed: false }));
const F = (s) => [{ s, fixed: true }];
const COMMA = { s: ',', fixed: true, glue: true };
const flat = (...parts) => parts.flat();
function joinList(items, andWord) { // [F(a), F(b), F(c)] -> a, b and c
  const out = [];
  items.forEach((it, i) => {
    if (i > 0) out.push(...(i === items.length - 1 ? T(andWord) : [COMMA]));
    out.push(...it);
  });
  return out;
}

// ---------- one condition at a time. Each one fills the form and returns the words of the question ----------
function nameList(pool, typed, n) { return sample(pool, n).map(typed); }
const uniqueLower = (arr) => { const seen = new Set(); return arr.filter((x) => { const k = x.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); };

const CONDITIONS = {
  customer(ctx) {
    const list = uniqueLower(nameList(NAMES.customers, typedCustomer, wpick([[1, 70], [2, 25], [3, 5]])));
    ctx.form.customers = list;
    return flat(T(pick(['of', 'for', 'of customer', 'for customer', 'customer', 'from', 'of client', 'for company'])), joinList(list.map(F), pick(['and', 'or', 'and'])), chance(0.2) ? T('projects') : []);
  },
  manager(ctx) {
    const list = uniqueLower(nameList(NAMES.managers, typedManager, wpick([[1, 80], [2, 20]])));
    ctx.form.managers = list;
    return flat(T(pick(['manager', 'pm', 'by', 'managed by', 'under', 'incharge', 'project manager', 'handled by', 'of manager'])), joinList(list.map(F), 'and'));
  },
  job(ctx) {
    const list = sample(NAMES.jobCodes, wpick([[1, 80], [2, 20]])).map(typedJob);
    ctx.form.job_codes = list;
    return flat(T(pick(['job code', 'aca ref no', 'ref', 'po', 'job', 'project'])), joinList(list.map(F), 'and'));
  },
  status(ctx) {
    const have = NAMES.statuses.map((s) => s.toLowerCase());
    const style = wpick([['direct', 70], ['pending', 14], ['notcancel', 8], ['notcomplete', 8]]);
    if (style === 'pending' && have.includes('in progress') && have.includes('not set')) {
      ctx.form.statuses = ['in progress', 'not set']; ctx.meta.derived.add('statuses');
      return T(pick(['pending', 'pending projects', 'yet to complete', 'not yet done']));
    }
    if (style === 'notcomplete' && have.includes('completed')) {
      ctx.form.statuses = NAMES.statuses.filter((s) => /^(in progress|not set)$/i.test(s)).map((s) => s.toLowerCase()); ctx.meta.derived.add('statuses');
      return T(pick(['not completed', 'not yet completed', 'incomplete']));
    }
    if (style === 'notcancel' && have.some((s) => /cancel/.test(s))) {
      ctx.form.statuses = NAMES.statuses.filter((s) => !/cancel/i.test(s)).map((s) => s.toLowerCase()); ctx.meta.derived.add('statuses');
      return T(pick(['not cancelled', 'live orders', 'running orders', 'non cancelled']));
    }
    const list = uniqueLower(sample(NAMES.statuses, wpick([[1, 80], [2, 20]])).map(typedStatus));
    ctx.form.statuses = list;
    return flat(T(pick(['', 'status', 'with status', 'that are', 'which are', 'status is']).trim()), joinList(list.map(F), pick(['and', 'or'])));
  },
  year(ctx) {
    const style = wpick([['one', 60], ['two', 12], ['thisfy', 14], ['lastfy', 14]]);
    const today = ctx.today;
    const fy = today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
    if (style === 'thisfy') { ctx.form.years = [fyLabel(fy)]; ctx.meta.derived.add('years'); return T(pick(['this financial year', 'this fy', 'current fy', 'current financial year'])); }
    if (style === 'lastfy') { ctx.form.years = [fyLabel(fy - 1)]; ctx.meta.derived.add('years'); return T(pick(['last financial year', 'last fy', 'previous fy', 'previous financial year'])); }
    const first = int(2015, 2027);
    const years = style === 'two' ? [first, first + 1] : [first];
    ctx.form.years = years.map(fyLabel);
    const writeYear = (y) => pick([fyLabel(y), `${y}-${y + 1}`, `fy ${fyLabel(y)}`, fyLabel(y)]);
    return flat(T(pick(['in', 'for', 'year', 'fy', 'financial year', ''])), joinList(years.map((y) => F(writeYear(y))), 'and'));
  },
  segment(ctx) {
    const list = uniqueLower(sample(NAMES.segments, wpick([[1, 85], [2, 15]])).map(typedSegment));
    ctx.form.segments = list;
    const words = joinList(list.map(F), 'and');
    return chance(0.5) ? flat(T(pick(['segment', 'sector', 'in segment', 'in sector', 'in'])), words) : flat(words, T(pick(['segment', 'sector', 'projects'])));
  },
  amount(ctx) {
    const key = wpick([['value', 50], ['billed', 25], ['unbilled', 25]]);
    ctx.form.amount_column = key;
    const word = typedCol(key);
    const style = wpick([['min', 40], ['max', 35], ['between', 25]]);
    const lead = chance(0.4) ? T(pick(['with', 'where', 'having'])) : [];
    if (style === 'between') {
      let a = amount(); let b = amount();
      if (a.v === b.v) b = { v: a.v * 2, text: `${a.v * 2}` };
      if (a.v > b.v) [a, b] = [b, a];
      ctx.form.amount_min = a.v; ctx.form.amount_max = b.v;
      return flat(lead, F(word), T(pick(['between', 'from', 'is between'])), F(a.text), T(pick(['and', 'to'])), F(b.text));
    }
    const a = amount();
    if (style === 'min') { ctx.form.amount_min = a.v; return flat(lead, F(word), T(pick(['above', 'more than', 'over', 'greater than', 'exceeding', 'at least', 'minimum', 'is above', '>'])), F(a.text)); }
    ctx.form.amount_max = a.v;
    return flat(lead, F(word), T(pick(['below', 'under', 'less than', 'up to', 'upto', 'at most', 'maximum', 'is below', 'not more than', '<'])), F(a.text));
  },
  date(ctx) {
    const t = ctx.today;
    const y = t.getFullYear(); const m = t.getMonth();
    const style = wpick([['nextmonth', 14], ['thismonth', 10], ['lastmonth', 6], ['thisyear', 10], ['nextyear', 5], ['overdue', 10], ['nextdays', 12], ['before', 7], ['after', 7], ['between', 8], ['monthyear', 11]]);
    const lead = T(pick(['expiring', 'due', 'po expiry', 'expiry date', 'due date', 'ending', 'expires', 'expiring in', 'due in']));
    const set = (a, b) => { ctx.form.due_from = a ? ymd(a) : ''; ctx.form.due_to = b ? ymd(b) : ''; };
    const dateText = (d) => pick([`${d.getDate()} ${pick([MONTHS[d.getMonth()], MONTHS[d.getMonth()].slice(0, 3)])} ${d.getFullYear()}`, `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`, ymd(d), `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`]);
    if (style === 'nextmonth') { set(monthStart(y, m + 1), monthEnd(y, m + 1)); return flat(lead, T('next month')); }
    if (style === 'thismonth') { set(monthStart(y, m), monthEnd(y, m)); return flat(lead, T('this month')); }
    if (style === 'lastmonth') { set(monthStart(y, m - 1), monthEnd(y, m - 1)); return flat(lead, T('last month')); }
    if (style === 'thisyear') { set(new Date(y, 0, 1), new Date(y, 11, 31)); return flat(lead, T(pick(['this year', 'in this year']))); }
    if (style === 'nextyear') { set(new Date(y + 1, 0, 1), new Date(y + 1, 11, 31)); return flat(lead, T('next year')); }
    if (style === 'overdue') { set(null, addDays(t, -1)); return T(pick(['overdue', 'already expired', 'lapsed', 'expired', 'past due'])); }
    if (style === 'nextdays') { const n = pick([7, 10, 15, 30, 45, 60, 90]); set(t, addDays(t, n)); return flat(lead, T('in the next'), F(String(n)), T('days')); }
    if (style === 'before') { const d = addDays(t, int(-200, 400)); set(null, d); return flat(lead, T(pick(['before', 'by', 'until', 'on or before'])), F(dateText(d))); }
    if (style === 'after') { const d = addDays(t, int(-200, 400)); set(d, null); return flat(lead, T(pick(['after', 'from', 'since', 'on or after'])), F(dateText(d))); }
    if (style === 'between') { const a = addDays(t, int(-200, 300)); const b = addDays(a, int(20, 200)); set(a, b); return flat(lead, T('between'), F(dateText(a)), T('and'), F(dateText(b))); }
    const yy = y + int(-1, 2); const mm = int(0, 11); set(monthStart(yy, mm), monthEnd(yy, mm));
    return flat(lead, T('in'), F(`${pick([MONTHS[mm], MONTHS[mm].slice(0, 3)])} ${yy}`));
  },
  exclude(ctx) {
    const used = ctx.used;
    const kinds = ['manager', 'customer', 'status', 'segment'].filter((k) => !used.has(k));
    const kind = pick(kinds);
    let list;
    if (kind === 'manager') list = uniqueLower(nameList(NAMES.managers, typedManager, wpick([[1, 75], [2, 25]])));
    else if (kind === 'customer') list = uniqueLower(nameList(NAMES.customers, typedCustomer, wpick([[1, 75], [2, 25]])));
    else if (kind === 'segment') list = uniqueLower(nameList(NAMES.segments, typedSegment, 1));
    else list = uniqueLower(sample(NAMES.statuses, 1).map(typedStatus));
    ctx.form.exclude = list;
    ctx.excludeKind = kind;
    return flat(T(pick(['except', 'excluding', 'other than', 'apart from', 'all but', 'not including', 'leaving out'])), joinList(list.map(F), pick(['and', 'or'])));
  },
  order(ctx) {
    const kind = wpick([['sort', 38], ['top', 30], ['topgroup', 17], ['first', 15]]);
    const metrics = ['value', 'billed', 'unbilled'];
    if (kind === 'sort') {
      const key = wpick([['value', 40], ['billed', 15], ['unbilled', 15], ['due', 20], ['customer', 6], ['manager', 4]]);
      const word = typedCol(key);
      const isDate = key === 'due'; const isText = key === 'customer' || key === 'manager';
      const desc = chance(0.5);
      ctx.form.sort_by = word; ctx.form.sort_desc = desc;
      const dir = isText ? (desc ? ['z to a', 'descending', 'reverse order'] : ['a to z', 'ascending', 'alphabetical order'])
        : isDate ? (desc ? ['latest first', 'newest first', 'descending', 'latest to earliest'] : ['earliest first', 'soonest first', 'ascending', 'oldest first'])
          : (desc ? ['highest first', 'descending', 'high to low', 'largest first', 'biggest first'] : ['lowest first', 'ascending', 'low to high', 'smallest first']);
      return flat(T(pick(['sort by', 'sorted by', 'order by', 'arrange by', 'rank by'])), F(word), T(pick(dir)));
    }
    if (kind === 'first') {
      const n = pick([3, 5, 10, 15, 20, 25, 50]);
      ctx.form.top = n; ctx.form.sort_by = ''; ctx.form.sort_desc = true;
      return flat(T(pick(['first', 'only', 'just', 'limit to', 'show only the first'])), F(String(n)), T(pick(['projects', 'rows', 'records', ''])));
    }
    const n = pick([3, 5, 10, 15, 20, 25, 50]);
    const bottom = chance(0.3);
    const metric = pick(metrics);
    const withMetric = kind === 'topgroup' || chance(0.45);
    ctx.form.top = n; ctx.form.sort_desc = !bottom; ctx.meta.derived.add('sort_by');
    if (kind === 'top') {
      const word = typedCol(metric);
      ctx.form.sort_by = withMetric ? word : 'value';
      return flat(T(pick(bottom ? ['bottom', 'lowest', 'worst', 'smallest'] : ['top', 'highest', 'best', 'largest', 'biggest'])), F(String(n)), withMetric ? flat(T(pick(['by', 'by total', 'on', 'with'])), F(word)) : []);
    }
    // top N <group> by value
    const g = pick(['customer', 'manager', 'segment', 'status']);
    const gw = { customer: ['customers', 'clients', 'customer'], manager: ['managers', 'pms', 'project managers'], segment: ['segments', 'sectors'], status: ['statuses', 'status'] }[g];
    const word = typedCol(metric);
    ctx.form.group_by = g; ctx.form.sort_by = word; ctx.form.columns = [g, word]; ctx.meta.derived.add('columns'); ctx.meta.derived.add('group_by');
    ctx.skipColumns = true;
    return flat(T(pick(bottom ? ['bottom', 'lowest'] : ['top', 'highest', 'best'])), F(String(n)), T(pick(gw)), T(pick(['by', 'by total', 'on'])), F(word));
  },
  group(ctx) {
    const g = pick(['customer', 'manager', 'segment', 'status']);
    const gw = { customer: ['customer', 'client', 'company'], manager: ['manager', 'project manager', 'pm', 'incharge'], segment: ['segment', 'sector'], status: ['status'] }[g];
    ctx.form.group_by = g; ctx.meta.derived.add('group_by');
    const metric = pick(['value', 'billed', 'unbilled']);
    const word = typedCol(metric);
    const setCols = !ctx.skipColumns && !ctx.form.columns.length && !ctx.form.all_columns && chance(0.8);
    if (setCols) { ctx.form.columns = [word]; ctx.meta.derived.add('columns'); ctx.skipColumns = true; }
    const style = wpick([['per', 35], ['wise', 25], ['groupby', 15], ['each', 10], ['by', 15]]);
    const lead = setCols ? flat(T(pick(['total', 'sum of', 'overall'])), F(word)) : [];
    const gword = pick(gw);
    const tail = { per: T(`per ${gword}`), wise: T(`${gword}-wise`), groupby: T(`group by ${gword}`), each: T(`for each ${gword}`), by: T(`by ${gword}`) }[style];
    return flat(lead, tail);
  },
};

// ---------- a whole question ----------
const LEADS = ['show', 'show me', 'get me', 'give me', 'list', 'i want', 'display', 'can you show', 'please give me', 'pull out', 'i need', 'get', 'tell me', ''];
const NOUNS = ['projects', 'the list', 'all projects', 'list', 'details', 'orders', 'pos', 'jobs', ''];
const ALL_COLUMNS = ['all columns', 'full details', 'every column', 'complete details', 'all the details', 'all fields'];

function chooseKinds() {
  const n = wpick([[0, 5], [1, 30], [2, 33], [3, 22], [4, 10]]);
  if (!n) return [];
  const pool = [['customer', 14], ['manager', 10], ['job', 5], ['status', 14], ['year', 9], ['segment', 7], ['amount', 12], ['date', 12], ['exclude', 6], ['order', 9], ['group', 6]];
  const kinds = [];
  while (kinds.length < n) {
    const k = wpick(pool);
    if (!kinds.includes(k)) kinds.push(k);
  }
  if (kinds.includes('order') && kinds.includes('group')) kinds.splice(kinds.indexOf('group'), 1); // an order clause may already group
  return kinds;
}

function columnsPhrase(ctx) {
  if (chance(0.08)) { ctx.form.all_columns = true; return T(pick(ALL_COLUMNS)); }
  const keys = sample(Object.keys(COLS), wpick([[1, 35], [2, 35], [3, 22], [4, 8]]));
  const words = keys.map((k) => typedCol(k));
  ctx.form.columns = words; ctx.colKeys = keys;
  return joinList(words.map(F), 'and');
}

function render(tokens, caseFn, typos) {
  const toks = tokens.map((t) => ({ ...t }));
  if (typos) {
    const free = toks.map((t, i) => (!t.fixed && t.s.length >= 5 && !/[^A-Za-z]/.test(t.s) ? i : -1)).filter((i) => i >= 0);
    sample(free, Math.min(free.length, int(1, 2))).forEach((i) => { toks[i].s = typoWord(toks[i].s); });
  }
  let out = '';
  toks.forEach((t) => { out += (t.glue || !out ? '' : ' ') + t.s; });
  return caseFn(out);
}

const FORM_STRING_LISTS = ['columns', 'customers', 'managers', 'job_codes', 'statuses', 'segments', 'exclude'];
function transformForm(form, fn, derived = []) { // the person's own spelling / case is copied; canonical (derived) values stay as they are
  const out = { ...form };
  FORM_STRING_LISTS.forEach((k) => { out[k] = derived.includes(k) ? form[k].slice() : form[k].map(fn); });
  out.sort_by = form.sort_by && !derived.includes('sort_by') ? fn(form.sort_by) : form.sort_by;
  return out;
}

function randomToday() { return new Date(int(2025, 2027), int(0, 11), int(1, 28)); }

function makeExample() {
  const today = randomToday();
  const ctx = { form: emptyForm(), today, used: new Set(), meta: { derived: new Set() }, skipColumns: false, colKeys: [] };
  const kinds = chooseKinds();
  const wantColumns = !kinds.length || chance(0.5);
  let colTokens = wantColumns ? columnsPhrase(ctx) : [];
  const clauses = [];
  const order = ['customer', 'manager', 'job', 'status', 'year', 'segment', 'amount', 'date', 'exclude', 'order', 'group'];
  shuffle(kinds).sort((a, b) => (a === 'exclude') - (b === 'exclude')).forEach((k) => {
    const before = JSON.stringify(ctx.form.columns);
    const toks = CONDITIONS[k](ctx);
    if (ctx.skipColumns && before !== JSON.stringify(ctx.form.columns) && colTokens.length) { // a grouping clause set its own columns: drop the separate column phrase
      colTokens = []; ctx.colKeys = [];
    }
    ctx.used.add({ customer: 'customer', manager: 'manager', status: 'status', segment: 'segment' }[k] || k);
    clauses.push(toks);
  });
  void order;
  const lead = pick(LEADS);
  const tokens = flat(T(lead), colTokens, !colTokens.length && !ctx.form.all_columns ? T(pick(NOUNS)) : [], ...clauses.map((c) => [...c]));
  const caseFn = wpick([[(s) => s.toLowerCase(), 62], [(s) => s, 28], [(s) => s.toUpperCase(), 10]]);
  let question = render(tokens, caseFn, chance(0.4));
  if (chance(0.12)) question += pick(['?', ' please', ' pls', '.']);
  const form = transformForm(ctx.form, (s) => caseFn(s), [...ctx.meta.derived]);
  const kindsDone = new Set(kinds);
  if (ctx.form.all_columns || colTokens.length) kindsDone.add('columns');
  return { question: question.replace(/\s+/g, ' ').trim(), form, today, context: '', kinds: [...kindsDone], derived: [...ctx.meta.derived] };
}

// ---------- follow-ups: a report is on screen, the new question changes it ----------
function describe(form, colKeys) {
  const parts = [`Columns: ${(colKeys.length ? colKeys : ['customer', 'value']).map(labelFor).join(', ')}`];
  if (form.customers.length) parts.push(`${labelFor('customer')}: ${form.customers.join(', ')}`);
  if (form.managers.length) parts.push(`${labelFor('manager')}: ${form.managers.join(', ')}`);
  if (form.segments.length) parts.push(`${labelFor('segment')}: ${form.segments.join(', ')}`);
  if (form.statuses.length) parts.push(`${labelFor('status')}: ${form.statuses.join(', ')}`);
  if (form.years.length) parts.push(`Year: ${form.years.join(', ')}`);
  if (form.amount_column) parts.push(`Amount: ${labelFor(form.amount_column)} ${form.amount_min ? 'above ' + form.amount_min.toLocaleString('en-IN') : 'below ' + form.amount_max.toLocaleString('en-IN')}`);
  return parts.join(' | ');
}

function makeFollowup() {
  const today = randomToday();
  const form = emptyForm();
  const colKeys = sample(['customer', 'manager', 'value', 'billed', 'unbilled', 'status', 'segment'], int(2, 3));
  form.columns = colKeys.map((k) => labelFor(k).toLowerCase()); // the report on screen shows these labels, so a follow-up copies them
  const baseKind = pick(['customer', 'manager', 'segment']);
  const ctx = { form, today, used: new Set(), meta: { derived: new Set() } };
  CONDITIONS[baseKind](ctx);
  if (chance(0.4)) CONDITIONS.status(ctx);
  const context = describe(form, colKeys);
  const next = { ...form, columns: form.columns.slice() };
  let words;
  const kind = wpick([['onlystatus', 22], ['nowfor', 18], ['addcol', 18], ['removecol', 10], ['alsoamount', 14], ['top', 10], ['nowmanager', 8]]);
  const nctx = { form: next, today, used: new Set(), meta: { derived: new Set(ctx.meta.derived) } };
  if (kind === 'onlystatus') {
    const st = typedStatus(pick(NAMES.statuses)); next.statuses = [st]; nctx.meta.derived.delete('statuses');
    words = flat(T(pick(['only', 'just', 'only the', 'now only'])), F(st), T(pick(['ones', 'projects', '']).trim()));
  } else if (kind === 'nowfor') {
    const c = typedCustomer(pick(NAMES.customers)); next.customers = [c]; next.managers = []; next.segments = [];
    words = flat(T(pick(['now for', 'what about', 'same for', 'now'])), F(c));
  } else if (kind === 'nowmanager') {
    const m = typedManager(pick(NAMES.managers)); next.managers = [m]; next.customers = []; next.segments = [];
    words = flat(T(pick(['now for manager', 'what about manager', 'same for manager'])), F(m));
  } else if (kind === 'addcol') {
    const missing = Object.keys(COLS).filter((k) => !colKeys.includes(k));
    const k = pick(missing); const w = typedCol(k); next.columns.push(w);
    words = flat(T(pick(['add', 'also add', 'include', 'also show', 'and add'])), F(w));
  } else if (kind === 'removecol') {
    const i = int(0, form.columns.length - 1); const w = form.columns[i]; next.columns.splice(i, 1);
    words = flat(T(pick(['remove', 'hide', 'drop', 'without', 'remove the'])), F(w));
  } else if (kind === 'alsoamount') {
    CONDITIONS.amount(nctx);
    words = flat(T(pick(['also', 'and', 'only those with', 'only', 'those with'])), CONDITIONS_LAST(nctx));
  } else {
    const n = pick([3, 5, 10]); next.top = n; next.sort_by = 'value'; next.sort_desc = true;
    words = flat(T(pick(['top', 'only top', 'just the top'])), F(String(n)), T(pick(['by value', '', 'by order value']).trim()));
  }
  const caseFn = pick([(s) => s.toLowerCase(), (s) => s]);
  const question = render(words, caseFn, chance(0.3));
  return { question, form: transformForm(next, caseFn, [...nctx.meta.derived]), today, context, kinds: ['followup', kind], derived: [...nctx.meta.derived] };
}
function CONDITIONS_LAST(nctx) { // the words of an amount clause that was just applied to nctx.form
  const f = nctx.form;
  const word = pick(COLS[f.amount_column]);
  const fmt = (v) => (v >= 1e7 ? `${v / 1e7} crore` : v >= 1e5 ? `${v / 1e5} lakhs` : `${v / 1000}k`);
  if (f.amount_min && f.amount_max) return flat(F(word), T('between'), F(fmt(f.amount_min)), T('and'), F(fmt(f.amount_max)));
  if (f.amount_min) return flat(F(word), T('above'), F(fmt(f.amount_min)));
  return flat(F(word), T('below'), F(fmt(f.amount_max)));
}

// ---------- not a report question at all ----------
const CHAT = ['hello', 'hi there', 'thanks', 'thank you', 'ok', 'what can you do', 'help', 'good morning', 'who are you', 'how are you', 'is this working', 'test', 'nothing', 'never mind', 'what is the weather today', 'tell me a joke', 'ok thanks'];
function makeChat() {
  const q = pick(CHAT);
  return { question: chance(0.25) ? typoText(q) : q, form: emptyForm(), today: randomToday(), context: '', kinds: ['chat'], derived: [] };
}

// ---------- write the files ----------
function toRecord(ex) {
  const system = buildPrompt({ today: ymd(ex.today), columns: NAMES.columns, statuses: NAMES.statuses, context: ex.context });
  return {
    messages: [{ role: 'system', content: system }, { role: 'user', content: ex.question }, { role: 'assistant', content: formJson(ex.form) }],
    meta: { today: ymd(ex.today), kinds: ex.kinds, derived: ex.derived, context: ex.context },
  };
}
const splitOf = (q) => { const h = hash(q.toLowerCase()) % 100; return h < 8 ? 'test' : h < 16 ? 'val' : 'train'; };

// the form as one plain sentence a person can check
function plain(f) {
  const p = [];
  const rs = (v) => Number(v).toLocaleString('en-IN');
  if (f.all_columns) p.push('show all columns'); else if (f.columns.length) p.push('show columns: ' + f.columns.join(', '));
  if (f.customers.length) p.push('customer: ' + f.customers.join(', '));
  if (f.managers.length) p.push('manager: ' + f.managers.join(', '));
  if (f.job_codes.length) p.push('job code: ' + f.job_codes.join(', '));
  if (f.segments.length) p.push('segment: ' + f.segments.join(', '));
  if (f.statuses.length) p.push('status: ' + f.statuses.join(' or '));
  if (f.years.length) p.push('financial year: ' + f.years.join(', '));
  if (f.exclude.length) p.push('leave out: ' + f.exclude.join(', '));
  if (f.amount_column && (f.amount_min || f.amount_max)) p.push(`${f.amount_column} ${f.amount_min && f.amount_max ? `between ${rs(f.amount_min)} and ${rs(f.amount_max)}` : f.amount_min ? `above ${rs(f.amount_min)}` : `below ${rs(f.amount_max)}`}`);
  if (f.due_from || f.due_to) p.push(`due ${f.due_from && f.due_to ? `from ${f.due_from} to ${f.due_to}` : f.due_from ? `on or after ${f.due_from}` : `on or before ${f.due_to}`}`);
  if (f.group_by) p.push('group by ' + f.group_by);
  if (f.sort_by) p.push(`sort by ${f.sort_by} (${f.sort_desc ? 'highest / latest first' : 'lowest / earliest first'})`);
  if (f.top) p.push('only ' + f.top + ' rows');
  return p.length ? p.join(' | ') : 'nothing asked: all projects, main columns';
}
const compactForm = (f) => { const e = emptyForm(); const o = {}; Object.keys(f).forEach((k) => { if (JSON.stringify(f[k]) !== JSON.stringify(e[k])) o[k] = f[k]; }); if (f.sort_by || f.top) o.sort_desc = f.sort_desc; return o; };

function exportQuestions() {
  const seen = new Set(); const list = [];
  let guard = 0;
  while (list.length < N && guard++ < N * 30) {
    const ex = wpick([[makeExample, 82], [makeFollowup, 13], [makeChat, 5]])();
    const key = ex.question.toLowerCase() + '|' + ex.context;
    if (!ex.question || ex.question.length > 220 || seen.has(key)) continue;
    seen.add(key); list.push(ex);
  }
  const base = String(EXPORT_Q === true ? 'questions' : EXPORT_Q).replace(/\.(jsonl|csv)$/i, '');
  fs.writeFileSync(base + '.jsonl', list.map((e) => JSON.stringify({ question: e.question, today: ymd(e.today), ...(e.context ? { context: e.context } : {}), ...(e.derived.length ? { derived: e.derived } : {}), form: compactForm(e.form) })).join('\n') + '\n');
  const q = (t) => '"' + String(t).replace(/"/g, '""') + '"';
  fs.writeFileSync(base + '.csv', '\ufeffQuestion,Understood as,"Report already on screen (follow-up questions only)",Today when asked\n' + list.map((e) => [q(e.question), q(plain(e.form)), q(e.context), q(ymd(e.today))].join(',')).join('\n') + '\n');
  console.log(`${base}.jsonl and ${base}.csv: ${list.length} questions`);
}

function main() {
  if (EXPORT_Q) { exportQuestions(); return; }
  fs.mkdirSync(OUT, { recursive: true });
  const seen = new Set();
  const out = { train: [], val: [], test: [] };
  let made = 0; let guard = 0;
  const target = TEST_ONLY ? Math.max(200, Math.round(N / 10)) : N;
  while (made < target && guard++ < target * 30) {
    const ex = wpick([[makeExample, 82], [makeFollowup, 13], [makeChat, 5]])();
    if (!ex.question || ex.question.length > 220) continue;
    const key = ex.question.toLowerCase() + '|' + ymd(ex.today) + '|' + ex.context;
    if (seen.has(key)) continue;
    seen.add(key);
    out[TEST_ONLY ? 'test' : splitOf(ex.question)].push(toRecord(ex));
    made++;
  }
  if (EXTRA_FILE && !TEST_ONLY) { // a questions file in the same format as real_examples.jsonl, used like generated data (weight 1)
    fs.readFileSync(EXTRA_FILE, 'utf8').split(/\r?\n/).filter((l) => l.trim()).forEach((line, i) => {
      let r;
      try { r = JSON.parse(line); } catch (e) { throw new Error(`${EXTRA_FILE} line ${i + 1} is not valid JSON`); }
      const ex = { question: String(r.question || '').trim(), form: { ...emptyForm(), ...(r.form || {}) }, today: r.today ? new Date(r.today + 'T00:00:00') : randomToday(), context: r.context || '', kinds: ['extra'], derived: Array.isArray(r.derived) ? r.derived : [] };
      if (ex.question) out[splitOf(ex.question)].push(toRecord(ex));
    });
  }
  // YOUR real questions: { "question": "...", "form": { only the fields that matter }, "today": "YYYY-MM-DD" (optional), "context": "" (optional) }
  if (REAL_FILE && !TEST_ONLY) {
    const real = fs.readFileSync(REAL_FILE, 'utf8').split(/\r?\n/).filter((l) => l.trim());
    const testReal = [];
    real.forEach((line, i) => {
      let r;
      try { r = JSON.parse(line); } catch (e) { throw new Error(`${REAL_FILE} line ${i + 1} is not valid JSON`); }
      const ex = { question: String(r.question || '').trim(), form: { ...emptyForm(), ...(r.form || {}) }, today: r.today ? new Date(r.today + 'T00:00:00') : randomToday(), context: r.context || '', kinds: ['real'], derived: [] };
      if (!ex.question) return;
      const rec = toRecord(ex);
      if (hash(ex.question.toLowerCase()) % 5 === 0) testReal.push(rec);
      else { out.train.push(rec, rec, rec); } // real questions count 3 times: they are the most valuable
    });
    fs.writeFileSync(path.join(OUT, 'test_real.jsonl'), testReal.map((r) => JSON.stringify(r)).join('\n') + (testReal.length ? '\n' : ''));
    console.log(`real questions: ${real.length} read, ${testReal.length} kept aside for testing (${path.join(OUT, 'test_real.jsonl')})`);
  }
  Object.keys(out).forEach((k) => {
    if (TEST_ONLY && k !== 'test') return;
    out[k] = shuffle(out[k]);
    fs.writeFileSync(path.join(OUT, `${k}.jsonl`), out[k].map((r) => JSON.stringify(r)).join('\n') + (out[k].length ? '\n' : ''));
    console.log(`${path.join(OUT, k + '.jsonl')}: ${out[k].length} examples`);
  });
}
main();