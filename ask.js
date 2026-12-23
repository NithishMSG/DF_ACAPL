// "Ask in plain words": the person types a question and it becomes the SAME filters the page
// already has. Everything here is plain code (no AI, no internet): it repairs spelling mistakes and
// short forms, then looks for the real names, ACA Ref Nos, statuses, years, amounts, months and dates
// inside the question. It never writes SQL or touches the data. The page just ticks the filters.
const config = require('./config');
const skills = require('./skills');
const skillsMd = require('./skills-md'); // v40: skills/ai-skills.md (shortcuts, rules, words, examples)

function userError(message) {
  const err = new Error(message);
  err.isUser = true; // the server shows this message to the person using the page
  return err;
}


const LABELS = { acaRef: 'Job-Code No.', year: 'Year', incharge: 'Project Manager', customer: 'Customer Name', procStatus: 'Procurement Status' };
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
    parts.push(`Due Date: ${filters.expiryFrom ? show(filters.expiryFrom) : 'any'} to ${filters.expiryTo ? show(filters.expiryTo) : 'any'}`);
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
  'week', 'today', 'tomorrow', 'yesterday', 'quarter', 'fortnight', 'fiscal', 'financial', 'current', 'previous', 'coming', 'upcoming', 'past', 'soon', 'day',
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
  'range', 'ranging', 'worth', 'price', 'cost', 'inr', 'zero', 'unfinished',
  // more status / date / billing words, so a slip in them is repaired too
  'active', 'cancellation', 'closed', 'underway', 'running', 'without', 'quarter', 'financial', 'fiscal', 'tomorrow', 'yesterday', 'today',
  'fortnight', 'billing', 'coming', 'upcoming', 'ending', 'lapsed', 'terminated', 'fully', 'completely', 'entirely', 'totally', 'never', 'nothing'];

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

// True when every letter of `a` appears in `b` in the same order (letters were only dropped: unbild -> unbilled).
const isSubsequence = (a, b) => { let i = 0; for (const ch of b) if (ch === a[i]) i++; return i === a.length; };

