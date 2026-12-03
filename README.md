# Data Filtering: Adarsha Control and Automation Limited

A web app that runs on your own computer. It reads the project list from a MySQL database and shows it in a table with filters, a Charts tab, Excel downloads, a Custom report tab, and an Entry tab.

The data now comes from ONE table that holds all the years. The app does not read that table directly: it reads read-only **views** made by `create_views.sql` (see "New database" below). The column names on the page are the column names of that table (Job_Code_No, Project Manager, Customer Name, Order Amt., ...).

## What it does

- **Projects tab** (fits one screen: the rows scroll inside the table box; only a very short window scrolls the page)
  - **Table** with 8 columns: Job_Code_No, Project Manager, Customer Name, Job_Code_Desc, Segment, Order Amt., Billed Amt., Un-Billed Amt. Click a column title to sort (A to Z, Z to A, off). The Total row at the bottom adds up all matching projects.
  - **Filters** on the left: Job_Code_No, Year, Project Manager, Customer Name, Segment, Procurement Status (each a tick-box list with Search, Select all, Clear and Done), Amount (Order / Billed / Un-Billed, From and To) and Due Date (from and to). The Amount From and To boxes are full width, one above the other, so long amounts fit (on windows shorter than 760 px they sit side by side). The Year is worked out from the end of the Job_Code_No (`ACAPL/78/14-15` is 2014-15).
  - **Summary bar** above the table: number of projects and the totals of Order, Billed and Un-Billed, with the Billed and Un-Billed share. One **chip** for each active filter (click it to remove it).
  - **Search box** under the summary bar: keeps only the rows that contain what you type. Several words must all match, matches are highlighted, and the Total and the summary follow the rows shown. It searches the table columns only.
  - **Full details:** click a row to see 17 fields (Job_Code_No, Job_Code_Desc, Customer Name, End User, Segment, Division, Job-Code Type, Order No., Order Date, Order Amt., Billed Amt., Un-Billed Amt., Expired Amt., Due Date, Project Manager, Sales Exec., Planning Remarks) and a Billing Progress bar. Empty fields are left out. The **Edit** button opens the project in the Entry tab.
  - **Full text on hover:** point at any text cut with "..." (table cells, column titles, filter boxes, summary names) to see all of it in a small popup.
  - **Download** button at the bottom right under the table (see Excel downloads).
