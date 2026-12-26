// The Home page: a banner and one block for every tab. Clicking a block opens that tab.
// (The Filters column belongs to Projects and Charts only, so it is not here: it comes in with those two tabs.)

const MODULES = [
  { key: 'projects', title: 'Projects', tone: 'blue', icon: ['M4 5h16v14H4z', 'M4 10h16', 'M10 5v14'],
    text: 'Browse, search and filter every project, open the details of one, and download the table as Excel.' },
  { key: 'charts', title: 'Charts', tone: 'orange', icon: ['M5 20V10', 'M12 20V4', 'M19 20v-7'],
    text: 'Monthly manager performance, PO expiry by month and projects by segment, all in one view.' },
  { key: 'entry', title: 'Entry', tone: 'green', icon: ['M4 20h4L19 9l-4-4L4 16z', 'M13.5 6.5l4 4'], needsLogin: true,
    text: 'Add a new project, or edit and delete an existing one. Needs a full-access login.' },
  { key: 'custom', title: 'Custom', tone: 'violet', icon: ['M5 5h14v10H10l-5 4z'],
    text: 'Ask for any report in plain words, refine it in the chat and download it as Excel.' },
];

const Arrow = () => <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg>;

// A little stack of layers, drawn in SVG, for the right side of the banner.
function Art() {
  const layer = (y, fill, top) => (
    <g transform={`translate(0 ${y})`}>
      <polygon points="160,40 232,76 160,112 88,76" fill={fill} />
      <polygon points="88,76 160,112 160,124 88,88" fill="#2a47ad" opacity="0.9" />
      <polygon points="232,76 160,112 160,124 232,88" fill="#1b2f80" opacity="0.9" />
      {top && <polygon points="160,56 196,76 160,96 124,76" fill="#ffffff" opacity="0.92" />}
    </g>
  );
  return (
    <svg className="home-art" viewBox="0 0 320 220" aria-hidden="true">
      <ellipse cx="160" cy="112" rx="150" ry="64" fill="none" stroke="#ffffff" strokeOpacity="0.28" />
      <ellipse cx="160" cy="112" rx="118" ry="46" fill="none" stroke="#ffffff" strokeOpacity="0.2" transform="rotate(-14 160 112)" />
      {layer(64, '#4b6fe0')}
      {layer(34, '#6f8cf0')}
      {layer(4, '#93abff', true)}
      <g stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" opacity="0.85">
        <path d="M262 52v10M257 57h10" /><path d="M54 150v8M50 154h8" /><path d="M250 150v8M246 154h8" />
      </g>
      <g fill="#ffffff"><circle cx="40" cy="96" r="2.4" opacity="0.8" /><circle cx="286" cy="98" r="2.4" opacity="0.8" /><circle cx="120" cy="22" r="2" opacity="0.6" /></g>
    </svg>
  );
}

export default function HomeView({ active, user, canEdit, onOpen }) {
  const first = user && user.name ? String(user.name).trim().split(/\s+/)[0] : '';
  const explore = () => { const box = document.getElementById('home-modules'); if (box) box.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  return (
    <div className={'home' + (active ? '' : ' hidden')} id="home-view">
      <div className="home-inner">
        <section className="home-hero" aria-label="Welcome">
          <div className="home-hero-text">
            <span className="home-chip">{first ? 'Welcome, ' + first : 'Project data workspace'}</span>
            <h2>Your project data,<br />in one place.</h2>
            <p>From the project list to charts and reports, find the tool you need and open it with one click.</p>
            <button type="button" className="home-cta" onClick={explore}>Explore modules <Arrow /></button>
          </div>
          <Art />
        </section>

        <div className="home-head" id="home-modules">
          <div>
            <h3>Workspace modules</h3>
            <p>Choose a module to get started.</p>
          </div>
          <span className="home-count">{MODULES.length} modules</span>
        </div>

        <div className="home-grid">
          {MODULES.map((m) => (
            <button key={m.key} type="button" id={'home-' + m.key} className={'home-card tone-' + m.tone} onClick={() => onOpen(m.key)}>
              <span className="home-ico" aria-hidden="true"><svg viewBox="0 0 24 24">{m.icon.map((d) => <path key={d} d={d} />)}</svg></span>
              {m.needsLogin && !canEdit && <span className="home-lock">Login needed</span>}
              <h4>{m.title}</h4>
              <p>{m.text}</p>
              <span className="home-open">Open module <Arrow /></span>
            </button>
          ))}
        </div>

        <footer className="home-foot"><span>Adarsha Insight</span><span>Home</span></footer>
      </div>
    </div>
  );
}