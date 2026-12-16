// ---------------------------------------------------------------
// The ONLY file you need to edit to match your MySQL tables.
// Names must match your tables and columns EXACTLY.
// ---------------------------------------------------------------
module.exports = {
  // LOCAL AI for the Custom tab (Ollama + Qwen 2.5, runs on this PC, nothing goes to the internet).
  // It is only asked when the quick reader understood nothing. enabled: false switches it off. always: true asks it every time.
  // Install: https://ollama.com, then in a command window:  ollama pull qwen2.5:3b   (bigger and slower: qwen2.5:7b)
  ai: { enabled: true, url: 'http://127.0.0.1:11434', model: 'adarsha-qwen', trained: false, timeoutSeconds: 30, always: false },

  // SPEED. allView = the one big view made by create_views.sql. With it, every question reads the table ONCE instead of once per year view.
  // Remove this line to go back to the old way. cacheSeconds = how long the same question is answered from memory (0 = off).
  allView: 'v_all_projects',
  cacheSeconds: 30,

  // One line per year. These are the VIEWS made by create_views.sql, not your table itself.
  // When a new financial year starts, add one view in MySQL and one line here.
  yearTables: [
    { year: '2027-28', table: 'projects_2027_28' },
    { year: '2026-27', table: 'projects_2026_27' },
    { year: '2025-26', table: 'projects_2025_26' },
    { year: '2024-25', table: 'projects_2024_25' },
    { year: '2023-24', table: 'projects_2023_24' },
    { year: '2022-23', table: 'projects_2022_23' },
    { year: '2021-22', table: 'projects_2021_22' },
    { year: '2020-21', table: 'projects_2020_21' },
    { year: '2019-20', table: 'projects_2019_20' },
    { year: '2018-19', table: 'projects_2018_19' },
    { year: '2017-18', table: 'projects_2017_18' },
    { year: '2016-17', table: 'projects_2016_17' },
    { year: '2015-16', table: 'projects_2015_16' },
    { year: '2014-15', table: 'projects_2014_15' },
    { year: '2013-14', table: 'projects_2013_14' },
    { year: '2012-13', table: 'projects_2012_13' },
    { year: '2011-12', table: 'projects_2011_12' },
    { year: '2010-11', table: 'projects_2010_11' },
  ],

  // The filter columns. These column names must exist in EVERY view,
  // except "year", which the app creates itself from the yearTables list above.
  columns: {
    year: 'year',
    incharge: 'Project Manager',   // the Project Manager filter
    customer: 'Customer Name',     // the Customer Name filter
    expiry: 'Due Date',            // the Due Date filter and the PO Expiry chart
    acaRef: 'Job_Code_No',        // e.g. ACAPL/78/14-15
    segment: 'Segment',           // the Segment filter
  },

  // Columns shown in the main table, left to right. width is the column width in pixels.
  // type: 'money' shows Indian number format (12,34,567) and is totalled.
  listColumns: [
    { column: 'Job_Code_No',    label: 'Job_Code_No',    width: 124 },
    { column: 'Project Manager', label: 'Project Manager', width: 128 },
    { column: 'Customer Name',   label: 'Customer Name',   width: 112 },
    { column: 'Job_Code_Desc',   label: 'Job_Code_Desc',   width: 118 },
    { column: 'Segment',         label: 'Segment',         width: 92 },
    { column: 'Order Amt.',      label: 'Order Amt.',      width: 120, type: 'money' },
    { column: 'Billed Amt.',     label: 'Billed Amt.',     width: 118, type: 'money' },
    { column: 'Un-Billed Amt.',  label: 'Un-Billed Amt.',  width: 118, type: 'money' },
  ],

  // The main money column. The Total row adds up this column AND every other column with type: 'money'
  totalColumn: 'Order Amt.',

  // Columns that are NOT in the main table but are needed for the details box and the downloads.
  exportExtraColumns: [
    { column: 'End User',         label: 'End User' },
    { column: 'Division',         label: 'Division' },
    { column: 'Job-Code Type',    label: 'Job-Code Type' },
    { column: 'Order No.',        label: 'Order No.' },
    { column: 'Order Date',       label: 'Order Date' },
    { column: 'Expired Amt.',     label: 'Expired Amt.', type: 'money' },
    { column: 'Due Date',         label: 'Due Date' },
    { column: 'Sales Exec.',      label: 'Sales Exec.' },
    { column: 'Planning Remarks', label: 'Planning Remarks' },
    { column: 'Procurement Status', label: 'Procurement Status' }, // lets the Custom report show / group by the status
  ],

  // The ONLY fields shown in the details box and in both Excel downloads, in this order.
  // Each one must be in listColumns or exportExtraColumns above.
  fullColumns: [
    'Job_Code_No', 'Job_Code_Desc', 'Customer Name', 'End User', 'Segment', 'Division', 'Job-Code Type',
    'Order No.', 'Order Date', 'Order Amt.', 'Billed Amt.', 'Un-Billed Amt.', 'Expired Amt.', 'Due Date',
    'Project Manager', 'Sales Exec.', 'Planning Remarks',
  ],

  // The Charts tab line chart (projects and Order Amt. per Project Manager per month) counts each project in the month of this date column.
  // 'Due Date' = the month the PO expires. Use 'Order Date' for the month it was ordered.
  monthlyDateColumn: 'Due Date',

  // The column shown in the Procurement Status chart. Empty/NULL values show as "Not set".
  statusColumn: 'Procurement Status',

  // The bars always shown in the Procurement Status chart. A status that is not in this
  // list is not shown. Spelling is not case-sensitive. Check query 3 in create_views.sql.
  statusBars: ['Not set', 'Pending', 'Completed', 'ORDER CANCELLED'], // 'Pending' added and 'In progress' removed 2026-12-16: Pending is the word really used in the data (299 projects)

  // ENTRY TAB WRITES HERE: the real table behind the views. The year views are READ-ONLY on purpose, so Entry reads a project from
  // its year view but adds / changes / deletes the row in this table. It must have the same column names as the views.
  // Remove this line to go back to writing into the year tables (only works when they are not read-only views).
  entryTable: 'sample',

  // The lines below only decide which kind of box each column gets.
  // Types: 'text', 'longtext', 'money', 'number', 'date', 'choice', 'suggest'.
  entryFields: {
    'Job_Code_No':       { type: 'text' },
    'Project Manager':    { type: 'suggest', from: 'incharge' },
    'Customer Name':      { type: 'suggest', from: 'customer' },
    'Job_Code_Desc':      { type: 'longtext' },
    'Order Amt.':         { type: 'money' },
    'Billed Amt.':        { type: 'money' },
    'Un-Billed Amt.':     { type: 'money' },
    'Due Date':           { type: 'date' },
    'Procurement Status': { type: 'choice', choices: ['Pending', 'Completed', 'ORDER CANCELLED', 'In progress'] },
  },

  // Safety limit: the most rows sent to the page at once
  maxRows: 5000,
};