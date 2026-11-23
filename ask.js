// "Ask in plain words": the person types a question and it becomes the SAME filters the page
// already has. Everything here is plain code (no AI, no internet): it repairs spelling mistakes and
// short forms, then looks for the real names, ACA Ref Nos, statuses, years, amounts, months and dates
// inside the question. It never writes SQL or touches the data. The page just ticks the filters.
const config = require('./config');

function userError(message) {
  const err = new Error(message);
  err.isUser = true; // the server shows this message to the person using the page
  return err;
}


const LABELS = { acaRef: 'ACA Ref No', year: 'Year', incharge: 'Project Incharge', customer: 'Customer', procStatus: 'Procurement Status' };
const NOTHING_FOUND = 'I could not find any filter in that question. Try a name exactly as it appears (like GAJENDRA), a status (like completed), a month (like March 2027), or "expiring next month".';

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const show = (day) => day.split('-').reverse().join('-'); // 2027-03-01 -> 01-03-2027
const norm = (text) => String(text).toLowerCase().replace(/\s+/g, ' ').trim();

// First and last day of a month (the month number may run over, e.g. 13 = January next year).
function monthRange(year, month) {
  return [ymd(new Date(year, month - 1, 1)), ymd(new Date(year, month, 0))];
}

function validDay(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || '').trim());
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? m[0] : '';
}

function shorten(values) {
  return values.length <= 3 ? values.join(', ') : `${values.slice(0, 3).join(', ')} +${values.length - 3} more`;
}

// Builds the final answer the page receives (the same shape for the quick match and the AI).
function finish(filters, notes, via, extraParts = []) {
  const parts = [];
  ['acaRef', 'year', 'incharge', 'customer', 'procStatus'].forEach((key) => {
    if (filters[key].length) parts.push(`${LABELS[key]}: ${shorten(filters[key])}`);
  });
  parts.push(...extraParts); // e.g. the amount condition
  if (filters.expiryFrom || filters.expiryTo) {
    parts.push(`PO Expiry: ${filters.expiryFrom ? show(filters.expiryFrom) : 'any'} to ${filters.expiryTo ? show(filters.expiryTo) : 'any'}`);
  }
  const empty = parts.length === 0;
  const all = [...notes];
  if (empty && all.length === 0) all.push(NOTHING_FOUND);
  return { empty, filters, summary: parts.join(' | '), notes: all, via };
}

// Words about things the page has no filter for (status, billed / unbilled, amounts). They used to be
// ignored silently, which made it look as if the Ask box had not understood the question.
function unsupportedNote(text) {
  const found = [...new Set(String(text).toLowerCase().match(/\b(billed|unbilled|amount|value|crores?|lakhs?|above|below|greater|more than|less than)\b/g) || [])];
  if (!found.length) return '';
  return `I could not read an amount condition from "${found.join('", "')}". Try: value above 50 lakhs, unbilled below 2 lakhs, billed between 10 lakhs and 1 crore, value from 10 lakhs to 50 lakhs.`;
}

const emptyFilters = () => ({ acaRef: [], year: [], incharge: [], customer: [], procStatus: [], amountColumn: '', amountMin: '', amountMax: '', expiryFrom: '', expiryTo: '' });

// =====================================================================================
// The question reader
// =====================================================================================
const wordsOf = (text) => String(text).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

// Common words that appear in many company names or in the question itself. A name is never
// matched on these alone (so "Limited" or "projects" do not tick hundreds of customers).
const SKIP = new Set([
  'limited', 'ltd', 'pvt', 'private', 'india', 'indian', 'company', 'corporation', 'corp', 'industries',
  'industry', 'engineering', 'projects', 'project', 'services', 'service', 'systems', 'solutions', 'works',
  'group', 'enterprises', 'international', 'and', 'the', 'for', 'with', 'from', 'details', 'show', 'list',
  'expiring', 'expiry', 'expire', 'expires', 'expired', 'month', 'year', 'next', 'last', 'this', 'between',
  'before', 'after', 'customer', 'incharge', 'billed', 'value', 'status', 'order', 'completed', 'cancelled',
  'progress', 'days', 'weeks', 'months', 'overdue',
]);

