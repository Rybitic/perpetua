import type { Candle, Fill, Income, Live, Position, Vault } from './types';
import { DAY } from './binance';
import { rng } from './engine';

const SY: Record<string, { p: number; vol: number; step: number; drift: number; edge: number; w: number }> = {
  BTCUSDT: { p: 45000, vol: .035, step: .001, drift: .0006, edge: .72, w: 30 }, ETHUSDT: { p: 2400, vol: .045, step: .01, drift: .0003, edge: .67, w: 24 },
  SOLUSDT: { p: 118, vol: .06, step: .1, drift: .001, edge: .68, w: 18 }, XRPUSDT: { p: 1.32, vol: .05, step: 1, drift: 0, edge: .6, w: 8 },
  DOGEUSDT: { p: .124, vol: .07, step: 1, drift: -.0008, edge: .43, w: 12 }, LINKUSDT: { p: 14.2, vol: .055, step: .1, drift: .0002, edge: .62, w: 6 }, AVAXUSDT: { p: 21.5, vol: .06, step: 1, drift: -.0004, edge: .52, w: 6 },
};
const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const smooth = (seed: number, x: number) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f), g = (n: number) => rng(seed ^ Math.imul(n, 2654435761))() * 2 - 1; return g(i) * (1 - u) + g(i + 1) * u; };
/** Deterministic synthetic price path, so demo charts and demo trades agree. */
export function demoPrice(sym: string, t: number) {
  const c = SY[sym] ?? SY.BTCUSDT, h = hash(sym); let x = 0, a = c.vol, f = 1 / (6 * DAY);
  for (let i = 0; i < 8; i++) { x += a * smooth(h + i, t * f); a *= .56; f *= 3.1; }
  return c.p * Math.exp(x + c.drift * ((t - 1.79e12) / DAY));
}
const pick = <T,>(r: () => number, xs: [T, number][]) => { let k = r() * xs.reduce((a, x) => a + x[1], 0); for (const [v, w] of xs) if ((k -= w) <= 0) return v; return xs[0][0]; };

