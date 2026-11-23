// "Ask in plain words": the person types a question and it becomes the SAME filters the page
// already has. It works in two steps:
//   1) QUICK MATCH (this file's own code, instant): looks for the real names, ACA Ref Nos, years,
//      months and dates inside the question. No AI is used, so it is fast and exact.
//   2) AI HELPER (Ollama on this PC), only when step 1 finds nothing: a small model reads the
//      question and every name it gives is checked against the real values in MySQL.
// Neither step writes SQL or touches the data. The page just ticks the filters.
const config = require('./config');

function userError(message) {
  const err = new Error(message);
  err.isUser = true; // the server shows this message to the person using the page
  return err;
}

// Settings come from config.js ("ollama"); these are the fallbacks.
const settings = () => ({ url: 'http://127.0.0.1:11434', model: 'llama3.2:3b', timeoutMs: 60000, fallback: true, ...(config.ollama || {}) });

const LABELS = { acaRef: 'ACA Ref No', year: 'Year', incharge: 'Project Incharge', customer: 'Customer' };
const NOTHING_FOUND = 'I could not find any filter in that question. Try a name exactly as it appears (like GAJENDRA), a month (like March 2027), or "expiring next month".';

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
function finish(filters, notes, via) {
  const parts = [];
  ['acaRef', 'year', 'incharge', 'customer'].forEach((key) => {
    if (filters[key].length) parts.push(`${LABELS[key]}: ${shorten(filters[key])}`);
  });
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
  const found = [...new Set(String(text).toLowerCase().match(/\b(pending|completed?|cancell?ed|in progress|billed|unbilled|status|amount|value|crores?|lakhs?|above|below|greater|more than|less than)\b/g) || [])];
  if (!found.length) return '';
  return `There is no filter for "${found.join('", "')}". Only ACA Ref No, Year, Project Incharge, Customer and PO expiry dates can be set from this box, so those words were ignored.`;
}

const emptyFilters = () => ({ acaRef: [], year: [], incharge: [], customer: [], expiryFrom: '', expiryTo: '' });

// =====================================================================================
// STEP 1: quick match (no AI)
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
    if (allowParts && ow.some((w) => w.length >= 4 && !/^\d+$/.test(w) && !SKIP.has(w) && qSet.has(w))) part.push(opt);
  });
  return full.length ? full : part;
}

const MONTHS = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6,
  july: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9, october: 10, oct: 10,
  november: 11, nov: 11, december: 12, dec: 12,
};

function parseByRules(question, all, now) {
  const q = String(question);
  const notes = [];
  const filters = emptyFilters();
  const words = wordsOf(q);
  const qSet = new Set(words);
  const qSpaced = ' ' + words.join(' ') + ' ';

  filters.acaRef = findNames(qSpaced, qSet, all.acaRef || [], false);
  filters.incharge = findNames(qSpaced, qSet, all.incharge || [], true);
  filters.customer = findNames(qSpaced, qSet, all.customer || [], true);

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
  } else if ((next = rest.match(/\bnext\s+(\d{1,4})\s*(day|week|month)s?\b/))) {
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
  const result = finish(filters, notes, 'quick');
  const hint = unsupportedNote(q);
  if (hint) result.notes.push(hint);
  return result;
}

// =====================================================================================
// STEP 2: the AI helper (only used when the quick match found nothing)
// =====================================================================================
const listOfText = { type: 'array', items: { type: 'string' } };
const SCHEMA = {
  type: 'object',
  properties: {
    incharge: listOfText,
    customer: listOfText,
    year: listOfText,
    acaRef: listOfText,
    expiryWhen: { type: 'string', enum: ['', 'this_month', 'next_month', 'last_month', 'this_year', 'next_year'] },
    expiryMonth: { type: 'integer' },
    expiryYear: { type: 'integer' },
  },
  required: ['incharge', 'customer', 'year', 'acaRef', 'expiryWhen', 'expiryMonth', 'expiryYear'],
};

function messagesFor(question, now) {
  const system =
    `Turn a question about project records into JSON filters. Today is ${ymd(now)}.\n` +
    `incharge: person names (project incharge). customer: company names. year: financial year like 2025-26. ` +
    `acaRef: reference numbers like ACAPL/01/25-26. expiryWhen: this_month, next_month, last_month, this_year, next_year or "". ` +
    `expiryMonth: 1-12 or 0. expiryYear: 4-digit year or 0. ` +
    `Copy names exactly as written. Use [] , "" or 0 when not mentioned. Never invent anything.`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: 'projects of Gajendra for Tata expiring in March 2027' },
    { role: 'assistant', content: JSON.stringify({ incharge: ['Gajendra'], customer: ['Tata'], year: [], acaRef: [], expiryWhen: '', expiryMonth: 3, expiryYear: 2027 }) },
    { role: 'user', content: question },
  ];
}

