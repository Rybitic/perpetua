import type { Report } from './lib/engine';
import { date, num, pct, usd } from './lib/fmt';
/** Draws a shareable PNG. Dollar amounts are optional and off by default. */
export async function shareCard(r: Report, label: string, tz: 'local' | 'utc', money: boolean, demo: boolean): Promise<Blob> {
  await document.fonts.ready; const c = document.createElement('canvas'), W = c.width = 1200, H = c.height = 675, x = c.getContext('2d')!, G = '#1fae9b', L = '#f0694f', F = (w: number, s: number) => { x.font = `${w} ${s}px "Hanken Grotesk Variable", system-ui`; };
  x.fillStyle = '#0e1115'; x.fillRect(0, 0, W, H); const cx = 880, cy = 338, R = 150, n = r.days.length, mx = Math.max(1, ...r.days.map(d => Math.abs(d.net)));
  r.days.forEach((d, i) => { const a = .08 + (i + .5) / n * (Math.PI * 2 - .16), v = Math.sqrt(Math.abs(d.net) / mx), r1 = d.net >= 0 ? R + 3 : R - 3, r2 = d.net >= 0 ? R + 3 + v * 95 : R - 3 - v * 55; x.strokeStyle = !d.net ? '#39424c' : d.net > 0 ? G : L; x.lineWidth = Math.max(2, Math.min(12, 940 / n * .6)); x.lineCap = 'round'; x.beginPath(); x.moveTo(cx + r1 * Math.sin(a), cy - r1 * Math.cos(a)); x.lineTo(cx + (d.net ? r2 : r1 + 1) * Math.sin(a), cy - (d.net ? r2 : r1 + 1) * Math.cos(a)); x.stroke(); });
  x.textAlign = 'left'; x.fillStyle = '#a3abb3'; F(500, 26); x.fillText(`${label}  ·  ${date(r.from, tz)} to ${date(r.to, tz)}`, 72, 120);
  x.fillStyle = r.net >= 0 ? G : L; F(650, 104); x.fillText(money ? usd(r.net, { sign: true }) : pct(r.twr, 1, true), 68, 236); x.fillStyle = '#a3abb3'; F(500, 26); x.fillText((money ? `${pct(r.twr, 1, true)} return` : 'return') + (demo ? ', demo data only' : ' on Binance Futures'), 72, 282);
  [['Win rate', pct(r.stats.winRate, 0)], ['Profit factor', num(r.stats.pf)], ['Trades', String(r.stats.n)], ['Deepest dip', pct(r.maxDDpct)]].forEach(([k, v], i) => { const X = 72 + (i % 2) * 230, Y = 400 + (i >> 1) * 104; x.fillStyle = '#eef0ee'; F(620, 42); x.fillText(v, X, Y); x.fillStyle = '#a3abb3'; F(500, 22); x.fillText(k, X, Y + 32); });
  x.fillStyle = '#737c86'; F(600, 22); x.fillText(demo ? 'Perpetua  ·  Invented demo trades, not real results' : 'Perpetua', 72, 622); return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('Image could not be created')), 'image/png'));
}
