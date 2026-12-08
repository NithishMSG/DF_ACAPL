BROWSER (END-TO-END) TESTS  -  one-time setup, then one command

1. Put this whole folder inside DF_ACAPL, so you have:  DF_ACAPL\e2e\playwright.config.js  and  DF_ACAPL\e2e\app.e2e.spec.js
2. In the VS Code terminal (in DF_ACAPL), once:
       npm install -D @playwright/test
       npx playwright install chromium
3. Every time you want to test (MySQL must be running, .env filled in):
       npm run test:e2e
   (add this line to "scripts" in package.json:   "test:e2e": "playwright test -c e2e" )
4. To WATCH the browser do the clicks:   npx playwright test -c e2e --headed
5. If something fails:  npx playwright show-report e2e\report   (shows a screenshot of the failure)

These tests only READ. Nothing is added, changed or deleted in MySQL.
