let hidden = false;
export const setHidden = (h: boolean) => { hidden = h; };
const D = '••••';
export function usd(n: number, o: { sign?: boolean; dp?: number; compact?: boolean } = {}): string {
  if (!Number.isFinite(n)) return '–'; if (hidden) return D;
  if (o.compact && Math.abs(n) < 1e-9) return '$0'; const a = Math.abs(n), dp = o.dp ?? (a >= 1000 ? 0 : 2);
  const s = o.compact && a >= 1000 ? new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: a >= 1e5 && a < 1e6 ? 0 : 1 }).format(a) : a.toLocaleString('en-US', { minimumFractionDigits: o.compact && a >= 1 ? 0 : dp, maximumFractionDigits: o.compact && a >= 1 ? 0 : dp });
  const zero = Number(a.toFixed(dp)) === 0;
  return (n < 0 && !zero ? '−\u2060' : o.sign && !zero ? '+' : '') + '$' + s;
}
export const pct = (n: number, dp = 1, sign = false) => Number.isFinite(n) ? (n < 0 && +(n * 100).toFixed(dp) !== 0 ? '−' : sign && n > 0 ? '+' : '') + Math.abs(n * 100).toFixed(dp) + '%' : '–';
export const num = (n: number, dp = 2) => n === Infinity ? '∞' : Number.isFinite(n) ? n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp }).replace('-', '−') : '–';
export const price = (n: number) => { if (!Number.isFinite(n) || !n) return '–'; const a = Math.abs(n); return n.toLocaleString('en-US', { minimumFractionDigits: a >= 1000 ? 1 : a >= 1 ? 2 : 0, maximumFractionDigits: a >= 1000 ? 1 : a >= 1 ? 3 : a >= .01 ? 5 : 8 }); };
export const qty = (n: number) => hidden ? D : n.toLocaleString('en-US', { maximumSignificantDigits: 6 });
export function dur(ms: number) { const m = ms / 60_000; if (m < 1) return Math.max(0, Math.round(ms / 1000)) + 's'; if (m < 60) return Math.round(m) + 'm'; const h = m / 60; if (h < 24) return Math.floor(h) + 'h' + (Math.round(m % 60) % 60 ? ' ' + Math.round(m % 60) % 60 + 'm' : ''); return Math.floor(h / 24) + 'd ' + Math.floor(h % 24) + 'h'; }
export const date = (t: number, tz: 'local' | 'utc', o: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) => new Intl.DateTimeFormat('en-US', { ...o, timeZone: tz === 'utc' ? 'UTC' : undefined }).format(t);
export const dateTime = (t: number, tz: 'local' | 'utc') => date(t, tz, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const coin = (s: string) => s.replace(/_\d+$/, '').replace(/(USDT|USDC|BUSD|FDUSD)$/, '');
export const plural = (n: number, w: string) => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`;
export const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const hh = (h: number) => String(h).padStart(2, '0') + ':00';