// Short everyday words (3 letters) that must not match part of a name. Short real names such as JSW or TCS are allowed.
const SHORT_COMMON = new Set(['all', 'new', 'are', 'not', 'get', 'any', 'who', 'how', 'has', 'was', 'due', 'end', 'out', 'see', 'can', 'its', 'one', 'two', 'but', 'you', 'our', 'old', 'day', 'set', 'run']);

// Real values that appear in the question. A whole name or ACA Ref No written out is preferred
// ("tata steel" -> TATA STEEL only); otherwise any real word of a name counts ("tata" -> every Tata).
function findNames(qSpaced, qSet, available, allowParts) {
  const full = [];
  const part = [];
  available.forEach((opt) => {
    const ow = wordsOf(opt);
    if (!ow.length) return;
    if (ow.join('').length >= 3 && qSpaced.includes(' ' + ow.join(' ') + ' ')) { full.push(opt); return; }
    const core = ow.filter((w) => !SKIP.has(w)); // the same name without words like LIMITED / LTD
    if (core.length && core.length < ow.length && core.join('').length >= 2 && qSpaced.includes(' ' + core.join(' ') + ' ')) { full.push(opt); return; }
    if (allowParts && ow.some((w) => w.length >= 3 && !/^\d+$/.test(w) && !SKIP.has(w) && !SHORT_COMMON.has(w) && qSet.has(w))) part.push(opt);
  });
  const out = full.length ? full : part;
  out.partial = !full.length && part.length > 0; // matched on a single word (like "tata"), not on the whole name
  return out;
}

// =====================================================================================
// Imperfect questions: spelling mistakes, short forms and loose wording (all offline, no AI)
// =====================================================================================
// Ordinary words that must never be "corrected" into a name or keyword.
const STOP = new Set(['give', 'show', 'tell', 'find', 'want', 'need', 'data', 'list', 'lists', 'what', 'which', 'where', 'when', 'that', 'this',
  'these', 'those', 'them', 'they', 'have', 'with', 'from', 'into', 'only', 'also', 'just', 'more', 'less', 'than', 'much', 'many', 'some', 'most',
  'best', 'please', 'about', 'there', 'their', 'rows', 'row', 'records', 'record', 'table', 'details', 'detail', 'report', 'filter', 'filters',
  'sort', 'name', 'names', 'like', 'same', 'other', 'others', 'every', 'each', 'whose', 'does', 'done', 'been', 'being', 'will', 'would', 'could',
  'should', 'were', 'your', 'mine', 'here', 'then', 'over', 'under', 'whole', 'total', 'count', 'many', 'those', 'having', 'having', 'having']);

// Words the question itself uses (status, dates, amounts). A misspelling of one of these is repaired too.
const KEYWORDS = ['completed', 'complete', 'finished', 'cancelled', 'canceled', 'pending', 'incomplete', 'progress', 'ongoing', 'expiring', 'expiry',
  'expire', 'expires', 'expired', 'overdue', 'month', 'months', 'year', 'years', 'week', 'weeks', 'next', 'last', 'this', 'previous', 'current',
  'between', 'above', 'below', 'billed', 'unbilled', 'value', 'amount', 'lakhs', 'lakh', 'crore', 'crores', 'thousand', 'million', 'within',
  'before', 'after', 'until', 'minimum', 'maximum', 'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october',
  'november', 'december', 'customer', 'incharge', 'status', 'greater', 'exceeding', 'exceeds', 'least', 'equal', 'higher', 'bigger', 'lower', 'lesser', 'upto',
  'range', 'ranging', 'worth', 'price', 'cost', 'inr', 'zero'];

// Edit distance (one swap of two letters counts as one mistake). Gives up early above `max`.
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
    }
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

