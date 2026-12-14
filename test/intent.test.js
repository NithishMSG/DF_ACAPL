// v43 tests for intent.js (everyday wording, replies, unexplained words, local-AI second reading).
// Run:  npm test     (needs ask.js connected to intent.js: run  node add-intent.js  once)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const config = require('../config');
const ask = require('../ask');
const intent = require('../intent');

const NOW = new Date(2026, 11, 7); // 7 December 2026
const ALL = {
  customer: ['TATA STEEL LIMITED', 'TATA POWER COMPANY LIMITED', 'JSW STEEL LIMITED', 'BHARAT HEAVY ELECTRICALS LIMITED', 'Hi Tech Engineering Pvt Ltd'],
  incharge: ['Anandhan G', 'Shrikanth M', 'Ramakrishnan N'],
  acaRef: ['ACAPL/78/14-15'], year: ['2026-27', '2025-26'], procStatus: ['Not set', 'Completed', 'ORDER CANCELLED', 'In progress'],
};
const h = (q) => intent.humanize(q, { now: NOW });
const plan = (q, previous = null, fresh = false) => ask.reportPlanSmart(q, ALL, NOW, previous, fresh);
const labels = (p) => p.columns.map((c) => c.column);
const list = (a) => [...(a || [])]; // the reader tags its name lists with a hidden flag; compare plain copies
const hasNote = (p, re) => (p.notes || []).some((n) => re.test(n));
const moneyCol = (re) => (config.listColumns || []).find((c) => c.type === 'money' && re.test(c.column)).column;
const UNBILLED = () => moneyCol(/un-?billed/i);

test('ask.js is connected to intent.js (run: node add-intent.js)', () => {
  assert.equal(ask.__intentInstalled, true, 'ask.js does not load intent.js yet');
});

// ---------------------------------------------------------------- humanize: wording -> plain words
const CASES = [
  // [typed, expected text, regex for a note (or null)]
  ['hey bro can u show me whats still pending for jsw, running late pls', 'show pending for jsw, expired not completed', /running late/],
  ['Hi, show tata projects', 'show tata projects', null],
  ['ok now only completed', 'now only completed', null],
  ['can you also add billed', 'also add billed', null],
  ['i want to add unbilled', 'add unbilled', null],
  ['i want customer and value of tata', 'want customer and value of tata', null],
  ['how much is left to bill on tata', 'total unbilled on tata', null],
  ['how much have we billed for jsw', 'total billed for jsw', null],
  ['how much business do we have with tata', 'total value of tata', null],
  ['projects that have not been billed yet', 'projects that unbilled', null],
  ['who is handling tata projects?', 'show project manager, customer of tata projects?', null],
  ['tell me about jsw', 'show all columns of jsw', null],
  ['give me a summary of tata', 'show all columns of tata', null],
  ['projects with 50 lakhs and above', 'projects with at least 50 lakhs', null],
  ['projects with 2 lakhs or less', 'projects with up to 2 lakhs', null],
  ['above 50 lakhs and below 1 crore', 'above 50 lakhs and below 1 crore', null], // a real range must stay untouched
  ['value around 50 lakhs', 'value between 4500000 and 5500000', /45,00,000/],
  ['projects crossing 5 crore', 'projects above 5 crore', null],
  ['projects short of 5 lakhs', 'projects below 5 lakhs', null],
  ['due by month end', 'expiring until 2026-12-31', /31-12-2026/],
  ['expiring by the end of the financial year', 'expiring until 2027-03-31', /31-03-2027/],
  ['pending by year end', 'pending expiring until 2026-12-31', null],
  ['biggest projects', 'projects sorted by value highest first', /no fixed size/],
  ['top 5 biggest projects', 'top 5 projects sorted by value highest first', null],
  ['smallest projects', 'projects sorted by value lowest first', null],
  ['biggest project value', 'biggest project value', null], // a real "biggest value" question is left to the reader
  ['urgent projects', 'pending projects sorted by due date earliest first', /urgent/],
  ['what are the pending ones', 'pending ones', null],
  ['do we have any completed projects of jsw?', 'completed projects of jsw?', null],
  ['delivered projects', 'completed projects', null],
  ['scrapped projects', 'cancelled projects', null],
  ['open projects of jsw', 'pending projects of jsw', null],
  ['still running projects', 'in progress projects', null],
  ['projects about to expire', 'projects expiring soon', null],
  ['in a couple of weeks', 'next 2 weeks', /couple of weeks/],
  ['projects not yet completed', 'projects not completed', null],
  ['hi tech engineering projects', 'hi tech engineering projects', null], // "Hi Tech" is a customer, not a greeting
  // Hinglish
  ['tata ke projects dikhao', 'show tata projects', /Hinglish/],
  ['kitne projects pending hain', 'how many projects pending', null],
  ['agle mahine expire hone wale projects', 'next month expiring projects', null],
  ['jsw ke 50 lakh se upar ke projects', 'jsw above 50 lakh projects', null],
  ['sabse bade 5 projects dikhao', 'show highest 5 projects', null],
  ['kitna billed hai tata ka', 'total billed tata', null],
  ['pichhle saal ke cancelled projects', 'last year cancelled projects', null],
];
for (const [typed, expected, noteRe] of CASES) {
  test(`humanize: "${typed}"`, () => {
    const r = h(typed);
    assert.equal(r.text, expected);
    if (noteRe) assert.ok(r.notes.some((n) => noteRe.test(n)), `expected a note like ${noteRe}, got ${JSON.stringify(r.notes)}`);
  });
}

