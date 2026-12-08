// v40 tests: the skills file (skills/ai-skills.md): reading it, the shortcuts, month ranges, and what the local AI is sent.
// No database and no real Ollama needed (a tiny fake Ollama is started inside the test). Put this file in DF_ACAPL\test. Run: npm test
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const config = require('../config');
const skillsMd = require('../skills-md');
const ask = require('../ask');

const NOW = new Date('2026-12-07T10:00:00');
const ALL = { acaRef: ['ACAPL/1/25-26'], year: ['2026-27', '2025-26'], incharge: ['GAJENDRA G'], customer: ['TATA STEEL LIMITED', 'JSW STEEL LTD'], segment: [], procStatus: ['Completed', 'In progress', 'ORDER CANCELLED', 'Not set'] };

// Runs `fn` with config.ai.skillsFile pointing at a temporary file holding `text`.
async function withSkills(text, fn, extraAi = {}) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'skills-')), 'ai-skills.md');
  if (text !== null) fs.writeFileSync(file, text);
  const before = config.ai;
  config.ai = { ...(before || {}), skillsFile: file, ...extraAi };
  try { return await fn(file); } finally { config.ai = before; }
}

const SAMPLE = `# notes are ignored
## Shortcuts
- big projects | large projects => value above 1 crore
- not cancelled => completed in progress not set
- bad line without arrow
- ab => too short
## Rules
- Rule one.
## Words
- pending = in progress
## Ideas
- ignored section => nothing
## Examples
### Good
Question: tata above 1 crore
Form: customers=tata; amount_column=value; amount_min=1 crore
### Broken
Question: something
Form: nonsense=1; amount_min=lots
### No form
Question: only a question
`;

test('parse: reads the sections, skips and reports bad lines, ignores other sections', () => {
  const d = skillsMd.parse(SAMPLE);
  assert.strictEqual(d.shortcuts.length, 2);
  assert.deepStrictEqual(d.shortcuts[0].phrases, ['big projects', 'large projects']);
  assert.deepStrictEqual(d.rules, ['Rule one.']);
  assert.deepStrictEqual(d.words, ['pending = in progress']);
  assert.strictEqual(d.examples.length, 2); // "No form" is dropped
  const text = d.problems.map((p) => p.where + ' ' + p.text).join(' | ');
  assert.match(text, /no "=>"/);
  assert.match(text, /3 to 60/);
  assert.match(text, /No form/);
});

test('parseForm: key=value becomes a full form; amounts in words; placeholders; mistakes are named', () => {
  const ok = skillsMd.parseForm('customers=tata, jsw; amount_column=billed; amount_min=50 lakhs; amount_max=1 crore; due_to={yesterday}; top=5; sort_desc=no; all_columns=yes', NOW);
  assert.deepStrictEqual(ok.problems, []);
  assert.deepStrictEqual(ok.form.customers, ['tata', 'jsw']);
  assert.strictEqual(ok.form.amount_min, 5000000);
  assert.strictEqual(ok.form.amount_max, 10000000);
  assert.strictEqual(ok.form.due_to, '2026-12-06');
  assert.strictEqual(ok.form.top, 5);
  assert.strictEqual(ok.form.sort_desc, false);
  assert.strictEqual(ok.form.all_columns, true);
  const bad = skillsMd.parseForm('colour=red; amount_min=lots; amount_column=money; due_from=tomorrowish; top=-2; justtext', NOW);
  assert.strictEqual(bad.problems.length, 6);
});

test('money words: lakh, crore, commas, plain numbers', () => {
  assert.strictEqual(skillsMd.money('1 crore'), 10000000);
  assert.strictEqual(skillsMd.money('2.5 cr'), 25000000);
  assert.strictEqual(skillsMd.money('50 lakhs'), 5000000);
  assert.strictEqual(skillsMd.money('10,00,000'), 1000000);
  assert.ok(Number.isNaN(skillsMd.money('many')));
});