// Short forms and loose phrases -> the words the rules know. Returns the tidied question (lower case).
function loosen(question, notes) {
  let t = ' ' + String(question).toLowerCase() + ' ';
  const unit = '(?:next|this|last|previous|coming|upcoming|in|within|\\d+)';
  t = t.replace(/\bnxt\b/g, 'next').replace(/\bprev\b/g, 'previous');
  t = t.replace(new RegExp(`\\b(${unit})\\s+(?:mnths?|mths?|mons?)\\b`, 'g'), (m, a) => `${a} month`);
  t = t.replace(new RegExp(`\\b(${unit})\\s+(?:yrs?)\\b`, 'g'), (m, a) => `${a} year`);
  t = t.replace(new RegExp(`\\b(${unit})\\s+(?:wks?)\\b`, 'g'), (m, a) => `${a} week`);
  t = t.replace(/\b(?:coming|upcoming)\s+(month|year|week)\b/g, 'next $1');
  t = t.replace(/\bin\s+(\d{1,3})\s+(day|week|month)s?\b/g, 'next $1 $2s'); // "in 3 months" = within the next 3 months
  t = t.replace(/\b(?:expir\w*|due|ending|end)\s+soon\b|\bsoon\s+(?:to\s+)?expir\w*\b/g, () => {
    notes.push('"Soon" was read as the next 30 days.');
    return ' expiring next 30 days ';
  });
  t = t.replace(/\b(?:already\s+expired|past\s+due|lapsed|passed\s+expiry)\b/g, 'expired');
  // words run together
  t = t.replace(/\binprogress\b/g, 'in progress').replace(/\bnotset\b/g, 'not set').replace(/\bnotcompleted\b/g, 'not completed');
  return t.replace(/\s+/g, ' ').trim();
}

// Repairs misspelt names and keywords using the REAL values from MySQL ("tata stel" -> "tata steel").
// A word is changed only when exactly one real word is that close, so it never guesses between two.
function correctTypos(text, all, notes) {
  const names = new Map(); // word -> true, from customer and incharge names
  const joined = new Map(); // "tatasteel" -> "tata steel"
  ['incharge', 'customer'].forEach((key) => (all[key] || []).forEach((opt) => {
    const ow = wordsOf(opt);
    ow.forEach((w) => { if (/^[a-z]{4,}$/.test(w) && !SKIP.has(w) && !STOP.has(w)) names.set(w, true); });
    const core = ow.filter((w) => !SKIP.has(w));
    if (core.length > 1 && core.join('').length >= 6) joined.set(core.join(''), core.join(' '));
  }));
  const vocab = [...new Set([...names.keys(), ...KEYWORDS])];
  const vocabSet = new Set(vocab);
  const fixed = [];
  let out = text.replace(/\b[a-z]{6,}\b/g, (w) => (joined.has(w) ? (fixed.push([w, joined.get(w)]), joined.get(w)) : w));
  out = out.replace(/[a-z]{3,}/g, (w, at) => {
    if (vocabSet.has(w) || STOP.has(w) || SKIP.has(w)) return w;
    if (out[at + w.length] === '/' || out[at - 1] === '/') return w; // part of an ACA Ref No
    if (w.length === 3) { // three letters: only the start of ONE real name ("raj" -> "rajesh"), never a spelling guess
      if (SHORT_COMMON.has(w) || MONTHS[w] || /^(rs|inr)$/.test(w)) return w;
      const starts = [...names.keys()].filter((v) => v.startsWith(w));
      if (starts.length === 1) { fixed.push([w, starts[0]]); return starts[0]; }
      return w;
    }
    const max = w.length >= 8 ? 2 : 1;
    let best = max + 1;
    let hits = [];
    vocab.forEach((v) => {
      if (w.length <= 6 && v[0] !== w[0]) return; // short words: the first letter is almost always right
      const d = distance(w, v, max);
      if (d < best) { best = d; hits = [v]; } else if (d === best && d <= max) hits.push(v);
    });
    if (best <= max && hits.length === 1) { fixed.push([w, hits[0]]); return hits[0]; }
    if (best <= max) return w; // two real words are equally close: do not guess
    const longer = vocab.filter((v) => v.length > w.length && v.startsWith(w)); // "gajen" -> "gajendra", "pend" -> "pending"
    if (longer.length === 1) { fixed.push([w, longer[0]]); return longer[0]; }
    return w;
  });
  fixed.slice(0, 4).forEach(([from, to]) => notes.push(`Read "${from}" as "${to}".`));
  return out;
}

