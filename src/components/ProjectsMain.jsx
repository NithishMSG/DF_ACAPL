// The projects table, details panel, search row and the three panels under the table.
// Same boxes, ids and class names as before, so app.js and style.css keep working unchanged.
export default function ProjectsMain() {
  return (
    <>
      <main>
    
        <div className="layout">
          {/* The projects table */}
          <section className="table-wrap">
            <table id="projects">
              <colgroup></colgroup>
              <thead></thead>
              <tbody></tbody>
              <tfoot></tfoot>
            </table>
          </section>
    
          {/* Details of the clicked project (hidden until a row is clicked) */}
          <aside id="details" className="details hidden">
            <div className="details-head">
              <h2 id="details-title">Project details</h2>
              <div className="details-tools">
                <button id="details-edit" className="btn details-edit" type="button">Edit</button>
                <button id="details-close" type="button" aria-label="Close details">&times;</button>
              </div>
            </div>
            <div id="details-body"></div>
            <div className="details-foot">
              <button id="details-download" className="btn" type="button" title="Download this project (Excel)" aria-label="Download this project (Excel)">
                <svg className="dl-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11"/><path d="M7.5 10.5 12 15l4.5-4.5"/><path d="M5 19.5h14"/></svg>
                <span>Download</span>
              </button>
              <span id="details-download-msg" role="status"></span>
            </div>
          </aside>
        </div>
    
        {/* The message under the table, e.g. "Showing 10 projects..." */}
        <div className="status-row">
          <button id="table-download" className="btn" type="button" title="Download the table (Excel)" aria-label="Download the table (Excel)">
            <svg className="dl-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11"/><path d="M7.5 10.5 12 15l4.5-4.5"/><path d="M5 19.5h14"/></svg>
                <span>Download</span>
          </button>
          <input id="table-search" className="table-search" type="search" placeholder="Search in the table..." autoComplete="off" maxLength="100" aria-label="Search the text of the table below" title="Type any word or number to show only the matching rows. Several words must all match." />
          <p id="status" role="status">Loading...</p>
        </div>
    
        {/* Two panels under the table: status chart (left) and PO expiry dates (right) */}
        <div className="panels">
          {/* 1) PO expiry: pick a year, see how many POs expire in each month */}
          <section className="panel">
            <h3 className="month-head">
              <span>PO Expiry in</span>
              <select id="expiry-year" aria-label="Year of PO expiry"></select>
            </h3>
            <p className="chart-for">Completed and cancelled projects are not counted.</p>
            <div id="month-list" className="month-list"></div>
          </section>
          {/* 2) Procurement status chart */}
          <section className="panel">
            <h3>Procurement Status</h3>
            <p id="chart-for" className="chart-for"></p>
            <div id="status-chart" className="chart"></div>
          </section>
          {/* 3) Pie chart (sample data for now) */}
          <section className="panel">
            <h3>Pie Chart</h3>
            <p className="chart-for">Sample data. The real data will be added later.</p>
            <div id="pie-chart" className="pie"></div>
          </section>
        </div>
      </main>
    </>
  );
}
