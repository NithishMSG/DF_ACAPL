# Adarsha Insight

A web app that runs on your own computer (project folder `DF_ACAPL`). It reads the project list from a MySQL database and shows it in a table with filters, a Charts tab, Excel downloads, a Custom report tab, and an Entry tab. Anyone can view and export; adding, editing and deleting need a login.

The data now comes from ONE table that holds all the years. The app does not read that table directly: it reads read-only **views** made by `create_views.sql` (see "New database" below). The column names on the page are the column names of that table (Job-Code No., Project Manager, Customer Name, Order Amt., ...).

## What it does

- **Header:** the Adarsha logo with "Insight", the four tabs, the date and time, and the **Log in** button at the far right. The app name (browser tab and installed app) is **Adarsha Insight**.
- **Login** (see "Login and user IDs"): no login is needed to view, search, filter, use the Charts and Custom tabs, or download Excel files. Only a full-access ID can use Entry.
- **Projects tab**
  - **Table** with 8 columns: Job-Code No., Project Manager, Customer Name, Job-Code Desc, Segment, Order Amt., Billed Amt., Un-Billed Amt. Click a column title to sort (A to Z, Z to A, off). The Total row at the bottom adds up all matching projects. The table box is sized to fill the rest of the window, so the page itself does not scroll. Only the first 200 rows are drawn at once; more are drawn as you scroll down.
  - **Filters** on the left: Job-Code No., Year, Project Manager, Customer Name, Segment, Procurement Status (each a tick-box list with Search, Select all, Clear and Done), Amount (Order / Billed / Un-Billed, with the From and To boxes one above the other so long amounts stay readable) and Due Date (from and to). The filter column is a card that always fits the window height, with the Reset Filters button pinned at its bottom; on short windows the boxes and spacing get slightly smaller. The Year is worked out from the end of the Job-Code No. (`ACAPL/78/14-15` is 2014-15).
  - **Summary bar** above the table: number of projects and the totals of Order, Billed and Un-Billed, with the Billed and Un-Billed share. (The small filter "chips" are switched off in `style.css`; the filter column shows what is active.)
  - **Search box** under the summary bar: keeps only the rows that contain what you type. Several words must all match, matches are highlighted, and the Total and the summary follow the rows shown. It searches the table columns only.
  - **Full details:** click a row to see 17 fields (Job-Code No., Job-Code Desc, Customer Name, End User, Segment, Division, Job-Code Type, Order No., Order Date, Order Amt., Billed Amt., Un-Billed Amt., Expired Amt., Due Date, Project Manager, Sales Exec., Planning Remarks) and a Billing Progress bar. Empty fields are left out. The **Edit** button (shown only when logged in with a full-access ID) opens the project in the Entry tab.
  - **Download** button at the bottom right under the table (see Excel downloads).
