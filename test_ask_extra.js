// Extra tests for ask.js (new questions + automatic typos).
//   node test_ask_extra.js          -> prints pass rates, writes ask_extra_failures.csv
// Put next to ask.js, config.js, names.json and ask_dataset.jsonl.
const fs = require('fs');
const ask = require('./ask');
const NOW = new Date(2026, 10, 24); // pretend "today" = 24-11-2026 (a Tuesday)
const names = JSON.parse(fs.readFileSync('names.json', 'utf8'));
const years = ['2026-27', '2025-26', '2024-25', '2023-24', '2022-23', '2021-22'];
const pad = (n) => String(n).padStart(2, '0');
const refs = [];
years.forEach((y) => { for (let i = 1; i <= 12; i++) refs.push(`ACAPL/${pad(i)}/${y.slice(2, 4)}-${y.slice(5)}`); });
const all = { acaRef: refs, year: years, incharge: names.incharge, customer: names.customer, procStatus: ['Not set', 'Completed', 'ORDER CANCELLED', 'In progress'] };
const run = (q) => ask.parseByRules(q, all, NOW).filters;

const base = { acaRef: [], year: [], incharge: [], customer: [], procStatus: [], amountColumn: '', amountMin: '', amountMax: '', expiryFrom: '', expiryTo: '' };
const same = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());
function diff(got, want) {
  const w = { ...base, ...want };
  const bad = [];
  ['acaRef', 'year', 'incharge', 'customer', 'procStatus'].forEach((k) => { if (!same(got[k], w[k])) bad.push(`${k}: got [${(got[k] || []).join('|')}] want [${w[k].join('|')}]`); });
  if ((got.amountColumn || '') !== w.amountColumn) bad.push(`amountColumn: got "${got.amountColumn || ''}" want "${w.amountColumn}"`);
  ['amountMin', 'amountMax'].forEach((k) => { const g = got[k] === '' || got[k] == null ? '' : Number(got[k]); const e = w[k] === '' ? '' : Number(w[k]); if (g !== e && !(g !== '' && e !== '' && Math.abs(g - e) < 0.005)) bad.push(`${k}: got "${got[k]}" want "${w[k]}"`); });
  ['expiryFrom', 'expiryTo'].forEach((k) => { if ((got[k] || '') !== w[k]) bad.push(`${k}: got "${got[k] || ''}" want "${w[k]}"`); });
  return bad;
}