// Short forms and loose phrases -> the words the rules know. Returns the tidied question (lower case).
function loosen(question, notes) {
  let t = ' ' + String(question).toLowerCase() + ' ';
  const unit = '(?:next|this|last|previous|coming|upcoming|in|within|\\d+)';
  // number words: "a lakh", "two crores", "half a crore", "in two weeks"
  const NW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, 'twenty five': 25, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
  const nwAlt = Object.keys(NW).sort((x, y) => y.length - x.length).join('|');
  t = t.replace(new RegExp(`\\b(half|${nwAlt})\\s+(?:a\\s+)?(crores?|lakhs?|lacs?|thousand|millions?|days?|weeks?|months?|years?)\\b`, 'g'),
    (m, w, u) => `${w === 'half' ? 0.5 : NW[w]} ${u}`);
  t = t.replace(/([a-z])['\u2019]s\b/g, '$1'); // shrikanth's -> shrikanth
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
  t = t.replace(/\b(next|this|last|previous|current)(month|year|week)\b/g, '$1 $2');
  t = t.replace(/\binprogress\b/g, 'in progress').replace(/\bnotset\b/g, 'not set').replace(/\bnotcompleted\b/g, 'not completed');
  return t.replace(/\s+/g, ' ').trim();
}

// Repairs misspelt names and keywords using the REAL values from MySQL ("tata stel" -> "tata steel").
// A word is changed only when exactly one real word is that close, so it never guesses between two.
function correctTypos(text, all, notes) {
  const fixed0 = [];
  const names = new Map(); // word -> true, from customer and incharge names
  const joined = new Map(); // "tatasteel" -> "tata steel"
  ['incharge', 'customer'].forEach((key) => (all[key] || []).forEach((opt) => {
    const ow = wordsOf(opt);
    ow.forEach((w) => { if (/^[a-z]{4,}$/.test(w) && !SKIP.has(w) && !STOP.has(w)) names.set(w, true); });
    const core = ow.filter((w) => !SKIP.has(w));
    if (core.length > 1 && core.join('').length >= 6) joined.set(core.join(''), core.join(' '));
  }));
  // initials of each name: "bhel" = BHARAT HEAVY ELECTRICALS LIMITED, "l&t" / "m and m" = LARSEN AND TOUBRO / MAHINDRA AND MAHINDRA
  const acro = new Map();
  const shortNames = new Set(); // real 2-3 letter name words such as JSW
  ['incharge', 'customer'].forEach((key) => (all[key] || []).forEach((opt) => {
    const ow = wordsOf(opt);
    const initials = ow.filter((x) => x !== 'and' && x !== 'the').map((x) => x[0]).join('');
    if (initials.length >= 2) acro.set(initials, [...(acro.get(initials) || []), ow.join(' ')]);
    ow.forEach((x) => { if (x.length <= 3 && x.length >= 2 && /^[a-z]+$/.test(x) && !SKIP.has(x) && !STOP.has(x) && !SHORT_COMMON.has(x)) shortNames.add(x); });
  }));
  const oneName = (key) => { const hit = acro.get(key); return hit && new Set(hit).size === 1 ? hit[0] : ''; };
  text = text.replace(/\b([a-z])\s*(?:&|and)\s*([a-z])\b/g, (m, a, b) => { const full = oneName(a + b); if (!full) return m; fixed0.push([m.trim(), full]); return full; });
  const vocab = [...new Set([...names.keys(), ...KEYWORDS])];
  const vocabSet = new Set(vocab);
  const fixed = fixed0;
  let out = text.replace(/\b[a-z]{6,}\b/g, (w) => {
    if (names.has(w)) return w; // already a real name (SHRIKANTH): never turn it into another name
    if (joined.has(w)) { fixed.push([w, joined.get(w)]); return joined.get(w); }
    if (w.length >= 8 && ![...names.keys()].some((k) => distance(w, k, 1) <= 1)) { // run-together name with a slip (taatasteel), unless a real name word is already that close (shrikanth ~ srikanth)
      const near = [...joined.keys()].filter((k) => distance(w, k, 1) <= 1);
      if (near.length === 1) { fixed.push([w, joined.get(near[0])]); return joined.get(near[0]); }
    }
    return w;
  });
  out = out.replace(/[a-z]{3,}/g, (w, at) => {
    if (vocabSet.has(w) || STOP.has(w) || SKIP.has(w)) return w;
    if (out[at + w.length] === '/' || out[at - 1] === '/') return w; // part of an ACA Ref No
    if (shortNames.has(w)) return w; // a real short name (JSW)
    if (/^[bcdfghjklmnpqrstvwxyz]{3,5}$/.test(w) && !MONTHS[w]) { // short form without vowels: stl -> steel, mtrs -> motors
      const hit = [...names.keys()].filter((v) => v.replace(/[aeiou]/g, '') === w);
      if (hit.length === 1) { fixed.push([w, hit[0]]); return hit[0]; }
    }
    if (w.length >= 3 && !MONTHS[w] && !SHORT_COMMON.has(w) && oneName(w)) { fixed.push([w, oneName(w)]); return oneName(w); } // bhel
    if (w.length === 3) { // three letters: only the start of ONE real name ("raj" -> "rajesh"), never a spelling guess
      if (SHORT_COMMON.has(w) || MONTHS[w] || /^(rs|inr)$/.test(w)) return w;
      const starts = [...names.keys()].filter((v) => v.startsWith(w));
      if (starts.length === 1) { fixed.push([w, starts[0]]); return starts[0]; }
      const swapped = [...shortNames].filter((v) => v.length === 3 && [...v].sort().join('') === [...w].sort().join('') && distance(w, v, 1) <= 1); // jws -> jsw
      if (swapped.length === 1) { fixed.push([w, swapped[0]]); return swapped[0]; }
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
    if (best <= max && hits.length > 1) {
      // Tied words that are only singular/plural or spelling variants of ONE word (lakh/lakhs, month/months,
      // complete/completed, cancelled/canceled) mean the same thing to the rules, so take the shortest.
      const family = (v) => v.replace(/^cancell?ed$/, 'cancelled').replace(/^complete(d)?$/, 'completed').replace(/s$/, '');
      if (hits.every((v) => KEYWORDS.includes(v)) && new Set(hits.map(family)).size === 1) { // keywords only, never customer names (cement / cements)
        const pick = [...hits].sort((a, b) => a.length - b.length)[0];
        fixed.push([w, pick]);
        return pick;
      }
      const same = hits.filter((v) => v[0] === w[0]); // still tied: the word that starts with the same letter (ubilled -> unbilled)
      if (same.length === 1) { fixed.push([w, same[0]]); return same[0]; }
    }
    if (best <= max) return w; // two real words are equally close: do not guess
    if (w.length >= 6 && w.length <= 7) { // a bigger slip in a longer word (unbild -> unbilled): same first and last letter, only one candidate
      const far = vocab.filter((v) => v.length >= 7 && v[0] === w[0] && v[v.length - 1] === w[w.length - 1] && isSubsequence(w, v));
      if (far.length === 1) { fixed.push([w, far[0]]); return far[0]; }
    }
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
const UNIT = { l: 1e5, lk: 1e5, lks: 1e5, mn: 1e6, mil: 1e6, millions: 1e6, crore: 1e7, crores: 1e7, cr: 1e7, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, k: 1e3, thousand: 1e3, million: 1e6 };
// A number with an optional unit. A number followed by days / weeks / months / years is NOT an amount.
const NUM = '(\\d[\\d,]*(?:\\.\\d+)?)(?:\\s*(crores?|cr|lakhs?|lacs?|lks?|l|k|thousand|millions?|mn|mil)\\b|\\b(?!\\s*(?:days?|weeks?|months?|years?|%)))';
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
    unbilled: money.find((c) => /un-?billed/i.test(c.column)),
    billed: money.find((c) => /billed/i.test(c.column) && !/un-?billed/i.test(c.column)),
    value: money.find((c) => c.column === config.totalColumn) || money[0],
  };
}

// Reads the amount conditions out of `text`. Returns { text: the question with those parts blanked out,
// column, min, max, label } or null when there is none. Several conditions on the SAME column are combined.
function parseAmounts(text, notes) {
  const cols = moneyColumns();
  let t = String(text).toLowerCase()
    .replace(/\bun-billed\b/g, 'unbilled') // the table writes it with a hyphen
    .replace(/\b(?:fully|completely|entirely|totally)\s+billed\b/g, 'zero unbilled') // everything is billed = nothing unbilled
    .replace(/\b(?:nothing\s+(?:is\s+|has\s+been\s+)?billed|no\s+billing|not\s+billed\s+at\s+all|never\s+billed)\b/g, 'zero billed')
    .replace(/\bwithout\s+(unbilled|billed)\b/g, 'zero $1')
    .replace(/\bnot billed\b|\byet to be billed\b|\byet to bill\b/g, 'unbilled  ');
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
    if (conds.length) return m; // another condition (above / below / between / zero) already says what is wanted
    conds.push({ i, col: cols[a], min: 0.01, text: 'above ₹0' });
    return m; // the words stay: "with billed value above 5 lakhs" still needs "billed" to find the column
  });
  if (!conds.length) { // just the word "unbilled" / "billed" with no number: projects that have such an amount
    const bare = /\d/.test(t.replace(/\b20\d{2}\b/g, ' ')) ? null : t.match(/\b(unbilled|billed)\b/); // a year is fine; any other number left over means the question is something else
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
  if (/\b(cancell?ed|cancell?ation|cancel|terminated)\b/.test(t)) want.add('order cancelled');
  if (/\b(in progress|progress|ongoing|on going|running|active|wip|work in progress|underway)\b/.test(t)) want.add('in progress');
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
  // ACA Ref No written loosely (ACAPL/2/25-26, acapl 02 2025-26) -> ACAPL/02/25-26
  const refPrefix = String(((all.acaRef || [])[0] || 'ACAPL/').split('/')[0] || 'ACAPL').toLowerCase().replace(/[^a-z]/g, '') || 'acapl';
  const tidyRefs = String(question).replace(new RegExp(`\\b${refPrefix}\\s*[\\/\\-\\s]\\s*(\\d{1,3})\\s*[\\/\\-\\s]\\s*(?:20)?(\\d{2})\\s*[-\\/]\\s*(?:20)?(\\d{2})\\b`, 'gi'),
    (m, n, a, b) => `${refPrefix}/${pad(Number(n))}/${a}-${b}`);
  const q = loosen(correctTypos(loosen(tidyRefs, notes), all, notes), notes); // short forms, spelling mistakes, then short forms again
  const filters = emptyFilters();
  // Date phrases (this week, next quarter, today ...) are never part of a customer or incharge name, so they are
  // taken out before the names are looked for (a customer called "THIS WEEK TRADERS" must not tick on "this week").
  const nameQ = q.replace(/\b(?:this|current|next|last|previous|coming|upcoming|past)\s+(?:weeks?|months?|years?|quarters?|fortnight|fy|financial\s+year|fiscal\s+year)\b|\b(?:today|tomorrow|yesterday|fortnight|weeks?|quarter)\b/g, ' ');
  const words = wordsOf(nameQ);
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
  const nowY = now.getFullYear();
  const nowM = now.getMonth() + 1;
  const fyNow = nowM >= 4 ? nowY : nowY - 1; // the financial year runs April to March
  const fyLabel = (start) => `${start}-${pad((start + 1) % 100)}`;
  rest = rest.replace(/\b(current|this|last|previous|next)\s+(?:financial\s+year|fiscal\s+year|fiscal|fy|f\.y\.)(?!\s*\d)/g, (mm, w) => {
    years.add(fyLabel(fyNow + ({ current: 0, this: 0, last: -1, previous: -1, next: 1 })[w]));
    return ' ';
  });
  rest = rest.replace(/\b(?:fy|f\.y\.|financial year|year)\s*:?\s*(\d{2})\s*[-\/–]\s*(\d{2})\b/g, (mm, a, b) => { years.add(`20${a}-${b}`); return ' '; });
  rest = rest.replace(/\bfy\s*(\d{2})\b(?![-\/]\d)/g, (mm, a) => { years.add(`20${a}`); return ' '; });
  rest = rest.replace(/\b(20\d{2})\s*[-\/–]\s*(\d{2,4})\b(?![-\/]\d)/g, (all_, a, b) => { years.add(`${a}-${b.slice(-2)}`); return ' '; });
  rest = rest.replace(/(?<!(?:q[1-4]|quarter)\s+(?:of\s+)?)\b(?:fy|f\.y\.|financial year|year)\s*:?\s*(20\d{2})\b/g, (all_, a) => { years.add(a); return ' '; });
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
  const monAlt = Object.keys(MONTHS).sort((x, y) => y.length - x.length).join('|');
  const pushDay = (yy, mm, dd) => { const day = validDay(`${yy}-${pad(mm)}-${pad(dd)}`); if (day) days.push(day); return day ? ' ' : null; };
  rest = rest.replace(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-\\/.]*(?:of\\s+)?(${monAlt})\\.?[\\s\\-\\/.,]*(20\\d{2})\\b`, 'g'), (m, d, mo, yy) => { const r = pushDay(yy, MONTHS[mo], d); return r === null ? m : r; });
  rest = rest.replace(new RegExp(`\\b(${monAlt})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*,?\\s*(20\\d{2})\\b`, 'g'), (m, mo, d, yy) => { const r = pushDay(yy, MONTHS[mo], d); return r === null ? m : r; });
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
  let past;
  let qm;
  let yrs;
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const weekStart = (d) => addDays(d, -((d.getDay() + 6) % 7)); // weeks start on Monday
  if (days.length) {
    days.sort();
    if (days.length >= 2) [from, to] = [days[0], days[days.length - 1]];
    else if (/\b(before|until|till|upto|up to|by)\b/.test(rest)) to = days[0];
    else if (/\b(after|since|from)\b/.test(rest)) from = days[0];
    else from = to = days[0];
  } else if (/\btoday\b/.test(rest)) from = to = ymd(today);
  else if (/\btomorrow\b/.test(rest)) from = to = ymd(addDays(today, 1));
  else if (/\byesterday\b/.test(rest)) from = to = ymd(addDays(today, -1));
  else if ((yrs = rest.match(/\b(?:between|from)\s+(20\d{2})\s*(?:and|to|till|until|-)\s*(20\d{2})\b/))) {
    const lo = Math.min(Number(yrs[1]), Number(yrs[2]));
    const hi = Math.max(Number(yrs[1]), Number(yrs[2]));
    [from, to] = [`${lo}-01-01`, `${hi}-12-31`];
    notes.push(`${lo} to ${hi} was used as the PO expiry period. (For financial years, write FY ${lo} or ${lo}-${pad((lo + 1) % 100)}.)`);
  } else if ((past = rest.match(/\b(?:last|past|previous)\s+(\d{1,4})\s*(day|week|month|year)s?\b/))) {
    const n = Number(past[1]);
    const start = past[2] === 'month' ? new Date(y, now.getMonth() - n, today.getDate())
      : past[2] === 'year' ? new Date(y - n, now.getMonth(), today.getDate()) : addDays(today, -n * (past[2] === 'week' ? 7 : 1));
    from = ymd(start);
    to = ymd(today);
  } else if (/\bfortnight\b/.test(rest)) {
    if (/\b(last|past|previous)\b/.test(rest)) [from, to] = [ymd(addDays(today, -14)), ymd(today)];
    else [from, to] = [ymd(today), ymd(addDays(today, 14))];
  } else if (/\b(this|current) week\b/.test(rest)) [from, to] = [ymd(weekStart(today)), ymd(addDays(weekStart(today), 6))];
  else if (/\bnext week\b/.test(rest)) [from, to] = [ymd(addDays(weekStart(today), 7)), ymd(addDays(weekStart(today), 13))];
  else if (/\b(last|previous) week\b/.test(rest)) [from, to] = [ymd(addDays(weekStart(today), -7)), ymd(addDays(weekStart(today), -1))];
  else if ((qm = rest.match(/\b(this|current|next|last|previous)\s+quarter\b/))) {
    const startMonth = (Math.floor((m - 1) / 3) + ({ this: 0, current: 0, next: 1, last: -1, previous: -1 })[qm[1]]) * 3 + 1;
    [from, to] = [monthRange(y, startMonth)[0], monthRange(y, startMonth + 2)[1]];
  } else if ((qm = rest.match(/\b(?:q([1-4])|(first|second|third|fourth|1st|2nd|3rd|4th)\s+quarter)(?:\s+(?:of\s+)?(?:fy\s*)?(20\d{2}))?/))) {
    const num = qm[1] ? Number(qm[1]) : ({ first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4 })[qm[2]];
    const fy = qm[3] ? Number(qm[3]) : fyNow;
    const startMonth = [4, 7, 10, 1][num - 1];
    const calYear = num === 4 ? fy + 1 : fy;
    [from, to] = [monthRange(calYear, startMonth)[0], monthRange(calYear, startMonth + 2)[1]];
    notes.push(`Q${num} (financial year quarter, Q1 starts in April) was read as ${show(from)} to ${show(to)}.`);
  } else if (/\b(?:by|before|until|till)\s+(?:the\s+)?end\s+of\s+(?:this|the|current)\s+year\b/.test(rest)) to = `${y}-12-31`;
  else if ((next = rest.match(/\b(?:next|within(?: the next)?)\s+(\d{1,4})\s*(day|week|month)s?\b/))) {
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
      const rel = rest.match(new RegExp(`\\b(before|prior to|after|since|by|until|till|upto|up to)\\s+(?:the\\s+)?(?:end\\s+of\\s+)?${monthWord}\\b`));
      if (rel && /before|prior/.test(rel[1])) { to = ymd(new Date(useYear, MONTHS[monthWord] - 1, 0)); from = ''; }
      else if (rel && /after|since/.test(rel[1])) { from = ymd(new Date(useYear, MONTHS[monthWord], 1)); to = ''; }
      else if (rel) from = '';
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


// =====================================================================================
// Custom tab (report chat): which COLUMNS the person wants, plus the usual filters
//   "customer, value and billed of tata"  ->  columns Customer, Value, Billed Val + filter Customer = TATA...
//   "show incharge and unbilled value expiring next month"
//   "all columns of completed projects"
// The filters are read by parseByRules (above); this part only finds and removes the column words first.
// =====================================================================================
const prettyName = (name) => String(name).replace(/_/g, ' ').replace(/\s+/g, ' ').trim();

// Other ways of naming each column (the label from config.js and the column name are always understood too).
const COLUMN_WORDS = {
  'Job-Code No.': ['job code no', 'job code number', 'job code', 'job-code no', 'job-code', 'jobcode', 'aca ref no', 'aca ref', 'ref no', 'ref number', 'reference number', 'reference', 'ref'],
  Job_Code_No: ['job code no', 'job code number', 'job code', 'job-code no', 'job-code', 'jobcode', 'aca ref no', 'aca ref', 'ref no', 'ref number', 'reference number', 'reference', 'ref'], // v52: the real column is Job_Code_No (underscores)
  Job_Code_Desc: ['job code desc', 'job code description', 'job-code desc', 'job-code description', 'po details', 'project details', 'details', 'detail', 'description', 'desc'],
  year: ['financial year', 'year'],
  'Project Manager': ['project manager', 'manager', 'project incharge', 'project in charge', 'incharge', 'in charge', 'responsible'],
  'Customer Name': ['customer name', 'customer', 'client'],
  'Job-Code Desc': ['job code desc', 'job code description', 'job-code desc', 'job-code description', 'po details', 'project details', 'details', 'detail', 'description', 'desc'],
  'Order Amt.': ['order amt', 'order amount', 'order value', 'project value', 'po value', 'value', 'amount'],
  'Billed Amt.': ['billed amt', 'billed amount', 'billed value', 'billed val', 'billed'],
  'Un-Billed Amt.': ['un-billed amt', 'un-billed amount', 'un-billed value', 'un-billed', 'unbilled amt', 'unbilled amount', 'unbilled value', 'unbilled val', 'unbilled'],
  'Due Date': ['due date', 'due dates', 'po expiry date', 'po expiry dates', 'po expiry', 'expiry date', 'expiry dates', 'expiry'],
  'Procurement Status': ['procurement status', 'status'],
};

// Every column a report may show: the main table columns, then the extra Excel columns (config.js).
function reportColumns() {
  const list = [...(config.listColumns || [])];
  (config.exportExtraColumns || []).forEach((extra) => { if (!list.some((c) => c.column === extra.column)) list.push(extra); });
  return list.map((c) => ({ column: c.column, label: c.label || prettyName(c.column), type: c.type || '' }));
}

// Words that start a column list ("show customer, value") and little words allowed in between.
const COL_TRIGGERS = new Set(['show', 'give', 'list', 'display', 'get', 'only', 'just', 'columns', 'column', 'fields', 'field', 'report', 'with', 'include', 'including', 'need', 'want', 'print']);
const COL_FILLERS = new Set(['me', 'the', 'my', 'these', 'following', 'columns', 'column', 'fields', 'field', 'only', 'just', 'all', 'a', 'an', 'of', 'as']);
const COL_JOINERS = new Set([',', '&', 'and', 'plus', 'also']);
// A column word followed by one of these is a CONDITION ("value above 5 lakhs", "expiry before march"), not a column to show.
const COL_CONDITION = new Set(['above', 'below', 'over', 'under', 'between', 'more', 'less', 'greater', 'lesser', 'higher', 'lower', 'bigger', 'exceeding', 'exceeds',
  'least', 'minimum', 'maximum', 'min', 'max', 'upto', 'up', 'within', 'is', 'equal', '=', '>', '<', '>=', '<=', 'zero', 'nil', 'no', 'not', 'before', 'after', 'since', 'till', 'until',
  'by', 'from', 'next', 'last', 'this', 'previous', 'current', 'coming', 'upcoming', 'today', 'tomorrow', 'yesterday', ...Object.keys(MONTHS)]);

function findReportColumns(q, notes) {
  const all = reportColumns();
  const phrases = []; // { words: [...], col }
  all.forEach((c) => {
    const names = new Set([...(COLUMN_WORDS[c.column] || []), wordsOf(c.label).join(' '), wordsOf(c.column).join(' ')]);
    names.forEach((n) => { if (n) phrases.push({ words: n.split(' '), col: c }); });
  });
  phrases.sort((a, b) => b.words.length - a.words.length);

  let text = q;
  let everything = false;
  text = text.replace(/\b(?:all|every|entire|full|whole)\s+(?:the\s+)?(?:columns?|fields?)\b/g, () => { everything = true; return ' '; });

  const tokens = text.replace(/[,;]/g, ' , ').replace(/:/g, ' ').replace(/[&+]/g, ' & ').split(/\s+/).filter(Boolean).map((t) => t.replace(/[?!.]+$/, '')).filter(Boolean);
  const termAt = (i) => {
    for (const p of phrases) {
      if (p.words.every((w, k) => tokens[i + k] === w)) return { col: p.col, len: p.words.length };
    }
    return null;
  };
  const picked = [];
  const used = new Array(tokens.length).fill(false);
  let i = 0;
  while (i < tokens.length) {
    const first = termAt(i);
    if (!first) { i++; continue; }
    // the chain: customer , value and billed
    const chain = [{ at: i, ...first }];
    let end = i + first.len;
    while (true) {
      let j = end;
      while (j < tokens.length && (COL_JOINERS.has(tokens[j]) || (j > end && tokens[j] === 'the'))) j++; // v53: "customer and the order value"
      if (j === end) break;
      const nxt = termAt(j);
      if (!nxt) break;
      chain.push({ at: j, ...nxt });
      end = j + nxt.len;
    }
    // A last word followed by a condition ("... and value above 5 lakhs") belongs to the filter, not to the columns.
    const after = tokens[end];
    const listed = chain.length; // how many columns were listed before a condition word cut the chain
    if (after !== undefined && (COL_CONDITION.has(after) || /^\d/.test(after) || /^[<>=]/.test(after))) chain.pop();
    if (!chain.length) { i += first.len; continue; }
    const last = chain[chain.length - 1];
    const chainEnd = last.at + last.len;
    // Accepted when a trigger word comes before it ("show", "with columns", "only"), "only"/"columns" comes after it, or it lists 2+ columns.
    const start = chain[0].at;
    let triggerAt = -1;
    for (let k = start - 1; k >= Math.max(0, start - 5); k--) {
      if (COL_TRIGGERS.has(tokens[k])) { triggerAt = k; break; }
      if (!COL_FILLERS.has(tokens[k]) && tokens[k] !== ',') break;
    }
    const trailer = /^(only|columns?|fields?)$/.test(tokens[chainEnd] || '');
    if (triggerAt < 0 && !trailer && listed < 2) { i += first.len; continue; } // "customer and value above 5 lakhs": customer is a column, value is the condition
    chain.forEach((c) => { if (!picked.some((p) => p.column === c.col.column)) picked.push(c.col); });
    for (let k = (triggerAt >= 0 ? triggerAt : start); k < chainEnd + (trailer ? 1 : 0); k++) used[k] = true;
    i = chainEnd;
  }
  const rest = tokens.filter((t, k) => !used[k] && t !== ',').join(' ');
  return { columns: everything ? all : picked, everything, rest };
}

// ---- the column words as a finder (used by the sort / top / group skills in skills.js) ----
let columnPhraseCache = null;
function columnPhrases() {
  if (columnPhraseCache) return columnPhraseCache;
  const list = [];
  reportColumns().forEach((c) => {
    const names = new Set([...(COLUMN_WORDS[c.column] || []), wordsOf(c.label).join(' '), wordsOf(c.column).join(' ')]);
    names.forEach((n) => { if (n) list.push({ words: n.split(' '), col: c }); });
  });
  list.sort((a, b) => b.words.length - a.words.length);
  columnPhraseCache = list;
  return list;
}
const sameWord = (token, word) => token === word || token === word + 's' || token === word + 'es'; // "customers" = customer
function columnAt(tokens, i) {
  for (const p of columnPhrases()) {
    if (p.words.every((w, k) => tokens[i + k] !== undefined && sameWord(tokens[i + k], w))) return { col: p.col, len: p.words.length };
  }
  return null;
}
// What skills.js needs to know about this project's columns.
function skillEnv() {
  const cols = reportColumns();
  const c = config.columns || {};
  const groupNames = [c.incharge, c.customer, c.segment, config.statusColumn, 'End User', 'Division', 'Job-Code Type', 'Sales Exec.'];
  return {
    columnAt,
    groupable: new Set(groupNames.filter((n) => n && cols.some((x) => x.column === n))),
    valueColumn: cols.find((x) => x.column === config.totalColumn) || cols.find((x) => x.type === 'money') || null,
    dateColumn: cols.find((x) => x.column === (config.monthlyDateColumn || c.expiry)) || null,
  };
}
const columnByName = (name) => reportColumns().find((c) => c.column === name) || null;
const labelOfColumn = (name) => (columnByName(name) || { label: name }).label;
const kindOfColumn = (name) => { const c = columnByName(name); return !c ? 'text' : c.type === 'money' ? 'money' : /date/i.test(c.column) ? 'date' : 'text'; };
const mainMoney = () => (config.listColumns || []).filter((c) => c.type === 'money').map((c) => columnByName(c.column)).filter(Boolean);
const isSkillFound = (sk) => Boolean(sk.sort || sk.limit || sk.group || sk.answer || sk.clear);

// Makes the columns fit the skills: a grouped report shows the group column + the totals; an answer needs its figure on screen.
function fitColumns(columns, defaulted, { group, newGroup, sk, answer }) {
  let out = columns;
  if (group) {
    const g = columnByName(group);
    let rest = out.filter((c) => c.column !== group);
    if (newGroup) {
      let metrics = sk.metrics ? sk.metrics.map(columnByName).filter(Boolean) : rest.filter((c) => c.type === 'money');
      if (!metrics.length && !sk.countOnly && !sk.metrics) metrics = mainMoney();
      if (sk.countOnly) metrics = [];
      rest = metrics;
    } else rest = rest.filter((c) => c.type === 'money');
    out = g ? [g, ...rest] : out;
    defaulted = false;
  } else if (answer) {
    const ensure = (name, front) => { const c = columnByName(name); if (c && !out.some((x) => x.column === name)) out = front ? [c, ...out] : [...out, c]; };
    if (answer.metric && answer.metric !== '__count') ensure(answer.metric, false);
    if (answer.kind === 'max' || answer.kind === 'min') { ensure((config.columns || {}).customer, true); ensure((config.columns || {}).acaRef, true); }
  }
  return { columns: out, defaulted };
}

const NOTHING_REPORT = 'I could not find a report request in that. Try: "customer, value and billed for Tata", "incharge and unbilled value expiring next month", or "all columns of completed projects".';

// The one function the Custom tab uses: { empty, columns: [{column,label,type}], defaulted, filters, summary, notes, via }.
function reportPlan(question, all, now = new Date()) {
  const text = String(question || '').trim().slice(0, 500);
  if (!text) throw userError('Type what report you want first.');
  const notes = [];
  const sk = skills.extract(text, skillEnv()); // sort, top N, group, answers: taken out first; the rest is read as before
  const hasSkill = isSkillFound(sk);
  const q = loosen(correctTypos(loosen(hasSkill ? sk.text || 'show' : text, notes), all, notes), notes); // the same tidying as the Ask box
  const found = findReportColumns(q, notes);
  const parsed = parseByRules(found.rest, all, now);
  const open = found.columns.length > 0 || hasSkill || /\b(all|every|everything|whole|full|entire|report|list|show|give|display)\b/.test(q);
  if (parsed.empty && !open) return { empty: true, columns: [], defaulted: false, filters: parsed.filters, summary: '', notes: [NOTHING_REPORT], via: 'report' };

  let columns = found.columns;
  let defaulted = false;
  if (!columns.length) {
    columns = reportColumns().filter((c) => (config.listColumns || []).some((l) => l.column === c.column)); // the main table's columns
    defaulted = true;
  }
  const fitted = fitColumns(columns, defaulted, { group: sk.group || '', newGroup: Boolean(sk.group), sk, answer: sk.answer });
  columns = fitted.columns;
  defaulted = fitted.defaulted;
  const allNotes = [...new Set([...notes, ...parsed.notes])].filter((n) => n !== NOTHING_FOUND);
  if (defaulted) allNotes.push('No columns were named, so the main table columns are shown. Say for example "customer, value and billed" to choose columns.');
  const filterText = parsed.empty ? 'all projects' : parsed.summary;
  const extras = skills.describeSkills({ group: sk.group, sort: sk.sort, limit: sk.limit }, labelOfColumn, kindOfColumn);
  return {
    empty: false,
    columns,
    defaulted,
    filters: parsed.filters,
    summary: `Columns: ${columns.map((c) => c.label).join(', ')} | ${parsed.empty ? 'No filter (all projects)' : filterText}${extras ? ' | ' + extras : ''}`,
    notes: allNotes,
    via: 'report',
    sort: sk.sort, limit: sk.limit, group: sk.group || '', answer: sk.answer,
  };
}


// The one function the server uses.
async function askToFilters(question, all) {
  const text = String(question || '').trim().slice(0, 500);
  if (!text) throw userError('Type a question first.');
  return parseByRules(text, all, new Date());
}

// =====================================================================================
// OPTIONAL LOCAL AI: Ollama + Qwen 2.5 (everything stays on this PC, nothing goes to the internet)
//
// The quick reader above runs first. Only when it understood nothing (or could not read an amount) is the AI asked.
// The AI never writes SQL and never sees the data: it only fills a small form (columns, names as typed, status, year,
// amount, dates). The form is turned into a plain sentence, and that sentence goes through the SAME reader as a typed
// question, so every name is checked against the real customers / managers / job codes before anything is run.
// Settings: config.js `ai`. If Ollama is not running, the page works exactly as before.
// =====================================================================================
function aiSettings() {
  const settings = { enabled: true, url: 'http://127.0.0.1:11434', model: 'qwen2.5:3b', timeoutSeconds: 30, always: false, ...(config.ai || {}) };
  if (process.env.NODE_TEST_CONTEXT) { settings.always = false; settings.trained = false; } // v52: `npm test` does not depend on the live AI settings (always / trained)
  return settings;
}

const TEXT_LIST = { type: 'array', items: { type: 'string' } };
const AI_FORM = {
  type: 'object',
  properties: {
    columns: TEXT_LIST, all_columns: { type: 'boolean' },
    customers: TEXT_LIST, managers: TEXT_LIST, job_codes: TEXT_LIST, years: TEXT_LIST, statuses: TEXT_LIST,
    amount_column: { type: 'string', enum: ['', 'value', 'billed', 'unbilled'] },
    amount_min: { type: 'number' }, amount_max: { type: 'number' },
    due_from: { type: 'string' }, due_to: { type: 'string' },
    sort_by: { type: 'string' }, sort_desc: { type: 'boolean' }, top: { type: 'number' }, group_by: { type: 'string' }, // v40: the prompt asks for these, so the form must have room for them
  },
  required: ['columns', 'all_columns', 'customers', 'managers', 'job_codes', 'years', 'statuses', 'amount_column', 'amount_min', 'amount_max', 'due_from', 'due_to', 'sort_by', 'sort_desc', 'top', 'group_by'],
};

function aiPrompt(all, now, context = '') {
  // v51: the trained model (config.js ai.trained: true) must be asked in exactly the way it was trained
  if (aiSettings().trained) {
    return require('./training/prompt').buildPrompt({ today: ymd(now), columns: reportColumns().map((c) => c.label), statuses: all.procStatus || [], context });
  }
  const extras = skillsMd.promptExtras(config, now); // rules, words and examples from skills/ai-skills.md
  const labels = reportColumns().map((c) => c.label).join(', ');
  return [
    'You read a question about purchase-order projects and fill in a form. Answer with the JSON form only.',
    `Today is ${ymd(now)}. The financial year runs April to March (FY 2025-26 = April 2025 to March 2026).`,
    `Columns the person can ask for: ${labels}.`,
    `Statuses that exist: ${(all.procStatus || []).join(', ') || 'none'}.`,
    ...(context ? [
      `A report is already on screen: ${context}`,
      'If the new question changes or refines that report (only, also, add, remove, now for, those, same ...), return the COMPLETE form of the combined request: keep what is still wanted and apply the change. If it is a different topic, return only the new request.',
    ] : []),
    'Rules:',
    '- customers, managers, job_codes: copy the names EXACTLY as the person typed them. Never invent, translate or expand a name.',
    '- columns: the columns the person asked for, in their own words (for example customer, value, billed, unbilled, po expiry date). Empty list if none named.',
    '- all_columns: true only when the person asks for all columns.',
    '- years: financial years as 2025-26. statuses: as the person wrote them.',
    '- amount_column is value, billed or unbilled, or empty. amount_min and amount_max are rupees (1 lakh = 100000, 1 crore = 10000000); 0 means no limit.',
    '- due_from and due_to: the PO expiry (Due Date) period as YYYY-MM-DD, or empty. "next month", "this quarter" and so on must be worked out from today.',
    '- sort_by: the column to sort by, in the person\'s words (value, billed, unbilled, due date, customer ...), or empty. sort_desc: true for highest or latest first, false for lowest or earliest first.',
    '- top: the number when the person says top N, bottom N or first N rows (0 = no limit).',
    '- group_by: the column to total per (customer, manager, segment, status ...) when the person says per, each, wise or group by; empty otherwise.',
    '- Leave a field empty ([], "" or 0) when the person did not ask for it.',
    ...extras.rules,
    'Examples:',
    'Question: customer and billed of tata completed expiring next month',
    'Form: {"columns":["customer","billed"],"all_columns":false,"customers":["tata"],"managers":[],"job_codes":[],"years":[],"statuses":["completed"],"amount_column":"","amount_min":0,"amount_max":0,"due_from":"<first day of next month>","due_to":"<last day of next month>",\"sort_by\":\"\",\"sort_desc\":true,\"top\":0,\"group_by\":\"\"}',
    'Question: all columns where value is above 5 crore in FY 2025-26',
    'Form: {"columns":[],"all_columns":true,"customers":[],"managers":[],"job_codes":[],"years":["2025-26"],"statuses":[],"amount_column":"value","amount_min":50000000,"amount_max":0,"due_from":"","due_to":"",\"sort_by\":\"\",\"sort_desc\":true,\"top\":0,\"group_by\":\"\"}',
    'Question: top 5 customers by total value',
    'Form: {"columns":["customer","value"],"all_columns":false,"customers":[],"managers":[],"job_codes":[],"years":[],"statuses":[],"amount_column":"","amount_min":0,"amount_max":0,"due_from":"","due_to":"","sort_by":"value","sort_desc":true,"top":5,"group_by":"customer"}',
    ...extras.examples,
  ].join('\n');
}

// v53: the local AI sometimes INVENTS a filter nobody asked for (a customer name taken from its own memory of the list, or "today" as a date).
// A name, a year, an amount or a date from the AI is accepted only when the typed question has something that points to it.
const NAME_SKIP = new Set(['the', 'and', 'for', 'ltd', 'pvt', 'limited', 'private', 'india', 'company', 'with', 'from', 'all', 'show', 'give', 'get', 'list', 'table', 'report', 'project', 'projects', 'customer', 'customers', 'manager', 'managers', 'incharge', 'order', 'value']);
function nameInQuestion(name, qWords) {
  const words = String(name).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !NAME_SKIP.has(w));
  if (!words.length) return false;
  return words.some((w) => qWords.some((q) => q === w || (w.length >= 4 && q.length >= 3 && (w.startsWith(q) || q.startsWith(w) || distance(q, w, w.length >= 8 ? 2 : 1) <= (w.length >= 8 ? 2 : 1)))));
}
function guardAiForm(form, question) {
  const q = String(question || '').toLowerCase();
  const qWords = q.split(/[^a-z0-9]+/).filter(Boolean);
  const dropped = [];
  const keepNames = (list, kind) => list.filter((n) => { if (nameInQuestion(n, qWords)) return true; dropped.push(`${kind} "${n}"`); return false; });
  const out = { ...form, customers: keepNames(form.customers, 'customer'), managers: keepNames(form.managers, 'project manager'), jobCodes: form.jobCodes.filter((n) => { if (q.replace(/[^a-z0-9]/g, '').includes(String(n).toLowerCase().replace(/[^a-z0-9]/g, '')) || nameInQuestion(n, qWords)) return true; dropped.push(`job code "${n}"`); return false; }) };
  const dateWords = /\b(today|tomorrow|yesterday|tonight|week|weeks|month|months|year|years|day|days|quarter|fy|expir\w*|expiry|due|overdue|late|delayed|lapsed|deadline|before|after|until|till|since|between|by|from|to|jan\w*|feb\w*|mar\w*|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*|20\d\d|\d{1,2}[-/.]\d{1,2})\b/;
  if ((out.dueFrom || out.dueTo) && !dateWords.test(q)) { out.dueFrom = ''; out.dueTo = ''; dropped.push('due date'); }
  if (out.years.length && !/\b(?:20\d\d|\d{2}-\d{2}|year|years|fy|financial|fiscal|this year|last year)\b/.test(q)) { out.years = []; dropped.push('year'); }
  if ((out.amountMin || out.amountMax) && !/\d|lakh|lac|crore|thousand|million|hundred|above|below|over|under|between|more than|less than|at least|at most/.test(q)) { out.amountMin = 0; out.amountMax = 0; out.amountColumn = ''; dropped.push('amount'); }
  return { form: out, dropped };
}

// Asks Ollama. Returns { ok: true, form } or { ok: false, note } (the note says what to do).
async function askOllama(question, all, now, context = '') {
  const ai = aiSettings();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(3, Number(ai.timeoutSeconds) || 30) * 1000);
  try {
    const response = await fetch(`${String(ai.url).replace(/\/+$/, '')}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: ai.model, stream: false, format: ai.trained ? require('./training/prompt').FORM_SCHEMA : AI_FORM, keep_alive: '30m',
        options: { temperature: 0, num_ctx: ai.trained || skillsMd.promptExtras(config, now).count ? 4096 : 3072, num_predict: 450 }, // a longer prompt (skills file) needs a bigger memory
        messages: [{ role: 'system', content: aiPrompt(all, now, context) }, { role: 'user', content: question }],
      }),
    });
    if (response.status === 404) return { ok: false, note: `The AI model ${ai.model} is not installed. In a command window run: ollama pull ${ai.model}` };
    if (!response.ok) return { ok: false, note: `The local AI answered with an error (${response.status}).` };
    const data = await response.json();
    let form;
    try { form = JSON.parse(data && data.message && data.message.content); } catch (err) { return { ok: false, note: 'The local AI gave an answer that could not be read, so only the quick reader was used.' }; }
    return form && typeof form === 'object' ? { ok: true, form } : { ok: false, note: 'The local AI gave an empty answer.' };
  } catch (err) {
    if (err && err.name === 'AbortError') return { ok: false, note: `The local AI took longer than ${ai.timeoutSeconds || 30} seconds, so only the quick reader was used.` };
    return { ok: false, note: 'The local AI (Ollama) is not running, so only the quick reader was used. Start Ollama to use it.' };
  } finally {
    clearTimeout(timer);
  }
}

