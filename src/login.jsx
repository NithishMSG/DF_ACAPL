// The Login button at the right end of the header. Its box opens in the centre of the screen; the Log in button on the
// Entry page shows the same form inside the Entry card instead.
// Reading and Excel downloads need no login; only a full-access ID can use the Entry tab (the server checks this).
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { session, getJSON, postJSON, canWrite } from './util';

export const ROLE_TEXT = { admin: 'Admin', full: 'Full access', viewer: 'Read and export' };
const waitText = (s) => (s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} sec` : `${s} sec`);

const UserIcon = () => (
  <svg className="login-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.6" /><path d="M5 20c.8-3.6 3.7-5.6 7-5.6s6.2 2 7 5.6" /></svg>
);

function LoginForm({ onUser, onClose, notice }) {
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState(notice || '');
  const [bad, setBad] = useState(Boolean(notice));
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false); // the change-password screen of the login box
  const idBox = useRef(null);
  useEffect(() => { if (idBox.current) idBox.current.focus(); }, []);
  useEffect(() => { // still blocked after a page reload?
    getJSON('/api/lockstatus').then((d) => { if (d.retryAfter > 0) setWait(Math.ceil(d.retryAfter)); }).catch(() => {});
  }, []);
  useEffect(() => {
    if (!wait) return undefined;
    const t = setTimeout(() => { setWait(wait - 1); if (wait === 1) { setMessage('You can try again now.'); setBad(false); } }, 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const submit = async (e) => {
    e.preventDefault();
    if (busy || wait) return;
    if (!userId.trim() || !password) { setMessage('Type the user ID and the password.'); setBad(true); return; }
    setBusy(true);
    try {
      const data = await postJSON('/api/login', { userId: userId.trim(), password });
      session.set(data.token);
      setPassword('');
      onUser(data.user);
      onClose();
    } catch (err) {
      setPassword('');
      if (err.retryAfter) setWait(Math.ceil(err.retryAfter));
      else { setMessage(err.message); setBad(true); }
    }
    setBusy(false);
  };
  if (changing) {
    return <ChangePassword onBack={() => setChanging(false)} onDone={() => { setChanging(false); setMessage('Password changed. Log in with the new password.'); setBad(false); }} />;
  }
  return (
    <form className="login-form" onSubmit={submit}>
      <img className="login-logo" src="logo.png" alt="Adarsha" />
      <h3>Log in</h3>
      <p className={'login-msg' + (wait || bad ? ' error' : '')} role="status">{wait ? `Too many wrong passwords. Try again in ${waitText(wait)}.` : message}</p>
      <label className="login-field">User ID
        <input ref={idBox} id="login-id" type="text" autoComplete="username" spellCheck={false} maxLength={32} disabled={wait > 0} value={userId} onChange={(e) => setUserId(e.target.value)} />
      </label>
      <label className="login-field">Password
        <input id="login-password" type="password" autoComplete="current-password" maxLength={200} disabled={wait > 0} value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      <button id="login-submit" className="btn login-go" type="submit" disabled={busy || wait > 0}>{busy ? 'Checking...' : 'Log in'}</button>
      <button id="login-change" type="button" className="btn btn-light login-go login-second login-change" onClick={() => setChanging(true)}>Change password</button>
    </form>
  );
}

// The change-password form. Logged in (user given): old + new password. On the login box: the user ID is asked too.
function ChangePassword({ user, onBack, onDone }) {
  const [f, setF] = useState({ userId: '', oldPassword: '', newPassword: '', again: '' });
  const [message, setMessage] = useState({ text: '' });
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (f.newPassword !== f.again) { setMessage({ text: 'The two new passwords are not the same.', bad: true }); return; }
    setBusy(true);
    try {
      await postJSON('/api/password', { userId: f.userId.trim(), oldPassword: f.oldPassword, newPassword: f.newPassword });
      onDone();
    } catch (err) { setMessage({ text: err.message, bad: true }); setBusy(false); }
  };
  const box = (key, label, type, auto, focus) => (
    <label className="login-field">{label}
      <input id={'password-' + key} type={type} autoComplete={auto} spellCheck={false} maxLength={key === 'userId' ? 32 : 200} required autoFocus={focus} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
    </label>
  );
  return (
    <form className="login-form" onSubmit={submit}>
      <h3>Change password</h3>
      <p className={'login-msg' + (message.bad ? ' error' : '')} role="status">{message.text}</p>
      {!user && box('userId', 'User ID', 'text', 'username', true)}
      {box('oldPassword', 'Old password', 'password', 'current-password', Boolean(user))}
      {box('newPassword', 'New password (at least 8 characters)', 'password', 'new-password')}
      {box('again', 'Type the new password again', 'password', 'new-password')}
      <button id="password-save" className="btn login-go" type="submit" disabled={busy}>{busy ? 'Checking...' : 'Change password'}</button>
      <button type="button" className="btn btn-light login-go login-second" onClick={onBack}>Back</button>
    </form>
  );
}

// The logged-in box: who you are, and the change-password screen. It starts on the first page each time it is opened.
function Account({ user, onLogout }) {
  const [changing, setChanging] = useState(false);
  const [done, setDone] = useState('');
  if (changing) return <ChangePassword user={user} onBack={() => setChanging(false)} onDone={() => { setDone('Your password was changed.'); setChanging(false); }} />;
  return (
    <div className="login-me">
      <img className="login-logo" src="logo.png" alt="Adarsha" />
      <strong>{user.name}</strong>
      <span className={'login-role ' + user.role}>{ROLE_TEXT[user.role] || user.role}</span>
      <p className="login-hint">{user.role === 'admin' ? 'You can use every function, including Entry and Admin.' : canWrite(user) ? 'You can use every function, including Entry.' : 'Your ID can read and export. Entry needs a full-access ID.'}</p>
      <p className="login-msg" role="status">{done}</p>
      <button id="login-password-change" type="button" className="btn btn-light login-go login-second" onClick={() => { setDone(''); setChanging(true); }}>Change password</button>
      <button id="login-logout" type="button" className="btn login-go" onClick={onLogout}>Log out</button>
    </div>
  );
}

export default function LoginMenu({ user, open, setOpen, notice, onUser, onLogout }) {
  const root = useRef(null);
  const button = useRef(null);
  const pop = useRef(null);
  const [card, setCard] = useState(null); // the Entry card, when its own Log in button was pressed
  useEffect(() => {
    const pick = (e) => { if (e.target.closest('#entry-login')) setCard(document.getElementById('entry-lock')); };
    document.addEventListener('click', pick, true);
    return () => document.removeEventListener('click', pick, true);
  }, []);
  useEffect(() => { if (!open) setCard(null); }, [open]);
  const inCard = Boolean(card && card.isConnected);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (![root.current, inCard ? card : pop.current].some((n) => n && n.contains(e.target))) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') { setOpen(false); if (button.current) button.current.focus(); } };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open, card, inCard]);
  const close = () => setOpen(false);
  const cross = <button type="button" className="login-close" aria-label="Close" title="Close" onClick={close}>&times;</button>;
  const form = <LoginForm onUser={onUser} onClose={close} notice={notice} />;
  return (
    <div className="login-wrap" ref={root}>
      <button id="login-button" ref={button} type="button" className={'login-btn' + (user ? ' signed-in' : '')} aria-haspopup="dialog" aria-expanded={open}
        title={user ? `${user.name} (${ROLE_TEXT[user.role] || user.role})` : 'Log in to add, edit or delete projects'} onClick={() => setOpen(!open)}>
        <UserIcon />
        <span className="login-label">{user ? user.name : 'Log in'}</span>
      </button>
      {open && inCard && createPortal(<div className="login-inline">{cross}{form}</div>, card)}
      {open && !inCard && createPortal(
        <div className="login-back">
          <div className="login-pop" ref={pop} role="dialog" aria-modal="true" aria-label={user ? 'Your login' : 'Log in'}>
            {cross}
            {user ? <Account user={user} onLogout={() => { close(); onLogout(); }} /> : form}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}