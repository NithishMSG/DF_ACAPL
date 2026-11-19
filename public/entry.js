// ---------- Entry tab: add, change and delete projects ----------
(function () {
  const $ = (id) => document.getElementById(id);
  const E = { key: '', unlocked: false, mode: 'new', originalRef: '', columns: {}, pending: null };

  const page = document.querySelector('.page');
  const entryPage = $('entry');

  // ----- Tabs -----
  function showTab(name) {
    const entry = name === 'entry';
    page.classList.toggle('hidden', entry);
    entryPage.classList.toggle('hidden', !entry);
    $('tab-projects').classList.toggle('active', !entry);
    $('tab-entry').classList.toggle('active', entry);
    if (entry) checkStatus();
  }
  $('tab-projects').addEventListener('click', () => showTab('projects'));
  $('tab-entry').addEventListener('click', () => showTab('entry'));

  function message(text, isError) {
    const box = $('entry-msg');
    box.textContent = text || '';
    box.className = isError ? 'error' : '';
  }

  // ----- Talking to the server (always sends the entry password) -----
  async function call(path, body) {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-entry-key': E.key },
      body: JSON.stringify(body || {}),
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401 || response.status === 429) lock(data.error);
    if (response.status === 429 && data.retryAfter) startCountdown(data.retryAfter);
    if (!response.ok) throw new Error(data.error || 'Request failed');
    return data;
  }

  // ----- Lock / unlock -----
  function lock(text) {
    E.unlocked = false;
    E.key = '';
    $('entry-body').classList.add('hidden');
    $('entry-lock').classList.remove('hidden');
    $('entry-lock-hint').textContent = text || 'Enter the entry password to add, change or delete projects.';
  }

  // After too many wrong passwords: a countdown in seconds; the password box stays disabled.
  let countdown = null;
  function startCountdown(seconds) {
    clearInterval(countdown);
    let left = Math.max(1, Math.round(seconds));
    $('entry-pass').disabled = true;
    $('entry-unlock').disabled = true;
    const show = () => {
      $('entry-lock-hint').textContent = `Too many wrong passwords. Try again in ${left} second${left === 1 ? '' : 's'}.`;
    };
    show();
    countdown = setInterval(() => {
      left -= 1;
      if (left <= 0) {
        clearInterval(countdown);
        countdown = null;
        $('entry-pass').disabled = false;
        $('entry-unlock').disabled = false;
        $('entry-lock-hint').textContent = 'You can enter the password again.';
        $('entry-pass').focus();
      } else {
        show();
      }
    }, 1000);
  }

  async function checkStatus() {
    if (E.unlocked) return;
    try {
      const response = await fetch('/api/entry/status');
      const data = await response.json();
      if (!data.enabled) {
        $('entry-lock-hint').textContent = 'Entry is switched off. Add ENTRY_PASSWORD=your_password to the .env file, then restart the server.';
        $('entry-unlock').disabled = true;
        $('entry-pass').disabled = true;
      } else if (data.lockedFor > 0 && !countdown) {
        startCountdown(data.lockedFor); // still locked from earlier wrong passwords
      }
    } catch (err) { /* the server message appears when you press Unlock */ }
  }

  async function unlock() {
    E.key = $('entry-pass').value;
    try {
      await call('/api/entry/login');
    } catch (err) {
      E.key = '';
      if (!countdown) $('entry-lock-hint').textContent = err.message; // a countdown message takes priority
      return;
    }
    E.unlocked = true;
    $('entry-pass').value = '';
    $('entry-lock').classList.add('hidden');
    $('entry-body').classList.remove('hidden');
    const years = (settings && settings.years) || [];
    $('entry-year').innerHTML = '';
    years.forEach((y) => {
      const option = document.createElement('option');
      option.value = y;
      option.textContent = y;
      $('entry-year').appendChild(option);
    });
    message('');
    if (E.pending) {
      const { year, ref } = E.pending;
      E.pending = null;
      $('entry-year').value = year;
      $('entry-ref').value = ref;
      await loadProject();
    } else {
      await startNew();
    }
  }
  $('entry-unlock').addEventListener('click', unlock);
  $('entry-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') unlock(); });

  // ----- The form (built from the real columns of the chosen year's table) -----
  async function buildForm(year) {
    if (!E.columns[year]) E.columns[year] = (await call('/api/entry/columns', { year })).columns;
    const grid = $('entry-grid');
    grid.innerHTML = '';
    E.columns[year].forEach((c) => {
      const label = document.createElement('label');
      label.className = 'entry-field' + (c.kind === 'long' ? ' wide' : '');
      label.append(prettyLabel(c.name) + (c.required ? ' *' : ''));
      let input;
      if (c.kind === 'long') { input = document.createElement('textarea'); input.rows = 2; }
      else {
        input = document.createElement('input');
        input.type = { number: 'number', date: 'date', datetime: 'datetime-local' }[c.kind] || 'text';
        if (c.kind === 'number') input.step = 'any';
      }
      input.dataset.column = c.name;
      label.appendChild(input);
      grid.appendChild(label);
    });
  }

  function fillForm(record) {
    document.querySelectorAll('#entry-grid [data-column]').forEach((input) => {
      let v = record[input.dataset.column];
      v = v === null || v === undefined ? '' : String(v);
      if (input.type === 'date') v = v.slice(0, 10);
      if (input.type === 'datetime-local') v = v.replace(' ', 'T').slice(0, 16);
      input.value = v;
    });
  }

  function readForm() {
    const values = {};
    document.querySelectorAll('#entry-grid [data-column]').forEach((input) => {
      values[input.dataset.column] = input.value;
    });
    return values;
  }

  function setMode(mode, ref) {
    E.mode = mode;
    E.originalRef = ref || '';
    $('entry-title').textContent = mode === 'edit' ? 'Change project ' + ref : 'New project';
    $('entry-save').textContent = mode === 'edit' ? 'Update project' : 'Save new project';
    $('entry-delete').classList.toggle('hidden', mode !== 'edit');
  }

  async function startNew() {
    try {
      await buildForm($('entry-year').value);
      setMode('new');
      $('entry-ref').value = '';
    } catch (err) { message(err.message, true); }
  }

  async function loadProject() {
    const year = $('entry-year').value;
    const ref = $('entry-ref').value.trim();
    if (!ref) return message('Type the ACA Ref No to load.', true);
    try {
      const response = await fetch('/api/project?' + new URLSearchParams({ year, acaRef: ref }));
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Request failed');
      if (data.rows.length === 0) return message(`${ref} was not found in ${year}. Check the year and the spelling.`, true);
      if (data.rows.length > 1) return message(`${ref} appears ${data.rows.length} times in ${year}, so it cannot be changed from here. Fix the duplicate in MySQL first.`, true);
      await buildForm(year);
      fillForm(data.rows[0]);
      setMode('edit', data.rows[0][settings.columns.acaRef]);
      message(`Loaded ${ref}. Change the fields and press Update, or press Delete to remove it.`);
    } catch (err) { message(err.message, true); }
  }

  $('entry-year').addEventListener('change', startNew);
  $('entry-new').addEventListener('click', async () => { message(''); await startNew(); });
  $('entry-load').addEventListener('click', loadProject);
  $('entry-ref').addEventListener('keydown', (e) => { if (e.key === 'Enter') loadProject(); });

  // ----- Save (add or update) and Delete -----
  $('entry-save').addEventListener('click', async () => {
    const year = $('entry-year').value;
    try {
      if (E.mode === 'edit') {
        await call('/api/entry/update', { year, acaRef: E.originalRef, values: readForm() });
        message('Project updated.');
        setMode('edit', readForm()[settings.columns.acaRef].trim());
      } else {
        await call('/api/entry/insert', { year, values: readForm() });
        message('Project added. You can add another one.');
        await startNew();
      }
      if (typeof refresh === 'function') refresh(); // update the Projects tab
    } catch (err) { message(err.message, true); }
  });

  $('entry-delete').addEventListener('click', async () => {
    const year = $('entry-year').value;
    if (!window.confirm(`Delete project ${E.originalRef} from ${year}?\n\nThis cannot be undone.`)) return;
    try {
      await call('/api/entry/delete', { year, acaRef: E.originalRef });
      message(`Project ${E.originalRef} deleted.`);
      await startNew();
      if (typeof refresh === 'function') refresh();
    } catch (err) { message(err.message, true); }
  });

  // ----- "Edit" button in the project details box -----
  $('details-edit').addEventListener('click', () => {
    if (!lastClickedRow || !settings) return;
    const year = lastClickedRow[settings.columns.year];
    const ref = lastClickedRow[settings.columns.acaRef];
    showTab('entry');
    if (E.unlocked) {
      $('entry-year').value = year;
      $('entry-ref').value = ref;
      loadProject();
    } else {
      E.pending = { year, ref };
    }
  });
})();