// Cleans what the AI returned: short lists of short texts, sane numbers, real dates. Anything else is dropped.
function cleanForm(form) {
  const list = (v) => (Array.isArray(v) ? v : []).map((x) => String(x == null ? '' : x).replace(/[\r\n]+/g, ' ').trim().slice(0, 80)).filter(Boolean).slice(0, 8);
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : 0);
  const column = ['value', 'billed', 'unbilled'].includes(String(form.amount_column)) ? String(form.amount_column) : '';
  return {
    columns: list(form.columns), allColumns: form.all_columns === true,
    customers: list(form.customers), managers: list(form.managers), jobCodes: list(form.job_codes),
    years: list(form.years).filter((y) => /^20\d{2}(\s*[-\u2013/]\s*(20)?\d{2})?$/.test(y)), // v51: drops garbage such as "]," from the model
    statuses: list(form.statuses),
    amountColumn: column, amountMin: column ? num(form.amount_min) : 0, amountMax: column ? num(form.amount_max) : 0,
    dueFrom: validDay(form.due_from), dueTo: validDay(form.due_to),
    sortBy: String(form.sort_by || '').replace(/[^a-zA-Z .\-]/g, '').trim().slice(0, 30), sortDesc: form.sort_desc !== false,
    top: num(form.top) ? Math.min(num(form.top), 5000) : 0, groupBy: String(form.group_by || '').replace(/[^a-zA-Z .\-]/g, '').trim().slice(0, 30),
  };
}

