// The Entry tab: password lock, then add, update and delete projects.
//
// SAFETY RULE: while a project is open, "loaded" remembers its year, ACA Ref No and row key TOGETHER.
// Update and Delete only ever use "loaded". If the find box shows a different ref, both buttons are switched off.
import { useCallback, useEffect, useRef, useState } from 'react';
import { session, getJSON, postJSON, inr, prettyLabel, titleCase, plain } from './util';
import { filterLabels } from './filters';

const waitText = (s) => (s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} sec` : `${s} sec`);

function LockCard({ active, message, setMessage, onUnlock }) {
  const [password, setPassword] = useState('');
  const [wait, setWait] = useState(0);
  const input = useRef(null);
  useEffect(() => { // still blocked after a page reload?
    getJSON('/api/entry/lockstatus').then((d) => { if (d.retryAfter > 0) setWait(Math.ceil(d.retryAfter)); }).catch(() => {});
  }, []);
  useEffect(() => {
    if (!wait) return undefined;
    const t = setTimeout(() => { setWait(wait - 1); if (wait === 1) setMessage({ text: 'You can try again now.' }); }, 1000);
    return () => clearTimeout(t);
  }, [wait]);
  useEffect(() => { if (active && !wait) input.current.focus(); }, [active, !wait]);

  const unlock = async () => {
    if (!password) return setMessage({ text: 'Type the password first.', bad: true });
    try {
      const data = await postJSON('/api/entry/login', { password });
      setPassword(''); setMessage({ text: '' });
      onUnlock(data.token);
    } catch (err) {
      setPassword('');
      if (err.retryAfter) setWait(Math.ceil(err.retryAfter));
      else setMessage({ text: err.message, bad: true });
    }
  };
  return (
    <section id="entry-lock" className="entry-card entry-lock">
      <h3>Entry is locked</h3>
      <p className="entry-hint">Enter the password to add, edit or delete projects.</p>
      <p id="entry-lock-msg" role="status" className={wait || message.bad ? 'error' : ''}>{wait ? `Too many wrong passwords. Try again in ${waitText(wait)}.` : message.text}</p>
      <div className="entry-find">
        <label className="entry-field">Password
          <input ref={input} type="password" id="entry-password" autoComplete="current-password" disabled={wait > 0} value={password}
            onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') unlock(); }} />
        </label>
        <button id="entry-unlock" className="btn" type="button" disabled={wait > 0} onClick={unlock}>Unlock</button>
      </div>
    </section>
  );
}

// ---------- Billed / Unbilled fill ----------
// Value + Billed fill the Unbilled box (Value - Billed); Value + Unbilled fill the Billed box (Value - Unbilled);
// Billed + Unbilled fill the Value box (Billed + Unbilled). Any two of the three are enough.
// A box the person typed is never changed; a box that was filled automatically follows the others until it is typed in.
const MONEY_OK = /^\d+(\.\d{1,2})?$/;
function amountNames(settings) {
  const money = (settings.listColumns || []).filter((c) => c.type === 'money').map((c) => c.column);
  const u = money.find((n) => plain(n).includes('unbilled'));
  const b = money.find((n) => plain(n).includes('billed') && n !== u);
  return { v: settings.totalColumn, b, u };
}
// Changes `next` and `auto` (the names of the boxes that were filled automatically) in place.
function refillAmounts(next, auto, names, present) {
  const { v, b, u } = names;
  if (!v || !b || !u || !present.has(v) || !present.has(b) || !present.has(u)) return;
  const has = (n) => String(next[n] || '').trim() !== '';
  const typed = (n) => has(n) && !auto.has(n);
  const ok = (n) => MONEY_OK.test(String(next[n] || '').trim());
  const put = (n, x) => { next[n] = x; if (x === '') auto.delete(n); else auto.add(n); };
  const diff = (a, c) => String(Math.max(0, Math.round((Number(a) - Number(c)) * 100) / 100));
  const sum = (x, y) => String(Math.round((Number(x) + Number(y)) * 100) / 100);
  // Any two of the three amounts fill the third one: Order + Billed -> Un-billed, Order + Un-billed -> Billed, Billed + Un-billed -> Order.
  if (typed(v) && ok(v) && typed(b) && ok(b) && !typed(u)) put(u, diff(next[v], next[b]));
  else if (typed(v) && ok(v) && typed(u) && ok(u) && !typed(b)) put(b, diff(next[v], next[u]));
  else if (typed(b) && ok(b) && typed(u) && ok(u) && !typed(v)) put(v, sum(next[b], next[u]));
  else [v, b, u].forEach((n) => { if (auto.has(n)) put(n, ''); }); // nothing to work from: remove stale automatic values
}

const toInput = (col, value) => {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (col.kind === 'datetime') return text.replace(' ', 'T').slice(0, 16);
  if (col.kind === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
  return text;
};

function Field({ settings, col, value, saved, onChange, auto, warn }) {
  const label = prettyLabel(settings, col.name) + (col.required ? ' *' : '');
  const props = { name: col.name, value, onChange: (e) => onChange(col.name, e.target.value) };
  let control;
  if (col.kind === 'enum') {
    const extra = saved && !col.options.includes(saved) ? saved : null; // old saved text stays visible for this project
    control = (
      <select {...props}>
        <option value="">(not set)</option>
        {col.options.map((o) => <option key={o}>{o}</option>)}
        {extra && <option>{extra}</option>}
      </select>
    );
  } else if (col.kind === 'longtext') control = <textarea rows={3} {...props} />;
  else if (col.kind === 'money' || col.kind === 'number') {
    // A text box on purpose: a browser "number" box reports wrong typing as EMPTY, which would erase the saved amount.
    control = <input type="text" inputMode="decimal" placeholder={col.kind === 'money' ? '0.00' : ''} autoComplete="off" {...props} />;
  } else {
    control = <input type={{ date: 'date', datetime: 'datetime-local' }[col.kind] || 'text'} list={col.suggest ? 'entry-suggest-' + col.suggest : undefined} autoComplete={col.suggest ? 'off' : undefined} {...props} />;
  }
  const wrong = col.kind === 'money' && value !== '' && !/^\d+(\.\d{1,2})?$/.test(value.trim());
  return (
    <label className={'entry-field' + (col.kind === 'longtext' ? ' wide' : '')}>
      <span>{label}</span>
      {control}
      {col.kind === 'money' && value !== '' && <small className={'entry-live' + (wrong || warn ? ' bad' : '')}>{wrong ? 'Digits only, at most 2 decimals (no commas)' : '₹ ' + inr(value) + (warn ? ' (' + warn + ')' : auto ? ' (filled automatically)' : '')}</small>}
    </label>
  );
}

function Form({ settings, onLock, onChanged, pending, onPendingDone }) {
  const [year, setYear] = useState(settings.years[0]);
  const [refText, setRefText] = useState('');
  const [columns, setColumns] = useState({ year: null, list: [] });
  const [values, setValues] = useState({});
  const [loaded, setLoaded] = useState(null); // { year, ref, key, values (as saved) }
  const [message, setMessage] = useState({ text: '' });
  const [lists, setLists] = useState({ acaRef: [], incharge: [], customer: [] });
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(() => new Set()); // boxes filled automatically (Billed / Unbilled)
  const names = amountNames(settings);
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const titles = filterLabels(settings);
  const turn = useRef(0); // only the newest request may change the form
  const noButton = useRef(null);
  const say = (text, bad) => setMessage({ text, bad });

  const loadLists = () => postJSON('/api/options', {}).then(setLists).catch(() => {});
  const fetchColumns = async (y) => {
    const data = await getJSON('/api/entry/columns?year=' + encodeURIComponent(y));
    return { year: y, list: data.columns.filter((c) => !c.auto) };
  };
  // For a NEW project: switch the year (what you already typed stays).
  const useYear = async (y) => {
    const mine = ++turn.current;
    setYear(y);
    try {
      const cols = await fetchColumns(y);
      if (mine === turn.current) setColumns(cols);
    } catch (err) { say('Could not open the entry form: ' + err.message, true); }
  };
  useEffect(() => { loadLists(); if (!pending) useYear(settings.years[0]); }, []);

  // Which year does this ref belong to? The preferred year wins when the ref exists in it.
  const yearOf = async (ref, preferred) => {
    const found = (await postJSON('/api/options', { acaRef: [ref] })).year || [];
    return { year: !found.length || found.includes(preferred) ? preferred : found[0], found };
  };

  // Opens a project. Year, columns, values and row key are changed together, only after all have arrived.
  const open = async (ref, preferred, successText) => {
    const mine = ++turn.current;
    setBusy(true); setAsking(false);
    try {
      const where = await yearOf(ref, preferred);
      const cols = await fetchColumns(where.year);
      const data = await getJSON('/api/entry/load?year=' + encodeURIComponent(where.year) + '&acaRef=' + encodeURIComponent(ref));
      if (mine !== turn.current) return;
      const filled = {};
      cols.list.forEach((c) => { filled[c.name] = toInput(c, data.row[c.name]); });
      setYear(where.year); setColumns(cols); setValues(filled); setAuto(new Set()); setRefText(ref);
      setLoaded({ year: where.year, ref, key: data.key, values: filled });
      say(successText || (where.found.length > 1
        ? `${ref} exists in ${where.found.join(', ')}. This is the ${where.year} one.`
        : 'Project loaded. Change what you need, then click Update project.'));
    } catch (err) {
      if (mine !== turn.current) return;
      say(err.message, true);
      if (!columns.year) useYear(preferred);
    } finally { setBusy(false); }
  };

  // "Edit" button in the details box
  useEffect(() => { if (pending) { onPendingDone(); open(pending.ref, pending.year); } }, [pending]);

  const load = () => {
    const ref = refText.trim();
    if (!ref) return say(`Type or pick a ${titles.acaRef} first.`, true);
    open(ref, loaded ? loaded.year : year);
  };
  const clearForm = (text = '') => { ++turn.current; setValues({}); setAuto(new Set()); setLoaded(null); setRefText(''); setAsking(false); say(text); };

  // Leaving the find box (new project only) switches the year to the one that ref belongs to.
  const syncYear = async () => {
    const ref = refText.trim();
    if (loaded || !ref) return;
    const mine = turn.current;
    try {
      const where = await yearOf(ref, year);
      if (mine === turn.current && where.year !== year) useYear(where.year);
    } catch (err) { /* the Load button shows any real problem */ }
  };

  // Typing in a box: the Billed / Unbilled boxes fill each other.
  const change = (name, text) => {
    const next = { ...valuesRef.current, [name]: text };
    const nextAuto = new Set(auto);
    nextAuto.delete(name); // typed by the person from now on
    refillAmounts(next, nextAuto, names, new Set(columns.list.map((c) => c.name)));
    setValues(next); setAuto(nextAuto);
  };
  const warnFor = (name) => {
    const { v, b } = names;
    if (name !== b || !v) return '';
    const val = String(values[v] || '').trim();
    const bil = String(values[b] || '').trim();
    return MONEY_OK.test(val) && MONEY_OK.test(bil) && Number(bil) > Number(val) ? 'more than the ' + prettyLabel(settings, v) : '';
  };

  const mismatch = Boolean(loaded) && refText.trim() !== String(loaded.ref).trim();
  const ready = columns.year === year && !busy;

  const save = async (kind) => {
    const out = {};
    columns.list.forEach((c) => {
      const v = values[c.name] || '';
      if (loaded ? v !== loaded.values[c.name] : v.trim() !== '') out[c.name] = v;
    });
    if (!Object.keys(out).length) return say(kind === 'add' ? 'Fill in at least one box first.' : 'There are no changes to save.', true);
    setBusy(true);
    try {
      if (kind === 'add') {
        await postJSON('/api/entry/add', { year, values: out });
        const ref = out[settings.columns.acaRef] || '';
        setValues({}); setAuto(new Set());
        say(`Project ${ref} was added to ${year}. It now shows on the Projects tab.`);
        loadLists(); onChanged(); setBusy(false);
      } else {
        await postJSON('/api/entry/update', { year: loaded.year, key: loaded.key, values: out });
        const changedRef = out[settings.columns.acaRef];
        loadLists(); onChanged();
        await open(changedRef !== undefined ? changedRef.trim() : loaded.ref, loaded.year, 'Project updated. The Projects tab shows the change too.');
      }
    } catch (err) { setBusy(false); say(`Could not ${kind} the project: ${err.message}`, true); }
  };

  const cancelDelete = () => { setAsking(false); say('Delete cancelled. The project was not changed.'); };
  const remove = async () => {
    setBusy(true);
    try {
      await postJSON('/api/entry/delete', { year: loaded.year, key: loaded.key });
      clearForm(`Project ${loaded.ref} was deleted from ${loaded.year}.`);
      loadLists(); onChanged();
    } catch (err) { setAsking(false); say('Could not delete the project: ' + err.message, true); }
    setBusy(false);
  };
  useEffect(() => {
    if (!asking) return undefined;
    noButton.current.focus();
    noButton.current.closest('.delete-confirm').scrollIntoView({ block: 'nearest' });
    const esc = (e) => { if (e.key === 'Escape') cancelDelete(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [asking]);

  // The delete question shows what is SAVED in the project that will really be deleted.
  const refName = titles.acaRef;
  const facts = loaded ? [
    [refName, loaded.ref], ['Year', loaded.year],
    [titles.customer, loaded.values[settings.columns.customer]], [titles.incharge, loaded.values[settings.columns.incharge]],
    [prettyLabel(settings, settings.totalColumn), loaded.values[settings.totalColumn]],
  ].filter(([, v]) => v) : [];

  return (
    <div id="entry-content" className="entry-content">
      <section className="entry-card">
        <h3>Find a project to edit or delete</h3>
        <div className="entry-find">
          <label className="entry-field">Year
            <select id="entry-year" value={year} disabled={Boolean(loaded) || busy} onChange={(e) => useYear(e.target.value)}>
              {settings.years.map((y) => <option key={y}>{y}</option>)}
            </select>
          </label>
          <label className="entry-field">{titles.acaRef}
            <input id="entry-ref" list="entry-refs" placeholder={'Type or pick a ' + titles.acaRef} autoComplete="off" value={refText}
              onChange={(e) => { setRefText(e.target.value); setAsking(false); }} onBlur={syncYear} onKeyDown={(e) => { if (e.key === 'Enter') load(); }} />
          </label>
          <datalist id="entry-refs">{(lists.acaRef || []).map((r) => <option key={r} value={r} />)}</datalist>
          <button id="entry-load" className="btn" type="button" disabled={busy} onClick={load}>Load project</button>
        </div>
      </section>
      <section className="entry-card entry-form">
        <h3 id="entry-form-title">{loaded ? `Edit project ${loaded.ref} (${loaded.year})` : 'New project'}</h3>
        <p className="entry-hint">{loaded ? 'Change what you need, then click Update project.' : 'Fill in the boxes and click Add project. Boxes marked * must be filled.'}</p>
        {mismatch
          ? <p id="entry-msg" role="status" className="warn">{message.bad ? message.text + ' ' : ''}The form below still shows {loaded.ref}. Click Load project to open the one you typed, or New / clear form. Update and Delete are off until then.</p>
          : <p id="entry-msg" role="status" className={message.bad ? 'error' : ''}>{message.text}</p>}
        <div id="entry-fields" className="entry-grid">
          {columns.list.map((col) => <Field key={col.name} settings={settings} col={col} value={values[col.name] || ''} saved={loaded ? loaded.values[col.name] : ''} onChange={change} auto={auto.has(col.name)} warn={warnFor(col.name)} />)}
        </div>
        {['incharge', 'customer'].map((k) => <datalist id={'entry-suggest-' + k} key={k}>{(lists[k] || []).map((n) => <option key={n} value={n} />)}</datalist>)}
        <div className="entry-actions">
          {!loaded && <button id="entry-add" className="btn" type="button" disabled={!ready} onClick={() => save('add')}>Add project</button>}
          {loaded && <button id="entry-update" className="btn" type="button" disabled={!ready || mismatch || asking} onClick={() => save('update')}>Update project</button>}
          {loaded && <button id="entry-delete" className="btn btn-delete" type="button" disabled={!ready || mismatch || asking} onClick={() => setAsking(true)}>Delete project</button>}
          <button id="entry-clear" className="btn" type="button" disabled={busy || asking} onClick={() => clearForm()}>New / clear form</button>
          <button id="entry-lockbtn" className="btn btn-lock" type="button" onClick={onLock}>Lock Entry</button>
        </div>
        {asking && loaded && !mismatch && (
          <div className="delete-confirm" role="alertdialog" aria-label="Confirm delete">
            <h4>Are you sure you want to delete this project?</h4>
            <dl>{facts.map(([name, v]) => <div className="fact" key={name}><dt>{name}</dt><dd>{name === titles.incharge || name === titles.customer ? titleCase(v) : v}</dd></div>)}</dl>
            <p className="delete-warn">This cannot be undone.</p>
            <div className="entry-actions">
              <button ref={noButton} type="button" className="btn" onClick={cancelDelete}>No, keep it</button>
              <button type="button" className="btn btn-delete-yes" disabled={busy} onClick={remove}>{busy ? 'Deleting...' : 'Yes, delete this project'}</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export default function EntryView({ settings, active, onChanged, pending, onPendingDone }) {
  const [unlocked, setUnlocked] = useState(false);
  const [message, setMessage] = useState({ text: '' });
  const lock = useCallback((text) => { session.token = ''; setUnlocked(false); setMessage({ text, bad: true }); }, []);
  session.onLocked = lock;
  const lockNow = async () => {
    try { await postJSON('/api/entry/logout', {}); } catch (err) { /* locking this page is what matters */ }
    onPendingDone();
    lock('Entry is locked.');
  };
  return (
    <div className={'entry' + (active ? '' : ' hidden')} id="entry-view">
      {/* When locked, the form is removed completely, so nothing typed stays on screen */}
      {unlocked
        ? <Form settings={settings} onLock={lockNow} onChanged={onChanged} pending={pending} onPendingDone={onPendingDone} />
        : <LockCard active={active} message={message} setMessage={setMessage} onUnlock={(token) => { session.token = token; setUnlocked(true); }} />}
    </div>
  );
}