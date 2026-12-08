// Reads the skills file (skills/ai-skills.md): plain text the user can edit to teach the Custom tab new wording.
//
//   ## Shortcuts   - lines "phrase | other phrase => what it should be read as"   (works even when Ollama is off)
//   ## Rules       - lines "- a sentence the local AI must follow"                    (local AI only)
//   ## Words       - lines "- term = meaning"                                         (local AI only)
//   ## Examples    - blocks "### title / Question: ... / Form: key=value; key=value"  (local AI only)
//   any other ## section (for example "## Ideas") is ignored, so notes can be kept there.
//
// The file is read again automatically when it is saved (no restart needed). Mistakes are not fatal: a bad line is skipped and
// listed by `node check-skills.js`. Nothing in this file can run code or SQL; it is only text.
const fs = require('fs');
const path = require('path');

const DEFAULT_FILE = path.join('skills', 'ai-skills.md');
const MAX_SHORTCUTS = 60;
const MAX_RULES = 40;
const MAX_EXAMPLES = 12;
const DEFAULT_MAX_CHARS = 4000; // the most skills text added to the AI's instructions (a small local model has a small memory)

const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_INDEX = {};
MONTH_NAMES.forEach((m, i) => { MONTH_INDEX[m] = i + 1; MONTH_INDEX[m.slice(0, 3)] = i + 1; });
MONTH_INDEX.sept = 9;
const MON = '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)';
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// {today}, {month_end} ... inside a shortcut or an example are replaced by real dates (so they stay correct next month).
function placeholders(now) {
  const day = (offset) => ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1; // April to March
  return {
    today: day(0), yesterday: day(-1), tomorrow: day(1),
    month_start: ymd(new Date(now.getFullYear(), now.getMonth(), 1)),
    month_end: ymd(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
    next_month_start: ymd(new Date(now.getFullYear(), now.getMonth() + 1, 1)),
    next_month_end: ymd(new Date(now.getFullYear(), now.getMonth() + 2, 0)),
    fy_start: `${fyStartYear}-04-01`, fy_end: `${fyStartYear + 1}-03-31`,
    fy: `${fyStartYear}-${String(fyStartYear + 1).slice(2)}`, prev_fy: `${fyStartYear - 1}-${String(fyStartYear).slice(2)}`,
  };
}
const fill = (text, now) => String(text).replace(/\{([a-z_]+)\}/g, (m, k) => (placeholders(now)[k] !== undefined ? placeholders(now)[k] : m));

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const clean = (s) => String(s).replace(/^[\s`'"]+|[\s`'"]+$/g, '').replace(/\s+/g, ' ');

// "1 crore" / "50 lakhs" / "10,00,000" / "2.5 cr" -> rupees
function money(text) {
  const m = /^\s*(?:rs\.?|inr|\u20b9)?\s*([\d,]*\.?\d+)\s*(crores?|cr|lakhs?|lacs?|l|thousand|k|million|m)?\s*$/i.exec(String(text));
  if (!m) return NaN;
  const n = Number(m[1].replace(/,/g, ''));
  const unit = (m[2] || '').toLowerCase();
  const times = /^cr/.test(unit) ? 1e7 : /^(lakh|lac|l$)/.test(unit) ? 1e5 : /^(thousand|k)$/.test(unit) ? 1e3 : /^m/.test(unit) ? 1e6 : 1;
  return Math.round(n * times);
}

const FORM_KEYS = {
  columns: 'list', all_columns: 'bool', customers: 'list', managers: 'list', job_codes: 'list', years: 'list', statuses: 'list',
  amount_column: 'amount_column', amount_min: 'money', amount_max: 'money', due_from: 'date', due_to: 'date',
  sort_by: 'text', sort_desc: 'bool', top: 'int', group_by: 'text',
};

// "customers=tata, jsw; statuses=in progress; amount_min=1 crore"  ->  { form, problems }
function parseForm(line, now) {
  const form = {
    columns: [], all_columns: false, customers: [], managers: [], job_codes: [], years: [], statuses: [], amount_column: '', amount_min: 0, amount_max: 0,
    due_from: '', due_to: '', sort_by: '', sort_desc: true, top: 0, group_by: '',
  };
  const problems = [];
  String(line).split(';').map((p) => p.trim()).filter(Boolean).forEach((part) => {
    const at = part.indexOf('=');
    if (at < 1) { problems.push(`"${part}" is not key=value`); return; }
    const key = part.slice(0, at).trim().toLowerCase().replace(/[\s-]+/g, '_');
    const raw = clean(part.slice(at + 1));
    const kind = FORM_KEYS[key];
    if (!kind) { problems.push(`"${key}" is not a known field (use: ${Object.keys(FORM_KEYS).join(', ')})`); return; }
    if (kind === 'list') form[key] = raw.split(',').map((x) => clean(x)).filter(Boolean).slice(0, 8);
    else if (kind === 'bool') form[key] = /^(yes|true|1)$/i.test(raw);
    else if (kind === 'int') { const n = parseInt(raw, 10); if (Number.isFinite(n) && n >= 0) form[key] = n; else problems.push(`${key} must be a whole number`); }
    else if (kind === 'money') { const n = money(raw); if (Number.isFinite(n)) form[key] = n; else problems.push(`${key}: "${raw}" is not an amount (try 5000000, 50 lakhs or 1 crore)`); }
    else if (kind === 'amount_column') { if (['', 'value', 'billed', 'unbilled'].includes(raw.toLowerCase())) form[key] = raw.toLowerCase(); else problems.push('amount_column must be value, billed or unbilled'); }
    else if (kind === 'date') { const d = fill(raw, now); if (d === '' || /^\d{4}-\d{2}-\d{2}$/.test(d)) form[key] = d; else problems.push(`${key}: "${raw}" is not a date (write 2027-03-31 or {today}, {month_end} ...)`); }
    else form[key] = raw.slice(0, 40);
  });
  return { form, problems };
}

const state = { file: null, mtime: -1, size: -1, data: null };

function filePath(config) {
  const wanted = (config && config.ai && config.ai.skillsFile) || DEFAULT_FILE;
  return path.isAbsolute(wanted) ? wanted : path.join(__dirname, wanted);
}

function parse(text) {
  const out = { shortcuts: [], rules: [], words: [], examples: [], problems: [] };
  let section = '';
  let example = null;
  const closeExample = () => {
    if (!example) return;
    if (!example.question) out.problems.push({ where: `Example "${example.title}"`, text: 'has no "Question:" line, so it was skipped' });
    else if (example.form === null) out.problems.push({ where: `Example "${example.title}"`, text: 'has no "Form:" line, so it was skipped' });
    else out.examples.push(example);
    example = null;
  };
  String(text).replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading && !/^###/.test(line)) { closeExample(); section = heading[1].toLowerCase().replace(/[^a-z]/g, ''); return; }
    if (section === 'examples') {
      const h3 = /^###\s+(.+)$/.exec(line);
      if (h3) { closeExample(); example = { title: h3[1].trim(), question: '', form: null, line: i + 1 }; return; }
      if (!example) return;
      const q = /^question\s*:\s*(.+)$/i.exec(line);
      const f = /^form\s*:\s*(.*)$/i.exec(line);
      if (q) example.question = clean(q[1]).slice(0, 200);
      else if (f) example.form = f[1];
      return;
    }
    if (!line.startsWith('- ')) return; // only list lines count; everything else is notes for the human reader
    const item = line.slice(2).trim();
    if (section === 'shortcuts') {
      const at = item.indexOf('=>');
      if (at < 1) { out.problems.push({ where: `Shortcuts, line ${i + 1}`, text: `"${item.slice(0, 50)}" has no "=>" (write: phrase => meaning)` }); return; }
      const phrases = item.slice(0, at).split('|').map((p) => clean(p).toLowerCase()).filter(Boolean);
      const meaning = clean(item.slice(at + 2));
      if (!phrases.length || !meaning) { out.problems.push({ where: `Shortcuts, line ${i + 1}`, text: 'needs a phrase on the left and a meaning on the right' }); return; }
      const bad = phrases.find((p) => p.length < 3 || p.length > 60);
      if (bad) { out.problems.push({ where: `Shortcuts, line ${i + 1}`, text: `the phrase "${bad}" must be 3 to 60 characters` }); return; }
      if (meaning.length > 200) { out.problems.push({ where: `Shortcuts, line ${i + 1}`, text: 'the meaning is longer than 200 characters' }); return; }
      out.shortcuts.push({ phrases, meaning, line: i + 1 });
    } else if (section === 'rules') {
      if (item.length > 300) out.problems.push({ where: `Rules, line ${i + 1}`, text: 'longer than 300 characters, shortened' });
      out.rules.push(item.slice(0, 300));
    } else if (section === 'words') {
      out.words.push(item.slice(0, 300));
    }
  });
  closeExample();
  if (out.shortcuts.length > MAX_SHORTCUTS) { out.problems.push({ where: 'Shortcuts', text: `only the first ${MAX_SHORTCUTS} are used` }); out.shortcuts.length = MAX_SHORTCUTS; }
  if (out.rules.length > MAX_RULES) { out.problems.push({ where: 'Rules', text: `only the first ${MAX_RULES} are used` }); out.rules.length = MAX_RULES; }
  if (out.examples.length > MAX_EXAMPLES) { out.problems.push({ where: 'Examples', text: `only the first ${MAX_EXAMPLES} are used` }); out.examples.length = MAX_EXAMPLES; }
  return out;
}

// The parsed file; read again only when the file was saved since last time.
function load(config) {
  const file = filePath(config);
  let stat = null;
  try { stat = fs.statSync(file); } catch (err) { /* no file: the page works as before */ }
  if (!stat) { state.file = file; state.mtime = -1; state.size = -1; state.data = { found: false, file, shortcuts: [], rules: [], words: [], examples: [], problems: [] }; return state.data; }
  if (state.data && state.file === file && state.mtime === stat.mtimeMs && state.size === stat.size) return state.data;
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch (err) { /* unreadable: treated as empty */ }
  state.data = { found: true, file, ...parse(text) };
  state.file = file; state.mtime = stat.mtimeMs; state.size = stat.size;
  return state.data;
}

// Month ranges the quick reader cannot read ("january to march 2027" would keep only January):
//   "between january 2027 and march 2027"  ->  "expiring from 1 January 2027 to 31 March 2027"
function expandMonthRanges(text) {
  const re = new RegExp(`\\b(?:(?:between|from)\\s+)?${MON}\\.?(?:\\s+(20\\d{2}))?\\s*(?:to|and|until|till|through|thru|-|\\u2013)\\s*${MON}\\.?\\s+(20\\d{2})\\b`, 'gi');
  let changed = false;
  const pieces = [];
  const out = String(text).replace(re, (match, m1, y1, m2, y2) => {
    const a = MONTH_INDEX[m1.toLowerCase()];
    const b = MONTH_INDEX[m2.toLowerCase()];
    const endYear = Number(y2);
    const startYear = y1 ? Number(y1) : (a > b ? endYear - 1 : endYear);
    if (startYear * 12 + a > endYear * 12 + b) return match; // backwards: leave it to the normal reader
    const lastDay = new Date(endYear, b, 0).getDate();
    changed = true;
    const range = `from 1 ${cap(MONTH_NAMES[a - 1])} ${startYear} to ${lastDay} ${cap(MONTH_NAMES[b - 1])} ${endYear}`;
    pieces.push({ from: match, to: range });
    return range;
  });
  if (!changed) return { text: String(text), changed: false, pieces: [] };
  return { text: /\b(expir|due|end)/i.test(out) ? out : 'expiring ' + out, changed: true, pieces };
}

// Applies the month-range rewrite and the Shortcuts of the skills file. Returns { text, changes: [{ from, to }] }.
function applyShortcuts(question, config, now = new Date()) {
  let text = String(question || '');
  const changes = [];
  const months = expandMonthRanges(text);
  if (months.changed) { changes.push(...months.pieces); text = months.text; }
  const { shortcuts } = load(config);
  if (!shortcuts.length) return { text, changes };
  const byPhrase = new Map();
  shortcuts.forEach((s) => s.phrases.forEach((p) => { if (!byPhrase.has(p)) byPhrase.set(p, s.meaning); }));
  const phrases = [...byPhrase.keys()].sort((a, b) => b.length - a.length); // the longest phrase wins
  const re = new RegExp(`(?<![A-Za-z0-9])(${phrases.map((p) => escapeRe(p).replace(/ /g, '\\s+')).join('|')})(?![A-Za-z0-9])`, 'gi');
  const used = [];
  const out = text.replace(re, (m) => {
    const key = clean(m).toLowerCase();
    const meaning = fill(byPhrase.get(key), now);
    used.push({ from: m, to: meaning });
    return meaning; // one pass only: what was written in is never rewritten again
  });
  if (!used.length) return { text, changes };
  used.forEach((u) => changes.push(u));
  return { text: out, changes };
}

// Rules + words for the AI's instructions, and the examples written out as full forms. Cut to `maxChars` (the AI has a small memory).
function promptExtras(config, now = new Date()) {
  const data = load(config);
  const maxChars = Math.max(500, Number(config && config.ai && config.ai.skillsMaxChars) || DEFAULT_MAX_CHARS);
  let used = 0;
  const dropped = [];
  const take = (line, label) => { if (used + line.length + 1 > maxChars) { dropped.push(label); return false; } used += line.length + 1; return true; };
  const rules = [];
  data.rules.forEach((r) => { const line = `- ${fill(r, now)}`; if (take(line, `rule "${r.slice(0, 30)}..."`)) rules.push(line); });
  const words = [];
  data.words.forEach((w) => { const line = `- ${fill(w, now)}`; if (take(line, `word "${w.slice(0, 30)}..."`)) words.push(line); });
  const examples = [];
  data.examples.forEach((ex) => {
    const { form, problems } = parseForm(ex.form, now);
    if (problems.length) return;
    const block = [`Question: ${fill(ex.question, now)}`, `Form: ${JSON.stringify(form)}`];
    if (take(block.join('\n'), `example "${ex.title}"`)) examples.push(...block);
  });
  return { rules: words.length ? [...rules, 'Company words (use these meanings):', ...words] : rules, examples, count: rules.length + words.length + examples.length / 2, dropped, maxChars, used };
}

module.exports = { load, parse, parseForm, applyShortcuts, expandMonthRanges, promptExtras, placeholders, money, filePath, ymd, FORM_KEYS };
