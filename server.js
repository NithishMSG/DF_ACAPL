require('dotenv').config({ quiet: true }); // reads the .env file
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const mysql = require('mysql2/promise');
const config = require('./config');
const queries = require('./queries');
const excel = require('./excel');
const ask = require('./ask');
const skills = require('./skills');
const auth = require('./auth');
const admin = require('./admin');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
// Only this computer can open the page. Because the page can now add, change and
// delete data, it is not shared with the office network unless you set HOST=0.0.0.0 in .env
const HOST = process.env.HOST || '127.0.0.1';

// A "pool" keeps a few database connections open and reuses them.
const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  dateStrings: true, // dates arrive as plain text like 2026-03-30
  waitForConnections: true,
  connectionLimit: 10,
});

// Reads the ticked values of the dropdowns from the data the page sends,
// e.g. { year: ['2025-26'], incharge: [], customer: [], acaRef: [], expiryFrom: '2026-01-01' }.
function readFilters(body) {
  const list = (v) =>
    (Array.isArray(v) ? v : [])
      .filter((x) => typeof x === 'string')
      .map((x) => x.trim())
      .filter(Boolean);
  const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ''); // YYYY-MM-DD
  const amount = (v) => ((typeof v === 'number' || typeof v === 'string') && String(v).trim() !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : '');
  const data = body || {};
  return {
    year: list(data.year),
    incharge: list(data.incharge),
    customer: list(data.customer),
    segment: list(data.segment),
    expiryFrom: day(data.expiryFrom),
    expiryTo: day(data.expiryTo),
    acaRef: list(data.acaRef),
    // Procurement Status: only the names listed in config.js statusBars are accepted (any spelling of the case).
    // Amount condition: one money column (from config.js) with an optional "from" and "to" amount.
    amountColumn: config.listColumns.some((c) => c.type === 'money' && c.column === data.amountColumn) ? data.amountColumn : '',
    amountMin: amount(data.amountMin),
    amountMax: amount(data.amountMax),
    procStatus: list(data.procStatus)
      .map((x) => (config.statusBars || []).find((s) => s.toLowerCase() === x.toLowerCase()))
      .filter(Boolean),
  };
}

// Lets route functions use async/await and passes any error to the handler below.
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

// 1) Serve the web page files from the "public" folder, and understand JSON
//    sent by the page (the ticked dropdown values can be a long list).
// Security headers on every answer: stop the browser guessing file types, stop other sites from
// showing this page inside a frame, and only allow scripts / images / data from this same address
// (plus the Google Fonts used for the letters).
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data:",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
  });
  next();
});
app.use(express.static(path.join(__dirname, 'public')));
// Chart.js is served from this same address (the Content-Security-Policy above only allows scripts from 'self').
// Install it once with:  npm install chart.js@4.4.7
app.use('/vendor', express.static(path.join(__dirname, 'node_modules', 'chart.js', 'dist')));
app.use(express.json({ limit: '5mb' }));

// 2) API: which columns the main table should show.
app.get('/api/config', (req, res) => {
  res.json({ years: config.yearTables.map((t) => t.year), listColumns: config.listColumns, exportExtraColumns: config.exportExtraColumns, fullColumns: config.fullColumns, columns: config.columns, monthlyDateColumn: config.monthlyDateColumn, totalColumn: config.totalColumn, statusColumn: config.statusColumn, statusBars: config.statusBars, maxRows: config.maxRows, hideFields: config.hideFields || [] });
});

// 3) API: the dropdown options, taken from the database.
app.post('/api/options', wrap(async (req, res) => {
  res.json(await queries.getOptions(pool, readFilters(req.body)));
}));

// 3b) Handy for checking: open http://localhost:3000/api/options in the
//     browser to see every value the dropdowns will offer (no filters).
app.get('/api/options', wrap(async (req, res) => {
  res.json(await queries.getOptions(pool, readFilters({})));
}));

// 4) API: the filtered projects for the table.
app.post('/api/projects', wrap(async (req, res) => {
  res.json(await queries.getProjects(pool, readFilters(req.body))); // { rows, count, total }
}));

// 4b) v39 (fast): what the Projects tab needs, in ONE answer: { options, rows, count, total, totals }.
//     Only 2 questions go to MySQL (the old way used 12). /api/options and /api/projects above still work as before.
app.post('/api/page', wrap(async (req, res) => {
  res.json(await queries.getPage(pool, readFilters(req.body)));
}));