// ---------- 1) hand-written new questions ----------
const V = 'value_inr'; const B = 'billed_value_inr'; const U = 'unbilled_inr';
const C = [];
const add = (cat, qs, want) => [].concat(qs).forEach((q) => C.push({ cat, q, want }));
const D = (a, b) => ({ expiryFrom: a, expiryTo: b });
// names, short forms, abbreviations
add('names', ['jsw steel projects', 'jws steel projects', 'jws', 'jsw'], { customer: ['JSW STEEL LTD'] });
add('names', ['tata stl', 'tata stl projects', 'tatasteel', 'tata steel ltd'], { customer: ['TATA STEEL LIMITED'] });
add('names', ['tata mtrs', 'tata motrs', 'tata motors'], { customer: ['TATA MOTORS LIMITED'] });
add('names', ['l&t', 'l & t projects', 'l and t', 'larsen & toubro', 'larsen and toubro'], { customer: ['LARSEN AND TOUBRO'] });
add('names', ['m&m', 'm and m orders', 'mahindra & mahindra'], { customer: ['MAHINDRA AND MAHINDRA'] });
add('names', ['bhel', 'bhel projects', 'bharat heavy electricals'], { customer: ['BHARAT HEAVY ELECTRICALS LIMITED'] });
add('names', ['projects of gajendra', 'by gajendra', 'handled by gajendra', "gajendra's projects", 'under gajendra'], { incharge: ['GAJENDRA'] });
add('names', ['sandhya', 'projects of sandhya'], { incharge: ['SANDHYA'] });
// ACA Ref No written loosely
add('aca_ref', ['ACAPL/2/25-26', 'acapl 02 25-26', 'acapl/02/2025-26', 'aca ref acapl 2 2025-26', 'ACAPL-02-25-26'], { acaRef: ['ACAPL/02/25-26'] });
add('aca_ref', ['ACAPL/11/24-25', 'acapl 11 24-25', 'acapl/11/2024-25'], { acaRef: ['ACAPL/11/24-25'] });
// financial years
add('fy', ['fy 25-26', 'FY25-26', 'f.y. 2025-26', 'fy2025-26', 'fy 2025-2026'], { year: ['2025-26'] });
add('fy', ['fy25', 'FY 2025', 'financial year 2025'], { year: ['2025-26'] });
add('fy', ['current fy', 'this financial year', 'this fiscal year', 'current financial year'], { year: ['2026-27'] });
add('fy', ['last fy', 'last financial year', 'previous fy', 'previous financial year'], { year: ['2025-26'] });
// statuses
add('status', ['progres', 'in progres', 'on going projects', 'ongoin projects', 'wip projects'], { procStatus: ['In progress'] });
add('status', ['cancelld', 'cancled orders', 'canceled projects', 'terminated projects'], { procStatus: ['ORDER CANCELLED'] });
add('status', ['completd', 'complted projects', 'closed projects', 'finished orders'], { procStatus: ['Completed'] });
add('status', ['unfinished', 'pending projects', 'not completed', 'incomplete orders', 'yet to be completed'], { procStatus: ['Not set', 'In progress'] });
// relative dates (today = Tue 24-11-2026)
add('date', ['expiring today', 'pos expiring today', 'due today'], D('2026-11-24', '2026-11-24'));
add('date', ['expiring tomorrow', 'due tomorrow'], D('2026-11-25', '2026-11-25'));
add('date', ['expired yesterday', 'expiring yesterday'], D('2026-11-23', '2026-11-23'));
add('date', ['expiring this week', 'expiring current week', 'due this week'], D('2026-11-23', '2026-11-29'));
add('date', ['expiring next week', 'due next week'], D('2026-11-30', '2026-12-06'));
add('date', ['expiring last week', 'expired last week'], D('2026-11-16', '2026-11-22'));
add('date', ['expiring in the next fortnight', 'expiring next fortnight'], D('2026-11-24', '2026-12-08'));
add('date', ['expiring in last 30 days', 'expired in the past 30 days', 'expiring last 30 days'], D('2026-10-25', '2026-11-24'));
add('date', ['expiring in past 6 months', 'expiry in the last 6 months'], D('2026-05-24', '2026-11-24'));
add('date', ['expiring in last 2 weeks'], D('2026-11-10', '2026-11-24'));
add('date', ['expiring this quarter', 'due this quarter', 'expiring current quarter'], D('2026-10-01', '2026-12-31'));
add('date', ['expiring next quarter', 'due next quarter'], D('2027-01-01', '2027-03-31'));
add('date', ['expiring last quarter', 'expired previous quarter'], D('2026-07-01', '2026-09-30'));
add('date', ['q1 2027', 'first quarter of fy 2027', 'expiring in q1 fy 2027'], D('2027-04-01', '2027-06-30'));
add('date', ['q4 2026', 'fourth quarter 2026'], D('2027-01-01', '2027-03-31'));
add('date', ['q3', 'third quarter'], D('2026-10-01', '2026-12-31'));
add('date', ['expiring before december', 'expiring before december 2026'], D('', '2026-11-30'));
add('date', ['expiring before march 2027'], D('', '2027-02-28'));
add('date', ['expiring after march 2027', 'expiring after march 2027 '], D('2027-04-01', ''));
add('date', ['expiring by end of this year', 'expiring before end of this year'], D('', '2026-12-31'));
add('date', ['between 2025 and 2026', 'between 2025 to 2026', 'from 2025 to 2026'], D('2025-01-01', '2026-12-31'));
add('date', ['expiring on 1st jan 2027', 'expiring 1 january 2027', 'expiring jan 1 2027', 'expiring 01-jan-2027'], D('2027-01-01', '2027-01-01'));
add('date', ['expiring between 1 jan 2027 and 31 mar 2027', 'expiring from 1st january 2027 to 31st march 2027'], D('2027-01-01', '2027-03-31'));
add('date', ['expiring in two weeks', 'expiring in 2 weeks', 'expiring within two weeks'], D('2026-11-24', '2026-12-08'));
add('date', ['expiring in a month', 'expiring within a month'], D('2026-11-24', '2026-12-24'));
add('date', ['expiring in three months', 'expiring within three months'], D('2026-11-24', '2027-02-24'));
// amounts
add('amount', ['value more than 50L', 'value above 50 l', 'value > 50 lk'], { amountColumn: V, amountMin: 5000000.01 });
add('amount', ['value above a crore', 'value above one crore', 'value above 1 crore', 'value over 1cr'], { amountColumn: V, amountMin: 10000000.01 });
add('amount', ['unbilled below two lakhs', 'unbilled less than 2 lakhs', 'unbilled under 2 lacs'], { amountColumn: U, amountMax: 199999.99 });
add('amount', ['value less than a lakh', 'value below one lakh'], { amountColumn: V, amountMax: 99999.99 });
add('amount', ['billed above half a crore', 'billed more than 50 lakhs'], { amountColumn: B, amountMin: 5000000.01 });
add('amount', ['value above 2 million', 'value above two million', 'value above 2 mn'], { amountColumn: V, amountMin: 2000000.01 });
add('amount', ['unbilled over twenty five lakhs'], { amountColumn: U, amountMin: 2500000.01 });
add('amount', ['fully billed projects', 'completely billed projects', 'projects without unbilled', 'no unbilled'], { amountColumn: U, amountMax: 0 });
add('amount', ['nothing billed', 'no billing', 'projects without billed', 'never billed'], { amountColumn: B, amountMax: 0 });
add('amount', ['not billed', 'yet to be billed', 'unbilled', 'projects with unbilled value'], { amountColumn: U, amountMin: 0.01 });
add('amount', ['due in jan 2026 not billed', 'ntpc unbild'].slice(0, 1), { amountColumn: U, amountMin: 0.01, ...D('2026-01-01', '2026-01-31') });
// combinations
add('combo', ['ongoing tata stl expiring next quarter', 'ongoin tata stl expiring next quarter'], { customer: ['TATA STEEL LIMITED'], procStatus: ['In progress'], ...D('2027-01-01', '2027-03-31') });
add('combo', ['l&t pending projects with unbilled above 2 lakhs'], { customer: ['LARSEN AND TOUBRO'], procStatus: ['Not set', 'In progress'], amountColumn: U, amountMin: 200000.01 });
add('combo', ['bhel fy 25-26 completed'], { customer: ['BHARAT HEAVY ELECTRICALS LIMITED'], year: ['2025-26'], procStatus: ['Completed'] });
add('combo', ['jws steel fully billed expiring this week'], { customer: ['JSW STEEL LTD'], amountColumn: U, amountMax: 0, ...D('2026-11-23', '2026-11-29') });
add('combo', ['gajendra current fy value above a crore'], { incharge: ['GAJENDRA'], year: ['2026-27'], amountColumn: V, amountMin: 10000000.01 });
add('combo', ['murali cancled orders expiring in last 30 days'], { incharge: ['MURALI'], procStatus: ['ORDER CANCELLED'], ...D('2026-10-25', '2026-11-24') });
add('combo', ['ACAPL/2/25-26 completed'], { acaRef: ['ACAPL/02/25-26'], procStatus: ['Completed'] });
// must set nothing
add('nothing', ['show me everything', 'hello', 'how are you', 'what can you do', 'all projects'], {});