// The form as one plain sentence, in the words the quick reader already understands.
function formToSentence(f) {
  const parts = [];
  parts.push(f.allColumns ? 'show all columns' : f.columns.length ? `show ${f.columns.join(', ')}` : 'show');
  const names = [...f.customers, ...f.managers, ...f.jobCodes];
  if (names.length) parts.push(`${f.columns.length || f.allColumns ? 'of ' : ''}${names.join(' ')}`);
  if (f.statuses.length) parts.push(f.statuses.join(' '));
  f.years.forEach((y) => {
    const m = /^(20\d{2})\s*[-\u2013/]\s*(?:20)?(\d{2})$/.exec(y);
    if (m) parts.push(`FY ${m[1]}-${m[2]}`);
    else if (/^20\d{2}$/.test(y)) parts.push(`FY ${y}`);
  });
  if (f.amountColumn && (f.amountMin || f.amountMax)) {
    if (f.amountMin && f.amountMax) parts.push(`with ${f.amountColumn} between ${f.amountMin} and ${f.amountMax}`);
    else if (f.amountMin) parts.push(`with ${f.amountColumn} above ${f.amountMin}`);
    else parts.push(`with ${f.amountColumn} below ${f.amountMax}`);
  }
  if (f.dueFrom && f.dueTo) parts.push(`expiring from ${f.dueFrom} to ${f.dueTo}`);
  else if (f.dueFrom) parts.push(`expiring from ${f.dueFrom}`);
  else if (f.dueTo) parts.push(`expiring until ${f.dueTo}`);
  if (f.groupBy) parts.push(`per ${f.groupBy}`);
  if (f.sortBy) parts.push(`sorted by ${f.sortBy} ${f.sortDesc ? 'highest first' : 'lowest first'}`);
  if (f.top) parts.push(`top ${f.top}`);
  return parts.join(' ');
}

