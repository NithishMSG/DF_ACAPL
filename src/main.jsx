// The starting point of the React app: header, tabs, and the screens (Home, Projects / Charts, Entry, Custom, Admin).
import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getJSON, postJSON, session, canWrite } from './util';
import LoginMenu from './login';
import HomeView from './home';
import ProjectsView from './projects';
import EntryView from './entry';
import CustomView from './custom';
import AdminView from './admin';
import { setupHoverTips } from './hovertip';

// Its own component, so the ticking clock redraws only itself.
function Clock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  return (
    <div className="top-right">
      <div id="clock-date">{now.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}</div>
      <div id="clock-time">{now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}</div>
    </div>
  );
}

const TABS = [['home', 'Home'], ['projects', 'Projects'], ['charts', 'Charts'], ['entry', 'Entry'], ['custom', 'Custom']];
// A small line icon in front of each tab name (the tab's accessible name stays the plain word).
const TAB_ICONS = {
  home: ['M4 11l8-7 8 7', 'M6 10v10h12V10', 'M10 20v-6h4v6'],
  projects: ['M4 5h16v14H4z', 'M4 10h16', 'M10 5v14'],
  charts: ['M5 20V10', 'M12 20V4', 'M19 20v-7'],
  entry: ['M4 20h4L19 9l-4-4L4 16z', 'M13.5 6.5l4 4'],
  custom: ['M5 5h14v10H10l-5 4z'],
};
const TabIcon = ({ name }) => (
  <svg className="tab-icon" viewBox="0 0 24 24" aria-hidden="true">{TAB_ICONS[name].map((d) => <path key={d} d={d} />)}</svg>
);

function App() {
  const [settings, setSettings] = useState(null);
  const [problem, setProblem] = useState('');
  const [tab, setTab] = useState('home'); // the app opens on the Home page (blocks for every tab)
  const [dataVersion, setDataVersion] = useState(0); // goes up after Entry changes: the table reloads
  const [pendingEdit, setPendingEdit] = useState(null); // the project to open in Entry ("Edit" button)
  const [user, setUser] = useState(null); // the signed-in person { id, name, role }, or null (read and export only)
  const [loginOpen, setLoginOpen] = useState(false);
  const [notice, setNotice] = useState(''); // why the login ended ("no activity for a while")
  const top = useRef(null);
  const canEdit = canWrite(user);
  const isAdmin = Boolean(user && user.role === 'admin'); // shows the Admin button; the server checks the role again

  useEffect(() => {
    getJSON('/api/config').then(setSettings).catch((err) => setProblem('Could not reach the server: ' + err.message));
  }, []);

  // A login kept from before a page reload (same browser tab): ask the server who it is.
  useEffect(() => {
    if (!session.token) return;
    getJSON('/api/me').then((d) => { if (d.user) setUser(d.user); else session.set(''); }).catch(() => {});
  }, []);
  // The server says the login ended (30 minutes unused, or the ID was disabled).
  useEffect(() => {
    session.onLocked = (text) => { session.set(''); setUser(null); setPendingEdit(null); setNotice(text); };
    return () => { session.onLocked = null; };
  }, []);
  // Opening the Entry tab checks that the login is still good (ID disabled, server restarted, 30 minutes unused),
  // so a person is not surprised only when pressing Save.
  useEffect(() => {
    if ((tab !== 'entry' && tab !== 'admin') || !session.token) return;
    getJSON('/api/me').then((d) => {
      if (d.user) setUser(d.user);
      else if (session.onLocked) session.onLocked('You were logged out (no activity for a while). Please log in again.');
    }).catch(() => {});
  }, [tab]);
  // Logged out, or no longer an admin: leave the Admin screen.
  useEffect(() => { if (tab === 'admin' && !isAdmin) setTab('home'); }, [tab, isAdmin]);
  const onUser = useCallback((u) => { setUser(u); setNotice(''); }, []);
  const logout = useCallback(async () => {
    try { await postJSON('/api/logout', {}); } catch (err) { /* logging out of this page is what matters */ }
    session.set(''); setUser(null); setPendingEdit(null); setNotice('');
  }, []);

  // The height of the pinned header, used by style.css to fit the page to the window.
  useLayoutEffect(() => {
    const measure = () => document.documentElement.style.setProperty('--top-h', top.current.offsetHeight + 'px');
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(top.current);
    return () => watch.disconnect();
  }, []);

  const changed = useCallback(() => setDataVersion((v) => v + 1), []);
  const pendingDone = useCallback(() => setPendingEdit(null), []);
  const edit = useCallback((target) => { setPendingEdit(target); setTab('entry'); }, []);

  return (
    <>
      <div className="sticky-top" ref={top}>
        <header className="top">
          <div className="brand" role="button" tabIndex={0} title="Go to Home" style={{ cursor: 'pointer' }} onClick={() => setTab('home')}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setTab('home'); } }}>
            <img src="app-logo-sm.svg" alt="Adarsha logo" className="logo" width="44" height="44" />
            <div className="brand-text" style={{ marginLeft: -16 }}>{/* gap between the logo and "Insight": a number closer to 0 = wider */}
              <h2 className="page-title">Adarsha Insight</h2>
            </div>
          </div>
          <nav className="tabs">
            <div className="tab-buttons" role="tablist">
              {TABS.map(([key, label]) => (
                <button key={key} id={'tab-' + key} className={'tab' + (tab === key ? ' active' : '')} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}><TabIcon name={key} />{label}</button>
              ))}
            </div>
          </nav>
          <div className="top-end">
            {isAdmin && (
              <button id="admin-button" type="button" className={'admin-btn' + (tab === 'admin' ? ' active' : '')} aria-pressed={tab === 'admin'} title="Create and manage users" onClick={() => setTab('admin')}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z" /><path d="m9 12 2.2 2.2L15.5 10" /></svg>
                <span>Admin</span>
              </button>
            )}
            <Clock />
            <LoginMenu user={user} open={loginOpen} setOpen={setLoginOpen} notice={notice} onUser={onUser} onLogout={logout} />
          </div>
        </header>
      </div>
      {!settings && <p className={'boot' + (problem ? ' error' : '')} role="status">{problem || 'Loading...'}</p>}
      {settings && (
        <>
          {/* All screens stay in place (only hidden), so filters, the form and the chat are kept when you switch tabs.
              Home has no Filters column: it belongs to Projects and Charts and comes in together with them. */}
          <HomeView active={tab === 'home'} user={user} canEdit={canEdit} onOpen={setTab} />
          <ProjectsView settings={settings} active={tab === 'projects' || tab === 'charts'} view={tab === 'charts' ? 'charts' : 'projects'} dataVersion={dataVersion} onEdit={edit} canEdit={canEdit} />
          <EntryView settings={settings} active={tab === 'entry'} user={user} notice={notice} onLogin={() => setLoginOpen(true)} onLogout={logout} onChanged={changed} pending={pendingEdit} onPendingDone={pendingDone} />
          <CustomView active={tab === 'custom'} />
          {/* built only while it is open, so the list is always fresh and nothing typed stays behind */}
          {isAdmin && tab === 'admin' && <AdminView me={user} />}
        </>
      )}
    </>
  );
}

document.title = 'Adarsha Insight'; // the app name: browser tab, window and "Install app"
setupHoverTips(); // full-text popup for any text that is cut with "..."
createRoot(document.getElementById('root')).render(<App />);