test('English words that only look like Hinglish are not touched', () => {
  assert.equal(h('projects of tata is above 5 lakhs').text, 'projects of tata is above 5 lakhs');
  assert.equal(h('show me the year of each project').text, 'show year of each project');
});

test('humanize never invents a meaning change without a note (size, late, urgent, around)', () => {
  for (const q of ['big projects', 'delayed projects of jsw', 'urgent projects', 'value about 10 lakhs']) assert.ok(h(q).notes.length >= 1, q);
});

// ---------------------------------------------------------------- friendly replies
test('greetings, thanks and help get a reply, not an error', async () => {
  for (const q of ['hi', 'Hello!', 'thanks', 'thank you so much', 'ok', 'bye', 'help', 'what can you do', '??']) {
    const p = await plan(q);
    assert.equal(p.empty, true, q);
    assert.ok(p.chat === true && p.notes[0].length > 20, q);
    assert.ok(!/could not find a report request/i.test(p.notes.join(' ')), q);
  }
});
test('a question that only has filler words gets the help text', async () => {
  const p = await plan('please kindly');
  assert.equal(p.empty, true);
});

// ---------------------------------------------------------------- through the real reader
test('"left to bill" becomes a total of the Un-Billed column', async () => {
  const p = await plan('how much is left to bill on jsw');
  assert.equal(p.answer.kind, 'total');
  assert.equal(p.answer.metric, UNBILLED());
  assert.deepEqual(list(p.filters.customer), ['JSW STEEL LIMITED']);
});
test('"not billed yet" reads the Un-Billed column (the old reader used Billed)', async () => {
  const p = await plan('projects that have not been billed yet');
  assert.equal(p.filters.amountColumn, UNBILLED());
});
test('"who is handling tata" shows manager and customer', async () => {
  const p = await plan('who is handling jsw projects?');
  assert.deepEqual(labels(p).slice(0, 2), ['Project Manager', 'Customer Name']);
  assert.deepEqual(list(p.filters.customer), ['JSW STEEL LIMITED']);
});
test('"50 lakhs and above" and "2 lakhs or less" become amount conditions', async () => {
  const a = await plan('projects with 50 lakhs and above');
  assert.equal(a.filters.amountMin, 5000000);
  const b = await plan('projects with 2 lakhs or less');
  assert.equal(b.filters.amountMax, 200000);
});
test('"around 50 lakhs" is a 10% range and says so', async () => {
  const p = await plan('value around 50 lakhs');
  assert.equal(p.filters.amountMin, 4500000);
  assert.equal(p.filters.amountMax, 5500000);
  assert.ok(hasNote(p, /10% either side/));
});
test('"above 50 lakhs and below 1 crore" still gives both limits', async () => {
  const p = await plan('jsw value above 50 lakhs and below 1 crore');
  assert.ok(p.filters.amountMin > 5000000 && p.filters.amountMin < 5000001);
  assert.ok(p.filters.amountMax < 10000000 && p.filters.amountMax > 9999999);
});
test('late projects = past due and not finished', async () => {
  const p = await plan('what is running late for jsw');
  assert.equal(p.filters.expiryTo, '2026-12-06');
  assert.deepEqual(list(p.filters.procStatus).sort(), ['In progress', 'Not set']);
});
test('"by month end" gives an end date and no start date', async () => {
  const p = await plan('pending jsw projects due by month end');
  assert.equal(p.filters.expiryFrom, '');
  assert.equal(p.filters.expiryTo, '2026-12-31');
});
test('biggest projects are sorted by value, highest first', async () => {
  const p = await plan('biggest projects of tata');
  assert.deepEqual(p.sort, { column: config.totalColumn, dir: 'desc' });
});
test('Hinglish question works end to end', async () => {
  const p = await plan('jsw ke 50 lakh se upar ke projects dikhao');
  assert.deepEqual(list(p.filters.customer), ['JSW STEEL LIMITED']);
  assert.ok(p.filters.amountMin > 5000000);
  assert.ok(hasNote(p, /Hinglish/));
});
test('a follow-up said in chatty words is still a follow-up of the report on screen', async () => {
  const first = await plan('customer and value of jsw');
  const previous = { columns: labels(first), filters: first.filters };
  const next = await plan('ok cool, can you also add billed', previous);
  assert.equal(next.followUp, true);
  assert.ok(labels(next).some((c) => /^billed/i.test(c)));
  assert.deepEqual(list(next.filters.customer), ['JSW STEEL LIMITED']);
  const more = await plan('i want only completed ones', previous);
  assert.equal(more.followUp, true);
  assert.deepEqual(list(more.filters.procStatus), ['Completed']);
});
test('an exact question gives the same answer with and without intent.js', async () => {
  const q = 'customer, value and billed of jsw completed expiring next month';
  const a = await plan(q);
  assert.equal(a.via, 'report');
  assert.deepEqual(list(a.filters.customer), ['JSW STEEL LIMITED']);
  assert.deepEqual(list(a.filters.procStatus), ['Completed']);
  assert.equal(a.filters.expiryFrom, '2027-01-01');
});