async function callOllama(question, now) {
  const s = settings();
  const body = {
    model: s.model,
    stream: false,
    keep_alive: '30m', // stays loaded for a while, so the next question is quick
    options: { temperature: 0, num_ctx: 2048, num_predict: 200 },
    format: SCHEMA,
    messages: messagesFor(question, now),
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number(s.timeoutMs) || 60000);
  const send = () => fetch(`${String(s.url).replace(/\/+$/, '')}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: controller.signal,
  });
  try {
    let response;
    try {
      response = await send();
      if (response.status === 400) { body.format = 'json'; response = await send(); } // an older Ollama: plain JSON mode
    } catch (err) {
      if (err.name === 'AbortError') throw userError('The AI took too long to answer.');
      throw userError(`Could not reach Ollama at ${s.url}. Start the Ollama app (or run "ollama serve").`);
    }
    if (!response.ok) {
      let detail = '';
      try { detail = (await response.json()).error || ''; } catch (err) { /* no details */ }
      if (response.status === 404) throw userError(`The model "${s.model}" is not installed. Run:  ollama pull ${s.model}`);
      throw userError('Ollama gave an error' + (detail ? ': ' + detail : '.'));
    }
    const data = await response.json();
    try {
      return JSON.parse(data.message.content);
    } catch (err) {
      throw userError('The AI gave an answer that could not be read.');
    }
  } finally {
    clearTimeout(timer);
  }
}

// Loads the model into memory in the background when the server starts, so the first question
// that needs the AI is not slow. Silent if Ollama is not running.
async function warmUp() {
  const s = settings();
  if (s.fallback === false) return;
  try {
    await fetch(`${String(s.url).replace(/\/+$/, '')}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: s.model, keep_alive: '30m' }),
      signal: AbortSignal.timeout(120000),
    });
  } catch (err) { /* Ollama is off: nothing to do */ }
}

const list = (v) => (Array.isArray(v) ? v : []).filter((x) => typeof x === 'string').map((x) => x.trim().slice(0, 100)).filter(Boolean).slice(0, 20);
const toInt = (v) => { const n = Number(v); return Number.isInteger(n) ? n : 0; };

// Real values the AI's words point at: same text, or the words appear inside the real value.
function matchValues(wanted, available) {
  const found = new Set();
  const missing = [];
  wanted.forEach((raw) => {
    const w = norm(raw);
    let hits = available.filter((o) => norm(o) === w);
    if (!hits.length && w.length >= 3) hits = available.filter((o) => norm(o).includes(w));
    if (!hits.length) hits = available.filter((o) => { const n = norm(o); return n.length >= 4 && w.includes(n); });
    if (hits.length) hits.forEach((h) => found.add(h)); else missing.push(raw);
  });
  return { values: [...found], missing };
}

function matchYears(wanted, available) {
  const found = new Set();
  const missing = [];
  wanted.forEach((raw) => {
    let v = String(raw).trim();
    let m = v.match(/(\d{4})\s*[-\/–]\s*(\d{2,4})/);
    if (m) v = `${m[1]}-${m[2].slice(-2)}`;
    else if ((m = v.match(/\b(\d{2})\s*[-\/]\s*(\d{2})\b/))) v = `20${m[1]}-${m[2]}`;
    else if ((m = v.match(/\b(\d{4})\b/))) v = m[1];
    const hits = /^\d{4}$/.test(v) ? available.filter((o) => o.startsWith(v)) : available.filter((o) => norm(o) === norm(v));
    if (hits.length) hits.forEach((h) => found.add(h)); else missing.push(raw);
  });
  return { values: [...found], missing };
}

// raw = what the AI said, all = every real value from MySQL (the same lists the dropdowns use).
function interpret(raw, all, now) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const notes = [];
  const filters = emptyFilters();
  ['acaRef', 'incharge', 'customer'].forEach((key) => {
    const { values, missing } = matchValues(list(r[key]), all[key] || []);
    filters[key] = values;
    missing.forEach((name) => notes.push(`${LABELS[key]} "${name}" was not found, so it was ignored.`));
  });
  const years = matchYears(list(r.year), all.year || []);
  filters.year = years.values;
  years.missing.forEach((name) => notes.push(`Year "${name}" was not found, so it was ignored.`));

  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const month = toInt(r.expiryMonth);
  const year = toInt(r.expiryYear);
  const when = String(r.expiryWhen || '');
  let from = '';
  let to = '';
  if (when === 'this_month') [from, to] = monthRange(y, m);
  else if (when === 'next_month') [from, to] = monthRange(y, m + 1);
  else if (when === 'last_month') [from, to] = monthRange(y, m - 1);
  else if (when === 'this_year') [from, to] = [`${y}-01-01`, `${y}-12-31`];
  else if (when === 'next_year') [from, to] = [`${y + 1}-01-01`, `${y + 1}-12-31`];
  else if (month >= 1 && month <= 12) {
    const useYear = year >= 2000 && year <= 2100 ? year : y;
    [from, to] = monthRange(useYear, month);
    if (useYear !== year) notes.push(`No year was given, so ${useYear} was used for the PO expiry.`);
  } else if (year >= 2000 && year <= 2100) {
    [from, to] = [`${year}-01-01`, `${year}-12-31`];
  }
  filters.expiryFrom = from;
  filters.expiryTo = to;
  return finish(filters, notes, 'ai');
}

// The one function the server uses.
async function askToFilters(question, all) {
  const text = String(question || '').trim().slice(0, 500);
  if (!text) throw userError('Type a question first.');
  const now = new Date();
  const quick = parseByRules(text, all, now);
  if (!quick.empty) return quick;                       // found by the quick match: no AI needed
  if (settings().fallback === false) return quick;      // AI helper switched off in config.js
  try {
    const ai = interpret(await callOllama(text, now), all, now);
    const hint = unsupportedNote(text);
    if (hint) ai.notes.push(hint);
    return ai;
  } catch (err) {
    if (!err.isUser) throw err;
    // The AI is off or too slow: say so, but still explain what the quick match could not find.
    return { ...quick, notes: [...quick.notes, `(The AI helper could not help: ${err.message})`] };
  }
}

module.exports = { askToFilters, parseByRules, interpret, warmUp };