const hasAnyFilter = (f) => ['acaRef', 'year', 'incharge', 'customer', 'procStatus'].some((k) => (f[k] || []).length) || f.amountColumn || f.expiryFrom || f.expiryTo;

// ---------------------------------------------------------------------------------
// FOLLOW-UP QUESTIONS in one chat: "only completed", "add billed", "now for JSW", "also SAIL", "expiring next month",
// "remove billed", "remove the date filter", "any status". The page sends the report that is on screen (its columns and filters);
// a follow-up changes only what it names and keeps the rest. A question that clearly starts a new report ("show customer and
// value of tata", "start over") is read on its own, as before.
// ---------------------------------------------------------------------------------
const FILTER_KEYS = ['acaRef', 'year', 'incharge', 'customer', 'procStatus'];
const FOLLOW_HELP = 'I could not tell what to change in the report above. Try: "only completed", "add billed", "now for JSW", "first two columns", "remove the last column", "expiring next month", or "any status".';

// The report on screen, checked: only known columns, real-looking filters.
function cleanPrevious(previous) {
  if (!previous || typeof previous !== 'object') return null;
  const known = reportColumns();
  const columns = (Array.isArray(previous.columns) ? previous.columns : []).map((c) => known.find((k) => k.column === c)).filter(Boolean);
  if (!columns.length) return null;
  const f = previous.filters && typeof previous.filters === 'object' ? previous.filters : {};
  const list = (v) => (Array.isArray(v) ? v : []).filter((x) => typeof x === 'string').slice(0, 500);
  const money = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? '' : Number(v));
  const filters = {
    ...emptyFilters(),
    acaRef: list(f.acaRef), year: list(f.year), incharge: list(f.incharge), customer: list(f.customer), procStatus: list(f.procStatus),
    amountColumn: typeof f.amountColumn === 'string' ? f.amountColumn : '', amountMin: money(f.amountMin), amountMax: money(f.amountMax),
    expiryFrom: validDay(f.expiryFrom), expiryTo: validDay(f.expiryTo),
  };
  if (!(config.listColumns || []).some((c) => c.type === 'money' && c.column === filters.amountColumn)) Object.assign(filters, { amountColumn: '', amountMin: '', amountMax: '' });
  const env = skillEnv();
  const group = typeof previous.group === 'string' && env.groupable.has(previous.group) ? previous.group : '';
  const ps = previous.sort && typeof previous.sort === 'object' ? previous.sort : null;
  const sort = ps && (ps.column === '__count' || known.some((k) => k.column === ps.column)) ? { column: ps.column, dir: ps.dir === 'asc' ? 'asc' : 'desc' } : null;
  const limit = Number.isFinite(Number(previous.limit)) && Number(previous.limit) > 0 ? Math.min(Math.round(Number(previous.limit)), 5000) : 0;
  const ranks = [...new Set((Array.isArray(previous.ranks) ? previous.ranks : Array.isArray(previous.sort && previous.sort.ranks) ? previous.sort.ranks : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= limit))].sort((a, b) => a - b); // v52: "second / third highest" stays after a follow-up
  return { columns, filters, group, sort, limit, ranks };
}

