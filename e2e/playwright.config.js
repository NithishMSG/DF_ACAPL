// Browser end-to-end tests. They open the REAL page in a real browser, against your REAL MySQL data.
// Nothing is written to MySQL (the Entry tab is only checked to be locked).
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: '.',
  testMatch: '*.spec.js',
  timeout: 45000,
  expect: { timeout: 10000 },
  retries: 0,
  workers: 1,                       // one browser at a time: the page and MySQL are shared
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'report' }]],
  use: {
    baseURL: 'http://localhost:3000',
    acceptDownloads: true,
    viewport: { width: 1600, height: 900 }, // the layout is fitted to one screen, so test on a normal desktop size
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  // Starts "node server.js" for the test run. If the server is already running on port 3000 it is reused.
  webServer: {
    command: 'node server.js',
    cwd: '..',
    url: 'http://localhost:3000/api/config',
    reuseExistingServer: true,
    timeout: 60000,
  },
});
