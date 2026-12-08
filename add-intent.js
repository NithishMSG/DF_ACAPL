// Connects intent.js to ask.js. Run once in the DF_ACAPL folder:   node add-intent.js
// It adds ONE line at the very end of ask.js (and first saves a copy as ask.js.bak-v43). Safe to run twice.
// To switch the new reader off: delete that line from ask.js, or put   intent: { enabled: false }   in config.js.
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, 'ask.js');
if (!fs.existsSync(file)) { console.log('ask.js was not found next to add-intent.js. Put add-intent.js in the DF_ACAPL folder.'); process.exit(1); }
if (!fs.existsSync(path.join(__dirname, 'intent.js'))) { console.log('intent.js was not found. Copy intent.js into the DF_ACAPL folder first.'); process.exit(1); }

const src = fs.readFileSync(file, 'utf8');
if (/require\(['"]\.\/intent['"]\)/.test(src)) { console.log('Already connected: ask.js already has the intent line. Nothing changed.'); process.exit(0); }

const needed = [/function\s+planByAi\s*\(/, /function\s+aiSettings\s*\(/, /function\s+cleanPrevious\s*\(/, /function\s+describe\s*\(/, /(?:const|function)\s+emptyFilters\b/, /function\s+reportPlan\s*\(/, /async\s+function\s+reportPlanSmart\s*\(/, /module\.exports\s*=/];
const names = ['planByAi', 'aiSettings', 'cleanPrevious', 'describe', 'emptyFilters', 'reportPlan', 'reportPlanSmart', 'module.exports'];
const missing = names.filter((n, i) => !needed[i].test(src));
if (missing.length) { console.log('This ask.js does not look like the expected one. Missing: ' + missing.join(', ') + '. Nothing was changed. Send ask.js to the assistant.'); process.exit(1); }

fs.copyFileSync(file, file + '.bak-v43');
const line = "require('./intent').install(module.exports, { reportPlan, planByAi, aiSettings, cleanPrevious, describe, emptyFilters });";
fs.appendFileSync(file, `\n// v43: everyday-wording reader (intent.js). Delete this line to switch it off.\n${line}\n`);
console.log('Done. ask.js now loads intent.js. A copy of the old file is ask.js.bak-v43. Restart node: taskkill /F /IM node.exe  then  node server.js');