function amountParts(f) {
  const lo = f.amountMin !== '' && f.amountMin !== null;
  const hi = f.amountMax !== '' && f.amountMax !== null;
  if (!f.amountColumn || (!lo && !hi)) return [];
  const col = (config.listColumns || []).find((c) => c.column === f.amountColumn);
  // "above 50 lakhs" is stored as 5000000.01 and "below 50 lakhs" as 4999999.99 (so the limit itself is not included)
  const strictLo = lo && Math.round(Number(f.amountMin) * 100) % 100 === 1;
  const strictHi = hi && Math.round(Number(f.amountMax) * 100) % 100 === 99;
  const a = lo ? rupees(strictLo ? Math.round(Number(f.amountMin)) : f.amountMin) : '';
  const b = hi ? rupees(strictHi ? Math.round(Number(f.amountMax) + 0.01) : f.amountMax) : '';
  const how = lo && hi ? `between ${a} and ${b}` : lo ? `${strictLo ? 'above' : 'from'} ${a}` : `${strictHi ? 'below' : 'up to'} ${b}`;
  return [`Amount: ${col ? col.label : 'Amount'} ${how}`];
}

// "Columns: ... | filters" for a set of columns and filters.
function describe(columns, filters, extra = {}) {
  const f = finish(filters, [], 'follow', amountParts(filters));
  const more = skills.describeSkills(extra, labelOfColumn, kindOfColumn);
  return `Columns: ${columns.map((c) => c.label).join(', ')} | ${f.empty ? 'No filter (all projects)' : f.summary}${more ? ' | ' + more : ''}`;
}

// ---- POSITION words for columns: "first two columns", "last column", "2nd and 3rd column", "columns 2 to 4", "remove the first column" ----
const POS_NUMS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const POS_ORD = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
const posNum = (w) => (/^\d+$/.test(w) ? Number(w) : POS_NUMS[w]);
// Finds a position phrase in the text. Returns { start, end, remove, spec } or null (spec: first n | last n | list of places | range).
function parsePositional(text) {
  const t = String(text || '').toLowerCase();
  const NUM = '(\\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten)';
  const COL = '(?:columns?|cols?|fields?)';
  let m;
  let spec = null;
  const ORDW = '(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|final|\\d+(?:st|nd|rd|th))';
  const several = new RegExp(`\\b${ORDW}\\s*(?:,|and|&)\\s*(?:the\\s+)?${ORDW}\\b`).test(t); // "first and last column": a list of places
  if (!several && (m = new RegExp(`\\b(first|top|initial|leftmost|last|final|bottom|rightmost)\\s+(?:${NUM}\\s*${COL}\\b|${COL}\\b|${NUM}(?=\\s*$|\\s*[.,!?;]|\\s+(?:and|for|of|only|alone)\\b))`).exec(t)) && !(m[3] && /^(top|bottom)$/.test(m[1]))) {
    const dir = /^(first|top|initial|leftmost)$/.test(m[1]) ? 'first' : 'last';
    spec = { type: dir, n: m[2] ? posNum(m[2]) || 1 : m[3] ? posNum(m[3]) || 1 : 1 };
  } else if ((m = new RegExp(`\\b${COL}\\s*(?:no\\.?|number|#)?\\s*(\\d+)\\s*(?:to|-|through|till|until)\\s*(\\d+)\\b`).exec(t)) || (m = new RegExp(`\\b(\\d+)\\s*(?:to|-|through|till|until)\\s*(\\d+)\\s*${COL}\\b`).exec(t))) {
    spec = { type: 'range', from: Number(m[1]), to: Number(m[2]) };
  } else if (new RegExp(`\\b${COL}\\b`).test(t)) {
    const places = [];
    let first = -1;
    let last = -1;
    const re = /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|final|(\d+)(?:st|nd|rd|th))\b|\bcolumns?\s*(?:no\.?|number|#)?\s*(\d+)\b/g;
    let x;
    while ((x = re.exec(t))) {
      if (first < 0) first = x.index;
      last = x.index + x[0].length;
      places.push(x[3] ? Number(x[3]) : x[2] ? Number(x[2]) : /^(last|final)$/.test(x[1]) ? -1 : POS_ORD[x[1]]);
    }
    if (places.length) { m = { index: first, 0: t.slice(first, last) }; spec = { type: 'list', places }; }
  }
  if (!spec) return null;
  // the word "columns" right after the match belongs to the phrase
  let start = m.index;
  let end = m.index + m[0].length;
  const tail = /^\s*(?:columns?|cols?|fields?)\b/.exec(t.slice(end));
  if (tail) end += tail[0].length;
  const before = t.slice(0, start);
  const gone = /\b(?:remove|hide|drop|without|exclude|delete|skip|ignore|except|but)\s+(?:the\s+|those\s+|these\s+)?$/.exec(before);
  if (gone) start = gone.index;
  else { const lead = /\b(?:the|only|just)\s+$/.exec(before); if (lead) start = lead.index; }
  return { start, end, remove: !!gone, spec };
}

