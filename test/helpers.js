// Shared by the tests: fixed sample names, a fixed "today", and a fake MySQL pool that records the SQL it is given.
const OPTIONS = {
  acaRef: ['ACAPL/78/25-26', 'ACAPL/12/26-27'], year: ['2024-25', '2025-26', '2026-27'],
  incharge: ['RAMESH K', 'SARAVANAN CHANDRASEKARAN', 'SHRIKANTH M'],
  customer: ['TATA STEEL LIMITED', 'JSW STEEL LIMITED', 'SAIL', 'BHEL'],
  procStatus: ['Completed', 'In progress', 'ORDER CANCELLED', 'Not set'],
  segment: [],
};
const NOW = new Date('2026-12-03T10:00:00'); // a fixed "today" so date words (next month ...) always give the same days

// A fake pool. `answers` is a list of [regex, rows] pairs; the first regex that matches the SQL decides the answer.
function fakePool(answers = []) {
  const calls = [];
  const pool = {
    calls,
    async query(sql, params = []) {
      calls.push({ sql: sql.replace(/\s+/g, ' '), params });
      for (const [re, rows] of answers) if (re.test(sql)) return [rows];
      if (/COUNT\(\*\) AS n\b/.test(sql)) return [[{ n: 0, t0: null, t1: null, t2: null, t3: null }]]; // like MySQL: an aggregate always returns one row
      return [[]];
    },
  };
  return pool;
}
module.exports = { OPTIONS, NOW, fakePool };
