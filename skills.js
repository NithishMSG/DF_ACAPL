// The extra skills of the Custom chat, all plain code (no AI, nothing leaves this PC):
//   SORT        "sort by value", "highest value first", "latest due date first", "in descending order"
//   TOP / LIMIT "top 5", "bottom 3 by billed", "first 10 projects", "limit to 20"
//   GROUP       "total value per customer", "customer wise", "count of projects by manager", "top 5 customers by value"
//   ANSWERS     "how many projects", "total billed of tata", "average value", "which customer has the highest value?"
// extract() takes the typed question and returns what it found, plus the question WITHOUT those words,
// so the normal reader (columns, names, statuses, amounts, dates) only sees what is left.
// `env` is made by ask.js: { columnAt(tokens, i), groupable: Set of column names, valueColumn, dateColumn }.

const NUM_WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, fifty: 50, hundred: 100 };
const NUM = '(\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|fifty|hundred)';
const numOf = (w) => (/^\d+$/.test(w) ? Number(w) : NUM_WORDS[w] || 0);
const MAX_LIMIT = 5000;

const DESC = /\b(desc|descending|highest|largest|biggest|greatest|maximum|max|latest|newest|top|best|most)\b/;
const ASC = /\b(asc|ascending|lowest|smallest|earliest|oldest|soonest|minimum|min|bottom|worst|least|fewest)\b/;
// 'asc' | 'desc' | '' for a little text such as "from lowest to highest" or "highest first"
function direction(text) {
  const s = String(text || '').toLowerCase();
  if (/(?:lowest|smallest|earliest|oldest|soonest|low|a)\s+to\s/.test(s)) return 'asc';
  if (/(?:highest|largest|biggest|high|z)\s+to\s/.test(s)) return 'desc';
  if (DESC.test(s)) return 'desc';
  if (ASC.test(s)) return 'asc';
  return '';
}
// what may follow a sort column: "highest first", "in descending order", "from lowest to highest" ...
const DIR_TAIL = '^\\s*(?:in\\s+)?(?:(?:the\\s+)?order\\s+)?(?:of\\s+)?(ascending|descending|asc|desc|(?:from\\s+)?(?:highest|largest|biggest)\\s+(?:to\\s+(?:lowest|smallest)|first)|(?:from\\s+)?(?:lowest|smallest|earliest|oldest|soonest)\\s+(?:to\\s+(?:highest|largest|biggest)|first)|(?:latest|newest)\\s+first|a\\s+to\\s+z|z\\s+to\\s+a|high\\s+to\\s+low|low\\s+to\\s+high)(?:\\s+order)?';
const COUNT_NOUN = '(?:projects?|pos?|jobs?|orders?|job\\s+codes?)';