// names that look alike (SHRIKANTH / SRIKANTH / SRI KANTH): a real name must never be turned into another one
const NAME_SETS = [
  { incharge: ['SHRIKANTH', 'GAJENDRA'], customer: ['TATA STEEL LIMITED', 'SRI KANTH ENTERPRISES'], want: ['SHRIKANTH'] },
  { incharge: ['SRIKANTH', 'SHRIKANTH', 'GAJENDRA'], customer: ['SRI KANTH ENTERPRISES'], want: ['SHRIKANTH'] },
  { incharge: ['SHRIKANTH S', 'GAJENDRA'], customer: ['TATA STEEL LIMITED'], want: ['SHRIKANTH S'] },
];
const NAME_QS = ["shrikanth's project expiring this week", "shrikanth's projects expiring this week", 'shrikanth project expiring this week', 'projects of shrikanth expiring this week', 'shrikanth expiring this week'];
// customers whose names contain date words must not tick because of the date part of a question
const TRICKY = { incharge: ['SHRIKANTH', 'GAJENDRA'], customer: ['THIS WEEK TRADERS', 'TODAY ENTERPRISES', 'NEXT LEVEL INFRA', 'QUARTER MASTER SERVICES', 'TATA STEEL LIMITED'] };
const TRICKY_QS = [["shrikanth's this week", { incharge: ['SHRIKANTH'], ...D('2026-11-23', '2026-11-29') }], ["shrikanths this week", { incharge: ['SHRIKANTH'], ...D('2026-11-23', '2026-11-29') }],
  ["gajendra's next week", { incharge: ['GAJENDRA'], ...D('2026-11-30', '2026-12-06') }], ['this week', D('2026-11-23', '2026-11-29')], ['expiring today', D('2026-11-24', '2026-11-24')],
  ["shrikanth's this quarter", { incharge: ['SHRIKANTH'], ...D('2026-10-01', '2026-12-31') }], ['expiring next fortnight', D('2026-11-24', '2026-12-08')], ["shrikanth's last week", { incharge: ['SHRIKANTH'], ...D('2026-11-16', '2026-11-22') }]];
