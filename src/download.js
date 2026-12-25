// Excel downloads: the Save window (rename + browse) and the "Download Complete" card.
// Copied unchanged from the old app.js: it builds its own pop-up outside the React tree.
import { session } from './util'; // v66: the login token is sent with a download, so the activity log can name who downloaded
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// A safe file name: no characters Windows does not allow, always ends in .xlsx
function cleanFileName(text, fallback) {
  let base = String(text || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\.xlsx$/i, '').trim().replace(/[. ]+$/, '');
  if (!base) base = String(fallback || 'Adarsha_File').replace(/\.xlsx$/i, '');
  return base.slice(0, 120) + '.xlsx';
}

// Saves the file the normal browser way (into the Downloads folder) with the chosen name.
function saveToDownloads(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

// The "Download Complete" card: slides in at the bottom right, a green tick draws itself,
// a thin bar counts down, and the card slides away by itself after 5 seconds (or click it to close).
function showDownloadToast(info) {
  let stack = document.getElementById('toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'toast-stack';
    document.body.appendChild(stack);
  }
  const NS = 'http://www.w3.org/2000/svg';
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');

  const badge = document.createElement('div');
  badge.className = 'toast-badge';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 52 52');
  const circle = document.createElementNS(NS, 'circle');
  circle.setAttribute('cx', 26); circle.setAttribute('cy', 26); circle.setAttribute('r', 23);
  circle.setAttribute('class', 'toast-circle');
  const tick = document.createElementNS(NS, 'path');
  tick.setAttribute('d', 'M15 27 l8 8 l15 -17');
  tick.setAttribute('class', 'toast-tick');
  svg.append(circle, tick);
  badge.appendChild(svg);

  const text = document.createElement('div');
  text.className = 'toast-text';
  const head = document.createElement('strong');
  head.textContent = 'Download Complete';
  const file = document.createElement('span');
  file.className = 'toast-file';
  file.textContent = info.name;
  file.title = info.name;
  const where = document.createElement('small');
  where.textContent = info.where;
  text.append(head, file, where);

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'toast-close';
  close.setAttribute('aria-label', 'Close');
  close.textContent = '\u00d7';

  const bar = document.createElement('div');
  bar.className = 'toast-bar';

  toast.append(badge, text, close, bar);
  stack.appendChild(toast);

  let gone = false;
  const dismiss = () => {
    if (gone) return;
    gone = true;
    toast.classList.add('toast-out');
    setTimeout(() => toast.remove(), 400);
  };
  toast.addEventListener('click', dismiss);
  setTimeout(dismiss, 5000);
}

// The Save window. Resolves to { name, where } when the file was saved, false when the person cancelled.
function saveWithDialog(blob, suggested) {
  return new Promise((resolve) => {
    const canBrowse = typeof window.showSaveFilePicker === 'function';
    const opener = document.activeElement;
    const make = (tag, className, text) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text) node.textContent = text;
      return node;
    };

    const overlay = make('div', 'save-overlay');
    const card = make('div', 'save-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'save-title');
    const title = make('h3', '', 'Save the Excel file');
    title.id = 'save-title';
    title.style.marginBottom = '14px'; // room between the heading line and "File name"
    const label = make('label', 'save-field', 'File name');
    const row = make('div', 'save-name-row');
    const input = make('input');
    input.type = 'text';
    input.maxLength = 120;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.value = cleanFileName(suggested).replace(/\.xlsx$/i, '');
    row.append(input, make('span', 'save-ext', '.xlsx'));
    label.appendChild(row);
    const msg = make('p', 'save-msg');
    msg.setAttribute('role', 'status');
    const actions = make('div', 'save-actions');
    const browse = make('button', 'btn', 'Browse and save...');
    const quick = make('button', canBrowse ? 'btn btn-light' : 'btn', 'Save to Downloads');
    const cancel = make('button', 'btn btn-light', 'Cancel');
    [browse, quick, cancel].forEach((b) => { b.type = 'button'; });
    if (canBrowse) actions.appendChild(browse);
    actions.append(quick, cancel);
    card.append(title, label, msg, actions);
    overlay.appendChild(card);
    document.body.appendChild(overlay);

    const fullName = () => cleanFileName(input.value, suggested);
    const setMsg = (text, bad) => { msg.textContent = text; msg.classList.toggle('bad', !!bad); };
    const setBusy = (on) => { [input, browse, quick, cancel].forEach((n) => { n.disabled = on; }); };

    let closed = false;
    function finish(saved) { // saved = { name, where } or false
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      if (opener && typeof opener.focus === 'function') opener.focus();
      resolve(saved);
    }
    function onKey(e) { // runs before the page's other Esc / Tab handlers
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); return; }
      if (e.key !== 'Tab') return;
      const list = [input, ...(canBrowse ? [browse] : []), quick, cancel].filter((n) => !n.disabled);
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }

    quick.addEventListener('click', () => { const saved = fullName(); saveToDownloads(blob, saved); finish({ name: saved, where: 'Saved in your Downloads folder' }); });
    cancel.addEventListener('click', () => finish(false));
    browse.addEventListener('click', async () => {
      let handle;
      try { // the folder window of Windows: pick the folder, change the name if wanted
        handle = await window.showSaveFilePicker({
          suggestedName: fullName(),
          types: [{ description: 'Excel workbook', accept: { [XLSX_TYPE]: ['.xlsx'] } }],
        });
      } catch (err) {
        if (err && err.name === 'AbortError') return; // closed the folder window: stay here
        setMsg('Could not open the folder window: ' + (err && err.message), true);
        return;
      }
      try {
        setBusy(true);
        const writer = await handle.createWritable();
        await writer.write(blob);
        await writer.close();
        finish({ name: handle.name, where: 'Saved in the folder you chose' }); // the window closes at once; the card says it is done
      } catch (err) {
        setBusy(false);
        setMsg('Could not save the file: ' + (err && err.message), true);
      }
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); (canBrowse ? browse : quick).click(); } });
    document.addEventListener('keydown', onKey, true);
    input.focus();
    input.select();
  });
}