// ---------------------------------------------------------------- words that were not used
test('a name that does not exist is reported instead of silently showing everything', async () => {
  const p = await plan('show me completed projects of zomato');
  assert.ok(hasNote(p, /did not use the word "zomato"/), JSON.stringify(p.notes));
  assert.deepEqual(list(p.filters.procStatus), ['Completed']); // the part that was understood is still applied
});
test('no false alarms on well-formed questions', async () => {
  const good = require('./intent_good_questions');
  const flagged = [];
  for (const q of good) {
    const p = await plan(q);
    if (hasNote(p, /I did not use/)) flagged.push(q);
  }
  assert.deepEqual(flagged, []);
});
test('spelling slips the reader repairs are not reported', async () => {
  const p = await plan('tata stel complted projects');
  assert.ok(!hasNote(p, /I did not use/), JSON.stringify(p.notes));
});

// ---------------------------------------------------------------- the user's own skills file wins
test('words and shortcuts from skills/ai-skills.md are never rewritten or reported', async () => {
  const file = path.join(os.tmpdir(), `intent-skills-${process.pid}.md`);
  fs.writeFileSync(file, '## Shortcuts\n- late projects => overdue\n- mega projects => value above 5 crore\n');
  const saved = config.ai;
  config.ai = { ...(saved || {}), enabled: false, skillsFile: file };
  try {
    const a = await plan('late projects of jsw');
    assert.ok(hasNote(a, /"late projects" was read as "overdue"/), JSON.stringify(a.notes)); // the shortcut fired, not the built-in "late" rule
    const b = await plan('mega projects of jsw');
    assert.ok(b.filters.amountMin > 5000000);
    assert.ok(!hasNote(b, /I did not use/), JSON.stringify(b.notes));
  } finally { config.ai = saved; fs.unlinkSync(file); }
});