// 4c) v39: the Charts tab data (Segment bars and the monthly line chart), asked for only while the Charts tab is open.
app.post('/api/charts', wrap(async (req, res) => {
  res.json(await queries.getCharts(pool, readFilters(req.body)));
}));

// 5) API: full details of one clicked project.
app.get('/api/project', wrap(async (req, res) => {
  const year = typeof req.query.year === 'string' ? req.query.year : '';
  const acaRef = typeof req.query.acaRef === 'string' ? req.query.acaRef : '';
  res.json({ rows: await queries.getDetails(pool, year, acaRef) });
}));

// 5b) API: Excel downloads (read-only, same as viewing the page).
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const today = () => new Date().toISOString().slice(0, 10);

// EXPORTS ARE LOGGED (v66, changed v67): a download gets a line in the activity log, for everybody, but ONLY WHEN IT WAS SAVED.
// The server sends the file with a header X-Export-Id and keeps the details waiting; the page calls POST /api/export/done with that
// id after the file was really saved (not when the Save window was cancelled, and not when the download failed). Only then the
// line is written. A person who is logged in is named; anybody else is written as "guest" (the computer address is stored too).
const exportWho = (req) => { const u = auth.currentUser(req); return u ? { id: u.id, name: u.name, ip: req.ip } : { id: 'guest', name: 'Not logged in', ip: req.ip }; };
const usedFilters = (f) => { // only the filters that are switched on
  const out = {};
  Object.entries(f || {}).forEach(([k, v]) => { if (Array.isArray(v) ? v.length : (v !== '' && v !== null && v !== undefined)) out[k] = v; });
  return out;
};
const waitingExports = new Map(); // id -> { who, details, extra, at }: sent, not yet confirmed as saved
const EXPORT_WAIT_MS = 10 * 60 * 1000; // a download that is not confirmed within 10 minutes is forgotten (never logged)
const holdExport = (req, res, details, extra) => {
  const now = Date.now();
  for (const [key, w] of waitingExports) { if (now - w.at > EXPORT_WAIT_MS) waitingExports.delete(key); }
  while (waitingExports.size >= 500) waitingExports.delete(waitingExports.keys().next().value);
  const id = crypto.randomBytes(12).toString('hex');
  waitingExports.set(id, { who: exportWho(req), details, extra, at: now });
  res.set('X-Export-Id', id); // read by the page; must be set BEFORE the file is sent
};
app.post('/api/export/done', (req, res) => {
  const id = req.body && typeof req.body.id === 'string' ? req.body.id : '';
  const waiting = waitingExports.get(id);
  waitingExports.delete(id); // one confirmation per download
  if (!waiting || Date.now() - waiting.at > EXPORT_WAIT_MS) return res.json({ logged: false });
  queries.logEvent(pool, waiting.who, 'export', waiting.details, waiting.extra).catch((err) => console.error('Activity log (export):', err.message));
  res.json({ logged: true });
});
function sendExcel(res, buffer, fileName) {
  res.set({
    'Content-Type': XLSX_TYPE,
    'Content-Disposition': `attachment; filename="${fileName}"`,
    'Cache-Control': 'no-store',
  });
  res.send(buffer);
}

// The whole table with the filters the page sends (no filters = every project).
app.post('/api/export/table', wrap(async (req, res) => {
  const data = await queries.getProjects(pool, readFilters(req.body), 100000);
  const filters = readFilters(req.body);
  holdExport(req, res, { what: 'table', rows: data.rows.length, filters: usedFilters(filters) });
  sendExcel(res, excel.tableWorkbook(data), `Adarsha_Projects_${today()}.xlsx`);
}));

// One project (the one selected in the details box).
app.get('/api/export/project', wrap(async (req, res) => {
  const year = typeof req.query.year === 'string' ? req.query.year : '';
  const acaRef = typeof req.query.acaRef === 'string' ? req.query.acaRef : '';
  const rows = await queries.getDetails(pool, year, acaRef);
  if (rows.length === 0) return res.status(404).json({ error: 'That project was not found.' });
  holdExport(req, res, { what: 'project', rows: rows.length }, { ref: acaRef, year });
  sendExcel(res, excel.projectWorkbook(rows), `${excel.safeName(acaRef)}_${excel.safeName(year)}.xlsx`);
}));