test('shortcuts: the phrase is replaced as whole words, longest first, only once, and the change is reported', async () => {
  await withSkills('## Shortcuts\n- not cancelled => completed in progress\n- cancelled => order cancelled\n- big projects => value above 1 crore\n', () => {
    const r = skillsMd.applyShortcuts('Big  Projects that are NOT cancelled and cancelled', config, NOW);
    assert.strictEqual(r.text, 'value above 1 crore that are completed in progress and order cancelled');
    assert.strictEqual(r.changes.length, 3);
    assert.strictEqual(skillsMd.applyShortcuts('uncancelled projects', config, NOW).changes.length, 0, 'a word that only contains the phrase is left alone');
  });
});

test('shortcuts: no file or an empty file changes nothing', async () => {
  await withSkills(null, () => assert.deepStrictEqual(skillsMd.applyShortcuts('tata projects', config, NOW), { text: 'tata projects', changes: [] }));
  await withSkills('', () => assert.strictEqual(skillsMd.applyShortcuts('tata projects', config, NOW).changes.length, 0));
});

test('the file is read again when it is saved (no restart)', async () => {
  await withSkills('## Shortcuts\n- aaa phrase => one\n', (file) => {
    assert.strictEqual(skillsMd.applyShortcuts('aaa phrase', config, NOW).text, 'one');
    fs.writeFileSync(file, '## Shortcuts\n- aaa phrase => two and more\n');
    assert.strictEqual(skillsMd.applyShortcuts('aaa phrase', config, NOW).text, 'two and more');
  });
});

test('month ranges: both months are used, years are worked out, and a backwards range is left alone', () => {
  const t = (q) => skillsMd.expandMonthRanges(q).text;
  assert.strictEqual(t('projects between january 2027 and march 2027'), 'expiring projects from 1 January 2027 to 31 March 2027');
  assert.match(t('expiring from january to march 2027'), /from 1 January 2027 to 31 March 2027/);
  assert.match(t('expiring in january and february 2028'), /from 1 January 2028 to 29 February 2028/, 'leap year');
  assert.match(t('expiring november to february 2027'), /from 1 November 2026 to 28 February 2027/, 'the first year is one earlier');
  assert.match(t('tata projects aug to sep 2026'), /^expiring tata projects from 1 August 2026 to 30 September 2026$/);
  assert.strictEqual(skillsMd.expandMonthRanges('expiring from 1 January 2027 to 31 March 2027').changed, false);
  assert.strictEqual(skillsMd.expandMonthRanges('march 2027 to january 2027').changed, false);
  assert.strictEqual(skillsMd.expandMonthRanges('tata projects').changed, false);
});

test('promptExtras: rules, words and full-form examples, cut to the size limit with a list of what was left out', async () => {
  const many = Array.from({ length: 30 }, (_, i) => `- Rule number ${i} ${'x'.repeat(100)}`).join('\n');
  await withSkills(`## Rules\n${many}\n## Examples\n### E\nQuestion: q\nForm: top=3; due_from={month_start}\n`, () => {
    const e = skillsMd.promptExtras(config, NOW);
    assert.ok(e.used <= 1000);
    assert.ok(e.dropped.length > 0);
  }, { skillsMaxChars: 1000 });
  await withSkills('## Rules\n- Keep it short.\n## Words\n- pending = in progress\n## Examples\n### E\nQuestion: top 3 by value\nForm: top=3; due_from={month_start}\n', () => {
    const e = skillsMd.promptExtras(config, NOW);
    assert.deepStrictEqual(e.rules, ['- Keep it short.', 'Company words (use these meanings):', '- pending = in progress']);
    assert.strictEqual(e.examples[0], 'Question: top 3 by value');
    const form = JSON.parse(e.examples[1].replace(/^Form: /, ''));
    assert.strictEqual(form.top, 3);
    assert.strictEqual(form.due_from, '2026-12-01');
    assert.strictEqual(Object.keys(form).length, 16);
  });
});