// ---------------------------------------------------------------- the local AI as a second reader (fake Ollama)
function fakeOllama(answer) {
  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      calls.push(JSON.parse(body || '{}'));
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ message: { content: JSON.stringify(answer) } }));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, calls, url: `http://127.0.0.1:${server.address().port}` })));
}
const FORM = (o) => ({ columns: [], all_columns: false, customers: [], managers: [], job_codes: [], years: [], statuses: [], amount_column: '', amount_min: 0, amount_max: 0, due_from: '', due_to: '', sort_by: '', sort_desc: true, top: 0, group_by: '', ...o });
async function withAi(answer, fn) {
  const fake = await fakeOllama(answer);
  const saved = config.ai;
  config.ai = { enabled: true, url: fake.url, model: 'fake', timeoutSeconds: 5 };
  try { await fn(fake); } finally { config.ai = saved; await new Promise((r) => fake.server.close(r)); }
}

test('AI is NOT asked when the quick reader used every word', async () => {
  await withAi(FORM({}), async (fake) => {
    await plan('completed projects of jsw');
    await plan('how much is left to bill on jsw');
    assert.equal(fake.calls.length, 0);
  });
});
test('AI is asked when several words were not understood, and its better reading is used', async () => {
  await withAi(FORM({ customers: ['jsw'], statuses: ['In progress'] }), async (fake) => {
    const p = await plan('jsw wobbling sideways');
    assert.equal(fake.calls.length, 1);
    assert.equal(p.via, 'ai');
    assert.deepEqual(list(p.filters.customer), ['JSW STEEL LIMITED']);
    assert.deepEqual(list(p.filters.procStatus), ['In progress']);
    assert.ok(hasNote(p, /did not know "wobbling", "sideways"/), JSON.stringify(p.notes));
  });
});
test('if the AI gives a worse reading, the quick reader\'s answer stays', async () => {
  await withAi(FORM({}), async () => {
    const p = await plan('jsw wobbling sideways');
    assert.deepEqual(list(p.filters.customer), ['JSW STEEL LIMITED']);
    assert.ok(hasNote(p, /I did not use these words/), JSON.stringify(p.notes));
  });
});
test('an invented company is stopped by the AI path ("could not find")', async () => {
  await withAi(FORM({ customers: ['zomato'] }), async () => {
    const p = await plan('projects for zomato');
    assert.equal(p.empty, true);
    assert.ok(hasNote(p, /could not find "zomato"/), JSON.stringify(p.notes));
  });
});
test('when Ollama is off the answer still comes, with a note', async () => {
  const saved = config.ai;
  config.ai = { enabled: true, url: 'http://127.0.0.1:9', model: 'fake', timeoutSeconds: 3 };
  try {
    const p = await plan('jsw wobbling sideways');
    assert.deepEqual(list(p.filters.customer), ['JSW STEEL LIMITED']);
    assert.ok(hasNote(p, /not running/i), JSON.stringify(p.notes));
  } finally { config.ai = saved; }
});
test('the AI is never asked twice for one question', async () => {
  await withAi(FORM({}), async (fake) => {
    const p = await plan('jsw unbilled 2 lakhs wobbling sideways'); // the amount has no above / below, so ask.js asks the AI itself
    assert.equal(fake.calls.length, 1);
    assert.deepEqual(list(p.filters.customer), ['JSW STEEL LIMITED']);
  });
});
test('the AI instructions carry the everyday-wording rules and examples', () => {
  const prompt = ask.aiPrompt(ALL, NOW);
  assert.match(prompt, /Hinglish/);
  assert.match(prompt, /who handles \/ manages/);
  assert.match(prompt, /Question: who is handling tata projects/);
  assert.match(prompt, /"due_to":"2026-12-06"/);
});

test('settings can switch the reader off', () => {
  const saved = config.intent;
  config.intent = { enabled: false };
  try { assert.equal(intent.settings().enabled, false); } finally { config.intent = saved; }
});

