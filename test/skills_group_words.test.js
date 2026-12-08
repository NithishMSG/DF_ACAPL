// Regression test (system test 1 found it on the real data): "total value per customer" must NOT filter to the customer
// "Total Plant Engineering ..." because of the word "total". Put this file in DF_ACAPL\test and run `npm test`.
const test = require('node:test');
const assert = require('node:assert/strict');
const ask = require('../ask');

const all = { customer: ['Total Plant Engineering and Design Pvt.Ltd', 'Tata Steel Limited', 'Sum Value Industries'], incharge: ['Anandhan G'], acaRef: [], year: [] };
const now = new Date('2026-12-04T10:00:00');

for (const [question, group] of [
  ['total value per customer', 'Customer Name'],
  ['total value by customer', 'Customer Name'],
  ['sum of value per customer', 'Customer Name'],
  ['total billed per manager', 'Project Manager'],
  ['total unbilled by customer', 'Customer Name'],
]) {
  test(`"${question}" groups and reads no customer name or amount condition from "total" / "value"`, () => {
    const p = ask.reportPlan(question, all, now);
    assert.equal(p.group, group);
    assert.deepEqual([...(p.filters.customer || [])], [], 'a customer filter was made from ' + JSON.stringify(p.filters.customer));
    assert.ok(!p.notes.some((n) => /could not read an amount condition/i.test(n)), JSON.stringify(p.notes));
  });
}
test('a real condition is still kept: "unbilled above 2 lakhs per customer"', () => {
  const p = ask.reportPlan('unbilled above 2 lakhs per customer', all, now);
  assert.equal(p.group, 'Customer Name');
  assert.ok(Number(p.filters.amountMin) > 0, JSON.stringify(p.filters));
  assert.match(String(p.filters.amountColumn), /un-?billed/i);
});
test('"total value of tata" is still an answer for Tata, not a group', () => {
  const p = ask.reportPlan('total value of tata', all, now);
  assert.equal(p.group, '');
  assert.equal(p.answer && p.answer.kind, 'total');
  assert.deepEqual([...(p.filters.customer || [])], ['Tata Steel Limited']);
});
