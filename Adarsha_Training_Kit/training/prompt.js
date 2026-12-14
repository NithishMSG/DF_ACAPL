// The ONE place that writes the instructions the AI sees. make_dataset.js (training), eval.js (testing) and, after the patch in the
// guide, the real app (ask.js) all use this file, so the model is always asked in exactly the way it was trained.
const fs = require('fs');
const path = require('path');

const TEMPLATE = fs.readFileSync(path.join(__dirname, 'prompt_template.txt'), 'utf8').replace(/\r\n/g, '\n').replace(/\n+$/, '');

const FORM_KEYS = ['columns', 'all_columns', 'customers', 'managers', 'job_codes', 'years', 'statuses', 'amount_column', 'amount_min', 'amount_max',
  'due_from', 'due_to', 'sort_by', 'sort_desc', 'top', 'group_by', 'segments', 'exclude'];

const emptyForm = () => ({
  columns: [], all_columns: false, customers: [], managers: [], job_codes: [], years: [], statuses: [], amount_column: '', amount_min: 0, amount_max: 0,
  due_from: '', due_to: '', sort_by: '', sort_desc: true, top: 0, group_by: '', segments: [], exclude: [],
});

const TEXT_LIST = { type: 'array', items: { type: 'string' } };
// The same form (JSON schema) the app sends to Ollama (ask.js AI_FORM). Keep it identical.
const FORM_SCHEMA = {
  type: 'object',
  properties: {
    columns: TEXT_LIST, all_columns: { type: 'boolean' }, customers: TEXT_LIST, managers: TEXT_LIST, job_codes: TEXT_LIST, years: TEXT_LIST, statuses: TEXT_LIST,
    amount_column: { type: 'string', enum: ['', 'value', 'billed', 'unbilled'] }, amount_min: { type: 'number' }, amount_max: { type: 'number' },
    due_from: { type: 'string' }, due_to: { type: 'string' }, sort_by: { type: 'string' }, sort_desc: { type: 'boolean' }, top: { type: 'number' }, group_by: { type: 'string' },
    segments: TEXT_LIST, exclude: TEXT_LIST,
  },
  required: FORM_KEYS,
};

const CONTEXT_TEXT = (context) => [
  `A report is already on screen: ${context}`,
  'If the new question changes or refines that report (only, also, add, remove, now for, those, same ...), return the COMPLETE form of the combined request: keep what is still wanted and apply the change. If it is a different topic, return only the new request.',
].join('\n') + '\n';

// { today: 'YYYY-MM-DD', columns: ['Customer Name', ...] (labels), statuses: ['Completed', ...], context: '' }
function buildPrompt({ today, columns, statuses, context }) {
  return TEMPLATE
    .replace('{today}', today)
    .replace('{columns}', (columns || []).join(', '))
    .replace('{statuses}', (statuses || []).join(', ') || 'none')
    .replace('{context_block}', context ? CONTEXT_TEXT(context) : '');
}

// Puts the keys in the trained order and removes anything unknown (what the model must answer, written compactly).
function formJson(form) {
  const out = {};
  FORM_KEYS.forEach((k) => { out[k] = form[k]; });
  return JSON.stringify(out);
}

module.exports = { buildPrompt, emptyForm, formJson, FORM_KEYS, FORM_SCHEMA };