test('the AI form can carry sort_by, sort_desc, top and group_by (the prompt already asks for them)', async () => {
  let body;
  const server = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { body = JSON.parse(b); res.end(JSON.stringify({ message: { content: '{}' } })); }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    await withSkills(null, async () => { await ask.reportPlanSmart('zzqx wvut', ALL, NOW); }, { enabled: true, url: `http://127.0.0.1:${server.address().port}`, timeoutSeconds: 5 });
    for (const k of ['sort_by', 'sort_desc', 'top', 'group_by']) { assert.ok(body.format.properties[k], k + ' in the schema'); assert.ok(body.format.required.includes(k)); }
  } finally { server.close(); }
});

test('the local AI is sent the skills (rules, words, examples) and a bigger memory; without a file the prompt is the old one', async () => {
  const seen = [];
  const server = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { seen.push(JSON.parse(b)); res.end(JSON.stringify({ message: { content: JSON.stringify({ columns: [], all_columns: false, customers: ['tata'], managers: [], job_codes: [], years: [], statuses: [], amount_column: '', amount_min: 0, amount_max: 0, due_from: '', due_to: '' }) } })); }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const ai = { enabled: true, url: `http://127.0.0.1:${server.address().port}`, timeoutSeconds: 5, always: true };
  try {
    await withSkills('## Rules\n- UNIQUE-RULE-TEXT.\n## Examples\n### E\nQuestion: UNIQUE-QUESTION\nForm: customers=tata\n', async () => {
      const plan = await ask.reportPlanSmart('zzqx wvut', ALL, NOW);
      const sent = seen[0];
      assert.match(sent.messages[0].content, /UNIQUE-RULE-TEXT/);
      assert.match(sent.messages[0].content, /Question: UNIQUE-QUESTION/);
      assert.strictEqual(sent.options.num_ctx, 4096);
      assert.strictEqual(plan.via, 'ai');
    }, ai);
    seen.length = 0;
    await withSkills(null, async () => {
      await ask.reportPlanSmart('zzqx wvut', ALL, NOW);
      assert.doesNotMatch(seen[0].messages[0].content, /UNIQUE-RULE-TEXT/);
      assert.strictEqual(seen[0].options.num_ctx, 3072);
    }, ai);
  } finally { server.close(); }
});

test('reportPlanSmart: a shortcut changes the question and the report says so; "except cancelled" no longer means "cancelled"', async () => {
  await withSkills('## Shortcuts\n- except cancelled | not cancelled => completed in progress not set\n', async () => {
    const plan = await ask.reportPlanSmart('projects of tata except cancelled', ALL, NOW, null, false);
    assert.deepStrictEqual([...plan.filters.procStatus].sort(), ['Completed', 'In progress', 'Not set']);
    assert.ok(plan.notes.some((n) => /^Skills file: /.test(n) && /except cancelled/.test(n)));
  }, { enabled: false });
  await withSkills('## Shortcuts\n', async () => {
    const plan = await ask.reportPlanSmart('projects of tata', ALL, NOW, null, false);
    assert.ok(!plan.notes.some((n) => /^Skills file/.test(n)), 'no note when nothing was rewritten');
  }, { enabled: false });
});

test('reportPlanSmart: a month range gives BOTH months', async () => {
  await withSkills(null, async () => {
    const plan = await ask.reportPlanSmart('projects of tata expiring from january to march 2027', ALL, NOW, null, false);
    assert.strictEqual(plan.filters.expiryFrom, '2027-01-01');
    assert.strictEqual(plan.filters.expiryTo, '2027-03-31');
  }, { enabled: false });
});

test('the skills file that comes with the project is well formed', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'skills', 'ai-skills.md'), 'utf8');
  const d = skillsMd.parse(text);
  assert.deepStrictEqual(d.problems, []);
  assert.ok(d.shortcuts.length >= 5 && d.rules.length >= 5 && d.examples.length >= 4);
  d.examples.forEach((e) => assert.deepStrictEqual(skillsMd.parseForm(e.form, NOW).problems, [], e.title));
});
