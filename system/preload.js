// Loaded into the test copy of server.js (node --require). Changes config.js for THIS run only, from SYS_CONFIG (JSON).
const path = require('path');
const raw = process.env.SYS_CONFIG;
if (raw) {
  const changes = JSON.parse(raw);
  const cfg = require(path.join(__dirname, '..', 'config'));
  for (const [key, value] of Object.entries(changes)) {
    const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);
    cfg[key] = isObject(value) && isObject(cfg[key]) ? { ...cfg[key], ...value } : value;
  }
}
