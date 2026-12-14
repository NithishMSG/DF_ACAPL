#!/usr/bin/env node
// Checks the training files BEFORE you spend hours training: right shape, real dates, names really typed in the question,
// no question shared between train and test, and a summary of what the data contains.
//   node validate_dataset.js            (reads data/*.jsonl)       node validate_dataset.js data_local
'use strict';
const fs = require('fs');
const path = require('path');
const { FORM_KEYS } = require('./prompt');
const dir = process.argv[2] || 'data';
const problems = [];
const say = (file, i, msg) => { if (problems.length < 40) problems.push(`${file} line ${i + 1}: ${msg}`); else if (problems.length === 40) problems.push('... more problems not shown'); };
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const kindsCount = {};
const seenQ = {};
let total = 0;
const NAME_FIELDS = ['customers', 'managers', 'job_codes', 'segments', 'exclude'];

['train', 'val', 'test', 'test_real'].forEach((name) => {
  const file = path.join(dir, `${name}.jsonl`);
  if (!fs.existsSync(file)) { if (name === 'train' || name === 'val' || name === 'test') console.log(`(no ${file})`); return; }
  fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).forEach((line, i) => {
    let r;
    try { r = JSON.parse(line); } catch (e) { say(file, i, 'not valid JSON'); return; }
    total++;
    const m = r.messages;
    if (!Array.isArray(m) || m.length !== 3 || m.map((x) => x.role).join() !== 'system,user,assistant') { say(file, i, 'messages must be system, user, assistant'); return; }
    let f;
    try { f = JSON.parse(m[2].content); } catch (e) { say(file, i, 'the answer is not valid JSON'); return; }
    if (Object.keys(f).join() !== FORM_KEYS.join()) say(file, i, 'form keys are not exactly the trained keys in order');
    const q = m[1].content;
    const low = q.toLowerCase();
    const seen = (low + ' ' + String((r.meta && r.meta.context) || '').toLowerCase()); // a follow-up may keep names from the report on screen
    ['columns', 'customers', 'managers', 'job_codes', 'years', 'statuses', 'segments', 'exclude'].forEach((k) => { if (!Array.isArray(f[k]) || f[k].some((x) => typeof x !== 'string' || !x.trim())) say(file, i, `${k} must be a list of texts`); });
    ['all_columns', 'sort_desc'].forEach((k) => { if (typeof f[k] !== 'boolean') say(file, i, `${k} must be true or false`); });
    ['amount_min', 'amount_max', 'top'].forEach((k) => { if (!Number.isFinite(f[k]) || f[k] < 0) say(file, i, `${k} must be a number, 0 or more`); });
    if (!['', 'value', 'billed', 'unbilled'].includes(f.amount_column)) say(file, i, 'amount_column not allowed');
    if ((f.amount_min || f.amount_max) && !f.amount_column) say(file, i, 'an amount without amount_column');
    if (f.amount_min && f.amount_max && f.amount_min > f.amount_max) say(file, i, 'amount_min is above amount_max');
    if (f.due_from && !isDay(f.due_from)) say(file, i, `due_from "${f.due_from}" is not a date`);
    if (f.due_to && !isDay(f.due_to)) say(file, i, `due_to "${f.due_to}" is not a date`);
    if (f.due_from && f.due_to && f.due_from > f.due_to) say(file, i, 'due_from is after due_to');
    if (f.years.some((y) => !/^\d{4}-\d{2}$/.test(y))) say(file, i, 'a year is not written like 2025-26');
    NAME_FIELDS.forEach((k) => f[k].forEach((n) => { if (!seen.includes(n.toLowerCase())) say(file, i, `${k} "${n}" was not typed in the question "${q}"`); }));
    if (!(r.meta && ((r.meta.derived && r.meta.derived.includes('statuses')) || (r.meta.kinds || []).includes('real')))) f.statuses.forEach((n) => { if (!seen.includes(n.toLowerCase())) say(file, i, `status "${n}" was not typed in "${q}"`); });
    (r.meta.kinds || []).forEach((k) => { kindsCount[k] = (kindsCount[k] || 0) + 1; });
    if (name !== 'test_real') { (seenQ[low] = seenQ[low] || new Set()).add(name); }
  });
});
Object.entries(seenQ).forEach(([q, set]) => { if (set.size > 1) problems.push(`the question "${q}" is in more than one of train / val / test (${[...set].join(', ')})`); });
console.log(`${total} examples read from ${dir}`);
console.log('conditions in the data: ' + Object.entries(kindsCount).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
if (problems.length) { console.log('\nPROBLEMS:\n' + problems.join('\n')); process.exit(1); }
console.log('No problems found.');
