// The Custom tab: type the report you want; the history of requests is on the left.
import { useEffect, useRef, useState } from 'react';
import { postJSON, jsonPost, formatValue, inr } from './util';
import { downloadExcel } from './download';
import { DownloadIcon } from './details';

const EXAMPLES = ['customer, value and billed of tata', 'incharge and unbilled value expiring next month', 'all columns of completed projects', 'customer, po expiry date for FY 2025-26 with value above 50 lakhs'];
// Ideas shown under the newest report: each one is a follow-up that changes only part of that report.
const FOLLOW_UPS = ['only completed ones', 'first two columns', 'add billed and unbilled', 'expiring next month', 'value above 50 lakhs'];
const HISTORY_KEY = 'acapl_custom_history';
const HISTORY_MAX = 12;

// Only the questions are remembered (in this browser), never the results.
function readHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(list) ? list.filter((q) => typeof q === 'string' && q).slice(0, HISTORY_MAX) : [];
  } catch (err) { return []; }
}

// Copies text to the clipboard (falls back to the old way if the browser refuses).
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (err) { /* try the old way below */ }
  try {
    const box = document.createElement('textarea');
    box.value = text;
    box.style.position = 'fixed'; box.style.opacity = '0';
    document.body.appendChild(box);
    box.select();
    const ok = document.execCommand('copy');
    box.remove();
    return ok;
  } catch (err) { return false; }
}

const CopyIcon = () => (
  <>
    <svg className="dl-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></svg>
  </>
);

function CopyButton({ getText, title }) {
  const [state, setState] = useState('');
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const click = async () => {
    const ok = await copyText(getText());
    setState(ok ? 'copied' : 'failed');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState(''), 2000);
  };
  return (
    <button type="button" className="btn btn-light chat-copy" title={title || 'Copy this answer'} onClick={click}>
      <CopyIcon /><span>{state === 'copied' ? 'Copied' : state === 'failed' ? 'Could not copy' : 'Copy'}</span>
    </button>
  );
}

function Report({ r }) {
  const [problem, setProblem] = useState('');
  const shown = r.rows.length;
  const firstText = r.columns.findIndex((c) => c.type !== 'money');
  const num = (c) => (c.type === 'money' ? 'num' : undefined);
  return (
    <>
      <p className="chat-title">{r.count === 1 ? '1 project' : r.count + ' projects'}{r.truncated ? ` (the first ${shown} are shown here; the Excel file has all of them)` : ''}</p>
      <p className="chat-small">{r.summary}</p>
      {(r.notes || []).length > 0 && <p className="chat-small chat-note">{r.notes.join(' ')}</p>}
      {!shown ? <p className="chat-line">No project matches these conditions.</p> : (
        <div className="chat-table-wrap">
          <table className="report-table">
            <thead><tr>{r.columns.map((c) => <th key={c.column} className={num(c)}>{c.label}</th>)}</tr></thead>
            <tbody>{r.rows.map((row, i) => <tr key={i}>{r.columns.map((c) => <td key={c.column} className={num(c)}>{formatValue(row[c.column], c.type)}</td>)}</tr>)}</tbody>
            {r.columns.some((c) => c.type === 'money') && (
              <tfoot><tr>{r.columns.map((c, i) => <td key={c.column} className={num(c)}>{c.type === 'money' ? inr((r.totals || {})[c.column]) : i === firstText ? 'Total' : ''}</td>)}</tr></tfoot>
            )}
          </table>
        </div>
      )}
      {shown > 0 && (
        <div className="chat-actions">
          <button type="button" className="btn" title="Download this report (Excel)"
            onClick={(e) => downloadExcel('/api/export/report', jsonPost({ filters: r.filters, columns: r.columns.map((c) => c.column) }), 'Adarsha_Report.xlsx', e.currentTarget, setProblem)}>
            <DownloadIcon />
          </button>
          <span className="chat-error" role="status">{problem}</span>
        </div>
      )}
    </>
  );
}

// The report a follow-up question builds on: the newest good report of this chat ("start over" ends the chain).
function lastReport(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const r = messages[i].result;
    if (!r) continue;
    if (r.reset) return null;
    if (!r.empty && r.filters && r.columns) return { question: messages[i].question, filters: r.filters, columns: r.columns.map((c) => c.column) };
  }
  return null;
}

// The text of an answer that is not a report.
const plainAnswer = (m) => (m.error ? 'Could not make the report: ' + m.error : (m.result.notes || []).join(' ') || 'I could not understand that.');

