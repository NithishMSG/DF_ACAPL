// config.js: the settings must agree with each other (a wrong name here stops the server at start).
const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../config');

const listed = config.listColumns.map((c) => c.column);
const extra = (config.exportExtraColumns || []).map((c) => c.column);
const known = new Set([...listed, ...extra]);

test('year views: one line per year, no duplicates, newest first, names match the year', () => {
  const years = config.yearTables.map((t) => t.year);
  assert.equal(new Set(years).size, years.length);
  assert.deepEqual([...years].sort().reverse(), years);
  config.yearTables.forEach((t) => {
    assert.match(t.year, /^20\d\d-\d\d$/);
    assert.equal(t.table, 'projects_' + t.year.replace('-', '_'));
    const [a, b] = t.year.split('-').map(Number);
    assert.equal((a + 1) % 100, b); // 2025-26: the two years follow each other
  });
});
test('columns: every filter column is a table column (except year)', () => {
  for (const [key, name] of Object.entries(config.columns)) {
    if (key === 'year') continue;
    assert.ok(known.has(name), `${key}: ${name} is not in listColumns or exportExtraColumns`);
  }
});
test('listColumns: unique names, positive widths, money columns marked', () => {
  assert.equal(new Set(listed).size, listed.length);
  config.listColumns.forEach((c) => { assert.ok(c.width > 0, c.column); assert.ok(c.label, c.column); });
  assert.ok(config.listColumns.some((c) => c.type === 'money'));
  assert.ok(config.listColumns.find((c) => c.column === config.totalColumn && c.type === 'money'), 'totalColumn is a money column of the table');
});
test('fullColumns: every name is in listColumns or exportExtraColumns, no duplicates', () => {
  assert.equal(new Set(config.fullColumns).size, config.fullColumns.length);
  config.fullColumns.forEach((n) => assert.ok(known.has(n), n));
});
test('exportExtraColumns: not repeated in listColumns', () => {
  extra.forEach((n) => assert.ok(!listed.includes(n), n + ' is in both lists'));
});
test('status: the status column is a known column and the bars are a non-empty list', () => {
  assert.ok(known.has(config.statusColumn));
  assert.ok(Array.isArray(config.statusBars) && config.statusBars.length > 0);
  assert.ok(config.statusBars.some((s) => /not set/i.test(s)));
});
test('monthlyDateColumn and entryFields point at real columns', () => {
  assert.ok(known.has(config.monthlyDateColumn));
  Object.keys(config.entryFields).forEach((n) => assert.ok(known.has(n), 'entryFields: ' + n));
  Object.values(config.entryFields).forEach((f) => assert.ok(['text', 'longtext', 'money', 'number', 'date', 'choice', 'suggest'].includes(f.type), f.type));
});
test('speed settings', () => {
  assert.ok(Number(config.cacheSeconds) >= 0);
  assert.ok(Number(config.maxRows) > 0);
  assert.equal(config.allView, 'v_all_projects');
});
test('local AI settings are complete and safe (local address only)', () => {
  const ai = config.ai;
  assert.equal(typeof ai.enabled, 'boolean');
  assert.match(ai.url, /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/, 'the AI must run on this PC, not on the internet');
  assert.ok(ai.model && Number(ai.timeoutSeconds) > 0);
});
