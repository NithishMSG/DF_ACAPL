// Chart.js colours and drawing extras (copied from the old app.js).
import { statusColor } from './util';
export const hasChartJs = () => typeof window.Chart === 'function';
export const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const PIE_COLORS = ['#1e3a8a', '#ea580c', '#0d9488', '#d97706', '#6366f1', '#be185d', '#65a30d', '#64748b'];
// Colour for slice number i: the 8 set colours first, then new well-spaced colours for as many more as needed.
export const pieColor = (i) => (i < PIE_COLORS.length ? PIE_COLORS[i] : `hsl(${Math.round(((i - PIE_COLORS.length) * 137.508 + 20) % 360)}, 58%, ${42 + ((i - PIE_COLORS.length) % 3) * 8}%)`);
export const BAR_STAGGER = 80;
let ready = false;
export function setupChartJs(onFonts) {
  const font = () => { window.Chart.defaults.font.family = getComputedStyle(document.body).fontFamily; };
  if (!ready) { ready = true; font(); window.Chart.defaults.font.size = 12; window.Chart.defaults.color = '#0f172a'; }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { font(); onFonts(); });
}
export const TOOLTIP = { backgroundColor: '#1e293b', titleColor: '#ffffff', bodyColor: '#ffffff', footerColor: '#cbd5e1', padding: 9, cornerRadius: 6, boxPadding: 4 };
// Mixes a #rrggbb colour with white (0 = same colour, 1 = white); used for the light end of the bar gradients.
function lighten(hex, amount) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  const mix = (c) => Math.round(c + (255 - c) * amount);
  return `rgb(${mix((n >> 16) & 255)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
}
const roundBox = (ctx, x, y, w, h, r) => { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); };

// Each bar is a soft left-to-right gradient of its status colour.
export function statusFill(context) {
  const { chart, dataIndex } = context;
  const color = statusColor(chart.data.labels[dataIndex]);
  const area = chart.chartArea;
  if (!area) return color;
  const g = chart.ctx.createLinearGradient(area.left, 0, area.right, 0);
  g.addColorStop(0, lighten(color, 0.45));
  g.addColorStop(1, color);
  return g;
}

// One-colour version of statusFill: every bar is a soft left-to-right gradient of the same colour (used for the Segment bars).
export const segmentFill = (context) => {
  const { chart } = context;
  const area = chart.chartArea;
  if (!area) return '#1e3a8a';
  const g = chart.ctx.createLinearGradient(area.left, 0, area.right, 0);
  g.addColorStop(0, lighten('#1e3a8a', 0.45));
  g.addColorStop(1, '#1e3a8a');
  return g;
};

// A soft left-to-right gradient of any #rrggbb colour (bars of the Charts tab).
export const barFill = (hex) => (context) => {
  const area = context.chart.chartArea;
  if (!area) return hex;
  const g = context.chart.ctx.createLinearGradient(area.left, 0, area.right, 0);
  g.addColorStop(0, lighten(hex, 0.45));
  g.addColorStop(1, hex);
  return g;
};

// A pale rounded track behind every bar, so a short bar still shows how far it could go.
export const barTracks = {
  id: 'barTracks',
  beforeDatasetsDraw(chart) {
    const { ctx, chartArea } = chart;
    if (!chartArea) return;
    ctx.save();
    ctx.fillStyle = '#eef2f7';
    chart.getDatasetMeta(0).data.forEach((bar) => {
      const h = bar.height || 20;
      roundBox(ctx, chartArea.left, bar.y - h / 2, chartArea.right - chartArea.left, h, 6);
      ctx.fill();
    });
    ctx.restore();
  },
};

// Draws the project count (bold) and its share (grey) just after the end of each bar.
export const barValueLabels = {
  id: 'barValueLabels',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    chart.getDatasetMeta(0).data.forEach((bar, i) => {
      const n = chart.data.datasets[0].data[i];
      const pct = chart.$total ? Math.round((n / chart.$total) * 100) : 0;
      const x = bar.x + 8;
      ctx.font = '700 13px ' + window.Chart.defaults.font.family;
      ctx.fillStyle = '#0f172a';
      const text = chart.$fmt ? chart.$fmt(n) : String(n); // chart.$fmt: own text for the number (for example the amount in rupees)
      const width = ctx.measureText(text).width; // measured with the bold font, before the font changes
      ctx.fillText(text, x, bar.y);
      ctx.font = '500 11px ' + window.Chart.defaults.font.family;
      ctx.fillStyle = '#64748b';
      ctx.fillText(pct + '%', x + width + 6, bar.y);
    });
    ctx.restore();
  },
};

// Pie extras: a soft shadow under the slices, and the percentage written inside each slice that is big enough.
export const pieShadow = {
  id: 'pieShadow',
  beforeDatasetDraw(chart, args) { if (args.index !== 0) return; chart.ctx.save(); chart.ctx.shadowColor = 'rgba(15, 23, 42, 0.28)'; chart.ctx.shadowBlur = 10; chart.ctx.shadowOffsetY = 4; },
  afterDatasetDraw(chart, args) { if (args.index === 0) chart.ctx.restore(); },
};
export const pieLabels = {
  id: 'pieLabels',
  afterDatasetsDraw(chart) {
    const data = chart.data.datasets[0].data;
    const total = data.reduce((a, b) => a + b, 0);
    if (!total) return;
    const { ctx } = chart;
    ctx.save();
    ctx.font = '700 12px ' + window.Chart.defaults.font.family;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 3;
    chart.getDatasetMeta(0).data.forEach((arc, i) => {
      if (data[i] / total < 0.12) return;
      const p = arc.tooltipPosition();
      ctx.fillText(Math.round((data[i] / total) * 100) + '%', p.x, p.y);
    });
    ctx.restore();
  },
};

// Doughnut: a big number and a small word in the hole (chart.$center = { big, small }).
export const centerText = {
  id: 'centerText',
  afterDraw(chart) {
    const c = chart.$center;
    if (!c || !chart.chartArea) return;
    const { left, right, top, bottom } = chart.chartArea;
    const x = (left + right) / 2;
    const y = (top + bottom) / 2;
    const { ctx } = chart;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0f172a';
    ctx.font = '700 26px ' + window.Chart.defaults.font.family;
    ctx.fillText(c.big, x, y - 8);
    ctx.fillStyle = '#64748b';
    ctx.font = '500 12px ' + window.Chart.defaults.font.family;
    ctx.fillText(c.small, x, y + 14);
    ctx.restore();
  },
};

// Stacked horizontal bars: the total (bold) and a grey note just after the end of each stack (chart.$ends = [{ main, sub }]).
export const stackEnds = {
  id: 'stackEnds',
  afterDatasetsDraw(chart) {
    const ends = chart.$ends;
    if (!ends) return;
    const { ctx } = chart;
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const last = chart.data.datasets.length - 1;
    chart.getDatasetMeta(last).data.forEach((bar, i) => {
      if (!ends[i]) return;
      const x = bar.x + 8;
      ctx.font = '700 12.5px ' + window.Chart.defaults.font.family;
      ctx.fillStyle = '#0f172a';
      ctx.fillText(ends[i].main, x, bar.y - 6);
      ctx.font = '500 11px ' + window.Chart.defaults.font.family;
      ctx.fillStyle = '#64748b';
      ctx.fillText(ends[i].sub, x, bar.y + 7);
    });
    ctx.restore();
  },
};