export default function CustomView({ active }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(readHistory);
  const nextId = useRef(1);
  const input = useRef(null);
  const chat = useRef(null);

  useEffect(() => {
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history)); } catch (err) { /* history off */ }
  }, [history]);
  useEffect(() => { if (active && !busy) input.current.focus(); }, [active, busy]);
  // Show the start of the newest answer.
  useEffect(() => {
    const answers = chat.current.querySelectorAll('.chat-msg.bot');
    if (messages.length) chat.current.scrollTop = Math.max(0, answers[answers.length - 1].offsetTop - 8);
  }, [messages]);

  // fresh = true for the examples and the Recents list: they are always a NEW report. A typed question after a report is a follow-up
  // when it reads like one ("only completed", "add billed", "now for JSW"); the server decides that.
  const ask = async (question, fresh = false) => {
    const q = question.trim();
    if (!q || busy) return;
    const previous = fresh ? null : lastReport(messages);
    const id = nextId.current++;
    setText(''); setBusy(true);
    setMessages((m) => [...m, { id, question: q }]);
    const answer = (patch) => setMessages((m) => m.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    try {
      const r = await postJSON('/api/report', { question: q, previous, fresh });
      answer({ result: r });
      if (!r.empty && !r.followUp) setHistory((h) => [q, ...h.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, HISTORY_MAX));
    } catch (err) { answer({ error: err.message }); }
    setBusy(false);
  };
  const clearChat = () => { setMessages([]); input.current.focus(); };

  return (
    <div className={'custom' + (active ? '' : ' hidden')} id="custom-view">
      <aside className="chat-side" aria-label="Chat history">
        <button type="button" className="chat-side-new" onClick={clearChat} disabled={busy}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg><span>New chat</span>
        </button>
        <div className="chat-side-label">Recents</div>
        <div className="chat-side-list">
          {!history.length && <p className="chat-side-empty">Your requests will appear here.</p>}
          {history.map((q) => (
            <div className="chat-side-row" key={q}>
              <button type="button" className="chat-side-item" title={q} onClick={() => ask(q, true)}>{q}</button>
              <button type="button" className="chat-side-del" title="Remove from history" aria-label={'Remove from history: ' + q} onClick={() => setHistory((h) => h.filter((x) => x !== q))}>&times;</button>
            </div>
          ))}
        </div>
        {history.length > 0 && <button type="button" className="chat-side-clear" onClick={() => setHistory([])}>Clear history</button>}
      </aside>
      <section className="custom-card">
        <h3>Custom report</h3>
        <p className="entry-hint">Say which columns you want and which projects, for example: <em>customer, value and billed of Tata</em>. No columns named = the main table columns. After a report you can ask follow-up questions in the same chat, for example: <em>only completed</em>, <em>add billed</em>, <em>now for JSW</em>, <em>remove billed</em>, <em>just the first two columns</em>, <em>remove the last column</em>.</p>
        <div id="custom-chat" className="chat" role="log" aria-live="polite" ref={chat}>
          <div className="chat-msg bot">
            <p className="chat-line">Tell me which columns you want and which projects. I will make a report with just those columns. Try one of these:</p>
            <div className="chat-chips">{EXAMPLES.map((q) => <button type="button" className="chat-chip" key={q} onClick={() => ask(q, true)}>{q}</button>)}</div>
          </div>
          {messages.map((m, i) => (
            <div className="chat-pair" key={m.id}>
              <div className="chat-msg user">{m.question}</div>
              <div className="chat-user-actions"><CopyButton getText={() => m.question} title="Copy my question" /></div>
              <div className={'chat-msg bot' + (m.error ? ' error' : !m.result ? ' pending' : '')}>
                {m.error ? 'Could not make the report: ' + m.error
                  : !m.result ? 'Preparing the report...'
                  : m.result.empty ? <p className="chat-line">{plainAnswer(m)}</p>
                  : <Report r={m.result} />}
                {i === messages.length - 1 && !busy && m.result && !m.result.empty && (
                  <div className="chat-chips" aria-label="Follow-up questions">
                    <span className="chat-small">Follow-up:</span>
                    {FOLLOW_UPS.map((f) => <button type="button" className="chat-chip" key={f} onClick={() => ask(f)}>{f}</button>)}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
        <form id="custom-form" className="chat-form" autoComplete="off" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
          <input ref={input} id="custom-input" type="text" maxLength={500} placeholder={lastReport(messages) ? 'Follow-up, for example: first two columns, only completed, add billed, now for JSW' : 'Example: incharge and unbilled value expiring next month'} aria-label="Describe the report you want" value={text} disabled={busy} onChange={(e) => setText(e.target.value)} />
          <button id="custom-send" className="btn" type="submit" disabled={busy}>Send</button>
          <button id="custom-clear" className="btn btn-light" type="button" title="Remove the messages on this page" onClick={clearChat} disabled={busy}>Clear chat</button>
        </form>
      </section>
    </div>
  );
}