// Applies a position phrase to the columns on screen. Returns { columns, change } or null when nothing sensible is left.
function applyPositional(found, columns) {
  const n = columns.length;
  const { spec } = found;
  const idx = [];
  const add = (i) => { if (i >= 1 && i <= n && !idx.includes(i)) idx.push(i); };
  if (spec.type === 'first') for (let i = 1; i <= Math.min(spec.n, n); i++) add(i);
  else if (spec.type === 'last') for (let i = Math.max(1, n - spec.n + 1); i <= n; i++) add(i);
  else if (spec.type === 'range') for (let i = Math.min(spec.from, spec.to); i <= Math.max(spec.from, spec.to); i++) add(i);
  else spec.places.forEach((p) => add(p === -1 ? n : p));
  if (!idx.length) return null;
  idx.sort((a, b) => a - b);
  const picked = idx.map((i) => columns[i - 1]);
  const kept = found.remove ? columns.filter((c) => !picked.includes(c)) : picked;
  if (!kept.length) return null;
  const names = picked.map((c) => c.label).join(', ');
  return { columns: kept, change: found.remove ? `removed column${picked.length > 1 ? 's' : ''} ${names}` : `columns: ${kept.map((c) => c.label).join(', ')}` };
}

// Is this a follow-up to the report on screen, or a new report?
function followMode(text) {
  const lower = text.toLowerCase();
  if (/\b(start over|start again|new report|new question|from scratch|reset)\b/.test(lower)) return 'fresh';
  if (parsePositional(lower)) return 'follow'; // "just the first two columns" always refers to the report on screen
  if (isSkillFound(skills.extract(lower, skillEnv()))) return 'follow'; // "top 5", "sort by billed", "per customer", "how many projects" refer to the report on screen
  const cue = /^\s*(?:and|also|now|then|ok(?:ay)?|so|next|add|plus|but|only|just|what about|how about|same|those|these|them|that|it|instead|change|replace|remove|hide|drop|without|exclude|delete|clear|ignore|keep|narrow|make|any|all customers|all status)\b/.test(lower)
    || /\b(those|these|them|same|above|earlier|previous|that one|too|as well|also)\b/.test(lower);
  if (cue) return 'follow';
  if (/\b(show|give|list|display|report|fetch|get|print|columns?)\b/.test(lower)) return 'fresh';
  return findReportColumns(lower, []).columns.length ? 'fresh' : 'follow'; // "tata", "completed ones", "value above 50 lakhs" refine; "customer and billed of tata" is a new report
}

const CLEAR_KEYS = {
  customer: /\b(customers?|clients?|compan(?:y|ies))\b/, incharge: /\b(managers?|incharges?|in-charges?|pms?)\b/, procStatus: /\b(status(?:es)?|procurement)\b/,
  year: /\b(years?|fy|financial)\b/, expiry: /\b(dates?|expiry|expiring|due)\b/, amount: /\b(amounts?|values?|billed|unbilled)\b/, acaRef: /\b(job[- ]?codes?|aca|ref)\b/,
};
function clearFilter(filters, key) {
  if (key === 'expiry') Object.assign(filters, { expiryFrom: '', expiryTo: '' });
  else if (key === 'amount') Object.assign(filters, { amountColumn: '', amountMin: '', amountMax: '' });
  else filters[key] = [];
}

// Applies a follow-up to the report on screen with the quick reader. Returns { changed, plan }.
function followUp(text, all, now, prev) {
  const lower = text.toLowerCase();
  const adding = /\b(also|plus|as well|too|along with|in addition|add|include|including)\b/.test(lower) || /^\s*and\b/.test(lower);
  const filters = JSON.parse(JSON.stringify(prev.filters));
  let columns = [...prev.columns];
  const changes = [];
  let understood = false;
  let head = text;

  // "the first two columns", "last column", "remove the second column": by position in the report on screen
  const place = parsePositional(head);
  if (place) {
    const done = applyPositional(place, columns);
    head = head.slice(0, place.start) + ' ' + head.slice(place.end);
    if (done) { columns = done.columns; changes.push(done.change); understood = true; }
    else { understood = true; changes.push(`that does not fit the ${columns.length} column${columns.length === 1 ? '' : 's'} of the report above (at least one column must stay), so no column was changed`); }
  }

  // sort, top N, group, answers, and taking them away again ("top 3", "sort by billed", "per customer", "remove the grouping")
  let sort = prev.sort || null;
  let limit = prev.limit || 0;
  let ranks = prev.ranks || [];
  let group = prev.group || '';
  let answer = null;
  let newGroup = false;
  const sk = skills.extract(head, skillEnv());
  if (isSkillFound(sk)) {
    understood = true;
    head = sk.text;
    if (sk.sort || sk.limit || sk.group || sk.clear.includes('sort')) ranks = []; // a new sort / top N / grouping ends "only rank N"
    if (sk.clear.includes('group') && group) { group = ''; changes.push('grouping removed'); }
    if (sk.clear.includes('sort')) { sort = null; limit = 0; changes.push('sorting and limit removed'); }
    if (sk.group) { newGroup = sk.group !== group; group = sk.group; changes.push(`grouped by ${labelOfColumn(group)}`); }
    if (sk.sort) { sort = sk.sort; changes.push(skills.describeSkills({ sort }, labelOfColumn, kindOfColumn)); }
    if (sk.limit) { limit = sk.limit; changes.push(`top ${limit} only`); }
    if (sk.answer) { answer = sk.answer; changes.push('answer asked'); }
  }

  // "any status", "all customers", "all projects": that filter (or all of them) is switched off
  head = head.replace(/\b(?:all|any|every)\s+(customers?|clients?|managers?|incharges?|status(?:es)?|years?|dates?)\b/gi, (m, w) => {
    const key = /customer|client/i.test(w) ? 'customer' : /manager|incharge/i.test(w) ? 'incharge' : /status/i.test(w) ? 'procStatus' : /year/i.test(w) ? 'year' : 'expiry';
    clearFilter(filters, key); changes.push(`${key === 'expiry' ? 'Due Date' : LABELS[key] || key} filter removed`); understood = true;
    return ' ';
  });
  if (/\ball projects\b/i.test(head)) {
    ['acaRef', 'year', 'incharge', 'customer', 'procStatus', 'expiry', 'amount'].forEach((k) => clearFilter(filters, k));
    changes.push('all filters removed'); understood = true;
    head = head.replace(/\ball projects\b/gi, ' ');
  }

  // "remove billed" (a column) / "remove the date filter" (a filter)
  const rm = /\b(remove|hide|drop|without|exclude|delete|clear|ignore|forget)\b/i.exec(head);
  if (rm) {
    const target = head.slice(rm.index + rm[0].length).toLowerCase();
    head = head.slice(0, rm.index);
    understood = true;
    if (/\b(filters?|conditions?|limits?|restrictions?)\b/.test(target)) {
      Object.entries(CLEAR_KEYS).forEach(([key, re]) => { if (re.test(target)) { clearFilter(filters, key); changes.push(`${key === 'expiry' ? 'Due Date' : key === 'amount' ? 'Amount' : LABELS[key]} filter removed`); } });
    } else {
      const gone = findReportColumns('show ' + target, []).columns;
      const left = columns.filter((c) => !gone.some((g) => g.column === c.column));
      if (gone.length && left.length) { columns = left; changes.push(`removed ${gone.map((g) => g.label).join(', ')}`); }
    }
  }

  // what is asked for (the little opening words are taken off; a "show" is put back so the column reader works)
  head = head.replace(/^\s*(?:(?:and|also|now|then|ok(?:ay)?|so|next|but|please|just|only|add|plus|include|including|what about|how about|same(?: for| but| with)?|instead|change(?: it| that)? to|replace(?: it| that)? with|show me|show|give me|give|filter(?: by)?|keep)\b[\s,:;-]*)+/i, '')
    .replace(/\b(?:too|as well|also)\s*$/i, '').trim();
  let plan = null;
  if (head) {
    plan = reportPlan('show ' + head, all, now);
    FILTER_KEYS.forEach((key) => {
      const found = plan.filters[key] || [];
      if (!found.length) return;
      understood = true;
      const before = filters[key];
      filters[key] = adding ? [...new Set([...before, ...found])] : found;
      if (JSON.stringify(before) !== JSON.stringify(filters[key])) changes.push(`${LABELS[key]}: ${shorten(filters[key])}`);
    });
    if (plan.filters.amountColumn) {
      understood = true;
      Object.assign(filters, { amountColumn: plan.filters.amountColumn, amountMin: plan.filters.amountMin, amountMax: plan.filters.amountMax });
      changes.push(((/Amount: [^|]*/.exec(plan.summary) || [])[0] || amountParts(filters)[0] || 'amount condition').trim());
    }
    if (plan.filters.expiryFrom || plan.filters.expiryTo) {
      understood = true;
      filters.expiryFrom = plan.filters.expiryFrom;
      filters.expiryTo = plan.filters.expiryTo;
      changes.push(`Due Date: ${filters.expiryFrom ? show(filters.expiryFrom) : 'any'} to ${filters.expiryTo ? show(filters.expiryTo) : 'any'}`);
    }
    if (!plan.defaulted) {
      understood = true;
      const merged = adding ? [...columns, ...plan.columns.filter((n) => !columns.some((c) => c.column === n.column))] : plan.columns;
      if (merged.map((c) => c.column).join('|') !== columns.map((c) => c.column).join('|')) changes.push(`columns: ${merged.map((c) => c.label).join(', ')}`);
      columns = merged;
    }
  }
  if (!understood) return { changed: false, plan: null };
  const fitted = fitColumns(columns, false, { group, newGroup, sk, answer });
  columns = fitted.columns;
  if (group && sort && sort.column !== '__count' && !columns.some((c) => c.column === sort.column)) { const c = columnByName(sort.column); if (c && c.type === 'money') columns = [...columns, c]; }
  if (group && !columns.some((c) => c.type === 'money') && sort && sort.column !== '__count') sort = { column: '__count', dir: sort.dir };
  const notes = [...new Set([...(plan ? plan.notes : []).filter((n) => n !== NOTHING_FOUND && !/^No columns were named/.test(n)),
    changes.length ? `Follow-up on the report above: ${changes.join('; ').replace(/\.*$/, '')}.` : 'That is already the case in the report above.'])];
  return { changed: true, plan: { empty: false, columns, defaulted: false, filters, summary: describe(columns, filters, { sort, limit, group }), notes, via: 'follow', followUp: true, sort, limit, group, answer, ranks: ranks.length ? ranks : undefined } };
}

