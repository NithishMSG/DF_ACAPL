// ---------------------------------------------------------------
// The ONLY file you need to edit to match your MySQL tables.
// Names must match your tables and columns EXACTLY.
// ---------------------------------------------------------------
module.exports = {
  // One line per year table. "year" is the text shown in the Year dropdown.
  // When a new year table is added in MySQL, add one more line here.
  yearTables: [
    { year: '2026-27', table: 'backlog_2026_27' },
    { year: '2025-26', table: 'backlog_2025_26' },
    { year: '2024-25', table: 'backlog_2024_25' },
    { year: '2023-24', table: 'backlog_2023_24' },
    { year: '2022-23', table: 'backlog_2022_23' },
    { year: '2021-22', table: 'backlog_2021_22' },
  ],

  // The filter columns. These column names must exist in EVERY year table,
  // except "year", which the app creates itself from the yearTables list above.
  columns: {
    year: 'year',
    incharge: 'project_responsibility',   // the Project Incharge
    customer: 'customer_name',            // the Customer
    expiry: 'po_expiry_date',             // the PO expiry date
    acaRef: 'aca_ref_no',                 // e.g. ACAPL/01/25-26
  },

  // Columns shown in the main table, left to right. Each one must exist in
  // EVERY year table. width is the column width in pixels. type: 'money'
  // shows Indian number format (12,34,567) and is the column that is totalled.
  listColumns: [
    { column: 'aca_ref_no',             label: 'ACA Ref No',       width: 120 },
    { column: 'year',                   label: 'Year',             width: 72 },
    { column: 'project_responsibility', label: 'Project Incharge', width: 128 },
    { column: 'customer_name',          label: 'Customer',         width: 102 },
    { column: 'project_details',        label: 'Project Details',  width: 118 },
    { column: 'value_inr',              label: 'Value (INR)',      width: 120, type: 'money' },
    // These two are real MySQL columns (they must exist in EVERY year table).
    { column: 'billed_value_inr',       label: 'Billed Val',     width: 118, type: 'money' },
    { column: 'unbilled_inr',           label: 'Unbilled Val',   width: 118, type: 'money' },
  ],

  // The main money column. The Total row adds up this column AND every other column with type: 'money'
  totalColumn: 'value_inr',

  // Extra columns added to the right of the table in the Excel download of the whole table
  // (the columns above are always included). Each one must exist in EVERY year table.
  exportExtraColumns: [
    { column: 'po_expiry_date',     label: 'PO Expiry Date' },
    { column: 'procurement_status', label: 'Procurement Status' },
  ],

  // The column that holds the procurement status (shown in the bar chart).
  // It must exist in EVERY year table. Empty/NULL values show as "Not set".
  statusColumn: 'procurement_status',

  // The bars always shown in the Procurement Status chart, top to bottom.
  // They never disappear: a status with no projects shows 0. A status that is
  // not in this list (for example MySE) is not shown. Spelling is not case-sensitive.
  statusBars: ['Not set', 'Completed', 'ORDER CANCELLED', 'In progress'],

  // ENTRY TAB: the kind of box each column gets when a project is added or edited.
  // One line per column (the name must match MySQL exactly). type is one of:
  //   'text'     one-line text
  //   'longtext' bigger text box (several lines)
  //   'money'    an amount in rupees: only digits and up to 2 decimals, never negative
  //   'number'   any number
  //   'date'     a date picked from a calendar
  //   'choice'   a dropdown: the person can only pick from "choices" (the first, empty line means "not set")
  //   'suggest'  text, but the names already used in the database are offered while typing (from: 'incharge' or 'customer')
  // A column that is not listed here gets the box that matches its MySQL type.
  entryFields: {
    aca_ref_no:             { type: 'text' },
    project_responsibility: { type: 'suggest', from: 'incharge' },
    customer_name:          { type: 'suggest', from: 'customer' },
    project_details:        { type: 'longtext' },
    value_inr:              { type: 'money' },
    billed_value_inr:       { type: 'money' },
    unbilled_inr:           { type: 'money' },
    po_expiry_date:         { type: 'date' },
    // Add or remove statuses here. (MySE is used in the old data, so it is allowed.)
    procurement_status:     { type: 'choice', choices: ['Completed', 'ORDER CANCELLED', 'In progress', 'MySE'] },
  },

  // Safety limit: the most rows sent to the page at once
  maxRows: 5000,
};