// v100: progress fill inside the Download button. The server does not report how far it is, so the bar
// creeps towards 90% while the file is prepared and jumps to 100% when the file has arrived.
function startProgress(button) {
  let percent = 8;
  const draw = () => button.style.setProperty('--dl', percent + '%');
  draw();
  button.classList.add('dl-progress');
  const timer = setInterval(() => { percent += (90 - percent) * 0.12; draw(); }, 200);
  return async (success) => {
    clearInterval(timer);
    if (success) { // let the full bar be seen for a moment
      percent = 100; draw();
      await new Promise((done) => setTimeout(done, 500));
    }
    button.classList.remove('dl-progress');
    button.style.removeProperty('--dl');
  };
}

export async function downloadExcel(url, fetchOptions, fallbackName, button, showError) {
  button.disabled = true;
  button.classList.add('busy'); // the icon bobs up and down while the file is being prepared
  showError('');
  const endProgress = startProgress(button);
  let blob = null;
  let name = fallbackName;
  let exportId = ''; // the server's number for this download; sent back once the file is really saved (the activity log)
  try {
    // the login token goes along, so the activity log can name the person who downloaded
    const headers = { ...(fetchOptions && fetchOptions.headers ? fetchOptions.headers : {}), ...(session.token ? { 'X-Entry-Token': session.token } : {}) };
    const response = await fetch(url, { ...fetchOptions, headers });
    if (!response.ok) {
      let message = 'The server does not have the download feature yet. Put the newest server.js and excel.js in the DF_ACAPL folder, then restart it.';
      try { message = (await response.json()).error || message; } catch (err) { /* an old server answers with a web page */ }
      throw new Error(message);
    }
    blob = await response.blob();
    exportId = response.headers.get('X-Export-Id') || '';
    const named = (response.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/);
    if (named) name = named[1];
  } catch (err) {
    showError('Could not download: ' + err.message);
  } finally {
    await endProgress(!!blob);
    button.disabled = false;
    button.classList.remove('busy');
  }
  if (!blob) return;
  try {
    const saved = await saveWithDialog(blob, name); // rename + choose the folder
    if (saved) {
      showDownloadToast(saved); // the window is gone: show the "Download Complete" card
      // Only now (saved, not cancelled, not failed) the server writes the download into the activity log.
      if (exportId) fetch('/api/export/done', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: exportId }) }).catch(() => {});
    }
  } catch (err) {
    showError('Could not save: ' + err.message);
  }
}