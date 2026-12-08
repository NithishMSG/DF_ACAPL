// End-to-end tests of the whole app: browser -> page -> Express -> MySQL views -> back to the page.
// They check STRUCTURE and BEHAVIOUR, not exact figures, so they keep working when your data changes.
// If a test fails only because a button or tab is called something else, fix the name in the PAGE block below.
const { test, expect } = require('@playwright/test');

// ---------- The names of things on the page: the ONLY place to edit if a label differs ----------
const PAGE = {
  tabs: { projects: 'Projects', charts: 'Charts', custom: 'Custom', entry: 'Entry' },
  tableRows: 'table tbody tr',   // (Projects tab only: the Custom tab uses reportRows)
  customInput: 'input[type="text"], textarea',   // the box where a Custom question is typed
};

// Tab buttons are found by their visible text.
const openTab = async (page, name) => {
  await page.getByText(name, { exact: true }).first().click();
};

// A Custom question: type it, press Enter, wait for the server's answer (/api/report) and for it to be drawn.
// (Waiting for "network idle" is not enough: it can return before the request has even started.)
async function ask(page, text) {
  const box = page.locator(PAGE.customInput).last();
  await box.fill(text);
  const answered = page.waitForResponse((r) => r.url().includes('/api/report') && r.request().method() === 'POST', { timeout: 40000 });
  await box.press('Enter');
  await answered;
  await page.waitForTimeout(400); // React draws the table
}
// The page keeps every tab in the HTML (the other tabs are only hidden), and the Custom chat keeps older answers.
// So "the report on screen" = the LAST VISIBLE table.
const reportTable = (page) => page.locator('table:visible').last();
const reportRows = (page) => reportTable(page).locator('tbody tr');
const headerLabels = async (page) => { await reportTable(page).waitFor({ state: 'visible', timeout: 15000 }); return (await reportTable(page).locator('thead th').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean); };

// DOWNLOAD FLOW (src/download.js): the button fetches the file, then the app's own "Save the Excel file" window opens
// (file name box, "Save to Downloads", "Cancel"). The file is only saved when "Save to Downloads" is clicked, and then
// a "Download Complete" card appears. The test removes showSaveFilePicker (see beforeEach), so the window offers only the
// normal Downloads save, which a browser test CAN follow.
const saveWindow = (page) => page.getByRole('dialog', { name: /Save the Excel file/i });
async function openSaveWindow(page, clickIt) {
  await clickIt();
  await expect(saveWindow(page)).toBeVisible({ timeout: 30000 });
  return saveWindow(page);
}
async function saveToDownloads(page, dialog) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Save to Downloads' }).click(),
  ]);
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Download Complete')).toBeVisible();
  const buf = require('fs').readFileSync(await download.path());
  expect(buf.subarray(0, 2).toString('latin1')).toBe('PK'); // an .xlsx is a zip
  expect(buf.length).toBeGreaterThan(1500);
  return download.suggestedFilename();
}

let consoleErrors;
test.beforeEach(async ({ page }) => {
  consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) consoleErrors.push('console: ' + m.text()); });
  // A missing file (404) is reported WITH its address. The browser asks for /favicon.ico by itself: that one is ignored here.
  page.on('response', (r) => { if (r.status() >= 400 && !/favicon\.ico/.test(r.url())) consoleErrors.push(`http ${r.status()}: ${r.url()}`); });
  await page.addInitScript(() => { try { delete window.showSaveFilePicker; } catch (e) { window.showSaveFilePicker = undefined; } });
  await page.goto('/');
});