- **Billed and Un-Billed fill each other.** When one of the two is empty and the Order Amt. and the other one are there: Un-Billed = Order - Billed, and Billed = Order - Un-Billed (never below 0). An amount that is stored is never changed, and when both are empty they stay empty. This is used everywhere (table, totals, summary, amount filter, details, Excel, Custom tab). Your data in MySQL is not changed. To switch it off add `fillAmounts: false` to `config.js`.
- **Charts tab** (right after the Projects tab): three cards, sized to fit one screen. The filters on the left and the summary bar above narrow every chart. The charts are drawn with [Chart.js](https://www.chartjs.org).
  - **Layout:** Monthly Manager Performance (wide) and PO Expiry (narrow, same height) in the top row; Projects by Segment across the whole width below. Very short windows scroll a little. At 1100 px wide and less the cards are stacked and the page scrolls.
  - **Monthly Manager Performance:** a line chart of the **number of projects** and the **project value (Order Amt.)** for each month of one calendar year. The card header has a **Year** list, a **Manager** list (All managers or one Project Manager) and a **Line / Combo** switch (Combo = value as bars + projects line). Two small cards show Total Projects and Total Project Value, each with its average per month (they are hidden on very short windows). Each project is counted in the month of its **Due Date**, the month the PO expires (`monthlyDateColumn` in `config.js`; write `'Order Date'` there to count by the month of ordering instead). All statuses are counted. The two lists only change this chart.
  - **PO Expiry:** 12 month tiles (4 across, 3 down) showing how many POs have their Due Date in each month of the chosen year. Completed and cancelled projects are not counted. Months with POs have a dark outline, past months are pink with a red number, and the current month has a blue ring.
  - **Projects by Segment:** one standing bar for every Segment, with a **Count / Value** switch. Axis numbers are short (K, L = lakh, Cr = crore). The box scrolls sideways when there are many segments. A project you selected on the Projects tab has its segment outlined.
- **Excel downloads** (a Save window opens first: type a new file name and click **Browse and save...** to choose the folder in Chrome or Edge; other browsers save to the Downloads folder):
  - the whole filtered table (the Download button under the table),
  - one project (the Download button in the details box),
  - a Custom report (the Download button under the report).

  The table file and the project file contain the 17 fields listed above, in that order. The table file has a Total row.
- **Custom tab** (a chat box for reports): say which columns you want and which projects, and you get a table with just those columns, a Total row for the money columns, a Download button (Excel), and a history of your questions on the left. Examples:
  - `customer name, order amt. and billed amt. of tata`
  - `project manager and un-billed amt. due next month`
  - `show customer name, due date for FY 2025-26 with order amt. above 50 lakhs`
  - `all columns of completed projects`

  No columns named = the main table columns. The columns you can ask for are the ones in `config.js` (`listColumns` and `exportExtraColumns`). Conditions are written in plain words (names, status, year, amounts, due dates) and spelling mistakes are repaired. After the first report you can ask **follow-up questions** (see below). An optional **local AI** can help with questions the app cannot read.
- **Entry tab** (password protected): a form to add, update and delete projects. While you type, any two of Order Amt., Billed Amt. and Un-Billed Amt. fill in the third ("(filled automatically)" appears under it). A box you typed yourself is never overwritten. **With the read-only views it cannot save anything** (see Safety).

## What you need

- [Node.js](https://nodejs.org) (version 18 or newer)
- MySQL with the table that holds all the years, and the views made by `create_views.sql`
- Optional: [Ollama](https://ollama.com), only for the local AI in the Custom tab

## New database (one table, all years)

The table keeps its amounts and dates as text and has no Year column, so the app reads views instead. `create_views.sql` makes `v_all_projects` (the table with real numbers and dates, only the rows whose Job_Code_No looks like `ACAPL/78/14-15`; other rows such as office expenses are left out) and one view per financial year (`projects_2027_28` ... `projects_2010_11`). Nothing in your table is changed.

1. Open `create_views.sql` in MySQL Workbench. Replace `your_database` with the database name and `your_table` with the table name (Ctrl+H, Replace All; skip this if the file already has your names). Run the whole script with the lightning-bolt icon, then read the three result grids at the end (projects per year, rows left out, the Procurement Status values).
2. Check that MySQL now has the views: `SHOW FULL TABLES FROM your_database;` should list `projects_2027_28` and the others.
3. Set `DB_NAME` in `.env` to that database.
4. When a new financial year starts: add one `CREATE VIEW` line to the script (copy the last one and change the year) and run it, then add one line to `yearTables` in `config.js`.

The column names in the views must be exactly the ones written in `config.js` (for example `Job_Code_No` and `Job_Code_Desc`).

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
   ENTRY_PASSWORD=a_different_strong_password
   ```
   Never share or upload `.env`. Use a different password for `ENTRY_PASSWORD` than for the database.
3. Check `config.js`. It is the only file that lists the view names, column names, table columns, details fields and status list:
   - `yearTables`: one line per financial year (the views).
   - `allView`: `'v_all_projects'`. The app reads all years from this one view, which is much faster. Remove the line to read the year views one by one instead.
   - `cacheSeconds`: how long an answer is remembered (30; 0 = off).
   - `ai`: the local AI of the Custom tab (see "Local AI").
   - `columns`: which column is the Job_Code_No, Segment, Project Manager, Customer Name, Due Date and so on.
   - `listColumns`: the 8 table columns and their widths (`type: 'money'` columns are totalled).
   - `exportExtraColumns` and `fullColumns`: the 17 fields of the details box and the downloads, in order.
   - `monthlyDateColumn`: the date column the Monthly Manager Performance chart counts projects by (`Due Date`, or `Order Date`).
   - `statusColumn` and `statusBars`: the Procurement Status column and the statuses offered in its filter. Check the real values with grid 3 of `create_views.sql` and change the list if needed.
   - `entryFields`: the kind of box each column gets in the Entry tab.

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

The page is written in **React** (the `src` folder). `public/react-app.js` is the built result.

- After changing `public/style.css` or `public/index.html`: press Ctrl+F5 (or Ctrl+Shift+R).
- After changing anything in `src`: run `npm install` (first time only), then `npm run build`, restart the server, then press Ctrl+F5.
- After changing `config.js`, `queries.js`, `server.js`, `excel.js` or `ask.js`: restart the server.
- Data changed directly in MySQL shows on the page after up to 30 seconds (`cacheSeconds`).
- Requests that take more than 0.7 seconds are written in the server window as `[slow] ... took ... ms`.

On start, the server checks the database and every year view. If a view or a column name in `config.js` is wrong, it says which one and stops.

## Project files

```
.env                your passwords (never uploaded)
.gitignore          lists what git must not upload (.env, node_modules)
package.json        the packages the app needs (and the React build tools)
node_modules/       the installed packages (made by npm install, never uploaded)
config.js           view and column names, widths, details fields, status list
create_views.sql    MySQL script that makes the read-only views (run it in MySQL Workbench)
fix_project_manager_names.sql
                    optional one-time script that merges misspelled Project Manager names
server.js           web server, Entry password and lock, Excel routes, /api/report,
                    and /vendor (serves Chart.js from node_modules)
queries.js          all database queries (view, filter, Billed/Un-Billed fill, add, edit, delete)
ask.js              turns a typed Custom-tab request (and follow-ups) into columns + filters,
                    and talks to the local AI
excel.js            builds the .xlsx download files
Project_Handoff_vNN.md   notes for the next chat with the assistant
src/                the React source code of the page
  main.jsx          header, clock, tabs
  projects.jsx      loading data, summary bar, search box, filter chips
  filters.jsx       the filter column
  table.jsx         the projects table
  details.jsx       the details box
  panels.jsx        the three cards of the Charts tab (line chart, PO Expiry months, Segment bars)
  hovertip.js       the popup that shows cut-off text
  entry.jsx         Entry tab
  custom.jsx        Custom tab
  util.js           shared helpers
  download.js       Save window and "Download Complete" card
  chartkit.js       Chart.js colours and drawing extras
public/
  index.html        an almost empty page that loads the app
  style.css         all the styling in one file (later sections win)
  react-app.js      GENERATED by npm run build; never edit it
  logo.png          company logo
```

## Custom tab: what it understands

- **Names:** project manager, customer name, job code number.
- **Year:** `2025-26`, `FY 2025`.
- **Status:** completed, cancelled, in progress, not set. "Pending" means In progress plus Not set.
- **Amount** (one column at a time): above, below, between, at least, up to, zero. Works with lakh, crore and k, and with the words order amt, billed and un-billed (or unbilled).
- **Due dates:** next month, this month, last month, next 3 months, expired, a month name, or exact dates.
- **Columns:** the Year and the Procurement Status can be used as conditions, but they are not columns of the report (they are not in the 17 fields).
- **Mistakes and short forms:** spelling mistakes in names and keywords (`tata stel`, `complted`), part of a name (`gajen`), and short forms (`nxt mnth`, `wip`, `done`) are repaired and shown in a note, for example `Read "stel" as "steel"`.
- **Not understood yet:** Segment as a condition (use the Projects tab filter), sorting or "top 5", totals per customer.

The Custom tab works offline. If it finds nothing, it says so and shows examples.

### Follow-up questions

Once a report is on screen, the next question can change it:

| You type | What happens |
|---|---|
| `only completed ones` | Adds or replaces the status condition |
| `now for JSW` | Replaces the customer |
| `also sail` | Adds another name |
| `add un-billed` / `remove billed` | Adds or removes a column |
| `expiring next month`, `value above 50 lakhs` | Adds or replaces that condition |
| `remove the date filter`, `any status`, `all projects` | Switches filters off |
| `first two columns`, `last column`, `2nd and 3rd column`, `columns 2 to 4` | Keeps columns by their position in the report on screen |
| `remove the first column`, `all but the first two columns` | Removes columns by position |
| `start over`, or the **New chat** button | Starts a new report |

A question that begins with a word like `show`, `list` or `report` normally starts a new report. Follow-up chips appear under the newest report. A page reload clears the chat.

### Local AI (optional)

The app reads questions with its own rules first. A local AI model (Qwen 2.5, run by Ollama on your PC) is asked only when the rules understand nothing, or cannot read an amount. It only turns your words into columns and filters: it writes no SQL and sees no project data. Names it returns are checked against the real ones.

1. Install Ollama for Windows from https://ollama.com.
2. In a command window run `ollama pull qwen2.5:3b` (about 2 GB).
3. Restart the server.

An answer made with the AI says "Read with the local AI". Check the filters shown above such a report. Settings are in the `ai` block of `config.js` (`enabled`, `url`, `model`, `timeoutSeconds`, `always`). Without Ollama the rest of the app works as usual. The AI does not read column positions; the app's own rules do.

## Fixing Project Manager names (optional, run once)

`fix_project_manager_names.sql` (version 2) is run by hand in MySQL Workbench. **It changes the stored data** in the `sample` table (only the Project Manager column; a renamed value also loses any typed date or symbols).

1. Read the list of wrong and correct names in the script. Check these assumed ones: `Dev` to Devendra Rawal C, `Ram` and `Ram Dev` to Ramakrishnan N. Check the spelling "Ganjendra G" too.
2. Run the backup and preview steps first and read the preview.
3. Run the update, then the check list. The script also holds an UNDO (commented out) that restores from the backup.

## Safety

- The views are **read-only on purpose**: the base view in `create_views.sql` ends with the line `LIMIT 18446744073709551615`. Never remove that line. Without it a delete in the Entry tab would delete the real row in your table (this was tested).
- Because of that, the **Entry tab cannot add, update or delete** with the new database. The form still opens and fills Billed / Un-Billed, but saving ends with an error message ("Something went wrong on the server" or "not updatable"). Change the data in MySQL or in the source program.
- The app only opens on this computer (`127.0.0.1`). To share it on the office network you must set `HOST=0.0.0.0` in `.env`, and first add proper logins and HTTPS. See the security notes in the project handoff.
- The Entry tab is locked behind `ENTRY_PASSWORD`. Four wrong passwords block it for 60 seconds, and one more wrong password after that blocks it for 30 minutes.
- All database values go through placeholders, so typed text cannot change the SQL.
- The page only loads scripts from its own address (Chart.js is served by the app itself, not from the internet). Fonts come from Google Fonts when there is internet.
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
| Page shows old buttons or missing filters | Run `npm run build`, then press Ctrl+F5, and check the newest `index.html`, `react-app.js` and `style.css` are in `public` |
| "The server gave an unexpected answer" | An old `server.js` is running. Stop it and start `node server.js` again |
| Loading is slow | Check `allView: 'v_all_projects'` is in `config.js`, restart, and read the `[slow]` lines in the server window |
| A change made in MySQL does not show | Wait 30 seconds (`cacheSeconds`) and reload |
| "The local AI (Ollama) is not running" | Start Ollama, then ask again |
| The note says to run `ollama pull ...` | The model is not installed. Run the command shown |
| The local AI is too slow or often wrong | Raise `timeoutSeconds`, or try another `model` in `config.js` (`qwen2.5:7b` is larger and slower on a 4 GB graphics card) |
| Charts or the table still scroll the page | The window is very short. Zoom the browser out (Ctrl and minus) |
| Charts tab layout is broken after copying files | `style.css` and `react-app.js` do not match. Run `npm run build`, then Ctrl+F5 |
| Download says the feature is missing | `server.js` or `excel.js` is old or missing |
| Browser shows code instead of the page | A wrong file was copied into `public\index.html`. Its first line must be `<!DOCTYPE html>` |