// ---- v44: wording taken from a real chat (typos, "second highest", highest value alone, managers with counts) ----
test('v44: run-together and misspelled words', () => {
  assert.equal(h('get me the highest ordervalue').text, 'which project has the highest value');
  assert.equal(h('get me the lowest order value').text, 'which project has the lowest value');
});
test('v44: "highest order value" alone gives the single project and an answer', async () => {
  const p = await plan('get me the highest ordervalue');
  assert.equal(p.limit, 1);
  assert.equal(p.sort.dir, 'desc');
  assert.equal(p.answer.kind, 'max');
  assert.ok(!hasNote(p, /did not use/));
});
test('v44: second / third highest and lowest read the first N and keep only the wanted rank (v52)', async () => {
  let p = await plan('get me the secound largest project');
  assert.equal(p.limit, 2); assert.equal(p.sort.dir, 'desc');
  assert.deepEqual(p.ranks, [2]);
  assert.ok(hasNote(p, /Only the second largest value is shown/));
  p = await plan('second largest ordervalue');
  assert.equal(p.limit, 2); assert.equal(p.sort.dir, 'desc');
  p = await plan('third smallest project');
  assert.equal(p.limit, 3); assert.equal(p.sort.dir, 'asc');
  assert.deepEqual(p.ranks, [3]);
  p = await plan('now get me the secound highest');
  assert.equal(p.limit, 2); assert.equal(p.group || '', '');
});
test('v52: several ranks in one question, with typos', async () => {
  for (const q of ['get me the second largest and third largest order value', 'get me the second largest or third largest order value', 'get me the second and third hisghest values incharge and customer alone']) {
    const p = await plan(q);
    assert.deepEqual(p.ranks, [2, 3], q);
    assert.equal(p.limit, 3, q);
    assert.equal(p.sort.dir, 'desc', q);
    assert.equal(list(p.filters.customer).length, 0, q);
    assert.ok(hasNote(p, /Only the projects ranked 2, 3 are shown|Only the second and third/), q);
  }
  const low = await plan('second and third lowest order value');
  assert.deepEqual(low.ranks, [2, 3]);
  assert.equal(low.sort.dir, 'asc');
});
test('v52: "add the first highest too" adds a rank to the ranks on screen; "what about the third highest" keeps the columns', async () => {
  const first = await plan('customer and value, the second and third highest');
  assert.deepEqual(first.ranks, [2, 3]);
  const previous = { columns: labels(first), filters: first.filters, sort: first.sort, limit: first.limit, group: first.group };
  const more = await plan('now add the first highest too', { ...previous, sort: { ...first.sort, ranks: [2, 3] } });
  assert.deepEqual(more.ranks, [1, 2, 3]);
  assert.equal(more.limit, 3);
  const single = await plan('customer and value of the third highest');
  const next = await plan('what about the second highest', { columns: labels(single), filters: single.filters, sort: single.sort, limit: single.limit, group: single.group });
  assert.equal(next.followUp, true);
  assert.deepEqual(labels(next), labels(single));
  assert.deepEqual(next.ranks, [2]);
});
test('v52: a follow-up that is not about ranks keeps the ranks; a new sort or top N ends them', async () => {
  const first = await plan('customer and value, the second and third highest');
  const previous = { columns: labels(first), filters: first.filters, sort: { ...first.sort, ranks: first.ranks }, limit: first.limit, group: first.group };
  const keep = await plan('add billed', previous);
  assert.deepEqual(keep.ranks, [2, 3]);
  const ended = await plan('top 5 by value', previous);
  assert.ok(!ended.ranks || ended.ranks.length === 0);
});
test('v52: "job code" is the Job_Code_No column', async () => {
  const p = await plan('job code, customer and value of jsw');
  assert.deepEqual(labels(p).slice(0, 3), ['Job_Code_No', 'Customer Name', 'Order Amt.']);
});
test('v44: "managers and no of projects they are responsible for" counts per manager', async () => {
  const p = await plan('get me the list of managers and no of projects they are responsible for');
  assert.equal(p.group, 'Project Manager');
});
test('v44: "manager name who has done the project with highest order value" leaves no unknown word', async () => {
  const p = await plan('give me the manager name who has done the project with highest order value');
  assert.equal(p.limit, 1);
  assert.ok(!hasNote(p, /did not use/));
});

test('v45: "i just need the second highest" does not read "just" as a customer name', async () => {
  const all = { ...ALL, customer: [...ALL.customer, 'M/S Just in Pinnacle Technology Private Limited'] };
  const first = await ask.reportPlanSmart('i want the second highest order value', all, NOW, null, false);
  const prev = { columns: first.columns.map((c) => c.column), filters: first.filters, sort: first.sort, limit: first.limit, group: first.group };
  const p = await ask.reportPlanSmart('i just need the second highest', all, NOW, prev, false);
  assert.equal(p.limit, 2);
  assert.equal(list(p.filters.customers).length, 0);
});