// 5c) API: the Custom tab (report chat). A typed request becomes COLUMNS + the usual filters; the answer
//     holds only those columns of the matching projects. Read-only.
app.post('/api/report', wrap(async (req, res) => {
  const question = req.body && typeof req.body.question === 'string' ? req.body.question : '';
  const all = await queries.getOptions(pool, readFilters({})); // every real name, to check spelling
  // `previous` = the report on screen (columns + filters) so a follow-up question can change just part of it; `fresh` = a new report
  const previous = req.body && req.body.previous && typeof req.body.previous === 'object' ? req.body.previous : null;
  const fresh = Boolean(req.body && req.body.fresh);
  const plan = await ask.reportPlanSmart(question, all, new Date(), previous, fresh); // follow-up, new report, then the local AI if stuck
  if (plan.empty) return res.json(plan);
  const filters = readFilters(plan.filters);
  let data = await queries.getReport(pool, filters, plan.columns.map((c) => c.column), undefined, { sort: plan.sort, limit: plan.limit, group: plan.group });
  if (plan.ranks && plan.ranks.length && !data.grouped) { // v52: "second / third highest ...": the first N rows were read, only the wanted ranks are kept
    const keep = plan.ranks.filter((n) => n <= data.rows.length).map((n) => data.rows[n - 1]);
    const missing = plan.ranks.filter((n) => n > data.rows.length);
    if (missing.length) plan.notes = [...(plan.notes || []), `There are only ${data.rows.length} matching projects, so there is no number ${missing.join(', ')}.`];
    const totals = {};
    data.columns.filter((c) => c.type === 'money').forEach((c) => { totals[c.column] = keep.reduce((t, r) => t + (Number(r[c.column]) || 0), 0); });
    data = { ...data, rows: keep, count: keep.length, totals, truncated: false, limited: true };
  }
  const c = config.columns || {};
  const answer = skills.answerFor(plan, data, { ref: c.acaRef, customer: c.customer, nice: [c.incharge, c.customer, config.statusColumn] }); // the figure behind "how many ...", "which customer has the highest ..."
  if (plan.ranks && plan.sort) plan.sort = { ...plan.sort, ranks: plan.ranks }; // v52: travels back with the next follow-up, so "add the first largest too" can add to the ranks shown
  res.json({ ...plan, filters, ...data, answer });
}));

// The same report as an Excel file (all matching rows). The page sends back the filters and columns it was given.
app.post('/api/export/report', wrap(async (req, res) => {
  const body = req.body || {};
  const names = (Array.isArray(body.columns) ? body.columns : []).filter((x) => typeof x === 'string');
  const sortBody = body.sort && typeof body.sort === 'object' ? { column: String(body.sort.column || ''), dir: body.sort.dir === 'asc' ? 'asc' : 'desc' } : null;
  const options = { sort: sortBody, limit: Number(body.limit) || 0, group: typeof body.group === 'string' ? body.group : '' };
  const reportFilters = readFilters(body.filters);
  const data = await queries.getReport(pool, reportFilters, names, 100000, options);
  holdExport(req, res, { what: 'report', columns: names, rows: data.rows.length, filters: usedFilters(reportFilters), sort: options.sort, limit: options.limit || undefined, group: options.group || undefined });
  sendExcel(res, excel.reportWorkbook(data), `Adarsha_Report_${today()}.xlsx`);
}));

// 6) LOGIN (v57). Reading and the Excel exports need no login. Everything under /api/entry (add, edit, delete)
//    needs a signed-in ID with role "full". The IDs are in users.json; manage them with:  node add-user.js
//    All of it is in auth.js (routes /api/login, /api/logout, /api/me, /api/lockstatus and the /api/entry guard).
auth.mount(app, (type, who) => {
  queries.logEvent(pool, who, type).catch((err) => console.error('Activity log (' + type + '):', err.message)); // a login never waits for, or fails because of, the log
});
const whoDid = (req) => ({ id: req.user.id, name: req.user.name, ip: req.ip }); // written into the activity log with every change

// 6b) ADMIN tab: create and manage the login IDs (role "admin" only; see admin.js). Every change is written to the activity log.
admin.mount(app, (action, who, details) => {
  queries.logEvent(pool, who, action, details).catch((err) => console.error('Activity log (' + action + '):', err.message));
});

// 7) API for the Entry tab: add, edit and delete projects.
const textOf = (v) => (typeof v === 'string' ? v : '');
const objectOf = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