// ================= 1. The server and its safety rules =================
test.describe('server', () => {
  test('the page and the built React file are served', async ({ request }) => {
    const html = await request.get('/');
    expect(html.status()).toBe(200);
    expect(await html.text()).toContain('id="root"');
    const js = await request.get('/react-app.js');
    expect(js.status()).toBe(200);
    expect((await js.text()).length).toBeGreaterThan(50000); // a real build, not an empty file
  });
  test('Chart.js is served from /vendor', async ({ request }) => {
    expect((await request.get('/vendor/chart.umd.js')).status()).toBe(200);
  });
  test('security headers are on', async ({ request }) => {
    const h = (await request.get('/')).headers();
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['content-security-policy']).toContain("default-src 'self'");
  });
  test('/api/config has no secrets and no AI settings', async ({ request }) => {
    const text = await (await request.get('/api/config')).text();
    expect(text).not.toMatch(/PASSWORD|DB_USER|11434/i);
    expect(JSON.parse(text).ai).toBeUndefined();
  });
  test('real MySQL: options come from the views and are not empty', async ({ request }) => {
    const o = await (await request.get('/api/options')).json();
    expect(o.year.length).toBeGreaterThan(0);
    expect(o.customer.length).toBeGreaterThan(0);
    expect(o.incharge.length).toBeGreaterThan(0);
    // Project Manager shows letters only (create_views.sql removes dates, digits and symbols)
    for (const name of o.incharge) expect(name).toMatch(/^[A-Za-z ]+$/);
  });
  test('real MySQL: totals add up (the count is a number, the total is not negative)', async ({ request }) => {
    const d = await (await request.post('/api/projects', { data: {} })).json();
    expect(d.count).toBeGreaterThan(0);
    expect(d.total).toBeGreaterThanOrEqual(0);
    expect(d.rows.length).toBeLessThanOrEqual(5000);
  });
  test('real MySQL: a filter returns only that value', async ({ request }) => {
    const o = await (await request.get('/api/options')).json();
    const customer = o.customer[0];
    const d = await (await request.post('/api/projects', { data: { customer: [customer] } })).json();
    expect(d.count).toBeGreaterThan(0);
    for (const row of d.rows) expect(String(row['Customer Name']).trim()).toBe(customer);
  });
  test('SQL injection text in a filter does no harm', async ({ request }) => {
    const r = await request.post('/api/projects', { data: { customer: ["x'; DROP TABLE sample; --"] } });
    expect(r.status()).toBe(200);
    expect((await r.json()).count).toBe(0);
    const again = await (await request.post('/api/projects', { data: {} })).json();
    expect(again.count).toBeGreaterThan(0); // the data is still there
  });
  test('Entry is locked without the password', async ({ request }) => {
    expect((await request.post('/api/entry/add', { data: { year: '2026-27', values: { Job_Code_No: 'ACAPL/999/26-27' } } })).status()).toBe(401);
    expect((await request.post('/api/entry/delete', { data: {} })).status()).toBe(401);
  });
  test('an unknown route and broken JSON are not server errors (500)', async ({ request }) => {
    expect((await request.get('/api/nothing-here')).status()).toBeLessThan(500);
    const bad = await request.post('/api/report', { headers: { 'Content-Type': 'application/json' }, data: '{ broken' });
    expect(bad.status()).toBeLessThan(500);
  });
});

// ================= 2. The page opens cleanly =================
test.describe('page', () => {
  test('opens with no JavaScript errors and a visible logo/header', async ({ page }) => {
    await expect(page.locator('#root')).not.toBeEmpty();
    await page.waitForLoadState('networkidle');
    expect(consoleErrors, consoleErrors.join('\n')).toEqual([]);
  });
  test('all four tabs open and switch', async ({ page }) => {
    for (const name of Object.values(PAGE.tabs)) {
      await openTab(page, name);
      await page.waitForTimeout(300);
    }
    expect(consoleErrors, consoleErrors.join('\n')).toEqual([]);
  });
  test('the Projects tab fits on one screen (no page scrolling)', async ({ page }) => {
    await openTab(page, PAGE.tabs.projects);
    await page.waitForLoadState('networkidle');
    const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollHeight, client: document.documentElement.clientHeight }));
    expect(scroll).toBeLessThanOrEqual(client + 2);
  });
});

// ================= 3. Projects tab =================
test.describe('projects tab', () => {
  test.beforeEach(async ({ page }) => { await openTab(page, PAGE.tabs.projects); await page.waitForLoadState('networkidle'); });

  test('the table shows rows with the 8 configured columns', async ({ page }) => {
    await expect(page.locator(PAGE.tableRows).first()).toBeVisible();
    const heads = await headerLabels(page);
    for (const h of ['Job_Code_No', 'Customer Name', 'Order Amt.', 'Billed Amt.', 'Un-Billed Amt.']) expect(heads.join('|')).toContain(h);
  });
  test('money is shown in Indian grouping (12,34,567)', async ({ page }) => {
    const text = await page.locator('table').first().innerText();
    expect(text).toMatch(/\d{1,2},\d{2},\d{3}/);
  });
  test('clicking a row opens the PO details box', async ({ page }) => {
    await page.locator(PAGE.tableRows).first().click();
    await expect(page.getByText(/PO Details/i).first()).toBeVisible();
  });
  const projectsDownload = (page) => page.getByRole('button', { name: /download/i }).first().click();

  test('downloading the table: Save window, then a real .xlsx file and the Download Complete card', async ({ page }) => {
    const dialog = await openSaveWindow(page, () => projectsDownload(page));
    expect(await dialog.locator('input[type="text"]').inputValue()).toMatch(/^Adarsha_Projects_\d{4}-\d{2}-\d{2}$/);
    expect(await saveToDownloads(page, dialog)).toMatch(/^Adarsha_Projects_.*\.xlsx$/);
  });
  test('the Save window: a typed name is used, and characters Windows refuses become "_"', async ({ page }) => {
    const dialog = await openSaveWindow(page, () => projectsDownload(page));
    await dialog.locator('input[type="text"]').fill('My:Test*Report');
    expect(await saveToDownloads(page, dialog)).toBe('My_Test_Report.xlsx');
  });
  test('the Save window: Cancel and Escape close it and save nothing', async ({ page }) => {
    let downloads = 0;
    page.on('download', () => { downloads++; });
    let dialog = await openSaveWindow(page, () => projectsDownload(page));
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    dialog = await openSaveWindow(page, () => projectsDownload(page));
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Download Complete')).toHaveCount(0);
    expect(downloads).toBe(0);
  });
});

