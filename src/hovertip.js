// A hover popup for ANY text the page cuts short with "..." (column headings, filter boxes, summary cards, chips ...).
// Hover the cut text and the full text shows in a small box. Table cells have their own popup (table.jsx), so they are skipped here.
let tip = null;
let current = null;
let savedTitle = null;

function hide() {
  if (tip) tip.style.display = 'none';
  if (savedTitle) { savedTitle.el.setAttribute('title', savedTitle.text); savedTitle = null; } // give the normal title back
  current = null;
}

// The nearest element (the target itself or up to 3 parents) whose text is cut with "...".
function clipped(start) {
  let el = start;
  for (let i = 0; el && el !== document.body && i < 4; i++, el = el.parentElement) {
    if (el.closest('#projects tbody, #projects tfoot, .bubble, .hover-tip')) return null;
    if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow === 'ellipsis') return el;
  }
  return null;
}

function show(el) {
  const text = (el.getAttribute('data-full') || el.textContent || '').replace(/\s+/g, ' ').trim();
  if (!text) return;
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'hover-tip';
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
  }
  const holder = el.closest('[title]'); // the normal browser title would show a second popup on top of ours
  if (holder) { savedTitle = { el: holder, text: holder.getAttribute('title') }; holder.removeAttribute('title'); }
  tip.textContent = text;
  tip.style.display = 'block';
  const box = el.getBoundingClientRect();
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  const below = box.bottom + 6;
  tip.style.left = Math.min(Math.max(8, box.left), Math.max(8, window.innerWidth - w - 8)) + 'px';
  tip.style.top = (below + h > window.innerHeight ? Math.max(8, box.top - h - 6) : below) + 'px';
  current = el;
}

export function setupHoverTips() {
  document.addEventListener('mouseover', (e) => {
    const el = clipped(e.target);
    if (el === current) return;
    hide();
    if (el) show(el);
  });
  document.addEventListener('mouseout', (e) => { if (current && !current.contains(e.relatedTarget)) hide(); });
  document.addEventListener('mousedown', hide, true);
  document.addEventListener('scroll', hide, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
}