// =====================================================================================
// Amount conditions: "value above 50 lakhs", "unbilled below 2 lakhs", "billed between 10 lakhs and 1 crore"
// =====================================================================================
const UNIT = { crore: 1e7, crores: 1e7, cr: 1e7, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, k: 1e3, thousand: 1e3, million: 1e6 };
// A number with an optional unit. A number followed by days / weeks / months / years is NOT an amount.
const NUM = '(\\d[\\d,]*(?:\\.\\d+)?)\\s*(crores?|cr|lakhs?|lacs?|k|thousand|million)?\\b(?!\\s*(?:days?|weeks?|months?|years?|%))';
const RS = '(?:rs\\.?|inr|\\u20b9)?\\s*';
const OP_WORDS = 'greater than or equal to|more than or equal to|not less than|no less than|less than or equal to|lesser than or equal to|not more than|no more than|above|over|greater than|more than|exceeding|exceeds|higher than|bigger than|at least|minimum|min|upto|up to|at most|maximum|max|within|below|under|less than|lesser than|lower than';
const BETWEEN_RE = new RegExp(`\\b(?:between|range(?:\\s+of)?)\\s*${RS}${NUM}\\s*(?:and|to|&|-|\\u2013|\\u2014)\\s*${RS}${NUM}`, 'g');
// "from 10 lakhs to 50 lakhs", "10 lakhs to 50 lakhs", "10-50 lakhs", "1000000 - 5000000" (see parseAmounts for the checks)
const RANGE_RE = new RegExp(`\\b(?:from\\s+)?${RS}${NUM}\\s*(?:to|till|until|-|\\u2013|\\u2014)\\s*${RS}${NUM}`, 'g');
const AMOUNT_WORD_RE = /\b(?:value|values|amount|amounts|billed|unbilled|worth|cost|price|inr|rs|range|lakhs?|lacs?|crores?|cr)\b|\u20b9/i;
const OP_RE = new RegExp(`(\\b(?:${OP_WORDS})\\b|>=|<=|>|<|\\u2265|\\u2264)\\s*${RS}${NUM}`, 'g');
const ZERO_RE = /\b(?:(?:zero|nil|no)\s+(?:value\s+|amount\s+)?(unbilled|billed)|(unbilled|billed)\s*(?:value|amount)?\s*(?:is|=|==|of)?\s*(?:zero|nil|0))\b/g;
const HAS_RE = /\b(?:with|having|has|have|any|non[- ]?zero)\s+(?:an?\s+)?(unbilled|billed)\b/g;

// Plain numbers that look like years (1990-2099), or a year with a short year ("2025-26"): never an amount range.
const yearLike = (a, b) => {
  const y = (n) => Number.isInteger(n) && n >= 1990 && n <= 2099;
  return (y(a) && (y(b) || b < 100)) || (y(b) && a < 100);
};
const toRupees = (n, unit) => Number(String(n).replace(/,/g, '')) * (unit ? UNIT[unit] : 1);
const rupees = (n) => '₹' + Number(n).toLocaleString('en-IN');

function moneyColumns() {
  const money = (config.listColumns || []).filter((c) => c.type === 'money');
  return {
    unbilled: money.find((c) => /unbilled/i.test(c.column)),
    billed: money.find((c) => /billed/i.test(c.column) && !/unbilled/i.test(c.column)),
    value: money.find((c) => c.column === config.totalColumn) || money[0],
  };
}

