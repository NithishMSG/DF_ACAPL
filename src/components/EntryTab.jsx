// The Entry tab: password lock and the add / edit / delete form.
// Same boxes, ids and class names as before, so app.js and style.css keep working unchanged.
export default function EntryTab() {
  return (
    <>
      {/* The Entry tab: add, edit and delete projects (app.js builds the form boxes) */}
      <div className="entry hidden" id="entry-view">
        {/* Shown first: the Entry tab asks for the password */}
        <section id="entry-lock" className="entry-card entry-lock">
          <h3>Entry is locked</h3>
          <p className="entry-hint">Enter the password to add, edit or delete projects.</p>
          <p id="entry-lock-msg" role="status"></p>
          <div className="entry-find">
            <label className="entry-field">Password
              <input type="password" id="entry-password" autoComplete="current-password" />
            </label>
            <button id="entry-unlock" className="btn" type="button">Unlock</button>
          </div>
        </section>
    
        {/* Shown after the right password is typed */}
        <div id="entry-content" className="entry-content hidden">
        <section className="entry-card">
          <h3>Find a project to edit or delete</h3>
          <div className="entry-find">
            <label className="entry-field">Year <select id="entry-year"></select></label>
            <label className="entry-field">ACA Ref No
              <input id="entry-ref" list="entry-refs" placeholder="Type or pick an ACA Ref No" autoComplete="off" />
            </label>
            <datalist id="entry-refs"></datalist>
            <button id="entry-load" className="btn" type="button">Load project</button>
          </div>
        </section>
    
        <section className="entry-card entry-form">
          <h3 id="entry-form-title">New project</h3>
          <p className="entry-hint">Fill in the boxes and click Add project. Boxes marked * must be filled.</p>
          <p id="entry-msg" role="status"></p>
          <div id="entry-fields" className="entry-grid"></div>
          <div className="entry-actions">
            <button id="entry-add" className="btn" type="button">Add project</button>
            <button id="entry-update" className="btn hidden" type="button">Update project</button>
            <button id="entry-delete" className="btn btn-delete hidden" type="button">Delete project</button>
            <button id="entry-clear" className="btn" type="button">New / clear form</button>
            <button id="entry-lockbtn" className="btn btn-lock" type="button">Lock Entry</button>
          </div>
        </section>
        </div>
      </div>
    </>
  );
}
