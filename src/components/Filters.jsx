// The filter column on the left.
// Same boxes, ids and class names as before, so app.js and style.css keep working unchanged.
export default function Filters() {
  return (
    <>
        {/* The filters, stacked in a column on the left (app.js builds the dropdown panels) */}
          <section className="filters">
            <h3 className="filters-title">
              <svg className="filter-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 5h17l-6.5 7.8V19l-4 2v-8.2z"/></svg>
              <span>Filters</span>
            </h3>
            <div className="filter">
              <span className="filter-label">ACA Ref No</span>
              <div className="ms" id="acaRef"></div>
            </div>
            <div className="filter">
              <span className="filter-label">Year</span>
              <div className="ms" id="year"></div>
            </div>
            <div className="filter">
              <span className="filter-label">Project Incharge</span>
              <div className="ms" id="incharge"></div>
            </div>
            <div className="filter">
              <span className="filter-label">Customer</span>
              <div className="ms" id="customer"></div>
            </div>
            <div className="filter">
              <span className="filter-label">Procurement Status</span>
              <div className="ms" id="procStatus"></div>
            </div>
            <div className="filter">
              <span className="filter-label">Amount (INR)</span>
              <select id="amountColumn" className="filter-select" aria-label="Which amount column"></select>
              <div className="amount-row">
                <input type="number" id="amountMin" min="0" step="any" placeholder="From" aria-label="Amount from" />
                <input type="number" id="amountMax" min="0" step="any" placeholder="To" aria-label="Amount to" />
              </div>
            </div>
            <div className="filter">
              <span className="filter-label">PO Expiry Date</span>
              <div className="range">
                <input type="date" id="expiryFrom" aria-label="PO expiry from" />
                <span>to</span>
                <input type="date" id="expiryTo" aria-label="PO expiry to" />
              </div>
            </div>
            <button id="reset" className="btn" type="button">Reset filters</button>
          </section>
    </>
  );
}