function extract(question, env) {
  let t = ' ' + String(question || '').toLowerCase().replace(/\s+/g, ' ') + ' ';
  const out = { sort: null, limit: 0, group: null, metrics: null, countOnly: false, answer: null, clear: '', text: '' };
  const cutAt = (from, to) => { t = t.slice(0, from) + ' ' + t.slice(to); };

  // The first column phrase at the start of `str`: { col, end } (end = characters used) or null.
  const peek = (str) => {
    const words = str.match(/\S+/g) || [];
    const clean = words.slice(0, 5).map((w) => w.replace(/[?!.,;:]+$/, '')).filter(Boolean);
    const hit = clean.length ? env.columnAt(clean, 0) : null;
    if (!hit) return null;
    let end = 0;
    let k = 0;
    const rx = /\S+/g;
    let x;
    while (k < hit.len && (x = rx.exec(str))) { end = x.index + x[0].length; k++; }
    return { col: hit.col, end };
  };
  // Finds `prefix` followed by a column phrase. On success the whole thing is cut out of the text.
  // opts.filter(col) limits which columns count; opts.tail = regex text for what may follow (cut too).
  const prefixCol = (prefix, opts = {}) => {
    const re = new RegExp(prefix.source, 'g');
    let m;
    while ((m = re.exec(t))) {
      const start = m.index + m[0].length;
      const hit = peek(t.slice(start));
      if (hit && (!opts.filter || opts.filter(hit.col))) {
        let end = start + hit.end;
        let tail = null;
        if (opts.tail) { tail = new RegExp(opts.tail).exec(t.slice(end)); if (tail) end += tail[0].length; }
        cutAt(m.index, end);
        return { col: hit.col, tail: tail ? tail[0] : '' };
      }
      if (!m[0].length) re.lastIndex++;
    }
    return null;
  };
  const isGroup = (c) => env.groupable.has(c.column);
  const isMoney = (c) => c.type === 'money';
  const defaultMetric = () => env.valueColumn;
  const sortBy = (col, dir) => { out.sort = { column: col, dir }; };
  const moneyIn = (str) => { // the first money column named in a bit of text
    const words = (str.match(/\S+/g) || []).map((w) => w.replace(/[?!.,;:]+$/, '')).filter(Boolean);
    for (let i = 0; i < words.length; i++) { const h = env.columnAt(words, i); if (h && isMoney(h.col)) return h.col; }
    return null;
  };

  // ---------- 1. SORT ----------
  const byHit = prefixCol(/\b(?:sort(?:ed)?|order(?:ed)?|arrange(?:d)?|rank(?:ed)?)\s+(?:(?:them|it|these|those|the\s+\w+)\s+)?by\s+(?:the\s+)?/, { tail: DIR_TAIL });
  if (byHit) sortBy(byHit.col.column, direction(byHit.tail) || (isMoney(byHit.col) ? 'desc' : 'asc'));
  if (!out.sort) { // "highest value first", "latest due date first"
    const re = /\b(highest|largest|biggest|lowest|smallest|latest|newest|earliest|oldest|soonest)\s+(?:(?:the|by|of)\s+)?/g;
    let m;
    while ((m = re.exec(t))) {
      const start = m.index + m[0].length;
      const h = peek(t.slice(start));
      if (h) {
        const after = /^\s*first\b/.exec(t.slice(start + h.end));
        if (after) { cutAt(m.index, start + h.end + after[0].length); sortBy(h.col.column, direction(m[1])); break; }
      }
    }
  }
  if (!out.sort) { // "highest first", "latest first" (no column named)
    const m = /\b(highest|largest|biggest|lowest|smallest|latest|newest|earliest|oldest|soonest)\s+first\b/.exec(t);
    if (m) {
      const dateWord = /latest|newest|earliest|oldest|soonest/.test(m[1]);
      const col = dateWord && env.dateColumn ? env.dateColumn : defaultMetric();
      if (col) { cutAt(m.index, m.index + m[0].length); sortBy(col.column, direction(m[1])); }
    }
  }
  if (!out.sort && defaultMetric()) { // "in descending order", "sort descending", "from highest to lowest"
    const m = /\b(?:(?:sort|order|arrange|rank)(?:ed)?\s+(?:them\s+)?)?(?:in\s+)?(ascending|descending|asc|desc)(?:\s+order)?\b|\bfrom\s+(?:highest|lowest|largest|smallest|biggest)\s+to\s+(?:highest|lowest|largest|smallest|biggest)\b/.exec(t);
    if (m) { cutAt(m.index, m.index + m[0].length); sortBy(defaultMetric().column, direction(m[0].replace(/^.*?(?=from\s)/, '')) || direction(m[1])); }
  }
  const explicitSort = Boolean(out.sort);

  // ---------- 2. TOP / BOTTOM N, FIRST N, LIMIT ----------
  {
    const re = new RegExp('\\b(top|bottom|best|worst|highest|lowest|largest|biggest|smallest)\\s+' + NUM + '\\b\\s*', 'g');
    let m;
    while ((m = re.exec(t))) {
      const n = numOf(m[2]);
      if (!n) continue;
      const desc = /^(top|best|highest|largest|biggest)$/.test(m[1]);
      const at = m.index;
      cutAt(at, at + m[0].length);
      out.limit = Math.min(n, MAX_LIMIT);
      let metric = '';
      // "top 5 customers": the word after the number names a column to total per
      const next = peek(t.slice(at));
      if (next && isGroup(next.col)) { out.group = next.col.column; cutAt(at, at + (/^\s*/.exec(t.slice(at))[0].length) + next.end); }
      // "... by total value", "... by number of projects"
      const by = /^\s*(?:by|with|on|as\s+per|based\s+on|in\s+terms\s+of)\s+(?:the\s+)?(?:total\s+)?/.exec(t.slice(at));
      if (by) {
        const rest = t.slice(at + by[0].length);
        const cnt = new RegExp('^(?:(?:number|no\\.?|count)\\s+of\\s+)?' + COUNT_NOUN + '\\b').exec(rest);
        const col = peek(rest);
        if (cnt && (/^(?:number|no|count)/.test(cnt[0]) || !col)) { cutAt(at, at + by[0].length + cnt[0].length); metric = '__count'; }
        else if (col && !isGroup(col.col)) { cutAt(at, at + by[0].length + col.end); metric = col.col.column; }
      }
      if (metric) sortBy(metric, desc ? 'desc' : 'asc');
      else if (!explicitSort) sortBy(defaultMetric() ? defaultMetric().column : '__count', desc ? 'desc' : 'asc');
      break;
    }
    if (!out.limit) {
      const f = new RegExp('\\b(?:first|only|just|show)\\s+' + NUM + '\\s+(?:projects?|rows?|records?|pos?|jobs?|entries|results?|orders?)\\b').exec(t);
      if (f && numOf(f[1])) { out.limit = Math.min(numOf(f[1]), MAX_LIMIT); cutAt(f.index, f.index + f[0].length); }
    }
    if (!out.limit) {
      const f = /\blimit\s+(?:it\s+)?(?:to\s+)?(\d+)\b/.exec(t);
      if (f) { out.limit = Math.min(Number(f[1]), MAX_LIMIT); cutAt(f.index, f.index + f[0].length); }
    }
  }

  // ---------- 3. EXTREMES: "which customer has the highest value", "which project has the lowest billed" ----------
  {
    const re = /\b(?:which|what|who)\s+(?:is\s+|are\s+)?(?:the\s+)?/g;
    let m;
    while ((m = re.exec(t))) {
      const start = m.index + m[0].length;
      const rest = t.slice(start);
      const g = peek(rest);
      const rowWord = /^(?:project|po|job(?:\s+code)?|order)s?\b/.exec(rest);
      if (!(g && isGroup(g.col)) && !rowWord) continue;
      const nameLen = g && isGroup(g.col) ? g.end : rowWord[0].length;
      const afterName = rest.slice(nameLen);
      const x = /^\s*(?:has|have|had|with|got|gets|is|are|gives?|shows?|comes?\s+with)?\s*(?:the\s+)?(highest|largest|biggest|maximum|max|greatest|most|top|lowest|smallest|minimum|min|least|fewest)\b\s*(?:total\s+)?(?:number\s+of\s+)?/.exec(afterName);
      if (!x) continue;
      const isMax = /^(highest|largest|biggest|maximum|max|greatest|most|top)$/.test(x[1]);
      const tailText = afterName.slice(x[0].length);
      const countWord = new RegExp('^' + COUNT_NOUN + '\\b').exec(tailText);
      const p = peek(tailText);
      const metricCol = p && isMoney(p.col) ? p.col : null;
      let used = x[0].length;
      if (countWord) used += countWord[0].length; else if (metricCol) used += p.end;
      const metric = countWord ? '__count' : metricCol ? metricCol.column : /most|fewest|least/.test(x[1]) ? '__count' : (defaultMetric() || {}).column || '__count';
      cutAt(m.index, start + nameLen + used);
      out.limit = 1;
      sortBy(metric, isMax ? 'desc' : 'asc');
      if (g && isGroup(g.col)) { out.group = g.col.column; out.metrics = metric === '__count' ? [] : [metric]; out.countOnly = metric === '__count'; }
      out.answer = { kind: isMax ? 'max' : 'min', metric };
      break;
    }
  }

  // ---------- 4. GROUP ----------
  if (!out.group) {
    const g = prefixCol(/\b(?:group(?:ed)?\s+by|per|each|every|for\s+each|for\s+every|split\s+by|split\s+up\s+by|break(?:down)?\s+(?:by|per)|summary\s+by|summari[sz]e\s+by|summary\s+of)\s+(?:the\s+)?/, { filter: isGroup });
    if (g) out.group = g.col.column;
  }
  if (!out.group) { // "customer wise", "manager-wise"
    const re = /\b([a-z][a-z\-]*)[\s-]wise\b/g;
    let m;
    while ((m = re.exec(t))) {
      const h = env.columnAt([m[1]], 0);
      if (h && isGroup(h.col)) { out.group = h.col.column; cutAt(m.index, m.index + m[0].length); break; }
    }
  }
  if (!out.group && /\b(total|sum|count|number|how many|average|avg|projects?|value|billed|unbilled|amount)\b/.test(t)) { // "projects by status", "total value by customer"
    const g = prefixCol(/\bby\s+(?:the\s+)?/, { filter: isGroup });
    if (g) out.group = g.col.column;
  }

  // ---------- 5. WHAT TO TOTAL (when grouped) / ANSWER KINDS (when not) ----------
  const countWords = /\b(how many|count|number of|no\.? of)\b/.test(t);
  if (out.group) {
    if (!out.metrics) {
      const found = [];
      const words = (t.match(/\S+/g) || []).map((w) => w.replace(/[?!.,;:]+$/, '')).filter(Boolean);
      for (let i = 0; i < words.length; i++) { const h = env.columnAt(words, i); if (h && isMoney(h.col) && !found.includes(h.col.column)) found.push(h.col.column); }
      if (found.length) out.metrics = found;
      else if (countWords || (/\bprojects?\b/.test(t) && !/\b(total|sum|value|amount|billed|unbilled)\b/.test(t))) { out.metrics = []; out.countOnly = true; }
    }
    if (out.sort && out.sort.column && out.sort.column !== '__count' && !out.countOnly && out.metrics && !out.metrics.includes(out.sort.column)) out.metrics.push(out.sort.column);
    if (out.sort && out.sort.column === '__count' && !(out.metrics && out.metrics.length)) out.countOnly = true;
    // What to total is now known (out.metrics), so the words that only said it are used up. Left in the text they were read
    // by the normal reader as a customer name ("total" matched "Total Plant Engineering ...") or as a broken amount condition.
    t = t.replace(/\b(?:the\s+)?(?:total|sum|overall|grand\s+total)\b(?:\s+of\b)?/g, ' ');
    const CONDITION_NEXT = /^\s*(?:is\s+|are\s+)?(?:above|over|below|under|between|at\s+least|at\s+most|more|less|greater|exceeding|up\s+to|within|from|zero|nil|[<>]|\d)/;
    for (let guard = 0; guard < 10; guard++) { // "value", "billed" ... when they are not the start of a condition such as "billed above 2 lakhs"
      const re = /\S+/g;
      let x;
      let hit = null;
      while ((x = re.exec(t))) {
        const h = peek(t.slice(x.index));
        if (h && isMoney(h.col) && !CONDITION_NEXT.test(t.slice(x.index + h.end))) { hit = { start: x.index, end: x.index + h.end }; break; }
      }
      if (!hit) break;
      cutAt(hit.start, hit.end);
    }
  } else if (!out.answer) {
    let m;
    if ((m = new RegExp('\\bhow\\s+many\\b(?:\\s+' + COUNT_NOUN + ')?|\\b(?:total\\s+)?(?:number|count|no\\.?)\\s+of\\s+(?:the\\s+)?' + COUNT_NOUN + '\\b').exec(t))) {
      cutAt(m.index, m.index + m[0].length); out.answer = { kind: 'count', metric: '__count' };
    } else if ((m = /\b(?:total|sum|overall|grand\s+total)\s+(?:of\s+)?(?:the\s+)?/.exec(t))) {
      const c = peek(t.slice(m.index + m[0].length));
      if (c && isMoney(c.col)) { cutAt(m.index, m.index + m[0].length + c.end); out.answer = { kind: 'total', metric: c.col.column }; }
    } else if ((m = /\b(?:average|avg|mean)\s+(?:of\s+)?(?:the\s+)?/.exec(t))) {
      const c = peek(t.slice(m.index + m[0].length));
      const own = c && isMoney(c.col);
      const col = own ? c.col : defaultMetric();
      cutAt(m.index, m.index + m[0].length + (own ? c.end : 0));
      if (col) out.answer = { kind: 'average', metric: col.column };
    } else if ((m = /\b(highest|largest|biggest|maximum|max|greatest|lowest|smallest|minimum|min)\s+(?:(?:single|one|po|project|order)\s+)?(?=\S)/.exec(t))) {
      const c = peek(t.slice(m.index + m[0].length));
      if (c && isMoney(c.col)) {
        cutAt(m.index, m.index + m[0].length + c.end);
        const isMax = /^(highest|largest|biggest|maximum|max|greatest)$/.test(m[1]);
        out.limit = out.limit || 1; sortBy(c.col.column, isMax ? 'desc' : 'asc'); out.answer = { kind: isMax ? 'max' : 'min', metric: c.col.column };
      }
    }
  }

  // ---------- 6. TAKING SKILLS AWAY (follow-ups) ----------
  let cm;
  if ((cm = /\b(?:ungroup|un-group|no\s+grouping|without\s+grouping|(?:remove|stop|cancel|clear)\s+(?:the\s+)?group(?:ing)?|not\s+grouped|individual\s+projects|project[\s-]wise)\b/.exec(t))) { cutAt(cm.index, cm.index + cm[0].length); out.clear += 'group '; }
  if ((cm = /\b(?:(?:remove|clear|cancel|no|without|stop)\s+(?:the\s+)?(?:sort(?:ing)?|order(?:ing)?|limit|top)|show\s+all\s+(?:the\s+)?(?:rows|records)|all\s+rows|no\s+limit)\b/.exec(t))) { cutAt(cm.index, cm.index + cm[0].length); out.clear += 'sort limit '; }

  out.text = t.replace(/\s+/g, ' ').replace(/^[\s,;.&-]+|[\s,;.&-]+$/g, '').trim();
  return out;
}

