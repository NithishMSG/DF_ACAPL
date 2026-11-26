# Data Filtering: Adarsha Control and Automation Limited

A web app that runs on your own computer. It reads the project backlog from a MySQL database and shows it in a table with filters, charts, Excel downloads, a Custom report tab, and an Entry tab for adding, editing and deleting projects.

## What it does

- **Projects table** with filters for ACA Ref No, Year, Project Incharge, Customer, Procurement Status, Amount (Value / Billed / Unbilled) and PO Expiry Date. Click a row to see its details. The **search box** under the table (next to Download) keeps only the rows that contain what you type; several words must all match, matches are highlighted, and the Total follows the rows shown. Click a column title to sort. The Total row adds up all matching projects.
- **Charts** (the bar chart and pie chart are drawn with [Chart.js](https://www.chartjs.org)):
  - **PO Expiry:** the number of POs expiring in each month of the chosen year.
  - **Procurement Status:** bars that follow the filters, with the count at the end of each bar. Point at a bar to see its count and percentage. **Click a bar to filter the table by that status** (click it again to remove the filter). Clicking a table row outlines that project's status bar.
  - **Pie chart:** sample data for now. Point at a slice, or at a line in the legend, to see its value and percentage.
- **Excel download:** the whole filtered table, or one selected project, or a Custom report. After you click Download, a Save window opens: type a new file name and click **Browse and save...** to choose the folder (Chrome and Edge). In other browsers the file goes to the Downloads folder with the name you typed. The page can only show the file name, never the full folder path; that is a browser safety rule.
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
   This also installs React and esbuild (the tool that turns the React files into one file the browser can read).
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

## Build the React page

The page boxes (header, filters, table, Entry tab, Custom tab) are written as React components in the `src` folder. The browser cannot read those files directly, so build them into `public/react-app.js`:

```
npm run build
```

Do this once after `npm install`, and again every time you change a file in `src`. Changing `app.js` or `style.css` does not need a build.

## Run

```
npm run build
node server.js
```

Then open http://localhost:3000 in your browser.

To stop the app and start it again after changing files:

```
taskkill /F /IM node.exe
node server.js
```

Changes to files in the `public` folder only need Ctrl+F5 in the browser.

On start, the server checks the database and every year table. If a column name in `config.js` is wrong, it says which one and stops.

## Project files

```
build.js         turns src/ (React) into public/react-app.js
src/
  main.jsx       starts React and puts the page into <div id="root">
  App.jsx        the whole page, built from the components below
  components/    Header, Filters, ProjectsMain, EntryTab, CustomTab (.jsx)
.env             your passwords (never uploaded)
.gitignore       lists what git must not upload (.env, node_modules)
package.json     the packages the app needs (dotenv, express, mysql2, chart.js, react, react-dom, esbuild)
node_modules/    the installed packages (made by npm install, never uploaded)
config.js        table and column names, widths, status bars
server.js        web server, Entry password and lock, Excel routes, /api/report,
                 and /vendor (serves Chart.js from node_modules)
queries.js       all database queries (view, filter, add, edit, delete)
ask.js           turns a typed Custom-tab request into columns + filters
excel.js         builds the .xlsx download files
public/
  index.html     the empty page shell: loads react-app.js, then app.js
  react-app.js   made by npm run build (do not edit by hand)
  style.css      colours and layout
  enhance.css    look upgrades (colours, shadows, hover effects), loaded after style.css; remove its <link> line in index.html to undo
  font.css       the font
  app.js         everything the page does, including the charts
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
| The page is blank, or the filters and table are missing | `public\react-app.js` is missing or old. Run `npm run build`, then Ctrl+F5 |
| Page shows old buttons or missing filters | Press Ctrl+F5, and check the newest `index.html`, `app.js` and `style.css` are in `public` |
| "The server gave an unexpected answer" | An old `server.js` is running. Stop it and start `node server.js` again |
| Download says the feature is missing | `server.js` or `excel.js` is old or missing |
| Browser shows code instead of the page | A wrong file was copied into `public\index.html`. Its first line must be `<!DOCTYPE html>` |