// Reads the amount conditions out of `text`. Returns { text: the question with those parts blanked out,
// column, min, max, label } or null when there is none. Several conditions on the SAME column are combined.
function parseAmounts(text, notes) {
  const cols = moneyColumns();
  let t = String(text).toLowerCase().replace(/\bnot billed\b|\byet to be billed\b|\byet to bill\b/g, 'unbilled  ');
  const conds = []; // { i, col?, min?, max?, text }
  const blank = (m) => ' '.repeat(m.length);

  t = t.replace(BETWEEN_RE, (m, n1, u1, n2, u2, i) => {
    const a = toRupees(n1, u1 || u2);
    const b = toRupees(n2, u2);
    if (!(u1 || u2) && yearLike(a, b)) return m; // "between 2026 and 2027" is years, not money
    conds.push({ i, min: Math.min(a, b), max: Math.max(a, b), text: `between ${rupees(Math.min(a, b))} and ${rupees(Math.max(a, b))}` });
    return blank(m);
  });
  t = t.replace(RANGE_RE, (m, n1, u1, n2, u2, i) => {
    // A plain "10 to 50" is only an amount range when the question talks about amounts, and "25-26" is a year, not money.
    const unit = u1 || u2;
    const a = toRupees(n1, u1 || u2);
    const b = toRupees(n2, u2);
    if (!unit && yearLike(a, b)) return m; // "2025 to 2026" or "2025-26" is years, not money
    if (!unit && !AMOUNT_WORD_RE.test(t)) return m;
    if (!unit && a < 100 && b < 100) return m;
    conds.push({ i, min: Math.min(a, b), max: Math.max(a, b), text: `between ${rupees(Math.min(a, b))} and ${rupees(Math.max(a, b))}` });
    return blank(m);
  });
  t = t.replace(OP_RE, (m, op, n, u, i) => {
    const v = toRupees(n, u);
    if (!u && v > 0 && v < 1000) notes.push(`The amount ${n} was taken as rupees (write "${n} lakhs" if you meant lakhs).`);
    const o = op.toLowerCase();
    const c = { i };
    if (/^(above|over|greater than|more than|exceeding|exceeds|higher than|bigger than|>)$/.test(o)) { c.min = Number((v + 0.01).toFixed(2)); c.text = `above ${rupees(v)}`; }
    else if (/^(at least|minimum|min|greater than or equal to|more than or equal to|not less than|no less than|>=|≥)$/.test(o)) { c.min = v; c.text = `at least ${rupees(v)}`; }
    else if (/^(below|under|less than|lesser than|lower than|<)$/.test(o)) { c.max = Number(Math.max(0, v - 0.01).toFixed(2)); c.text = `below ${rupees(v)}`; }
    else { c.max = v; c.text = `up to ${rupees(v)}`; }
    conds.push(c);
    return blank(m);
  });
  t = t.replace(ZERO_RE, (m, a, b, i) => {
    conds.push({ i, col: cols[a || b], max: 0, text: 'zero' });
    return blank(m);
  });
  t = t.replace(HAS_RE, (m, a, i) => {
    conds.push({ i, col: cols[a], min: 0.01, text: 'above ₹0' });
    return m; // the words stay: "with billed value above 5 lakhs" still needs "billed" to find the column
  });
  if (!conds.length) { // just the word "unbilled" / "billed" with no number: projects that have such an amount
    const bare = /\d/.test(t) ? null : t.match(/\b(unbilled|billed)\b/); // with a number left over, the question is something else
    if (!bare) return null;
    conds.push({ i: bare.index, col: cols[bare[1]], min: 0.01, text: 'above \u20b90' });
  }

  // Which money column does each condition belong to? The nearest column word before it, else after it, else Value.
  const mentions = [];
  const addWords = (re, col) => { for (const m of t.matchAll(re)) mentions.push({ i: m.index, col }); };
  addWords(/\bunbilled\b/g, cols.unbilled);
  addWords(/\bbilled\b/g, cols.billed);
  addWords(/(?<!\b(?:unbilled|billed)\s+)\b(?:value|amount|worth|cost|price)\b/g, cols.value); // "unbilled value" is the Unbilled column, not Value
  mentions.sort((a, b) => a.i - b.i);
  conds.forEach((c) => {
    if (c.col) return;
    const before = mentions.filter((x) => x.i < c.i).pop();
    const after = mentions.find((x) => x.i > c.i);
    c.col = (before || after || {}).col || cols.value;
  });
  conds.sort((a, b) => a.i - b.i);
  const first = conds[0].col;
  if (!first) return null;
  const same = conds.filter((c) => c.col === first);
  conds.filter((c) => c.col !== first).forEach((c) => notes.push(`Only one amount condition (one column) can be set at a time, so the condition on ${c.col ? c.col.label : 'another column'} was ignored.`));

  let min = null;
  let max = null;
  same.forEach((c) => {
    if (c.min !== undefined) min = min === null ? c.min : Math.max(min, c.min);
    if (c.max !== undefined) max = max === null ? c.max : Math.min(max, c.max);
  });
  const words = same.filter((c) => c.text !== 'above ₹0' || same.length === 1).map((c) => c.text);
  return { text: t, column: first.column, min, max, label: `${first.label} ${[...new Set(words)].join(' and ')}` };
}

