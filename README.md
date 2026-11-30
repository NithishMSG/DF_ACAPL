# Data Filtering: Adarsha Control and Automation Limited

A web app that runs on your own computer. It reads the project backlog from a MySQL database and shows it in a table with filters, charts, Excel downloads, a Custom report tab, and an Entry tab for adding, editing and deleting projects.

## What it does

- **Projects table** with filters for ACA Ref No, Year, Incharge, Customer, Procurement Status, Amount (Value / Billed / Unbilled) and PO Expiry Date. Click a row to see its details. The **search box** at the right end of the bar above the table (after the Projects, Value, Billed and Unbilled figures) keeps only the rows that contain what you type; several words must all match, matches are highlighted, and the Total follows the rows shown. Click a column title to sort. The Total row at the bottom of the table adds up all matching projects, and holds the **Download** button (whole filtered table, Excel).
- **Charts tab** (right after the Projects tab; it shows the same filters on the left and the three charts follow them; the search box is only for the table; the bar chart and pie chart are drawn with [Chart.js](https://www.chartjs.org)):
  - **PO Expiry:** the number of POs expiring in each month of the chosen year.
  - **Procurement Status:** bars that follow the filters, with the count at the end of each bar. Point at a bar to see its count and percentage. **Click a bar to filter the table by that status** (click it again to remove the filter). Clicking a table row outlines that project's status bar.
  - **Pie chart:** sample data for now. Point at a slice, or at a line in the legend, to see its value and percentage.
- **Excel download:** the whole filtered table, or one selected project, or a Custom report. After you click Download, a Save window opens: type a new file name and click **Browse and save...** to choose the folder (Chrome and Edge). In other browsers the file goes to the Downloads folder with the name you typed. The page can only show the file name, never the full folder path; that is a browser safety rule.
- **Summary cards and filter chips:** totals above the table, and one chip for each active filter (click it to remove).
- **Entry tab** (password protected): add, update and delete projects.
- **Custom tab** (a chat box for reports): say which columns you want and which projects, and you get a table with just those columns, a Total row for the money columns, and a Download button (Excel). For example:
  - `customer, value and billed of tata`
  - `incharge and unbilled value expiring next month`
  - `show customer, po expiry date for FY 2025-26 with value above 50 lakhs`
  - `all columns of completed projects`

  No columns named = the main table columns. The columns you can ask for are the ones in `config.js` (`listColumns` and `exportExtraColumns`). Conditions are written in plain words (names, status, year, amounts, expiry dates) and spelling mistakes are repaired.

## What you need

- [Node.js](https://nodejs.org) (version 18 or newer)
- A MySQL database named `ACAPL` with one table per year (`backlog_2021_22` ... `backlog_2026_27`)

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
   DB_NAME=ACAPL
   PORT=3000
   ENTRY_PASSWORD=a_different_strong_password
   ```
   Never share or upload `.env`. Use a different password for `ENTRY_PASSWORD` than for the database.
3. Check `config.js`. It is the only file that lists the table names, column names, table columns and status bars. When a new year table is added in MySQL, add one more line to `yearTables`.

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

The page is written in **React** (the `src` folder). `public/react-app.js` is the built result, so running the app needs no build.

- After changing `public/style.css` or `public/index.html`: press Ctrl+F5.
- After changing anything in `src`: run `npm install` (first time only), then `npm run build`, then press Ctrl+F5.

On start, the server checks the database and every year table. If a column name in `config.js` is wrong, it says which one and stops.

## Project files

```
.env             your passwords (never uploaded)
.gitignore       lists what git must not upload (.env, node_modules)
package.json     the packages the app needs (and the React build tools)
node_modules/    the installed packages (made by npm install, never uploaded)
config.js        table and column names, widths, status bars
server.js        web server, Entry password and lock, Excel routes, /api/report,
                 and /vendor (serves Chart.js from node_modules)
queries.js       all database queries (view, filter, add, edit, delete)
ask.js           turns a typed Custom-tab request into columns + filters
excel.js         builds the .xlsx download files
src/             the React source code of the page
  main.jsx       header, clock, tabs
  projects.jsx   loading data, summary cards, filter chips
  filters.jsx    the filter column
  table.jsx      the projects table
  details.jsx    the details box
  panels.jsx     PO Expiry months and the charts (shown in the Charts tab)
  entry.jsx      Entry tab
  custom.jsx     Custom tab
  util.js        shared helpers
  download.js    Save window and "Download Complete" card
  chartkit.js    Chart.js colours and drawing extras
public/
  index.html     an almost empty page that loads the app
  style.css      all the styling in one file (later sections win)
  react-app.js   GENERATED by npm run build; never edit it
  logo.png       company logo
```

## Custom tab: what it understands

- **Names:** project incharge, customer, ACA Ref No.
- **Year:** `2025-26`, `FY 2025`.
- **Status:** completed, cancelled, in progress, not set. "Pending" means In progress plus Not set.
- **Amount** (one column at a time): above, below, between, at least, up to, zero. Works with lakh, crore and k, and with the words value, billed and unbilled.
- **Expiry dates:** next month, this month, last month, next 3 months, expired, a month name, or exact dates.

- **Mistakes and short forms:** spelling mistakes in names and keywords (`tata stel`, `complted`), part of a name (`gajen`), and short forms (`nxt mnth`, `wip`, `done`) are repaired and shown in a note, for example `Read "stel" as "steel"`.

The Custom tab works fully offline. It uses no AI and no internet. If it finds nothing, it says so and shows examples.

## Safety

- The app only opens on this computer (`127.0.0.1`). To share it on the office network you must set `HOST=0.0.0.0` in `.env`, and first add proper logins and HTTPS. See the security notes in the project handoff.
- The Entry tab is locked behind `ENTRY_PASSWORD`. Four wrong passwords block it for 60 seconds, and one more wrong password after that blocks it for 30 minutes.
- All database values go through placeholders, so typed text cannot change the SQL.
- The page only loads scripts from its own address (Chart.js is served by the app itself, not from the internet).
- Back up the database before deleting projects. Delete cannot be undone.
- For real use, create a read-only MySQL user for viewing and a separate user for Entry.

## Common problems

| Problem | Fix |
|---|---|
| `Cannot find module 'dotenv'` (or another module) | The packages are not installed in this folder. Run `npm install` in the project folder, then `node server.js` |
| "Could not use the database" at start | Check MySQL is running and the `.env` values are right |
| "Table ... does not have column(s)" | Fix the names in `config.js` so they match MySQL |
| Charts look plain or old | Chart.js is not loading. Open http://localhost:3000/vendor/chart.umd.js: it should show code. If it says "Cannot GET", run `npm install chart.js@4.4.7`, restart `node server.js`, then press Ctrl+F5 |
| The page is blank, or the filters and table are missing | `public\index.html` is old or a wrong file was copied into it. Its first line must be `<!DOCTYPE html>`. Then press Ctrl+F5 |
| Page shows old buttons or missing filters | Press Ctrl+F5, and check the newest `index.html`, `react-app.js` and `style.css` are in `public` |
| "The server gave an unexpected answer" | An old `server.js` is running. Stop it and start `node server.js` again |
| Download says the feature is missing | `server.js` or `excel.js` is old or missing |
| Browser shows code instead of the page | A wrong file was copied into `public\index.html`. Its first line must be `<!DOCTYPE html>` |