// The local AI, for a question the quick reader could not read. Returns { ok: true, plan } or { ok: false, note, soft? }.
async function planByAi(text, all, now, context = '') {
  const ai = aiSettings();
  const answer = await askOllama(text, all, now, context);
  if (!answer.ok) return { ok: false, note: answer.note };
  const guarded = guardAiForm(cleanForm(answer.form), text);
  const form = guarded.form;
  const plan = reportPlan(formToSentence(form), all, now); // the same checks as a typed question
  if (guarded.dropped.length) plan.notes = [...(plan.notes || []), `The local AI added ${guarded.dropped.join(', ')}, which you did not ask for, so it was left out.`];
  const asked = [...form.customers, ...form.managers, ...form.jobCodes];
  const found = ['customer', 'incharge', 'acaRef'].some((k) => (plan.filters[k] || []).length);
  if (asked.length && !found) {
    return { ok: true, plan: { empty: true, columns: [], defaulted: false, filters: plan.filters, summary: '', via: 'ai',
      notes: [`I could not find "${asked.join('", "')}" among the customers, project managers or job codes. Check the spelling.`] } };
  }
  if (plan.empty || (!hasAnyFilter(plan.filters) && !form.columns.length && !form.allColumns)) return { ok: false, soft: true, note: 'The local AI could not make a report from that either.' };
  return { ok: true, plan: { ...plan, via: 'ai', notes: [...new Set([...plan.notes, `Read with the local AI (${ai.model}). Please check the filters above.`])] } };
}

// v40: the question first goes through the skills file Shortcuts (and the month-range reader); then the normal order below runs.
// When a question was rewritten, the report says so, so nothing is changed silently.
async function reportPlanSmart(question, all, now = new Date(), previous = null, fresh = false) {
  const raw = String(question || '').trim().slice(0, 500);
  const { text, changes } = skillsMd.applyShortcuts(raw, config, now);
  const plan = await reportPlanSmartCore(changes.length ? text.slice(0, 500) : question, all, now, previous, fresh);
  if (!changes.length || !plan || plan.reset) return plan;
  const said = changes.map((c) => `\"${c.from}\" was read as \"${c.to}\"`).join('; ');
  return { ...plan, notes: [...(plan.notes || []), `Skills file: ${said}.`] };
}

// The one function the Custom tab uses now. `previous` = { columns: [column names], filters } of the report on screen (or null);
// `fresh` = true when the person clicked an example or a Recents line (always a new report).
// Order: follow-up (quick reader) -> new report (quick reader) -> the local AI only when the quick reader is stuck.
async function reportPlanSmartCore(question, all, now = new Date(), previous = null, fresh = false) {
  const text = String(question || '').trim().slice(0, 500);
  if (!text) throw userError('Type what report you want first.');
  const ai = aiSettings();
  const prev = fresh ? null : cleanPrevious(previous);

  if (/^\s*(?:start over|start again|new report|new question|from scratch|reset)[\s.!]*$/i.test(text)) {
    return { empty: true, reset: true, columns: [], defaulted: false, filters: emptyFilters(), summary: '', via: 'follow',
      notes: ['Starting a new report. Tell me which columns you want and which projects, for example: "customer, value and billed of tata".'] };
  }
  if (prev && followMode(text) === 'follow') {
    const result = followUp(text, all, now, prev);
    if (result.changed) return result.plan; // v52: a follow-up the quick reader understood is always answered by it (the AI is only for new questions and for follow-ups the reader could not read)
    if (!ai.enabled) return { empty: true, columns: [], defaulted: false, filters: prev.filters, summary: '', notes: [FOLLOW_HELP], via: 'follow' };
    const viaAi = await planByAi(text, all, now, describe(prev.columns, prev.filters, prev));
    if (viaAi.ok) return { ...viaAi.plan, followUp: true };
    if (result.changed) return result.plan; // ai.always, but the AI failed: the quick reader's answer is still good
    return { empty: true, columns: [], defaulted: false, filters: prev.filters, summary: '', notes: [FOLLOW_HELP, viaAi.note], via: 'follow' };
  }

  const rules = reportPlan(text, all, now);
  const stuck = rules.empty || rules.notes.some((n) => /could not read an amount/i.test(n));
  if (!ai.enabled || (!ai.always && !stuck)) return rules;
  const viaAi = await planByAi(text, all, now);
  if (viaAi.ok) return viaAi.plan;
  return { ...rules, notes: [...(viaAi.soft ? rules.notes : rules.notes.filter((n) => n !== NOTHING_REPORT)), viaAi.note] };
}

// v40: checks the skills file against the real names: what every shortcut and example would do. Used by `node check-skills.js`.
async function checkSkills(all, now = new Date()) {
  const data = skillsMd.load(config);
  const problems = data.problems.slice();
  const sayPlan = (plan) => (plan.empty ? `NOT UNDERSTOOD: ${(plan.notes || []).join(' ').slice(0, 120)}` : plan.summary);
  const shortcuts = data.shortcuts.map((sc) => {
    const sample = `projects ${sc.phrases[0]}`;
    const { text } = skillsMd.applyShortcuts(sample, config, now);
    const plan = reportPlan(text, all, now);
    const ok = !plan.empty;
    if (!ok) problems.push({ where: `Shortcut "${sc.phrases[0]}"`, text: `"${text}" is not understood by the reader` });
    return { phrase: sc.phrases.join(' | '), meaning: skillsMd.applyShortcuts(`projects ${sc.phrases[0]}`, config, now).text, ok, result: sayPlan(plan) };
  });
  const examples = data.examples.map((ex) => {
    const { form, problems: bad } = skillsMd.parseForm(ex.form, now);
    if (bad.length) { problems.push({ where: `Example "${ex.title}"`, text: bad.join('; ') }); return { title: ex.title, ok: false, result: bad.join('; ') }; }
    const sentence = formToSentence(cleanForm(form));
    const plan = reportPlan(sentence, all, now);
    const named = [...(form.customers || []), ...(form.managers || []), ...(form.job_codes || [])];
    const missing = named.length && !['customer', 'incharge', 'acaRef'].some((k) => (plan.filters[k] || []).length);
    const ok = !plan.empty && !missing;
    if (!ok) problems.push({ where: `Example "${ex.title}"`, text: missing ? `the name(s) ${named.join(', ')} were not found among the real customers / managers / job codes` : 'the form does not make a report' });
    return { title: ex.title, ok, result: sayPlan(plan) };
  });
  const extras = skillsMd.promptExtras(config, now);
  return { file: data.file, found: data.found, shortcuts, examples, rules: data.rules.length, words: data.words.length, problems,
    prompt: { used: extras.used, max: extras.maxChars, dropped: extras.dropped } };
}

// Loads the model into memory when the server starts, so the first question is not slow. Does nothing if Ollama is off.
function warmUp() {
  const ai = aiSettings();
  if (!ai.enabled) return;
  fetch(`${String(ai.url).replace(/\/+$/, '')}/api/generate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: ai.model, prompt: '', stream: false, keep_alive: '30m' }),
  }).catch(() => {});
}

module.exports = { askToFilters, parseByRules, reportPlan, reportPlanSmart, reportColumns, warmUp, columnAt, skillEnv, checkSkills, aiPrompt };
// v43: everyday-wording reader (intent.js). Delete this line to switch it off.
require('./intent').install(module.exports, { reportPlan, planByAi, aiSettings, cleanPrevious, describe, emptyFilters });