// Procurement Status words. Returns the real status names (from config.js statusBars) the question asks for.
// "pending" / "not completed" is read as In progress + Not set (everything that is not finished or cancelled).
function findStatuses(text, available, notes) {
  const t = ' ' + String(text).toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  const want = new Set();
  const pending = /\b(pending|not completed|not complete|incomplete|not finished|unfinished|not done|not closed|yet to (be )?(complete|done|close)d?)\b/.test(t);
  if (pending) {
    ['in progress', 'not set'].forEach((n) => want.add(n));
    notes.push('"Pending" was read as In progress + Not set (everything that is not Completed or Cancelled).');
  } else if (/\b(completed?|finished|done|closed)\b/.test(t)) want.add('completed');
  if (/\b(cancell?ed|cancell?ation)\b/.test(t)) want.add('order cancelled');
  if (/\b(in progress|ongoing|on going|running|active|wip|work in progress|underway)\b/.test(t)) want.add('in progress');
  if (/\b(not set|no status|without status|blank status|empty status|status (is )?(blank|empty))\b/.test(t)) want.add('not set');
  return available.filter((o) => want.has(String(o).toLowerCase()));
}

const MONTHS = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6,
  july: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9, october: 10, oct: 10,
  november: 11, nov: 11, december: 12, dec: 12,
};