- **Billed and Un-Billed fill each other.** When one of the two is empty and the Order Amt. and the other one are there: Un-Billed = Order - Billed, and Billed = Order - Un-Billed (never below 0). An amount that is stored is never changed, and when both are empty they stay empty. This is used everywhere (table, totals, summary, amount filter, details, Excel, Custom tab). Your data in MySQL is not changed. To switch it off add `fillAmounts: false` to `config.js`.
- **Charts tab** (right after the Projects tab): three cards. The filters on the left and the summary bar above narrow every chart. The charts are drawn with [Chart.js](https://www.chartjs.org). Row 1 has Monthly Manager Performance (wide) and PO Expiry (narrow, the same height); row 2 has Projects by Segment across the whole width. Under 1100 px wide the three cards are stacked.
  - **Monthly Manager Performance:** a line chart of the **number of projects** and the **project value (Order Amt.)** for each month of one **financial year** (April to March, written like the Year filter: `2025-26`). The card header has a **Year** list of financial years, a **Manager** list (All managers or one Project Manager) and a **Line / Combo** switch (Combo = value as bars + projects line). Two small cards show Total Projects and Total Project Value, each with its average per month. Each project is counted in the month of its **Due Date** (the average per month of the running financial year uses the months since April), the month the PO expires (`monthlyDateColumn` in `config.js`; write `'Order Date'` there to count by the month of ordering instead). These two lists only change this chart.
  - **PO Expiry:** how many POs have their Due Date in each month of the chosen year (completed and cancelled projects are not counted). The twelve months are tiles (4 across, 3 down): the month name, the count in the middle; a month that has POs has a dark outline, past months are pink with red numbers, and this month has a blue ring.
    - **Click a month** to see its projects. The heading becomes the month and year (for example `March 2026`), and the tiles are replaced by a list: Job-Code No., Order Amt., Customer Name, Project Manager, status and due date, earliest first. A **red** card means the due date has passed; a **blue** card means it is still ongoing. **All months** goes back.
  - **Projects by Segment:** one bar for every Segment, with a **Count / Value** switch. The box scrolls when there are many segments. A project you selected on the Projects tab has its segment outlined.
    - **Click a bar** to see that segment's projects. The other bars disappear, the chosen bar slides to the left and grows, and the list appears beside it (plain cards, earliest due date first, all statuses, 200 at a time with **Show more**). Click the bar again or **All segments** to go back. The slide is skipped when Windows "Animation effects" is off.
    - Both lists follow the filters on the left. They list only the projects the page has loaded; if a filter matches more than that, narrow it down.
  - The Billing progress doughnut, Project Managers and Top Customers charts are no longer on the Charts tab. Use the Project Manager, Customer Name and Segment filters on the left instead.
- **Excel downloads** (a Save window opens first: type a new file name and click **Browse and save...** to choose the folder in Chrome or Edge; other browsers save to the Downloads folder):
  - the whole filtered table (the Download button under the table),
  - one project (the Download button in the details box),
  - a Custom report (the Download button under the report).

  The table file and the project file contain the 17 fields listed above, in that order. The table file and the Custom report have a **Total row that is a live Excel formula** (`SUBTOTAL`): when you use the Excel filter arrows in the downloaded file, the Total follows the rows you left visible. The Excel filter only narrows what was downloaded; the filters on the page filter in MySQL.
- **Custom tab** (a chat box for reports): say which columns you want and which projects, and you get a table with just those columns, a Total row for the money columns, a Download button (Excel), and a history of your questions on the left. Examples:
  - `customer name, order amt. and billed amt. of tata`
  - `project manager and un-billed amt. due next month`
  - `show customer name, due date for FY 2025-26 with order amt. above 50 lakhs`
  - `all columns of completed projects`
  - `top 5 customers by total value`
  - `which customer has the highest value?`

  No columns named = the main table columns. The columns you can ask for are the ones in `config.js` (`listColumns` and `exportExtraColumns`). Conditions are written in plain words (names, status, year, amounts, due dates) and spelling mistakes are repaired.

  **One chat, follow-up questions.** After a report you can keep asking in the same chat, like talking to an assistant. A follow-up changes only what you name and keeps the rest of the report on screen: `only completed`, `add billed`, `now for JSW`, `also SAIL`, `expiring next month`, `remove billed`, `any status`. Columns can also be named by position: `just the first two columns`, `last column`, `2nd and 3rd column`, `remove the first column`. `start over` begins a new report.

  **Everyday wording.** The reader also understands chatty, text-speak and Hinglish questions (`pls show me whats left to bill`, `kitne projects`, `biggest projects`, `second highest order value`, `50 lakhs and above`). `intent.js` rewrites them into the wording the quick reader knows and tells you in the report notes what it changed. Greetings and thanks get a short chat reply. Settings: `intent` in `config.js`.

  **Skills file.** `skills/ai-skills.md` lets you add your own **Shortcuts** (a phrase that means something else, with `{today}`, `{fy}` ... placeholders), **Rules**, **Words** and **Examples** for the Custom tab and the local AI, without touching code. The file is re-read when it changes. Month ranges such as `between january 2027 and march 2027` are understood without the file.

  **Sort, top N, group and answers.** `sort by due date`, `highest value first`, `top 5 by value`, `bottom 3 by billed`, `total value per customer`, `manager wise total unbilled`, `how many projects are completed?`, `total billed of tata`, `average value`, `which customer has the highest value?`. These also work as follow-ups (`top 3`, `per customer`), and can be taken away again (`remove the grouping`, `remove the sorting`). The Excel download of a report has the same sorting, grouping and top N as the screen. See "Custom tab: what it understands".
- **Entry tab** (full-access login only): a form to add, update and delete projects, with the same Billed / Un-Billed fill while you type. Without the right login it shows "Entry needs a full-access login". **With the read-only views it cannot save anything** (see Safety).

## What you need

- [Node.js](https://nodejs.org) (version 18 or newer)
- MySQL with the table that holds all the years, and the views made by `create_views.sql`

## New database (one table, all years)

The table keeps its amounts and dates as text and has no Year column, so the app reads views instead. `create_views.sql` makes `v_all_projects` (the table with real numbers and dates, only the rows whose Job-Code No. looks like `ACAPL/78/14-15`; other rows such as office expenses are left out) and one view per financial year (`projects_2027_28` ... `projects_2010_11`). Nothing in your table is changed.

1. Open `create_views.sql` in MySQL Workbench. Replace `your_database` with the database name and `your_table` with the table name (Ctrl+H, Replace All; skip this if the file already has your names). Run the whole script with the lightning-bolt icon, then read the three result grids at the end (projects per year, rows left out, the Procurement Status values).
2. Check that MySQL now has the views: `SHOW FULL TABLES FROM your_database;` should list `projects_2027_28` and the others.
3. Set `DB_NAME` in `.env` to that database.
4. When a new financial year starts: add one `CREATE VIEW` line to the script (copy the last one and change the year) and run it, then add one line to `yearTables` in `config.js`.

## Set up

1. Open a terminal in the project folder and install the packages (this also installs Chart.js):
   ```
   npm install
   ```
   If `package.json` does not list Chart.js yet, run this once instead:
   ```
   npm install dotenv express mysql2 chart.js@4.4.7
   ```
2. Create a file named `.env` in the project folder (copy `.env.example` and fill in your values):
   ```
   DB_HOST=localhost
   DB_PORT=3306
   DB_USER=your_mysql_user
   DB_PASSWORD=your_mysql_password
   DB_NAME=your_database
   PORT=3000
   ```
   Never share or upload `.env`. (`ENTRY_PASSWORD` is no longer used; delete the line if you still have it.)
3. Check `config.js`. It is the only file that lists the view names, column names, table columns, details fields and status list:
   - `yearTables`: one line per financial year (the views).
   - `columns`: which column is the Project Manager, Customer Name, Segment, Due Date and Job-Code No.
   - `listColumns`: the 8 table columns and their widths (`type: 'money'` columns are totalled).
   - `exportExtraColumns` and `fullColumns`: the 17 fields of the details box and the downloads, in order.
   - `monthlyDateColumn`: the date column the Monthly Manager Performance chart counts projects by (`Due Date`, or `Order Date`).
   - `statusColumn` and `statusBars`: the Procurement Status column and the statuses of the pie chart. Check the real values with grid 3 of `create_views.sql` and change the list if needed.
   - `entryFields`: the kind of box each column gets in the Entry tab.
   - `allView` and `cacheSeconds`: speed. With `allView: 'v_all_projects'` every question reads the table once instead of once per year view; the same question is answered from memory for `cacheSeconds` seconds.
   - `ai`: the optional local AI of the Custom tab (see below).
   - `intent`: the everyday-wording reader of the Custom tab (all optional: `{ enabled, hinglish, aiWhenUnclear, aiHints, minUnexplained }`; `enabled: false` switches it off).

## Login and user IDs

IDs are kept in `users.json` in the project folder. Passwords are not stored in it, only a scrambled form (scrypt hash). Manage the IDs from a terminal in the project folder, on the computer that runs the app:

```
node add-user.js add <id> --name "Full Name"
node add-user.js list
```

`add` asks for the password twice (at least 8 characters). The other commands are `passwd <id>`, `disable <id>`, `enable <id>` and `remove <id>`. No restart is needed after a change.

| Who | View, search, charts, Custom, Excel | Entry (add, edit, delete) |
|---|---|---|
| Not logged in | Yes | No |
| Role `viewer` (`--role viewer`) | Yes | No |
| Role `full` | Yes | Yes |

A login ends after 30 minutes without use, when the server restarts, or when the ID is disabled or removed. Reloading the page in the same browser tab keeps you logged in.

Keep `users.json` when you update or reinstall the app, and do not share or upload it (add it to `.gitignore`).

## Run

```
node server.js
```

Then open http://localhost:3000 in your browser.

To stop the app and start it again after changing files:

```
taskkill /F /IM node.exe
node server.js
```

The page is written in **React** (the `src` folder). `public/react-app.js` is the built result. The Projects tab asks the server one question (`/api/page`) for the filter lists and the rows together, and the Charts numbers (`/api/charts`) are asked for only while the Charts tab is open, or 1.5 seconds after the last filter change.

- After changing `public/style.css` or `public/index.html`: press Ctrl+F5.
- After changing anything in `src`: run `npm install` (first time only), then `npm run build`, restart the server, then press Ctrl+F5.
- After changing `config.js`, `queries.js`, `server.js`, `excel.js`, `ask.js`, `skills.js` or `auth.js`: restart the server.

On start, the server checks the database and every year view. If a view or a column name in `config.js` is wrong, it says which one and stops.

## Tests

Unit tests are in the `test` folder. They use Node's built-in test runner (nothing extra to install) and a FAKE database, so MySQL does not need to be running and no data is touched. In the project folder run:

```
npm test
```

You should see `# fail 0` at the end (a few hundred tests, a few seconds). What is tested: `skills.test.js` (sort, top N, group, answers), `ask.test.js` (columns, names, status, amounts, dates, spelling, follow-ups, column positions), `queries.test.js` (the SQL and its parameters, injection safety, sort / limit / group, cache), `excel.test.js` (the .xlsx files), `util.test.js` (the page helpers in `src/util.js`), `config.test.js` (the settings agree with each other), `server.test.js` (the web routes), `intent.test.js` and `skills_md.test.js` (the everyday-wording reader and the skills file), `auth.test.js` (login and roles). Some older tests in `test`, `e2e` and `system` still expect the old Entry password, so they will fail until they are updated. Run `npm test` after every change to `config.js`, `ask.js`, `skills.js`, `queries.js`, `server.js` or `excel.js`. The unit tests do not cover how the page looks in the browser, the real MySQL server, or the real local AI.

Two more suites run against your real database (read-only, unless stated):

- `npm run test:system` (folder `system`): data accuracy, speed and load, security and lockout, the local AI, and the Entry write tests on a TEST COPY. It starts its own copy of the server on a spare port, so the normal server on port 3000 is not touched.
- `npm run test:e2e` (folder `e2e`): a real browser (Playwright) opens the page. First time only: `npm install -D @playwright/test` and `npx playwright install chromium`. See `e2e/README_e2e.txt`.

The Custom tab's everyday-wording reader is connected to `ask.js` once by running `node add-intent.js` (it backs `ask.js` up first and is safe to run twice). Run `npm test` after it.

## Project files

```
.env                your passwords (never uploaded)
.gitignore          lists what git must not upload (.env, node_modules)
package.json        the packages the app needs (and the React build tools)
node_modules/       the installed packages (made by npm install, never uploaded)
config.js           view and column names, widths, details fields, status list
create_views.sql    MySQL script that makes the read-only views (run it in MySQL Workbench)
server.js           web server, Excel routes, /api/report,
                    and /vendor (serves Chart.js from node_modules)
auth.js             login, roles, wrong-password lock and the Entry guard
add-user.js         adds and manages the user IDs (run it in a terminal)
users.json          the user IDs (made by add-user.js; keep it private)
queries.js          all database queries (view, filter, Billed/Un-Billed fill, add, edit, delete)
ask.js              turns a typed Custom-tab request into columns + filters (also follow-ups and the local AI)
intent.js           everyday-wording reader (chatty, text-speak, Hinglish) in front of ask.js
add-intent.js       run once: connects intent.js to ask.js with one appended line
skills-md.js        reads skills/ai-skills.md (your own shortcuts, rules, words, examples)
skills/ai-skills.md the skills file you can edit
system/             system tests (npm run test:system)
e2e/                browser tests (npm run test:e2e)
skills.js           the Custom-tab skills: sort, top N, group and total, answers (how many, total, average, highest)
fix_project_manager_names.sql   one-time MySQL script that merges different spellings of a Project Manager (run it yourself; the app does not use it)
excel.js            builds the .xlsx download files
test/               the unit tests (run with npm test)
Project_Handoff_vNN.md   notes for the next chat with the assistant
src/                the React source code of the page
  main.jsx          header, clock, tabs
  login.jsx         the Log in button and box
  projects.jsx      loading data, summary bar, search box, filter chips
  filters.jsx       the filter column
  table.jsx         the projects table
  details.jsx       the details box
  panels.jsx        the three cards of the Charts tab (line chart, PO Expiry months, Segment bars) and their project lists
  entry.jsx         Entry tab
  custom.jsx        Custom tab
  util.js           shared helpers
  download.js       Save window and "Download Complete" card
  chartkit.js       Chart.js colours and drawing extras
public/
  index.html        an almost empty page that loads the app
  style.css         all the styling in one file (later sections win; the newest blocks are at the end)
  react-app.js      GENERATED by npm run build; never edit it
  logo.png          company logo
  app-logo.svg, favicon.ico, favicon-32.png, apple-touch-icon.png   the app icon
```

## Custom tab: what it understands

- **Names:** project manager, customer name, job-code no.
- **Year:** `2025-26`, `FY 2025`.
- **Status:** completed, cancelled, in progress, not set. "Pending" means In progress plus Not set.
- **Amount** (one column at a time): above, below, between, at least, up to, zero. Works with lakh, crore and k, and with the words order amt, billed and un-billed (or unbilled).
- **Due dates:** next month, this month, last month, next 3 months, expired, a month name, or exact dates.
- **Columns:** the ones in `listColumns` and `exportExtraColumns` (this includes Procurement Status). The Year can be used as a condition, but it is not a column of the report.
- **Mistakes and short forms:** spelling mistakes in names and keywords (`tata stel`, `complted`), part of a name (`gajen`), and short forms (`nxt mnth`, `wip`, `done`) are repaired and shown in a note, for example `Read "stel" as "steel"`.
- **Follow-ups:** see "What it does". A question that clearly starts a new report (`show customer and value of tata`) is read on its own.
- **Sort:** `sort by value`, `sorted by due date earliest first`, `highest value first`, `latest due date first`, `in descending order`. Money columns sort highest first, dates and text ascending; empty values go last.
- **Top N:** `top 5`, `bottom 3 by billed`, `highest 5`, `top five managers by number of projects`, `first 10 projects`, `limit to 20`. `top 5` alone sorts by Order Amt. The count and the Total are those of the rows shown.
- **Group and total:** `total value per customer`, `customer wise`, `manager wise total unbilled`, `count of projects by manager`, `projects by status`, `top 5 customers by total value`. The report shows the group, a Projects count column and the totals asked for (no amount word and a count word = counts only; nothing named = Order, Billed and Un-Billed). You can group by Project Manager, Customer Name, Segment, Procurement Status, End User, Division, Job-Code Type or Sales Exec.
- **Answers:** a blue line above the table gives the figure: `how many projects of tata` (count), `total billed of tata`, `what is the total value of tata` (total), `average value` (average), `which customer has the highest value?` (the highest total per customer), `which customer has the most projects`, `which project has the lowest billed` (one project).

**Local AI (optional).** The quick reader above is plain code and works fully offline. When it understands nothing, the Custom tab can ask a small AI that runs on this same PC (Ollama with Qwen 2.5). Nothing goes to the internet. Install it once from https://ollama.com, then run `ollama pull qwen2.5:3b` (bigger and slower: `qwen2.5:7b`). The settings are in the `ai` line of `config.js`: `enabled: false` switches it off, `model` names the model, `always: true` asks it every time. Without Ollama the chat still works; it just says so when it cannot understand a question.

## Safety

- The views are **read-only on purpose**: the base view in `create_views.sql` ends with the line `LIMIT 18446744073709551615`. Never remove that line. Without it a delete in the Entry tab would delete the real row in your table (this was tested).
- Because of that, the **Entry tab cannot add, update or delete** with the new database. The form still opens and fills Billed / Un-Billed, but saving ends with an error message ("Something went wrong on the server" or "not updatable"). Change the data in MySQL or in the source program.
- The app only opens on this computer (`127.0.0.1`). To share it on the office network you must set `HOST=0.0.0.0` in `.env`. Passwords then travel unencrypted unless you also set up HTTPS. See the security notes in the project handoff.
- Entry is checked on the server: only a logged-in ID with role `full` can use it. Four wrong passwords block that computer for 60 seconds, and one more wrong password after that blocks it for 30 minutes.
- All database values go through placeholders, so typed text cannot change the SQL.
- The page only loads scripts from its own address (Chart.js is served by the app itself, not from the internet).
- For real use, create a read-only MySQL user for the app (SELECT only) and keep `.env` private.

## Common problems

| Problem | Fix |
|---|---|
| `Cannot find module 'dotenv'` (or another module) | The packages are not installed in this folder. Run `npm install` in the project folder, then `node server.js` |
| "Could not use the database" at start | Check MySQL is running and the `.env` values are right |
| `ER_NO_SUCH_TABLE ... projects_2027_28 doesn't exist` | The views are not in the database named in `.env`. Run `SHOW FULL TABLES FROM your_database;`. If the `projects_...` views are missing, run `create_views.sql` (with your database and table names filled in) and read any red error in the Output panel of MySQL Workbench |
| `Unknown database 'your_database'` when running the script | The names `your_database` and `your_table` were not replaced in `create_views.sql` |
| "Table ... does not have column(s)" | Fix the names in `config.js` so they match the views |
| Entry says "Something went wrong on the server" when saving | The views are read-only (see Safety). Nothing was changed |
| Totals or filters look wrong for amounts or dates | The amounts or dates in the table are written in a form the views do not understand. Send a few sample rows so the views can be extended |
| Charts look plain or old | Chart.js is not loading. Open http://localhost:3000/vendor/chart.umd.js: it should show code. If it says "Cannot GET", run `npm install chart.js@4.4.7`, restart `node server.js`, then press Ctrl+F5 |
| The page is blank, or the filters and table are missing | `public\index.html` is old or a wrong file was copied into it. Its first line must be `<!DOCTYPE html>`. Then press Ctrl+F5 |
| The Reset Filters button or the bottom of the filter column is cut off | An old `style.css` is in use. Use the newest one (its last block, "Filter panel fitted to the window") and press Ctrl+Shift+R. Do not add `overflow: auto` to `.filters`: it would clip the dropdown lists |
| After a download, the Total in Excel does not move when I filter | Open the file in Microsoft Excel and use the filter arrows on the header row. If Excel shows a repair message or the Total stays the same, send a screenshot |
| `npm test` fails with "ask.js is connected to intent.js" | Run `node add-intent.js` in the project folder, then `npm test` again |
| Page shows old buttons or missing filters | Run `npm run build`, then press Ctrl+F5, and check the newest `index.html`, `react-app.js` and `style.css` are in `public` |
| "The server gave an unexpected answer" | An old `server.js` is running. Stop it and start `node server.js` again |
| Download says the feature is missing | `server.js` or `excel.js` is old or missing |
| Login says there are no user IDs | Run `node add-user.js add <id> --name "Full Name"` in the project folder |
| Forgot a password | `node add-user.js passwd <id>` |
| The page suddenly shows you as logged out | The login ended (30 minutes unused, server restarted, or ID disabled). Log in again |
| `Cannot find module './auth'` at start | `auth.js` is not in the project folder next to `server.js` |
| The installed app still shows the old name or icon | Uninstall it and install it again from the browser |
| `Cannot find module './skills'` at start | The new `skills.js` is not in the project folder next to `ask.js` and `server.js` |
| The Custom tab does not understand `top 5`, `per customer` or `how many` | An old `ask.js` or `custom.jsx` is in use. Put the newest `ask.js`, `skills.js` and `server.js` in the project folder, run `npm run build`, restart, then press Ctrl+Shift+R |
| The Custom tab says the local AI is not available | Ollama is not running or the model is not installed (see "Local AI"). The quick reader still works. To stop the message set `ai.enabled: false` in `config.js` |
| A Project Manager is listed under several spellings | Run `fix_project_manager_names.sql` in MySQL Workbench step by step (it makes a backup first) |
| Browser shows code instead of the page | A wrong file was copied into `public\index.html`. Its first line must be `<!DOCTYPE html>` |