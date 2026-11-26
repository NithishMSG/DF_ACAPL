// The pinned top part: logo, company name, clock, page title and the three tabs.
// Same boxes, ids and class names as before, so app.js and style.css keep working unchanged.
export default function Header() {
  return (
    <>
      {/* Header, page heading and filters stay pinned at the top while you scroll */}
      <div className="sticky-top">
        <header className="top">
        <div className="top-left">
          <img src="logo.png" alt="Adarsha logo" className="logo" />
        </div>
        <h1 className="company">Adarsha Control and Automation Limited</h1>
        <div className="top-right">
          <div id="clock-date"></div>
          <div id="clock-time"></div>
        </div>
      </header>
        <h2 className="page-title">Project Details</h2>
        {/* Tabs: the project list, and the entry page for adding / editing / deleting */}
        <nav className="tabs">
          <div className="tab-buttons" role="tablist">
            <button id="tab-projects" className="tab active" type="button" role="tab" aria-selected="true">Projects</button>
            <button id="tab-entry" className="tab" type="button" role="tab" aria-selected="false">Entry</button>
            <button id="tab-custom" className="tab" type="button" role="tab" aria-selected="false">Custom</button>
          </div>
        </nav>
      </div>
    </>
  );
}