// Wording for the summary line of a plan: "Grouped by Customer Name, sorted by Order Amt. (highest first), top 5 only".
function describeSkills(s, labelOf, kindOf = () => 'money') {
  const parts = [];
  if (s.group) parts.push(`Grouped by ${labelOf(s.group)}`);
  if (s.sort && s.sort.column) {
    const kind = s.sort.column === '__count' ? 'money' : kindOf(s.sort.column);
    const asc = s.sort.dir === 'asc';
    const how = kind === 'text' ? (asc ? 'A to Z' : 'Z to A') : kind === 'date' ? (asc ? 'earliest first' : 'latest first') : asc ? 'lowest first' : 'highest first';
    parts.push(`sorted by ${s.sort.column === '__count' ? 'number of projects' : labelOf(s.sort.column)} (${how})`);
  }
  if (s.limit) parts.push(`top ${s.limit} only`);
  return parts.join(', ');
}

// The figure behind a question like "how many projects" or "which customer has the highest value".
// Returns plain data (the page writes the sentence): { kind, label, value, n, group?, row? } or null.
function answerFor(plan, data, names) {
  const a = plan && plan.answer;
  if (!a || !data) return null;
  const labelOf = (name) => (name === '__count' ? 'projects' : ((data.columns || []).find((c) => c.column === name) || {}).label || name);
  if (a.kind === 'count') return { kind: 'count', n: data.grouped ? data.projects : data.count };
  if (!data.rows || !data.rows.length) return { kind: 'none' };
  if (a.kind === 'total') return { kind: 'total', label: labelOf(a.metric), value: Number((data.totals || {})[a.metric]) || 0, n: data.count };
  if (a.kind === 'average') {
    const total = Number((data.totals || {})[a.metric]) || 0;
    return { kind: 'average', label: labelOf(a.metric), value: data.count ? total / data.count : 0, n: data.count };
  }
  const first = data.rows[0];
  if (data.grouped) {
    const g = data.columns[0];
    return { kind: a.kind, label: labelOf(a.metric), metric: a.metric, value: Number(first[a.metric]) || 0, n: Number(first.__count) || 0,
      group: { label: g.label, value: String(first[g.column] == null ? '' : first[g.column]), nice: names.nice.includes(g.column) } };
  }
  return { kind: a.kind, label: labelOf(a.metric), metric: a.metric, value: Number(first[a.metric]) || 0, n: 1,
    row: { ref: first[names.ref] == null ? '' : String(first[names.ref]), customer: first[names.customer] == null ? '' : String(first[names.customer]) } };
}

module.exports = { extract, describeSkills, answerFor, direction };