// The Custom tab: the report chat box.
// Same boxes, ids and class names as before, so app.js and style.css keep working unchanged.
export default function CustomTab() {
  return (
    <>
      {/* The Custom tab: a chat box. Type the columns and conditions you want; the answer is a report with just those columns */}
      <div className="custom hidden" id="custom-view">
        <section className="custom-card">
          <h3>Custom report</h3>
          <p className="entry-hint">Say which columns you want and which projects, for example: <em>customer, value and billed of Tata</em>. No columns named = the main table columns.</p>
          <div id="custom-chat" className="chat" role="log" aria-live="polite"></div>
          <form id="custom-form" className="chat-form" autoComplete="off">
            <input id="custom-input" type="text" maxLength="500" placeholder="Example: incharge and unbilled value expiring next month" aria-label="Describe the report you want" />
            <button id="custom-send" className="btn" type="submit">Send</button>
            <button id="custom-clear" className="btn btn-light" type="button" title="Remove the messages on this page">Clear chat</button>
          </form>
        </section>
      </div>
    </>
  );
}