export function makeDemo(now = Date.now()): { vault: Vault; live: Live } {
  const r = rng(20261), start = now - 89 * DAY, income: Income[] = [], fills: Fill[] = []; let id = 5e8, tran = 9e8, wallet = 0, lastLoss = 0, losing = false;
  const inc = (type: string, symbol: string, amount: number, time: number, tradeId = '') => { income.push({ type, symbol, amount, asset: 'USDT', time, tranId: String(++tran), tradeId }); wallet += amount; };
  inc('TRANSFER', '', 12000, start + 3600e3);
  const fill = (symbol: string, side: 'BUY' | 'SELL', q: number, t: number, maker: boolean, realized: number) => {
    const price = demoPrice(symbol, t), quote = price * q, fee = quote * (maker ? .0002 : .0005); id += 1 + Math.floor(r() * 90);
    fills.push({ symbol, id, orderId: id * 3, side, positionSide: 'BOTH', price, qty: q, quote, realized, fee, feeAsset: 'USDT', marginAsset: 'USDT', time: t, maker });
    inc('COMMISSION', symbol, -fee, t, String(id)); if (realized) inc('REALIZED_PNL', symbol, realized, t, String(id)); return price;
  };
  const busy: Record<string, number> = {}, trade = (t: number, sym: string, tilt: boolean, stay = false, forceDir = 0) => {
    const c = SY[sym], hr = new Date(t).getHours(), late = hr < 5, ed = c.edge - (tilt ? .16 : 0) - (late ? .09 : 0);
    let hold = Math.exp(3.2 + r() * 3.6) * 60e3; const look = demoPrice(sym, t + hold) > demoPrice(sym, t) ? 1 : -1, right = r() < ed, dir = forceDir || (right ? look : -look);
    if (!right) hold *= 1.35; if (stay) hold = now - t;
    let size = Math.min(wallet, 20000) * (.5 + r() * 1.3) * (tilt ? 1.45 : 1), q = Math.max(c.step, Math.round(size / demoPrice(sym, t) / c.step) * c.step); q = +q.toFixed(3);
    const parts = r() < .3 ? 2 : 1, inS = dir > 0 ? 'BUY' : 'SELL', outS = dir > 0 ? 'SELL' : 'BUY'; let val = 0, got = 0;
    for (let i = 0; i < parts; i++) { const x = i === parts - 1 ? +(q - got).toFixed(3) : +(Math.round(q / 2 / c.step) * c.step).toFixed(3); if (x <= 0) continue; val += fill(sym, inS, x, t + i * Math.min(hold / 4, 9e5), r() < .38, 0) * x; got = +(got + x).toFixed(3); }
    const entry = val / got, end = t + hold;
    for (let f = Math.ceil((t + 1) / (8 * 3600e3)) * 8 * 3600e3; f < Math.min(end, now); f += 8 * 3600e3) inc('FUNDING_FEE', sym, -dir * got * demoPrice(sym, f) * (.00004 + smooth(hash(sym), f / DAY) * .00012), f);
    busy[sym] = stay ? Infinity : end + 6e4;
    if (stay) return { sym, dir, q: got, entry, net: 0, end };
    const outs = r() < .35 ? 2 : 1; let out = 0, pnl = 0;
    for (let i = 0; i < outs; i++) { const x = i === outs - 1 ? +(got - out).toFixed(3) : +(Math.round(got / 2 / c.step) * c.step).toFixed(3); if (x <= 0) continue; const at = i === outs - 1 ? end : t + hold * .7, re = (demoPrice(sym, at) - entry) * x * dir; pnl += re; fill(sym, outS, x, at, r() < .42, re); out = +(out + x).toFixed(3); }
    return { sym, dir, q: got, entry, net: pnl - entry * got * .0008, end };
  };
  const names = Object.entries(SY).map(([k, v]) => [k, v.w] as [string, number]);
  for (let d = start + 5 * 3600e3; d < now - 1.3 * DAY; d += DAY) {
    const wd = new Date(d).getDay(); if (r() < (wd === 0 || wd === 6 ? .5 : .1)) continue;
    let t = new Date(d).setHours(7, 0, 0, 0) + r() * 4 * 3600e3; const n = 1 + Math.floor(r() * 5);
    for (let i = 0; i < n; i++) {
      const tilt = losing && t - lastLoss < 30 * 60e3, s = pick(r, names); if ((busy[s] ?? 0) > t || t > now - 1.2 * DAY) { t += 3600e3; continue; }
      const x = trade(t, s, tilt); if (x.end > now - .6 * DAY) break; losing = x.net < 0; if (losing) lastLoss = x.end; t = losing && r() < .6 ? x.end + r() * 22 * 60e3 : x.end + r() * 4 * 3600e3;
    }
    if (Math.abs(d - (start + 40 * DAY)) < DAY / 2) inc('TRANSFER', '', 3000, d); if (Math.abs(d - (start + 68 * DAY)) < DAY / 2) inc('TRANSFER', '', -2000, d);
  }
  for (const s of Object.keys(SY)) if (busy[s] > now) busy[s] = 0;
  const held = [trade(now - 27 * 3600e3, 'BTCUSDT', false, true, 1), trade(now - 9 * 3600e3, 'SOLUSDT', false, true, 1), trade(now - 3.5 * 3600e3, 'DOGEUSDT', false, true, -1)];
  // a couple of closed trades today so "today" isn't empty
  const lv = [10, 8, 5];
  income.sort((a, b) => a.time - b.time); fills.sort((a, b) => a.time - b.time);
  const positions: Position[] = held.map((h, i) => { const mark = demoPrice(h.sym, now), notional = mark * h.q, upnl = (mark - h.entry) * h.q * h.dir; return { symbol: h.sym, positionSide: 'BOTH', amt: h.q * h.dir, entry: h.entry, breakEven: h.entry * (1 + h.dir * .0009), mark, upnl, liq: h.entry * (1 - h.dir * [.31, .42, .24][i]), notional, margin: notional / lv[i], maint: notional * [.004, .01, .012][i], isolated: i === 2, leverage: lv[i], asset: 'USDT' }; });
  const o = (i: number, type: string, k: number, lim = false) => ({ id: `d${i}${type}`, symbol: held[i].sym, side: (held[i].dir > 0 ? 'SELL' : 'BUY') as 'BUY' | 'SELL', positionSide: 'BOTH', type, price: lim ? held[i].entry * k : 0, trigger: lim ? 0 : held[i].entry * k, qty: held[i].q, closeAll: !lim, reduceOnly: true, time: now - 3e6 * (i + 1) });
  const orders = [o(0, 'STOP_MARKET', .962), o(0, 'TAKE_PROFIT_MARKET', 1.07), o(1, 'STOP_MARKET', .94), o(2, 'LIMIT', .93, true)];
  const upnl = positions.reduce((a, p) => a + p.upnl, 0), maint = positions.reduce((a, p) => a + p.maint, 0), margin = positions.reduce((a, p) => a + p.margin, 0);
  return { vault: { id: 'demo', income, fills, coverage: [[start, now]], prices: {}, latest: {}, notes: {}, warnings: [] }, live: { at: now, assets: [{ asset: 'USDT', wallet, upnl }], positions, orders, stopsKnown: true, walletUsd: wallet, upnlUsd: upnl, maintUsd: maint, marginUsd: wallet + upnl, availableUsd: wallet + upnl - margin } };
}
export function demoCandles(sym: string, from: number, to: number, step: number): Candle[] {
  const out: Candle[] = []; for (let t = Math.floor(from / step) * step; t <= to; t += step) { const p = [0, .2, .4, .6, .8, 1].map(k => demoPrice(sym, t + k * step)); out.push({ t, o: p[0], c: p[5], h: Math.max(...p), l: Math.min(...p) }); } return out;
}
