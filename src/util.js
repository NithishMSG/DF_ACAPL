// Shared helpers: talking to the server, and how text and numbers are shown.
// The login's secret code lives here, and is sent with every request once logged in.
// It is also kept in sessionStorage (this browser tab only, gone when the tab is closed), so a page reload does not log you out.
const TOKEN_KEY = 'acapl_login_token';
const stored = () => { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (err) { return ''; } };
export const session = {
  token: stored(),
  onLocked: null, // main.jsx: called when the server says the login ended (30 minutes unused, ID disabled ...)
  set(token) { session.token = token || ''; try { if (token) sessionStorage.setItem(TOKEN_KEY, token); else sessionStorage.removeItem(TOKEN_KEY); } catch (err) { /* works without it, only a reload logs out */ } },
};

// May this person add / edit / delete projects? (The server checks it again.)
export const canWrite = (user) => Boolean(user && (user.role === 'full' || user.role === 'admin'));

export async function request(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (session.token) headers['X-Entry-Token'] = session.token;
  const response = await fetch(url, { ...options, headers });
  let data;
  try { data = await response.json(); } catch (err) {
    throw new Error('The server gave an unexpected answer. Make sure the newest server.js is in the DF_ACAPL folder, then restart it (taskkill /F /IM node.exe, then node server.js).');
  }
  if (!response.ok) {
    if (response.status === 401 && data.locked && session.token && session.onLocked) session.onLocked('You were logged out (no activity for a while). Please log in again.');
    const failure = new Error(data.error || 'Request failed');
    failure.retryAfter = data.retryAfter;
    throw failure;
  }
  return data;
}
export const getJSON = (url) => request(url);
export const jsonPost = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
export const postJSON = (url, body) => request(url, jsonPost(body));

export function formatValue(value, type) {
  if (value === null || value === undefined || value === '') return '';
  if (type === 'money' && !isNaN(Number(value))) {
    return Number(value).toLocaleString('en-IN'); // 1234567 -> 12,34,567
  }
  const text = String(value);
  const date = text.match(/^(\d{4})-(\d{2})-(\d{2})/); // 2026-03-30 -> 30-03-2026
  return date ? `${date[3]}-${date[2]}-${date[1]}` : text;
}

// ---------- Text case: one style everywhere ----------
// plain('Un-Billed Amt.') -> 'unbilledamt', so column names can be compared without hyphens, spaces or dots.
export const plain = (name) => String(name).toLowerCase().replace(/[^a-z0-9]/g, '');

// Names, statuses and field labels are shown in Title Case ("Tata Steel Limited", "Order Cancelled").
// Only the way text is SHOWN changes; the database and the Excel files keep the original text.
// Words listed in ACRONYMS stay in capitals; words in SMALL_WORDS stay small inside a name.
// If a short form shows as "Bhel" instead of "BHEL", add it to ACRONYMS (capital letters).
const ACRONYMS = ['ACA', 'ACAPL', 'PO', 'INR', 'ID', 'JSW', 'BHEL', 'NTPC', 'SAIL', 'L&T', 'M&M', 'MYSE', 'HVAC', 'PLC', 'SCADA', 'IT', 'UK', 'USA', 'AMC', 'MFC', 'LD', 'EMD'];
const SMALL_WORDS = ['and', 'of', 'the', 'in', 'for', 'to', 'at', 'on', 'by', 'or'];
export function titleCase(text) {
  const s = String(text === null || text === undefined ? '' : text);
  let first = true;
  return s.toLowerCase().replace(/[a-z][a-z&']*/g, (word) => {
    const isFirst = first;
    first = false;
    const up = word.toUpperCase();
    if (ACRONYMS.includes(up)) return up;
    if (!isFirst && SMALL_WORDS.includes(word)) return word;
    return word.charAt(0).toUpperCase() + word.slice(1);
  });
}

// Only the name and status columns are changed to Title Case; refs, dates, money and PO Details stay as typed.
export function niceText(settings, column, text) {
  const names = [settings.columns.incharge, settings.columns.customer, settings.statusColumn];
  return names.includes(column) ? titleCase(text) : text;
}
export function prettyLabel(settings, column) {
  const listed = (settings.listColumns || []).find((c) => c.column === column);
  return listed ? listed.label : titleCase(column.replace(/_/g, ' ').replace(/\s+/g, ' ').trim());
}
export const inr = (n) => (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
// 29900000 -> "2.99 Cr", 4500000 -> "45 L" (for the summary cards)
export function shortInr(n) {
  const v = Number(n) || 0;
  const trim = (x) => x.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  if (Math.abs(v) >= 1e7) return trim(v / 1e7) + ' Cr';
  if (Math.abs(v) >= 1e5) return trim(v / 1e5) + ' L';
  return trim(v);
}
// Same tidy-up as the server: remove typed dates so "MySE 30/08/2022" matches the "MySE" bar.
export function tidyStatus(value) {
  const text = String(value ?? '').trim();
  if (!text) return 'Not set';
  const cleaned = text
    .replace(/\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}/g, ' ')
    .replace(/\bdate\b/gi, ' ')
    .replace(/^[\s\-:,.]+|[\s\-:,.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || text;
}

export const STATUS_COLORS = { 'not set': '#64748b', 'completed': '#16a34a', 'in progress': '#2563eb', 'order cancelled': '#dc2626' };
export const statusColor = (name) => STATUS_COLORS[String(name).toLowerCase()] || '#334155';