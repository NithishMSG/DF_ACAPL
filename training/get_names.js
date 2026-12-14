#!/usr/bin/env node
// Reads the real customer / manager / segment / job code names, the column names and the statuses from YOUR running app
// (http://localhost:3000) and writes two files:
//   names.local.json    real names. STAYS ON YOUR PC. Used only to TEST the trained model with your real names.
//   config.shared.json  only column names and statuses (not secret). Used so the training prompt matches your app.
// Start the app first (node server.js), then:   node get_names.js
'use strict';
const fs = require('fs');
const base = process.argv[2] || 'http://localhost:3000';
(async () => {
  const get = async (p) => { const r = await fetch(base + p); if (!r.ok) throw new Error(`${p} answered ${r.status}`); return r.json(); };
  let options; let cfg;
  try { [options, cfg] = await Promise.all([get('/api/options'), get('/api/config')]); } catch (e) { console.error(`Could not read ${base}. Is the app running (node server.js)?  (${e.message})`); process.exit(1); }
  const labels = [...(cfg.listColumns || []), ...(cfg.exportExtraColumns || [])].map((c) => c.label || c.column);
  const columns = [...new Set(labels)];
  const statuses = options.procStatus || cfg.statusBars || [];
  fs.writeFileSync('names.local.json', JSON.stringify({ customers: options.customer || [], managers: options.incharge || [], segments: options.segment || [], jobCodes: options.acaRef || [], statuses, columns }, null, 1));
  fs.writeFileSync('config.shared.json', JSON.stringify({ columns, statuses }, null, 1));
  console.log(`names.local.json: ${(options.customer || []).length} customers, ${(options.incharge || []).length} managers, ${(options.segment || []).length} segments, ${(options.acaRef || []).length} job codes  (PRIVATE, keep on this PC)`);
  console.log(`config.shared.json: ${columns.length} columns, ${statuses.length} statuses`);
})();
