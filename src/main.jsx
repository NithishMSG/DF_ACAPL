// The starting point of the React app: header, tabs, and the three screens.
import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getJSON } from './util';
import ProjectsView from './projects';
import EntryView from './entry';
import CustomView from './custom';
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

const TABS = [['projects', 'Projects'], ['charts', 'Charts'], ['entry', 'Entry'], ['custom', 'Custom']];
// A small line icon in front of each tab name (the tab's accessible name stays the plain word).
const TAB_ICONS = {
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
  const [tab, setTab] = useState('projects');
  const [dataVersion, setDataVersion] = useState(0); // goes up after Entry changes: the table reloads
  const [pendingEdit, setPendingEdit] = useState(null); // the project to open in Entry ("Edit" button)
  const top = useRef(null);

  useEffect(() => {
    getJSON('/api/config').then(setSettings).catch((err) => setProblem('Could not reach the server: ' + err.message));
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
          <div className="brand">
            <img src="app-logo.svg" alt="Adarsha logo" className="logo" />
            <div className="brand-text">
              <h2 className="page-title">Adarsha Insight</h2>
              <h1 className="company">Adarsha Control and Automation Limited</h1>
            </div>
          </div>
          <nav className="tabs">
            <div className="tab-buttons" role="tablist">
              {TABS.map(([key, label]) => (
                <button key={key} id={'tab-' + key} className={'tab' + (tab === key ? ' active' : '')} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}><TabIcon name={key} />{label}</button>
              ))}
            </div>
          </nav>
          <Clock />
        </header>
      </div>
      {!settings && <p className={'boot' + (problem ? ' error' : '')} role="status">{problem || 'Loading...'}</p>}
      {settings && (
        <>
          {/* All three stay in place (only hidden), so filters, the form and the chat are kept when you switch tabs */}
          <ProjectsView settings={settings} active={tab === 'projects' || tab === 'charts'} view={tab === 'charts' ? 'charts' : 'projects'} dataVersion={dataVersion} onEdit={edit} />
          <EntryView settings={settings} active={tab === 'entry'} onChanged={changed} pending={pendingEdit} onPendingDone={pendingDone} />
          <CustomView active={tab === 'custom'} />
        </>
      )}
    </>
  );
}

setupHoverTips(); // full-text popup for any text that is cut with "..."
createRoot(document.getElementById('root')).render(<App />);