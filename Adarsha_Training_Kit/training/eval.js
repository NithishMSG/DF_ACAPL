#!/usr/bin/env node
// Scores a model (through Ollama) on the TEST questions: how often does it fill the whole form exactly right, and which fields go wrong?
//   node eval.js --model qwen2.5:3b                     the plain model (your "before" number)
//   node eval.js --model adarsha-qwen                   the trained model (your "after" number)
//   node eval.js --model adarsha-qwen --file data_local/test.jsonl      test with your REAL names (never leaves your PC)
//   node eval.js --model adarsha-qwen --file data/test_real.jsonl       your own real questions kept aside
// Options: --limit 300 (how many)  --url http://127.0.0.1:11434  --show 15 (how many wrong answers to print)
'use strict';
const fs = require('fs');
const { FORM_KEYS, FORM_SCHEMA } = require('./prompt');
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf('--' + name); if (i < 0) return def; const v = argv[i + 1]; return v === undefined || v.startsWith('--') ? true : v; };
const MODEL = String(opt('model', 'qwen2.5:3b'));
const FILE = String(opt('file', 'data/test.jsonl'));
const URL_ = String(opt('url', 'http://127.0.0.1:11434')).replace(/\/+$/, '');
const LIMIT = Number(opt('limit', 300));
const SHOW = Number(opt('show', 15));
const SYSTEM_OVERRIDE = opt('prompt-from', null); // not needed normally

const LIST_KEYS = new Set(['columns', 'customers', 'managers', 'job_codes', 'years', 'statuses', 'segments', 'exclude']);
const norm = (key, v) => {
  if (LIST_KEYS.has(key)) return JSON.stringify((Array.isArray(v) ? v : []).map((x) => String(x).trim().toLowerCase()).sort());
  if (typeof v === 'string') return v.trim().toLowerCase();
  if (typeof v === 'number') return String(Math.round(v));
  return String(v);
};

async function ask(messages) {
  const response = await fetch(`${URL_}/api/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, stream: false, format: FORM_SCHEMA, keep_alive: '10m', options: { temperature: 0, num_ctx: 4096, num_predict: 450 }, messages }),
  });
  if (!response.ok) throw new Error(`Ollama answered ${response.status}. Is the model "${MODEL}" installed? (ollama list)`);
  const data = await response.json();
  return JSON.parse(data.message.content);
}

(async () => {
  const rows = fs.readFileSync(FILE, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).slice(0, LIMIT);
  if (!rows.length) { console.log(`${FILE} has no examples.`); return; }
  let exact = 0; let failed = 0; let ms = 0;
  const fieldOk = {}; const kindStat = {}; const wrong = [];
  FORM_KEYS.forEach((k) => { fieldOk[k] = 0; });
  for (const r of rows) {
    const gold = JSON.parse(r.messages[2].content);
    let got = null;
    const t0 = Date.now();
    try { got = await ask(r.messages.slice(0, 2)); } catch (e) { if (/Ollama answered/.test(e.message) || /fetch failed|ECONNREFUSED/.test(e.message)) { console.error(e.message.includes('fetch') ? 'Ollama is not running at ' + URL_ : e.message); process.exit(1); } failed++; }
    ms += Date.now() - t0;
    const bad = [];
    FORM_KEYS.forEach((k) => { const ok = got && norm(k, got[k]) === norm(k, gold[k]); if (ok) fieldOk[k]++; else bad.push(k); });
    const isExact = got && !bad.length;
    if (isExact) exact++; else wrong.push({ q: r.messages[1].content, bad, gold, got, ctx: r.meta && r.meta.context });
    ((r.meta && r.meta.kinds) || ['?']).forEach((kind) => { const s = (kindStat[kind] = kindStat[kind] || { n: 0, ok: 0 }); s.n++; if (isExact) s.ok++; });
  }
  const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : '-');
  console.log(`\nModel ${MODEL} on ${rows.length} questions from ${FILE}`);
  console.log(`Whole form exactly right: ${exact} of ${rows.length} (${pct(exact, rows.length)})   unreadable answers: ${failed}   average time: ${Math.round(ms / rows.length)} ms`);
  console.log('\nBy field (how often each part is right):');
  FORM_KEYS.forEach((k) => console.log(`  ${k.padEnd(14)} ${pct(fieldOk[k], rows.length)}`));
  console.log('\nBy kind of question (exact):');
  Object.entries(kindStat).sort((a, b) => b[1].n - a[1].n).forEach(([k, s]) => console.log(`  ${k.padEnd(12)} ${pct(s.ok, s.n).padStart(6)}  (${s.n})`));
  if (wrong.length && SHOW) {
    console.log(`\nFirst ${Math.min(SHOW, wrong.length)} wrong answers:`);
    wrong.slice(0, SHOW).forEach((w) => {
      console.log(`\n  Q: ${w.q}${w.ctx ? `\n     (on screen: ${w.ctx})` : ''}`);
      w.bad.forEach((k) => console.log(`     ${k}: wanted ${JSON.stringify(w.gold[k])}  got ${w.got ? JSON.stringify(w.got[k]) : 'nothing'}`));
    });
  }
})();
