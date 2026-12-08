// Makes Excel (.xlsx) files for the two Download buttons. No extra program to install:
// an .xlsx file is a zip of small XML files, and this file writes it with Node's own zlib.
//   - tableWorkbook(data)    -> the whole (filtered) table, one project per row, with the Total row
//   - projectWorkbook(rows)  -> one project, "Field | Value" down the page
const zlib = require('zlib');
const config = require('./config');

// ---------- Small helpers ----------
const letters = (i) => { // 0 -> A, 25 -> Z, 26 -> AA
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
const esc = (text) =>
  String(text)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .slice(0, 32000)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// 2026-03-30 -> 30-03-2026 (the same way the page shows dates)
function nice(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : text;
}
const pretty = (name) => String(name).replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
const isNumber = (v) => v !== null && v !== undefined && String(v).trim() !== '' && Number.isFinite(Number(v));

// Cell styles (the numbers refer to <cellXfs> in STYLES below)
const S = { text: 2, header: 1, money: 3, totalLabel: 4, totalMoney: 5, fieldName: 6, fieldValue: 7, fieldMoney: 8, totalText: 9, totalCount: 10 };

// ---------- The files inside the .xlsx ----------
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="[&gt;=10000000]##\\,##\\,##\\,##0.00;[&gt;=100000]##\\,##\\,##0.00;##,##0.00"/></numFmts>
<fonts count="3">
<font><sz val="11"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
</fonts>
<fills count="4">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF334155"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="11">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right"/></xf>
<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf>
<xf numFmtId="49" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right"/></xf>
<xf numFmtId="1" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

// rows: array of rows, a row = array of { v: text or number, s: style number }.
function sheetXml(rows, widths, { freezeHeader = false, filterRows = 0 } = {}) {
  const lastCol = letters(Math.max(1, widths.length) - 1);
  const body = rows.map((row, r) => {
    const cells = row.map((cell, c) => {
      const ref = letters(c) + (r + 1);
      const style = cell.s || 0;
      if (!cell.f && (cell.v === '' || cell.v === null || cell.v === undefined)) return `<c r="${ref}" s="${style}"/>`;
      if (cell.f) return `<c r="${ref}" s="${style}"><f>${esc(cell.f)}</f><v>${Number(cell.v) || 0}</v></c>`; // a live formula (the Total row); v = the value shown until Excel recalculates
      if (typeof cell.v === 'number') return `<c r="${ref}" s="${style}"><v>${cell.v}</v></c>`;
      return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(cell.v)}</t></is></c>`;
    });
    return `<row r="${r + 1}">${cells.join('')}</row>`;
  });
  const pane = freezeHeader
    ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>'
    : '';
  const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const filter = filterRows > 0 ? `<autoFilter ref="A1:${lastCol}${filterRows + 1}"/>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<dimension ref="A1:${lastCol}${Math.max(1, rows.length)}"/>
<sheetViews><sheetView tabSelected="1" workbookViewId="0">${pane}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${cols}</cols>
<sheetData>${body.join('')}</sheetData>${filter}
</worksheet>`;
}

// ---------- Zip writer (needed because .xlsx is a zip file) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files) { // files: [{ name, data: string }]
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const locals = [];
  const centrals = [];
  let offset = 0;
  files.forEach((f) => {
    const name = Buffer.from(f.name, 'utf8');
    const raw = Buffer.from(f.data, 'utf8');
    const packed = zlib.deflateRawSync(raw);
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8); local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10); central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14); central.writeUInt32LE(crc, 16); central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);

    locals.push(local, name, packed);
    centrals.push(central, name);
    offset += local.length + name.length + packed.length;
  });
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

function workbook(sheetName, rows, widths, options) {
  const name = esc(String(sheetName).replace(/[\\\/?*\[\]:]/g, ' ').slice(0, 31));
  return zip([
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: STYLES },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml(rows, widths, options) },
  ]);
}

// Column width in Excel units: wide enough for the longest text, but not silly wide.
const widthFor = (texts, min = 10, max = 50) =>
  Math.min(max, Math.max(min, ...texts.map((t) => String(t).length + 2)));

// The Total row is a LIVE formula: SUBTOTAL(109, ...) adds only the rows that are visible, so when the person uses the filter arrows
// in Excel the totals follow the filtered rows. `first`/`last` = the first and last data row numbers (1-based); no data rows = plain 0.
const totalCell = (colIndex, first, last, shown, style) => ({
  f: last >= first ? `SUBTOTAL(109,${letters(colIndex)}${first}:${letters(colIndex)}${last})` : '', v: Number(shown) || 0, s: style,
  w: Number(shown || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), // text only used to size the column
});
// Average reports (Custom tab, "Avg ..."): the Total is the average over the VISIBLE rows, each row weighted by its project count.
//   visible rows are found with SUBTOTAL(103, OFFSET(...)), which is 0 for a row hidden by the filter.
const avgTotalCell = (colIndex, countIndex, anchorIndex, first, last, shown) => {
  if (last < first) return { v: 0, s: S.totalMoney, w: '0.00' };
  const col = (i) => `${letters(i)}${first}:${letters(i)}${last}`;
  const vis = `SUBTOTAL(103,OFFSET(${letters(anchorIndex)}${first},ROW(${col(anchorIndex)})-ROW(${letters(anchorIndex)}${first}),0))`;
  return {
    f: `IFERROR(SUMPRODUCT(${vis}*${col(colIndex)}*${col(countIndex)})/SUMPRODUCT(${vis}*${col(countIndex)}),0)`,
    v: Number(shown) || 0, s: S.totalMoney, w: Number(shown || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  };
};

// The fields of both downloads (config.js fullColumns), in that order.
function fullColumns() {
  const known = [...config.listColumns, ...(config.exportExtraColumns || [])];
  return config.fullColumns.map((name) => known.find((c) => c.column === name) || { column: name, label: name });
}

// ---------- 1) The whole (filtered) table ----------
function tableWorkbook(data) {
  const cols = fullColumns();
  const rows = [cols.map((c) => ({ v: c.label || pretty(c.column), s: S.header }))];
  data.rows.forEach((row) => {
    rows.push(cols.map((c) => {
      const raw = row[c.column];
      if (c.type === 'money' && isNumber(raw)) return { v: Number(raw), s: S.money };
      return { v: nice(raw), s: S.text };
    }));
  });
  // Total row (covers every project that matches the filters)
  // (a live SUBTOTAL formula: it follows the Excel filter, see totalCell)
  const lastRow = data.rows.length + 1; // row numbers: 1 = header, 2 .. lastRow = projects
  rows.push(cols.map((c, i) => {
    if (c.type === 'money') {
      const sum = Number((data.totals || {})[c.column] ?? (c.column === config.totalColumn ? data.total : 0)) || 0;
      return totalCell(i, 2, lastRow, sum, S.totalMoney);
    }
    return { v: i === 0 ? 'Total' : '', s: S.totalLabel };
  }));
  const widths = cols.map((c, i) => {
    const sample = data.rows.slice(0, 500).map((r) => (c.type === 'money' ? '123456789.00' : nice(r[c.column])));
    // The Total row text (bold) is included, so the whole total always fits inside its cell.
    const totalText = c.type === 'money' ? String(rows[rows.length - 1][i].w) + '  ' : '';
    return widthFor([rows[0][i].v, ...sample, totalText], 12, c.type === 'money' ? 40 : 45);
  });
  return workbook('Projects', rows, widths, { freezeHeader: true, filterRows: data.rows.length });
}

// ---------- 2) One project ----------
function projectWorkbook(records) {
  const rows = [[{ v: 'Field', s: S.header }, { v: 'Value', s: S.header }]];
  records.forEach((record, i) => {
    if (i > 0) rows.push([{ v: '', s: 0 }, { v: '', s: 0 }]); // blank line between records
    fullColumns().forEach((c) => {
      const raw = record[c.column];
      const text = nice(raw);
      if (text === '') return; // empty fields are left out, like in the details box
      const value = c.type === 'money' && isNumber(raw)
        ? { v: Number(raw), s: S.fieldMoney }
        : { v: text, s: S.fieldValue };
      rows.push([{ v: c.label, s: S.fieldName }, value]);
    });
  });
  const valueWidth = widthFor(rows.slice(1).map((r) => (typeof r[1].v === 'number' ? '123456789.00' : r[1].v)), 20, 70);
  return workbook('PO Details', rows, [widthFor(rows.map((r) => r[0].v), 18, 35), valueWidth], { freezeHeader: true });
}

// ---------- 3) The Custom tab report: only the chosen columns ----------
// data = { columns: [{ column, label, type }], rows, totals } (from queries.getReport)
function reportWorkbook(data) {
  const cols = data.columns;
  const rows = [cols.map((c) => ({ v: c.label || pretty(c.column), s: S.header }))];
  data.rows.forEach((row) => {
    rows.push(cols.map((c) => {
      const raw = row[c.column];
      if (c.type === 'money' && isNumber(raw)) return { v: Number(raw), s: S.money };
      if (c.type === 'count' && isNumber(raw)) return { v: Number(raw), s: S.text };
      return { v: nice(raw), s: S.text };
    }));
  });
  // A Total row only when a money column was chosen (it covers every project that matches, like the page).
  if (cols.some((c) => c.type === 'money' || c.type === 'count')) {
    const firstText = cols.findIndex((c) => c.type !== 'money' && c.type !== 'count');
    const lastRow = data.rows.length + 1;
    const countAt = cols.findIndex((c) => c.type === 'count');
    rows.push(cols.map((c, i) => {
      if (c.type === 'money') {
        const sum = Number((data.totals || {})[c.column]) || 0;
        // "Avg ..." columns of an average report: weighted average of the visible rows instead of a sum
        if (/^avg\b/i.test(String(c.label || '')) && countAt >= 0 && data.grouped) return avgTotalCell(i, countAt, 0, 2, lastRow, sum);
        return totalCell(i, 2, lastRow, sum, S.totalMoney);
      }
      if (c.type === 'count') return totalCell(i, 2, lastRow, Number((data.totals || {})[c.column]) || 0, S.totalCount);
      return { v: i === firstText ? 'Total' : '', s: S.totalLabel };
    }));
  }
  const widths = cols.map((c, i) => {
    const sample = data.rows.slice(0, 500).map((r) => (c.type === 'money' ? '123456789.00' : nice(r[c.column])));
    const last = rows[rows.length - 1][i];
    const totalText = c.type === 'money' && last && last.w ? last.w + '  ' : '';
    return widthFor([rows[0][i].v, ...sample, totalText], 12, c.type === 'money' ? 40 : 45);
  });
  return workbook('Report', rows, widths, { freezeHeader: true, filterRows: data.rows.length });
}

// A safe file name, e.g. ACAPL/01/25-26 -> ACAPL-01-25-26
const safeName = (text) => String(text || 'project').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'project';

module.exports = { tableWorkbook, projectWorkbook, reportWorkbook, safeName };