// The box beside the table with everything about the clicked project.
import { useEffect, useState } from 'react';
import { getJSON, formatValue, niceText, plain } from './util';
import { downloadExcel } from './download';

export const DownloadIcon = () => (
  <>
    <svg className="dl-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11" /><path d="M7.5 10.5 12 15l4.5-4.5" /><path d="M5 19.5h14" /></svg>
    <span>Download</span>
  </>
);

function Billing({ settings, record }) {
  const keyOf = (test) => Object.keys(record).find((k) => test(k.toLowerCase()));
  const valueKey = keyOf((k) => k === String(settings.totalColumn).toLowerCase());
  const unbilledKey = keyOf((k) => plain(k).includes('unbilled'));
  const billedKey = keyOf((k) => plain(k).includes('billed') && !plain(k).includes('unbilled'));
  const value = Number(record[valueKey]) || 0;
  const hasBar = value > 0 && billedKey;
  if (!hasBar) return null;
  const billed = hasBar ? Math.min(value, Math.max(0, Number(record[billedKey]) || 0)) : 0;
  const unbilled = hasBar && unbilledKey ? Math.min(value - billed, Math.max(0, Number(record[unbilledKey]) || 0)) : 0;
  return (
    <div className="details-summary">
      <div className="bill-head"><span>Billing Progress</span><strong>{Math.round((billed / value) * 100)}% Billed</strong></div>
      <div className="bill-track" title={`Billed ${formatValue(billed, 'money')} of ${formatValue(value, 'money')}`}>
        <span className="bill-billed" style={{ width: (billed / value) * 100 + '%' }} />
        <span className="bill-unbilled" style={{ width: (unbilled / value) * 100 + '%' }} />
      </div>
      <div className="bill-key"><span><i className="bill-billed" />Billed</span><span><i className="bill-unbilled" />Unbilled</span></div>
    </div>
  );
}

export default function Details({ settings, row, onClose, onEdit, canEdit }) {
  const [records, setRecords] = useState(null);
  const [problem, setProblem] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const year = row[settings.columns.year] ?? '';
  const ref = row[settings.columns.acaRef] ?? '';
  const query = new URLSearchParams({ year, acaRef: ref }).toString();

  useEffect(() => {
    let stale = false; // a late answer is ignored when you move quickly with the arrow keys
    setRecords(null); setProblem(''); setDownloadError('');
    getJSON('/api/project?' + query)
      .then((d) => { if (!stale) setRecords(d.rows); })
      .catch((err) => { if (!stale) setProblem('Could not load details: ' + err.message); });
    return () => { stale = true; };
  }, [query]);

  // Only the fields in config.js fullColumns, in that order.
  const known = [...settings.listColumns, ...(settings.exportExtraColumns || [])];
  const fields = (settings.fullColumns || []).map((name) => known.find((c) => c.column === name) || { column: name, label: name });
  return (
    <aside id="details" className="details">
      <div className="details-head">
        <h2 id="details-title">{ref || 'PO Details'}</h2>
        <div className="details-tools">
          {canEdit && <button id="details-edit" className="btn details-edit" type="button" onClick={() => onEdit({ year, ref })}>Edit</button>}
          <button id="details-close" type="button" aria-label="Close details" onClick={onClose}>&times;</button>
        </div>
      </div>
      <div id="details-body">
        {problem || (!records ? 'Loading...' : !records.length ? 'No details found.' : records.map((record, i) => (
          <div className="record" key={i}>
            <Billing settings={settings} record={record} />
            {fields.map((c) => {
              const isMoney = c.type === 'money';
              const text = niceText(settings, c.column, formatValue(record[c.column], c.type));
              if (text === '') return null;
              return (
                <div className={'field' + (isMoney ? ' field-money' : '')} key={c.column}>
                  <div className="label">{c.label}</div>
                  <div className="value">{text}</div>
                </div>
              );
            })}
          </div>
        )))}
      </div>
      <div className="details-foot">
        <button id="details-download" className="btn" type="button" title="Download this project (Excel)" aria-label="Download this project (Excel)"
          onClick={(e) => downloadExcel('/api/export/project?' + query, {}, 'project.xlsx', e.currentTarget, setDownloadError)}>
          <DownloadIcon />
        </button>
        <span id="details-download-msg" role="status">{downloadError}</span>
      </div>
    </aside>
  );
}