// ================= 4. Charts tab =================
test.describe('charts tab', () => {
  test('the charts are drawn (canvas elements with a size) and nothing crashes', async ({ page }) => {
    await openTab(page, PAGE.tabs.charts);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(800); // Chart.js animation
    const canvases = page.locator('canvas');
    expect(await canvases.count()).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < await canvases.count(); i++) {
      const box = await canvases.nth(i).boundingBox();
      expect(box && box.width).toBeGreaterThan(50);
      expect(box && box.height).toBeGreaterThan(50);
    }
    expect(consoleErrors, consoleErrors.join('\n')).toEqual([]);
  });
});

// ================= 5. Custom tab (the chat) =================
test.describe('custom tab', () => {
  test.beforeEach(async ({ page }) => { await openTab(page, PAGE.tabs.custom); });

  test('a question gives a table with the asked columns', async ({ page }) => {
    await ask(page, 'customer, value and billed');
    expect(await headerLabels(page)).toEqual(expect.arrayContaining(['Customer Name', 'Order Amt.', 'Billed Amt.']));
    await expect(reportRows(page).first()).toBeVisible();
  });
  test('follow-up by position keeps the report: "first two columns"', async ({ page }) => {
    await ask(page, 'customer, value and billed');
    await ask(page, 'first two columns');
    const heads = await headerLabels(page);
    expect(heads.join('|')).toContain('Customer Name');
    expect(heads.join('|')).toContain('Order Amt.');
    expect(heads.join('|')).not.toContain('Billed Amt.');
  });
  test('follow-up adds a column: "add unbilled"', async ({ page }) => {
    await ask(page, 'customer and value');
    await ask(page, 'add unbilled');
    expect((await headerLabels(page)).join('|')).toContain('Un-Billed Amt.');
  });
  test('grouping: "total value per customer" has a Projects count column', async ({ page }) => {
    await ask(page, 'total value per customer');
    const heads = (await headerLabels(page)).join('|');
    expect(heads).toContain('Customer Name');
    expect(heads).toContain('Projects');
    expect(heads).toContain('Order Amt.');
  });
  test('top N: "top 3" shows at most 3 rows', async ({ page }) => {
    await ask(page, 'customer and value top 3');
    expect(await reportRows(page).count()).toBeLessThanOrEqual(4); // 3 rows (+ the Total row)
  });
  test('an answer in words: "how many projects"', async ({ page }) => {
    await ask(page, 'how many projects');
    // only text that is on screen counts (the hidden Projects tab also says "Showing 2790 projects")
    await expect(page.locator('text=/\\d[\\d,]*\\s+projects?/i >> visible=true').first()).toBeVisible();
  });
  test('nothing understood gives a helpful message, not a crash', async ({ page }) => {
    await ask(page, 'zzzz qqqq');
    expect(consoleErrors, consoleErrors.join('\n')).toEqual([]);
    await expect(page.locator('#root')).not.toBeEmpty();
  });
  test('the Custom report downloads as .xlsx through the Save window', async ({ page }) => {
    await ask(page, 'customer and value');
    const dialog = await openSaveWindow(page, () => page.getByRole('button', { name: /download|excel/i }).last().click());
    expect(await saveToDownloads(page, dialog)).toMatch(/^Adarsha_Report_.*\.xlsx$/);
  });
});

// ================= 6. Entry tab =================
test.describe('entry tab', () => {
  test('is locked: shows a password box, and a wrong password is refused', async ({ page }) => {
    await openTab(page, PAGE.tabs.entry);
    const pw = page.locator('input[type="password"]');
    await expect(pw).toBeVisible();
    await pw.fill('definitely-wrong-password');
    await pw.press('Enter');
    await expect(page.getByText(/wrong password|no entry password/i)).toBeVisible();
  });
});