const stats = {}; const failures = [];
TRICKY_QS.forEach(([q, want]) => {
  const bad = diff(ask.parseByRules(q, { ...all, incharge: TRICKY.incharge, customer: TRICKY.customer }, NOW).filters, want);
  const s = (stats.new_date_words_in_names = stats.new_date_words_in_names || { total: 0, pass: 0 }); s.total++; if (!bad.length) s.pass++; else failures.push({ cat: 'new_date_words_in_names', q, why: bad.join(' ; ') });
});
NAME_SETS.forEach((set) => NAME_QS.forEach((q) => {
  const f = ask.parseByRules(q, { ...all, incharge: set.incharge, customer: set.customer }, NOW).filters;
  const bad = diff(f, { incharge: set.want, ...D('2026-11-23', '2026-11-29') });
  const s = (stats.new_similar_names = stats.new_similar_names || { total: 0, pass: 0 }); s.total++; if (!bad.length) s.pass++; else failures.push({ cat: 'new_similar_names', q, why: bad.join(' ; ') + ' (names: ' + set.incharge.join('|') + ')' });
}));
const tally = (cat, ok, row, why) => { const s = (stats[cat] = stats[cat] || { total: 0, pass: 0 }); s.total++; if (ok) s.pass++; else failures.push({ cat, ...row, why }); };
C.forEach(({ cat, q, want }) => { let bad; try { bad = diff(run(q), want); } catch (e) { bad = ['ERROR ' + e.message]; } tally('new_' + cat, !bad.length, { q }, bad.join(' ; ')); });

// ---------- 2) automatic typos on every clean question (new ones + the 4,094 dataset) ----------
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
function mutate(q) {
  const toks = q.split(/(\s+)/);
  const idx = toks.map((t, i) => (/^[A-Za-z]{6,}$/.test(t) ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return null;
  const i = idx[Math.floor(rnd() * idx.length)];
  const w = toks[i];
  const p = 1 + Math.floor(rnd() * (w.length - 2)); // never the first letter
  const kind = Math.floor(rnd() * 3);
  let m;
  if (kind === 0) m = w.slice(0, p) + w[p + 1] + w[p] + w.slice(p + 2); // swap two letters
  else if (kind === 1) m = w.slice(0, p) + w.slice(p + 1); // drop a letter
  else m = w.slice(0, p) + w[p] + w.slice(p); // double a letter
  if (m === w) return null;
  toks[i] = m;
  return { q: toks.join(''), word: `${w} -> ${m}` };
}
const clean = C.filter((c) => c.cat !== 'nothing').map((c) => ({ q: c.q, want: c.want, cat: 'new' }));
fs.readFileSync('ask_dataset.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => !r.category.startsWith('typo_') && r.category !== 'no_filter').forEach((r) => clean.push({ q: r.question, want: r.expected, cat: 'dataset' }));
clean.forEach((c) => {
  const mu = mutate(c.q);
  if (!mu) return;
  let bad; try { bad = diff(run(mu.q), c.want); } catch (e) { bad = ['ERROR ' + e.message]; }
  tally('auto_typo_' + c.cat, !bad.length, { q: mu.q, word: mu.word, clean: c.q }, bad.join(' ; '));
});

const table = {}; let t = 0; let p = 0;
Object.keys(stats).sort().forEach((k) => { const s = stats[k]; t += s.total; p += s.pass; table[k] = { total: s.total, passed: s.pass, 'pass %': Math.round((s.pass / s.total) * 1000) / 10 }; });
console.table(table);
console.log(`TOTAL: ${p} of ${t} passed (${Math.round((p / t) * 1000) / 10}%). ${failures.length} failed -> ask_extra_failures.csv`);
const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
fs.writeFileSync('ask_extra_failures.csv', '\ufeffcategory,question,damaged_word,original_question,what_went_wrong\n' + failures.map((f) => [f.cat, f.q, f.word, f.clean, f.why].map(cell).join(',')).join('\n') + '\n');