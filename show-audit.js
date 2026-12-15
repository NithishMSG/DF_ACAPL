// Shows the activity log (who added, changed or deleted what).  Run in the DF_ACAPL folder:
//   node show-audit.js                      the last 30 lines
//   node show-audit.js --user nithish       only this person
//   node show-audit.js --ref ACAPL/78/14-15 the history of one project
//   node show-audit.js --action delete      add | update | delete | export | login | login_failed | logout
//   node show-audit.js --days 7 --limit 200
//   node show-audit.js --csv log.csv        also save everything shown as a file that opens in Excel
require('dotenv').config({ quiet: true });
const fs = require('fs');
const mysql = require('mysql2/promise');
const config = require('./config');

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : undefined; };
const table = /^[A-Za-z0-9_]{1,64}$/.test(String(config.auditTable || '')) ? config.auditTable : 'audit_log';

const show = (v) => (v === null || v === undefined || v === '' ? '(empty)' : String(v));
function summary(row) {
  let c = null;
  try { c = row.changes ? JSON.parse(row.changes) : null; } catch (err) { return row.changes || ''; }
  if (!c) return '';
  if (row.action === 'update') return Object.entries(c).map(([k, v]) => `${k}: ${show(v.old)} -> ${show(v.new)}`).join('; ');
  if (row.action === 'add') return Object.entries(c.values || {}).map(([k, v]) => `${k}=${v}`).join('; ');
  if (row.action === 'export') {
    const f = Object.entries(c.filters || {}).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join('|') : v}`).join(', ');
    return `${c.what}: ${c.rows} row(s)${c.columns ? ', columns: ' + c.columns.join('|') : ''}${f ? ', filters: ' + f : ''}`;
  }
  if (row.action === 'delete') return 'deleted: ' + Object.entries(c.deleted_row || {}).filter(([, v]) => v !== null && v !== '').map(([k, v]) => `${k}=${v}`).join('; ');
  return JSON.stringify(c);
}
const csvCell = (v) => '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"';

(async () => {
  const where = []; const params = [];
  if (opt('user')) { where.push('user_id = ?'); params.push(opt('user')); }
  if (opt('ref')) { where.push('aca_ref = ?'); params.push(opt('ref')); }
  if (opt('action')) { where.push('action = ?'); params.push(opt('action')); }
  if (opt('days')) { where.push('at >= NOW() - INTERVAL ? DAY'); params.push(Number(opt('days')) || 1); }
  const limit = Math.min(5000, Math.max(1, Number(opt('limit')) || 30));
  const db = await mysql.createConnection({ host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT) || 3306, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, dateStrings: true });
  let rows;
  try {
    [rows] = await db.query(`SELECT * FROM \`${table}\` ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ${limit}`, params);
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE') { console.log('Nothing logged yet (the table is made when the first change is saved).'); await db.end(); return; }
    throw err;
  }
  await db.end();
  if (!rows.length) { console.log('No lines match.'); return; }
  rows.slice().reverse().forEach((r) => console.log(`${String(r.at).slice(0, 19)}  ${String(r.user_id).padEnd(12)} ${String(r.action).padEnd(12)} ${String(r.aca_ref || '').padEnd(18)} ${summary(r)}`));
  console.log(`\n${rows.length} line(s), newest at the bottom.`);
  if (opt('csv')) {
    const head = ['When', 'User ID', 'Name', 'Action', 'Year', 'Project', 'What changed', 'Computer'];
    const lines = [head.map(csvCell).join(',')].concat(rows.slice().reverse().map((r) => [String(r.at).slice(0, 19), r.user_id, r.user_name, r.action, r.year_label, r.aca_ref, summary(r), r.ip].map(csvCell).join(',')));
    fs.writeFileSync(opt('csv'), '\ufeff' + lines.join('\r\n') + '\r\n'); // the first character makes Excel read it correctly
    console.log('Saved: ' + opt('csv'));
  }
})().catch((err) => { console.error('Could not read the log: ' + err.message); process.exit(1); });