function parseByRules(question, all, now) {
  const notes = [];
  const q = correctTypos(loosen(question, notes), all, notes); // spelling mistakes and short forms first
  const filters = emptyFilters();
  const words = wordsOf(q);
  const qSet = new Set(words);
  const qSpaced = ' ' + words.join(' ') + ' ';

  filters.acaRef = findNames(qSpaced, qSet, all.acaRef || [], false);
  filters.incharge = findNames(qSpaced, qSet, all.incharge || [], true);
  filters.customer = findNames(qSpaced, qSet, all.customer || [], true);
  filters.procStatus = findStatuses(q, all.procStatus || [], notes);
  [['incharge', filters.incharge], ['customer', filters.customer]].forEach(([key, found]) => {
    if (found.partial && found.length > 1) notes.push(`${LABELS[key]}: ${found.length} names matched (${shorten(found)}). Type more of the name to narrow it down.`);
  });

  // ---- Year (the financial year of the records): 2025-26, 2025-2026, "FY 2025", "year 2025" ----
  const years = new Set();
  let rest = q.toLowerCase();
  rest = rest.replace(/\b(20\d{2})\s*[-\/–]\s*(\d{2,4})\b(?![-\/]\d)/g, (all_, a, b) => { years.add(`${a}-${b.slice(-2)}`); return ' '; });
  rest = rest.replace(/\b(?:fy|f\.y\.|financial year|year)\s*:?\s*(20\d{2})\b/g, (all_, a) => { years.add(a); return ' '; });
  const availYears = all.year || [];
  years.forEach((v) => {
    const hits = /^\d{4}$/.test(v) ? availYears.filter((o) => o.startsWith(v)) : availYears.filter((o) => norm(o) === v);
    if (hits.length) filters.year.push(...hits); else notes.push(`Year "${v}" was not found, so it was ignored.`);
  });
  filters.year = [...new Set(filters.year)];

  // ---- PO expiry dates ----
  // Anything that is an ACA Ref No (ACAPL/01/25-26) is removed first so it is not read as a date.
  rest = rest.replace(/[a-z]+\/\d+\/\d{2}-\d{2}/g, ' ');
  const days = [];
  rest = rest.replace(/\b(\d{4})-(\d{2})-(\d{2})\b|\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})\b/g, (m, y1, m1, d1, d2, m2, y2) => {
    const day = validDay(y1 ? `${y1}-${m1}-${d1}` : `${y2}-${pad(m2)}-${pad(d2)}`);
    if (day) days.push(day);
    return ' ';
  });

  // ---- Amount conditions (Value / Billed / Unbilled above, below, between) ----
  const amountParts = [];
  const amount = parseAmounts(rest, notes);
  if (amount) {
    rest = amount.text; // the amount words are removed so they are not read as dates or years
    filters.amountColumn = amount.column;
    filters.amountMin = amount.min === null ? '' : amount.min;
    filters.amountMax = amount.max === null ? '' : amount.max;
    amountParts.push(`Amount: ${amount.label}`);
  }

  let from = '';
  let to = '';
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  let next;
  if (days.length) {
    days.sort();
    if (days.length >= 2) [from, to] = [days[0], days[days.length - 1]];
    else if (/\b(before|until|till|upto|up to|by)\b/.test(rest)) to = days[0];
    else if (/\b(after|since|from)\b/.test(rest)) from = days[0];
    else from = to = days[0];
  } else if ((next = rest.match(/\b(?:next|within(?: the next)?)\s+(\d{1,4})\s*(day|week|month)s?\b/))) {
    const n = Number(next[1]);
    const end = next[2] === 'month' ? new Date(y, now.getMonth() + n, today.getDate())
      : new Date(y, now.getMonth(), today.getDate() + n * (next[2] === 'week' ? 7 : 1));
    from = ymd(today);
    to = ymd(end);
  } else if (/\bnext month\b/.test(rest)) [from, to] = monthRange(y, m + 1);
  else if (/\b(this|current) month\b/.test(rest)) [from, to] = monthRange(y, m);
  else if (/\b(last|previous) month\b/.test(rest)) [from, to] = monthRange(y, m - 1);
  else if (/\bnext year\b/.test(rest)) [from, to] = [`${y + 1}-01-01`, `${y + 1}-12-31`];
  else if (/\b(this|current) year\b/.test(rest)) [from, to] = [`${y}-01-01`, `${y}-12-31`];
  else if (/\b(last|previous) year\b/.test(rest)) [from, to] = [`${y - 1}-01-01`, `${y - 1}-12-31`];
  else if (/\b(expired|overdue)\b/.test(rest)) to = ymd(new Date(y, now.getMonth(), today.getDate() - 1));
  else {
    const yearWord = rest.match(/\b(20\d{2})\b/);
    const monthWord = wordsOf(rest).find((w) => MONTHS[w] && (w !== 'may' || /expir|due|end|20\d{2}/.test(rest)));
    if (monthWord) {
      const useYear = yearWord ? Number(yearWord[1]) : y;
      [from, to] = monthRange(useYear, MONTHS[monthWord]);
      if (!yearWord) notes.push(`No year was given, so ${useYear} was used for the PO expiry.`);
    } else if (yearWord) {
      [from, to] = [`${yearWord[1]}-01-01`, `${yearWord[1]}-12-31`];
      notes.push(`${yearWord[1]} was used as the PO expiry year. (For the financial year, write FY ${yearWord[1]} or ${yearWord[1]}-${String(Number(yearWord[1]) + 1).slice(-2)}.)`);
    }
  }
  filters.expiryFrom = from;
  filters.expiryTo = to;
  const result = finish(filters, notes, 'quick', amountParts);
  const hint = amount ? '' : unsupportedNote(q);
  if (hint) result.notes.push(hint);
  return result;
}


// The one function the server uses.
async function askToFilters(question, all) {
  const text = String(question || '').trim().slice(0, 500);
  if (!text) throw userError('Type a question first.');
  return parseByRules(text, all, new Date());
}

// warmUp is kept (it does nothing) so an older server.js that still calls ask.warmUp() keeps working.
function warmUp() {}

module.exports = { askToFilters, parseByRules, warmUp };