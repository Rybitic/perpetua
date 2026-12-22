import type { Fill, Income, Trade, TZ, Vault } from './types';
import { DAY, isStable } from './binance';

export const TRADING = new Set(['REALIZED_PNL', 'DELIVERED_SETTELMENT', 'COMMISSION', 'FUNDING_FEE', 'SPECIAL_FUNDING_FEE', 'INSURANCE_CLEAR', 'COMMISSION_REBATE', 'API_REBATE', 'REFERRAL_KICKBACK', 'FEE_RETURN', 'POSITION_LIMIT_INCREASE_FEE', 'BFUSD_REWARD', 'CONTEST_REWARD']);
type Bucket = 'realized' | 'fees' | 'funding' | 'other';
const bucket = (t: string): Bucket => t === 'REALIZED_PNL' || t === 'DELIVERED_SETTELMENT' ? 'realized' : t === 'COMMISSION' ? 'fees' : t.includes('FUNDING_FEE') ? 'funding' : 'other';

/* ---------- time ---------- */
export const dayStart = (t: number, tz: TZ) => { if (tz === 'utc') return Math.floor(t / DAY) * DAY; const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
export const nextDay = (t: number, tz: TZ) => { if (tz === 'utc') return t + DAY; const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(); };
export const hourOf = (t: number, tz: TZ) => tz === 'utc' ? new Date(t).getUTCHours() : new Date(t).getHours();
/** Monday = 0 */
export const dowOf = (t: number, tz: TZ) => ((tz === 'utc' ? new Date(t).getUTCDay() : new Date(t).getDay()) + 6) % 7;

/** USD value of one unit of an asset at a time; 0 when we have no price (surfaced as a warning by sync). */
export function usdRate(v: Pick<Vault, 'prices' | 'latest'>, asset: string, t: number): number {
  if (isStable(asset)) return 1;
  const p = v.prices[asset]; let d = Math.floor(t / DAY) * DAY;
  if (p) for (let i = 0; i < 5; i++, d -= DAY) if (p[d]) return p[d];
  return v.latest[asset] ?? 0;
}

/* ---------- round-trip reconstruction ---------- */
type Acc = Trade & { _dir: number; _pos: number; _inQty: number; _inVal: number; _outQty: number; _outVal: number; _lots: [number, number][] };
const eps = (q: number) => Math.max(1e-9, Math.abs(q) * 1e-7);

export function buildTrades(v: Vault, held: Record<string, number> = {}): Trade[] {
  const groups = new Map<string, Fill[]>();
  for (const f of v.fills) { const k = `${f.symbol}|${f.positionSide}`; (groups.get(k) ?? groups.set(k, []).get(k)!).push(f); }
  const out: Acc[] = [];
  const cov = v.coverage.length ? v.coverage : [[-Infinity, Infinity]];
  for (const [k, all] of groups) {
    all.sort((a, b) => a.time - b.time || a.id - b.id);
    cov.forEach(([a, b], ci) => {
      const fills = all.filter(f => f.time >= a && f.time <= b); if (!fills.length) return;
      const isLast = ci === cov.length - 1;
      let start = 0;
      if (isLast) { start = (held[k] ?? 0) - fills.reduce((s, f) => s + (f.side === 'BUY' ? f.qty : -f.qty), 0); if (Math.abs(start) < eps(Math.max(...fills.map(f => f.qty)))) start = 0; }
      // A carried-in position must agree with the first fill: if that fill opens cleanly, trust the fill.
      out.push(...walk(fills, start, v));
    });
  }
  allocateFunding(out, v);
  for (const t of out) {
    t.net = t.realized - t.fees + t.funding; t.roi = t.notional ? t.net / t.notional : 0;
    t.hold = (t.close ?? Date.now()) - t.open;
  }
  return out.sort((a, b) => (a.close ?? Infinity) - (b.close ?? Infinity) || a.open - b.open);
}
function begin(f: Fill, dir: number, partial: boolean): Acc {
  return { id: `${f.symbol}|${f.positionSide}|${f.id}`, symbol: f.symbol, side: dir > 0 ? 'LONG' : 'SHORT', open: f.time, close: null, entry: NaN, exit: NaN, qty: 0, notional: 0, realized: 0, fees: 0, funding: 0, net: 0, fills: [], partial, roi: 0, hold: 0, _dir: dir, _pos: 0, _inQty: 0, _inVal: 0, _outQty: 0, _outVal: 0, _lots: [] };
}
function walk(fills: Fill[], start: number, v: Vault): Acc[] {
  const done: Acc[] = []; let t: Acc | null = null;
  if (start) { t = begin(fills[0], Math.sign(start), true); t._pos = Math.abs(start); t.qty = t._pos; t._lots.push([t.open, t._pos]); }
  const finish = (time: number) => { if (!t) return; t.close = time; done.push(t); t = null; };
  for (const f of fills) {
    const dir = f.side === 'BUY' ? 1 : -1; let left = f.qty;
    const feeUsd = f.fee * usdRate(v, f.feeAsset, f.time), real = f.realized * usdRate(v, f.marginAsset, f.time);
    const share = (tr: Acc, q: number) => { tr.fees += feeUsd * (q / f.qty); if (tr.fills[tr.fills.length - 1] !== f) tr.fills.push(f); };
    if (t && t._dir !== dir) {
      const q = Math.min(left, t._pos);
      if (t.partial && !t._inQty && f.realized && q > 0) { const e = f.price - f.realized / (q * t._dir); t._inQty = t.qty; t._inVal = e * t.qty; }
      t.realized += real; t._outQty += q; t._outVal += q * f.price; t._pos -= q; left -= q; share(t, q);
      if (t._pos < eps(t.qty)) { t._pos = 0; t._lots.push([f.time, 0]); seal(t); finish(f.time); } else t._lots.push([f.time, t._pos]);
      if (left < eps(f.qty)) continue;
    } else if (!t && f.realized) {
      // Closing fill with no known open: the position began before our history.
      t = begin(f, -dir, true); t.qty = left; const e = f.price - f.realized / (left * t._dir);
      t._inQty = left; t._inVal = e * left; t.realized = real; t._outQty = left; t._outVal = left * f.price; share(t, left); seal(t); finish(f.time); continue;
    }
    if (!t) t = begin(f, dir, false);
    t._pos += left; t._inQty += left; t._inVal += left * f.price; t.qty = Math.max(t.qty, t._pos); t._lots.push([f.time, t._pos]); share(t, left);
  }
  if (t) { seal(t); done.push(t); }
  return done;
}
function seal(t: Acc) { t.entry = t._inQty ? t._inVal / t._inQty : NaN; t.exit = t._outQty ? t._outVal / t._outQty : NaN; const p = Number.isFinite(t.entry) ? t.entry : t.exit; t.notional = Number.isFinite(p) ? p * t.qty : 0; }
function allocateFunding(ts: Acc[], v: Vault) {
  const by = new Map<string, Acc[]>(); for (const t of ts) (by.get(t.symbol) ?? by.set(t.symbol, []).get(t.symbol)!).push(t);
  for (const r of v.income) {
    if (!r.type.includes('FUNDING_FEE')) continue;
    // Funding settles on the hour but can be booked seconds later, so allow a short grace after close.
    const c = (by.get(r.symbol) ?? []).filter(t => t.open <= r.time && (t.close ?? Infinity) >= r.time - 60_000); if (!c.length) continue;
    const q = c.map(t => { let p = 0; for (const [at, pos] of t._lots) if (at <= r.time - 60_000 || !p) p = pos || p; return p * t._dir; });
    const sum = q.reduce((a, b) => a + b, 0), usd = r.amount * usdRate(v, r.asset, r.time);
    c.forEach((t, i) => { t.funding += c.length === 1 ? usd : Math.abs(sum) > 1e-12 ? usd * q[i] / sum : usd / c.length; });
  }
}

/* ---------- report ---------- */
export interface Day { t: number; end: number; net: number; realized: number; fees: number; funding: number; other: number; flow: number; trades: number; balance: number; ret: number; cum: number; dd: number; idx: number }
export interface Stats {
  n: number; wins: number; losses: number; winRate: number; avgWin: number; avgLoss: number; payoff: number; pf: number; expectancy: number; best: Trade | null; worst: Trade | null;
  holdWin: number; holdLoss: number; streakW: number; streakL: number; streakNow: number; net: number; gross: number; fees: number; funding: number; volume: number; maker: number;
}
export interface SymbolRow { symbol: string; net: number; realized: number; fees: number; funding: number; stats: Stats; spark: number[] }
export interface Report {
  from: number; to: number; days: Day[]; trades: Trade[]; open: Trade[]; stats: Stats; long: Stats; short: Stats; symbols: SymbolRow[];
  net: number; realized: number; fees: number; funding: number; other: number; flow: number;
  maxDD: number; maxDDpct: number; ddNow: number; sharpe: number | null; sortino: number | null; twr: number; greenDays: number; redDays: number; activeDays: number;
  startBalance: number; endBalance: number; matched: number | null;
}
const med = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const median = med;
export const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

export function statsOf(ts: Trade[]): Stats {
  const w = ts.filter(t => t.net > 0), l = ts.filter(t => t.net < 0), gw = sum(w.map(t => t.net)), gl = -sum(l.map(t => t.net));
  let sw = 0, sl = 0, cur = 0;
  for (const t of ts) { if (t.net > 0) cur = cur > 0 ? cur + 1 : 1; else if (t.net < 0) cur = cur < 0 ? cur - 1 : -1; sw = Math.max(sw, cur); sl = Math.max(sl, -cur); }
  const vol = sum(ts.flatMap(t => t.fills.map(f => f.quote))), mk = sum(ts.flatMap(t => t.fills.filter(f => f.maker).map(f => f.quote)));
  const avgWin = w.length ? gw / w.length : 0, avgLoss = l.length ? gl / l.length : 0;
  return {
    n: ts.length, wins: w.length, losses: l.length, winRate: ts.length ? w.length / ts.length : 0, avgWin, avgLoss, payoff: avgLoss ? avgWin / avgLoss : 0, pf: gl ? gw / gl : gw ? Infinity : 0,
    expectancy: ts.length ? (gw - gl) / ts.length : 0, best: ts.reduce<Trade | null>((b, t) => !b || t.net > b.net ? t : b, null), worst: ts.reduce<Trade | null>((b, t) => !b || t.net < b.net ? t : b, null),
    holdWin: med(w.map(t => t.hold)), holdLoss: med(l.map(t => t.hold)), streakW: sw, streakL: sl, streakNow: cur, net: gw - gl, gross: sum(ts.map(t => t.realized)), fees: sum(ts.map(t => t.fees)), funding: sum(ts.map(t => t.funding)), volume: vol, maker: vol ? mk / vol : 0,
  };
}

export function report(v: Vault, trades: Trade[], o: { from: number; to: number; symbol: string | null; tz: TZ; walletNow: number }): Report {
  const first = v.income[0]?.time ?? v.coverage[0]?.[0] ?? o.to;
  const from = dayStart(Math.max(o.from, Math.min(first, o.to)), o.tz);
  const days: Day[] = [], at = new Map<number, Day>();
  for (let t = from; t <= o.to; t = nextDay(t, o.tz)) { const d: Day = { t, end: nextDay(t, o.tz), net: 0, realized: 0, fees: 0, funding: 0, other: 0, flow: 0, trades: 0, balance: 0, ret: 0, cum: 0, dd: 0, idx: 1 }; days.push(d); at.set(t, d); }
  const delta = new Map<number, number>(), accountNet = new Map<number, number>(); let after = 0;
  for (const r of v.income) {
    const usd = r.amount * usdRate(v, r.asset, r.time), k = dayStart(r.time, o.tz), d = at.get(k), trading = TRADING.has(r.type);
    if (k >= from) { if (!d) after += usd; else delta.set(k, (delta.get(k) ?? 0) + usd); }
    if (!d) continue;
    if (!trading) { d.flow += usd; continue; }
    accountNet.set(k, (accountNet.get(k) ?? 0) + usd);
    if (o.symbol && r.symbol !== o.symbol) continue;
    d[bucket(r.type)] += usd; d.net += usd;
  }
  let bal = o.walletNow - after; for (let i = days.length - 1; i >= 0; i--) { days[i].balance = bal; bal -= delta.get(days[i].t) ?? 0; }
  const startBalance = bal; let prev = bal, cum = 0, peak = 0, idx = 1, ipeak = 1, maxDD = 0, maxDDpct = 0;
  for (const d of days) {
    const base = prev + Math.max(0, d.flow); d.ret = base > 1 ? Math.max(-1, d.net / base) : 0; prev = d.balance;
    cum += d.net; peak = Math.max(peak, cum); d.cum = cum; d.dd = cum - peak; maxDD = Math.min(maxDD, d.dd);
    idx *= 1 + d.ret; ipeak = Math.max(ipeak, idx); d.idx = idx; maxDDpct = Math.min(maxDDpct, idx / ipeak - 1);
  }
  const inScope = trades.filter(t => !o.symbol || t.symbol === o.symbol);
  const closed = inScope.filter(t => t.close !== null && t.close >= from && t.close < (days[days.length - 1]?.end ?? o.to));
  for (const t of closed) { const d = at.get(dayStart(t.close!, o.tz)); if (d) d.trades++; }
  const rets = days.map(d => d.ret), m = rets.length ? sum(rets) / rets.length : 0;
  const sd = Math.sqrt(sum(rets.map(r => (r - m) ** 2)) / Math.max(1, rets.length - 1)), dn = Math.sqrt(sum(rets.map(r => Math.min(0, r) ** 2)) / Math.max(1, rets.length));
  const agg = (k: Bucket | 'net' | 'flow') => sum(days.map(d => d[k]));
  const rows = new Map<string, SymbolRow>();
  for (const r of v.income) {
    if (!r.symbol || !TRADING.has(r.type) || (o.symbol && r.symbol !== o.symbol)) continue; const di = at.get(dayStart(r.time, o.tz)); if (!di) continue;
    let s = rows.get(r.symbol); if (!s) rows.set(r.symbol, s = { symbol: r.symbol, net: 0, realized: 0, fees: 0, funding: 0, stats: null as unknown as Stats, spark: days.map(() => 0) });
    const usd = r.amount * usdRate(v, r.asset, r.time), b = bucket(r.type); s.net += usd; if (b !== 'other') s[b] += usd; s.spark[days.indexOf(di)] += usd;
  }
  const symbols = [...rows.values()].map(s => { let c = 0; return { ...s, stats: statsOf(closed.filter(t => t.symbol === s.symbol)), spark: s.spark.map(x => c += x) }; }).sort((a, b) => b.net - a.net);
  const fillReal = sum(v.fills.filter(f => f.time >= from && f.time <= o.to && (!o.symbol || f.symbol === o.symbol)).map(f => Math.abs(f.realized * usdRate(v, f.marginAsset, f.time))));
  const incReal = sum(v.income.filter(r => r.type === 'REALIZED_PNL' && r.time >= from && r.time <= o.to && (!o.symbol || r.symbol === o.symbol)).map(r => Math.abs(r.amount * usdRate(v, r.asset, r.time))));
  const enough = days.length >= 14 && sd > 0;
  return {
    from, to: o.to, days, trades: closed, open: inScope.filter(t => t.close === null), stats: statsOf(closed), long: statsOf(closed.filter(t => t.side === 'LONG')), short: statsOf(closed.filter(t => t.side === 'SHORT')), symbols,
    net: agg('net'), realized: agg('realized'), fees: agg('fees'), funding: agg('funding'), other: agg('other'), flow: agg('flow'), maxDD, maxDDpct, ddNow: days[days.length - 1]?.dd ?? 0,
    sharpe: enough ? m / sd * Math.sqrt(365) : null, sortino: enough && dn > 0 ? m / dn * Math.sqrt(365) : null, twr: idx - 1,
    greenDays: days.filter(d => d.net > 0).length, redDays: days.filter(d => d.net < 0).length, activeDays: days.filter(d => d.trades > 0).length, startBalance, endBalance: days[days.length - 1]?.balance ?? o.walletNow,
    matched: incReal > 0 ? Math.min(1, fillReal / incReal) : null,
  };
}

/* ---------- lab ---------- */
export interface Rules { without: string[]; side: 'both' | 'LONG' | 'SHORT'; cooldown: number; cap: number; maxPerDay: number; hours: [number, number] | null }
/** Minutes between a trade's entry and the latest losing exit before it; Infinity if none. */
export function sinceLoss(ts: Trade[]): Map<string, number> {
  const losses = ts.filter(t => t.net < 0 && t.close).map(t => t.close!).sort((a, b) => a - b), m = new Map<string, number>();
  for (const t of ts) { let lo = 0, hi = losses.length; while (lo < hi) { const q = (lo + hi) >> 1; if (losses[q] <= t.open) lo = q + 1; else hi = q; } m.set(t.id, lo ? (t.open - losses[lo - 1]) / 60_000 : Infinity); }
  return m;
}
export function whatIf(ts: Trade[], r: Rules, tz: TZ) {
  const sl = sinceLoss(ts), perDay = new Map<number, number>(), keep = new Map<string, number>();
  for (const t of [...ts].sort((a, b) => a.open - b.open)) {
    if (r.without.includes(t.symbol) || (r.side !== 'both' && t.side !== r.side)) continue;
    if (r.cooldown && sl.get(t.id)! < r.cooldown) continue;
    if (r.hours) { const h = hourOf(t.open, tz), [a, b] = r.hours; if (!(a <= b ? h >= a && h < b : h >= a || h < b)) continue; }
    const d = dayStart(t.open, tz), n = perDay.get(d) ?? 0; if (r.maxPerDay && n >= r.maxPerDay) continue; perDay.set(d, n + 1);
    keep.set(t.id, r.cap ? Math.max(-r.cap, t.net) : t.net);
  }
  let a = 0, b = 0;
  return { line: ts.map(t => ({ t: t.close!, actual: a += t.net, sim: b += keep.get(t.id) ?? 0 })), kept: keep.size, actual: a, sim: b };
}
export function rng(seed: number) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
/** Bootstrap: resample past trades with replacement to sketch the range of possible futures. */
export function monteCarlo(nets: number[], horizon: number, balance: number, ruinPct: number, paths = 1000) {
  const r = rng(7), all: Float64Array[] = []; let ruined = 0, down = 0;
  for (let p = 0; p < paths; p++) {
    const a = new Float64Array(horizon + 1); let c = 0, hit = false;
    for (let i = 1; i <= horizon; i++) { c += nets[Math.floor(r() * nets.length)]; a[i] = c; if (balance > 0 && c <= -balance * ruinPct) hit = true; }
    if (hit) ruined++; if (c < 0) down++; all.push(a);
  }
  const bands = Array.from({ length: horizon + 1 }, (_, i) => { const s = all.map(a => a[i]).sort((x, y) => x - y), q = (p: number) => s[Math.min(paths - 1, Math.floor(p * paths))]; return { i, p5: q(.05), p25: q(.25), p50: q(.5), p75: q(.75), p95: q(.95) }; });
  return { bands, ruin: ruined / paths, loss: down / paths };
}
export type { Income };
