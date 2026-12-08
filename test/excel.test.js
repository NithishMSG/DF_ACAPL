// excel.js: the .xlsx files are zip files; the tests check the zip and the text inside it.
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const excel = require('../excel');

// Reads a stored or deflated entry of a zip Buffer by name (enough for the files excel.js makes).
function entry(buf, wanted) {
  let at = 0;
  while ((at = buf.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), at)) !== -1) {
    const method = buf.readUInt16LE(at + 8);
    let size = buf.readUInt32LE(at + 18);
    const nameLen = buf.readUInt16LE(at + 26);
    const extraLen = buf.readUInt16LE(at + 28);
    const name = buf.toString('utf8', at + 30, at + 30 + nameLen);
    const start = at + 30 + nameLen + extraLen;
    if (name === wanted) {
      const raw = buf.subarray(start, start + size);
      return (method === 8 ? zlib.inflateRawSync(raw) : raw).toString('utf8');
    }
    at = start + size;
  }
  return null;
}
const cols = [{ column: 'Customer Name', label: 'Customer Name', type: '' }, { column: 'Order Amt.', label: 'Order Amt.', type: 'money' }];

test('reportWorkbook: a valid zip with the parts of an xlsx', () => {
  const buf = excel.reportWorkbook({ columns: cols, rows: [{ 'Customer Name': 'TATA', 'Order Amt.': 1500 }], totals: { 'Order Amt.': 1500 } });
  assert.ok(Buffer.isBuffer(buf));
  assert.equal(buf.toString('latin1', 0, 2), 'PK');
  for (const part of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']) assert.ok(entry(buf, part), part);
});
test('reportWorkbook: header, values, and a Total row', () => {
  const buf = excel.reportWorkbook({ columns: cols, rows: [{ 'Customer Name': 'TATA', 'Order Amt.': 1500 }, { 'Customer Name': 'SAIL', 'Order Amt.': 500 }], totals: { 'Order Amt.': 2000 } });
  const sheet = entry(buf, 'xl/worksheets/sheet1.xml');
  for (const text of ['Customer Name', 'Order Amt.', 'TATA', 'SAIL', 'Total']) assert.ok(sheet.includes(text), text);
  assert.ok(sheet.includes('1500') && sheet.includes('500'));
  assert.ok(sheet.includes('2,000.00') || sheet.includes('20,00.00') || sheet.includes('2000'), 'total shown');
});
test('reportWorkbook: no money column means no Total row', () => {
  const buf = excel.reportWorkbook({ columns: [cols[0]], rows: [{ 'Customer Name': 'TATA' }], totals: {} });
  assert.ok(!entry(buf, 'xl/worksheets/sheet1.xml').includes('>Total<'));
});
test('reportWorkbook: text is XML-escaped (& < > " and a leading =)', () => {
  const buf = excel.reportWorkbook({ columns: [cols[0]], rows: [{ 'Customer Name': 'A & B <C> "D"' }, { 'Customer Name': '=1+1' }], totals: {} });
  const sheet = entry(buf, 'xl/worksheets/sheet1.xml');
  assert.ok(sheet.includes('A &amp; B &lt;C&gt;'));
  assert.ok(!sheet.includes('A & B <C>'));
  assert.ok(!/<f>/.test(sheet), 'a typed "=" must never become a formula');
});
test('reportWorkbook: a grouped report with a count column has a numeric Projects total', () => {
  const grouped = [cols[0], { column: '__count', label: 'Projects', type: 'count' }, cols[1]];
  const buf = excel.reportWorkbook({ columns: grouped, rows: [{ 'Customer Name': 'A', __count: 3, 'Order Amt.': 10 }, { 'Customer Name': 'B', __count: 2, 'Order Amt.': 20 }], totals: { __count: 5, 'Order Amt.': 30 } });
  const sheet = entry(buf, 'xl/worksheets/sheet1.xml');
  assert.ok(sheet.includes('Projects'));
  assert.ok(/>5</.test(sheet), 'the total of the count column');
  assert.ok(/>Total</.test(sheet));
});
test('reportWorkbook: empty rows still make a file', () => {
  const buf = excel.reportWorkbook({ columns: cols, rows: [], totals: {} });
  assert.ok(entry(buf, 'xl/worksheets/sheet1.xml'));
});
test('safeName: a file-name-safe project name', () => {
  assert.equal(excel.safeName('ACAPL/01/25-26'), 'ACAPL-01-25-26');
  assert.equal(excel.safeName(''), 'project');
  assert.equal(excel.safeName('a:b*c?'), 'a-b-c');
});
