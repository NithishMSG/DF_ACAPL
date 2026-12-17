// The Admin screen (button near the date and time): create users and manage their level of access.
// Only shown to an admin ID, and the server (admin.js) checks the role again on every request.
import { useEffect, useState } from 'react';
import { getJSON, postJSON } from './util';
import { ROLE_TEXT } from './login';

const LEVELS = ['admin', 'full', 'viewer'];
const HELP = { admin: 'Everything, and can manage users', full: 'Can add, edit and delete projects', viewer: 'Can only view and download Excel' };
const EMPTY = { id: '', name: '', role: 'viewer', password: '', again: '' };

const Levels = (props) => <select {...props}>{LEVELS.map((r) => <option key={r} value={r}>{ROLE_TEXT[r]}</option>)}</select>;

export default function AdminView({ me }) {
  const [users, setUsers] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [message, setMessage] = useState({ text: '' });
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(null); // { kind: 'password' | 'remove', id } : the row that is asking something
  const [password, setPassword] = useState('');
  const say = (text, bad) => setMessage({ text, bad });

  useEffect(() => { getJSON('/api/admin/users').then((d) => setUsers(d.users)).catch((err) => say('Could not load the users: ' + err.message, true)); }, []);

  // Sends one change; the answer is the fresh list.
  const send = async (url, body, done) => {
    setBusy(true);
    try {
      const data = await postJSON(url, body);
      setUsers(data.users); say(done);
      return true;
    } catch (err) { say(err.message, true); return false; } finally { setBusy(false); }
  };
  const close = () => { setAsk(null); setPassword(''); };
  const type = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const create = async (e) => {
    e.preventDefault();
    if (form.password !== form.again) return say('The two passwords are not the same.', true);
    const { again, ...user } = form;
    if (await send('/api/admin/add', user, `User "${form.id.trim()}" was created.`)) setForm(EMPTY);
  };
  const savePassword = async (e) => {
    e.preventDefault();
    if (await send('/api/admin/password', { id: ask.id, password }, `Password of "${ask.id}" was changed.`)) close();
  };
  const remove = async () => { if (await send('/api/admin/remove', { id: ask.id }, `User "${ask.id}" was removed.`)) close(); };

  return (
    <div className="entry admin-view" id="admin-view">
      <section className="entry-card">
        <h3>Create a user</h3>
        <form className="admin-new" onSubmit={create} autoComplete="off">
          <label className="entry-field">User ID *<input id="admin-id" value={form.id} onChange={type('id')} maxLength={32} spellCheck={false} autoComplete="off" required /></label>
          <label className="entry-field">Full name<input id="admin-name" value={form.name} onChange={type('name')} maxLength={60} autoComplete="off" /></label>
          <label className="entry-field">Level of access<Levels id="admin-role" value={form.role} onChange={type('role')} /></label>
          <label className="entry-field">Password *<input id="admin-password" type="password" value={form.password} onChange={type('password')} minLength={8} maxLength={200} autoComplete="new-password" required /></label>
          <label className="entry-field">Type it again *<input id="admin-again" type="password" value={form.again} onChange={type('again')} maxLength={200} autoComplete="new-password" required /></label>
          <button id="admin-create" className="btn" type="submit" disabled={busy}>Create user</button>
        </form>
        <p className="entry-hint">{ROLE_TEXT[form.role]}: {HELP[form.role]}. The password needs at least 8 characters.</p>
      </section>
      <section className="entry-card admin-list">
        <h3>Users{users ? ` (${users.length})` : ''}</h3>
        <p id="admin-msg" role="status" className={message.bad ? 'error' : ''}>{message.text}</p>
        {!users ? (!message.bad && <p>Loading...</p>) : (
          <div className="admin-scroll">
            <table className="admin-table">
              <thead><tr><th>User ID</th><th>Name</th><th>Level of access</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className={u.active ? undefined : 'off'}>
                    <td><strong>{u.id}</strong>{u.me && <small> (you)</small>}</td>
                    <td>{u.name}</td>
                    <td><Levels aria-label={'Level of ' + u.id} value={u.role} disabled={busy || u.me} onChange={(e) => send('/api/admin/update', { id: u.id, role: e.target.value }, `"${u.id}" is now: ${ROLE_TEXT[e.target.value]}.`)} /></td>
                    <td><span className={'admin-state' + (u.active ? ' on' : '')}>{u.active ? 'Active' : 'Disabled'}</span></td>
                    <td>
                      {ask && ask.id === u.id && ask.kind === 'password' ? (
                        <form className="admin-ask" onSubmit={savePassword}>
                          <input type="password" aria-label={'New password for ' + u.id} placeholder="New password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} maxLength={200} autoComplete="new-password" autoFocus required />
                          <button type="submit" className="btn" disabled={busy}>Save</button>
                          <button type="button" className="btn btn-light" onClick={close}>Cancel</button>
                        </form>
                      ) : ask && ask.id === u.id ? (
                        <div className="admin-ask">
                          <span>Remove "{u.id}" for good?</span>
                          <button type="button" className="btn btn-delete-yes" disabled={busy} onClick={remove}>Yes, remove</button>
                          <button type="button" className="btn btn-light" autoFocus onClick={close}>No</button>
                        </div>
                      ) : (
                        <div className="admin-ask">
                          {!u.me && <button type="button" className="btn btn-light" disabled={busy} onClick={() => { setPassword(''); setAsk({ kind: 'password', id: u.id }); }}>Reset password</button>}
                          {u.me && <small>Change your password from your name button</small>}
                          {!u.me && <button type="button" className="btn btn-light" disabled={busy} onClick={() => send('/api/admin/update', { id: u.id, active: !u.active }, `"${u.id}" is now ${u.active ? 'disabled' : 'active'}.`)}>{u.active ? 'Disable' : 'Enable'}</button>}
                          {!u.me && <button type="button" className="btn btn-delete" disabled={busy} onClick={() => { setPassword(''); setAsk({ kind: 'remove', id: u.id }); }}>Remove</button>}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="entry-hint">Logged in as {me.name}. You cannot change your own level, disable or remove yourself.</p>
      </section>
    </div>
  );
}