app.get('/api/entry/columns', wrap(async (req, res) => {
  res.json(await queries.getEntryColumns(pool, textOf(req.query.year)));
}));

app.get('/api/entry/load', wrap(async (req, res) => {
  res.json(await queries.loadEntry(pool, textOf(req.query.year), textOf(req.query.acaRef)));
}));

app.post('/api/entry/add', wrap(async (req, res) => {
  const b = objectOf(req.body);
  res.json(await queries.addProject(pool, textOf(b.year), objectOf(b.values), whoDid(req)));
}));

app.post('/api/entry/update', wrap(async (req, res) => {
  const b = objectOf(req.body);
  res.json(await queries.updateProject(pool, textOf(b.year), objectOf(b.key), objectOf(b.values), whoDid(req)));
}));

app.post('/api/entry/delete', wrap(async (req, res) => {
  const b = objectOf(req.body);
  res.json(await queries.deleteProject(pool, textOf(b.year), objectOf(b.key), whoDid(req)));
}));

// If anything goes wrong, answer with a short error message.
app.use((err, req, res, next) => {
  console.error('Request failed:', err.message); // the full detail stays in this black window only
  // Wrong data sent to the server (for example broken JSON) is the sender's mistake: 4xx, not 500.
  const clientError = !err.isUser && err.status >= 400 && err.status < 500;
  let message;
  if (err.isUser) message = err.message; // written for the person using the page
  else if (clientError) message = err.status === 413 ? 'That request is too big.' : 'The data sent to the server was not valid.';
  else if (err.code === 'ER_TABLEACCESS_DENIED_ERROR' || err.code === 'ER_DBACCESS_DENIED_ERROR') {
    message = 'Your MySQL user is not allowed to change data. It needs INSERT, UPDATE and DELETE permission on the database.';
  } else message = 'Something went wrong on the server. Look at the black terminal window for the details.'; // no internal details sent to the browser
  res.status(err.isUser ? 400 : clientError ? err.status : 500).json({ error: message });
});

// Before starting, check the database, every year table and the names in
// config.js, and explain problems in plain words.
async function checkSetup() {
  let currentTable = '';
  try {
    const needed = [
      ...Object.values(config.columns),
      ...config.listColumns.filter((c) => !c.computed).map((c) => c.column),
      config.billedColumn, // (only set when a column is "computed" in config.js)
      config.totalColumn,
      config.statusColumn,
    ].filter((n) => n && n !== config.columns.year);

    for (const entry of config.yearTables) {
      currentTable = entry.table;
      const [, fields] = await pool.query(`SELECT * FROM \`${entry.table}\` LIMIT 0`); // LIMIT 0: only the column names are needed, so the view is not built (18 views x LIMIT 1 made the start slow)
      const actual = fields.map((f) => f.name);
      const lower = actual.map((n) => n.toLowerCase());
      const missing = [...new Set(needed)].filter((n) => !lower.includes(n.toLowerCase()));
      if (missing.length) {
        console.error(`\nTable "${entry.table}" does not have column(s): ${missing.join(', ')}`);
        console.error(`Columns that really exist there: ${actual.join(', ')}`);
        console.error('Fix the names in config.js (spelling and underscores must match), then start again.\n');
        process.exit(1);
      }
    }
  } catch (err) {
    const hints = {
      ECONNREFUSED: 'MySQL is not running (or DB_HOST / DB_PORT in .env is wrong). Start the MySQL service.',
      ER_ACCESS_DENIED_ERROR: 'Wrong MySQL user name or password. Check DB_USER and DB_PASSWORD in .env.',
      ER_BAD_DB_ERROR: 'That database does not exist. Check DB_NAME in .env.',
      ER_NO_SUCH_TABLE: `Table "${currentTable}" was not found. Check the table names in "yearTables" in config.js.`,
    };
    console.error('\nCould not use the database: ' + (hints[err.code] || err.message));
    console.error('(Technical detail: ' + (err.code || 'no code') + ' - ' + err.message + ')\n');
    process.exit(1);
  }
}

checkSetup().then(() => {
  app.listen(PORT, HOST, () => {
    console.log(`Connected to MySQL. Open http://localhost:${PORT} in your browser.`);
    ask.warmUp(); // loads the local AI model (if Ollama is running) so the first question is quick
  });
});