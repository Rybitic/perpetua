import type { Asset, Candle, Creds, Env, Fill, Income, Live, OpenOrder, Position, Vault } from './types';

const BASE: Record<Env, string> = { live: 'https://fapi.binance.com', 'demo-trading': 'https://demo-fapi.binance.com' };
export const DAY = 86_400_000;
const WEEK = 7 * DAY - 1;
/** Binance only serves the last three months of income and fills. */
export const RETENTION = 89 * DAY;
const STABLE = new Set(['USDT', 'USDC', 'BUSD', 'FDUSD', 'USD', 'USD1', 'USDE', 'TUSD', 'USDP', 'DAI', 'BFUSD', 'LDUSDT', 'RWUSD', 'U']);
export const isStable = (a: string) => STABLE.has(a);

export class ApiError extends Error {
  constructor(public code: number, message: string, public status = 0) { super(message); }
  get auth() { return [-2014, -2015, -1022, -2008].includes(this.code) || this.status === 401; }
}
export function explain(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === -2015) return 'Binance rejected this key. Check that "Enable Reading" is on, that your current IP is allowed if the key has an IP restriction, and that the key was created after you opened your Futures account.';
    if (e.code === -2014 || e.code === -2008) return 'That API key isn’t recognised. Copy it again from Binance, and check you picked the right environment.';
    if (e.code === -1022) return 'The secret doesn’t match this API key. Binance only shows the secret once, so you may need to create a new key.';
    if (e.code === -1021) return 'Your computer’s clock is out of step with Binance. Turn on automatic time in your system settings and try again.';
    if (e.status === 429 || e.status === 418) return 'Binance is rate-limiting this network. Wait a few minutes, then sync again.';
    if (e.code === 0) return e.message;
    return `Binance returned an error: ${e.message} (${e.code})`;
  }
  return e instanceof Error ? e.message : 'Something unexpected went wrong.';
}

const enc = new TextEncoder();
export async function hmacHex(secret: string, msg: string) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const s = await crypto.subtle.sign('HMAC', k, enc.encode(msg));
  return [...new Uint8Array(s)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
type Params = Record<string, string | number>;
type Raw = Record<string, any>;

/** Read-only client. It can only issue GET requests; there is deliberately no way to place or cancel an order. */
export class Binance {
  private base: string; private offset = 0; private synced = false;
  private spent: { t: number; w: number }[] = [];
  private gate: Promise<void> = Promise.resolve();
  /** weight per minute we allow ourselves; Binance's limit is 2400 per IP */
  budget = 1400;
  timeout = 12_000;
  onWait?: (ms: number) => void;
  constructor(private creds: Creds, private f: typeof fetch = (...a) => fetch(...a)) { this.base = BASE[creds.env]; }

  private throttle(w: number) {
    const run = this.gate.then(async () => {
      for (;;) {
        const now = Date.now();
        this.spent = this.spent.filter(s => now - s.t < 60_000);
        const used = this.spent.reduce((a, s) => a + s.w, 0);
        if (used + w <= this.budget || !this.spent.length) { this.spent.push({ t: now, w }); return; }
        const wait = 60_000 - (now - this.spent[0].t) + 50;
        this.onWait?.(wait); await sleep(wait);
      }
    });
    this.gate = run.catch(() => {});
    return run;
  }
  async get(path: string, params: Params = {}, weight = 1, signed = true, tries = 0): Promise<any> {
    if (signed && !this.synced) await this.syncClock();
    await this.throttle(weight);
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) q.set(k, String(v));
    let qs: string;
    if (signed) {
      q.set('recvWindow', '10000'); q.set('timestamp', String(Date.now() + this.offset));
      qs = q.toString(); qs += '&signature=' + await hmacHex(this.creds.secret, qs);
    } else qs = q.toString();
    let r: Response, body: any;
    // Phones can leave a request hanging forever (weak signal, relay, app switched away), so every call has a deadline.
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), this.timeout);
    try {
      r = await this.f(`${this.base}${path}${qs ? '?' + qs : ''}`, { method: 'GET', headers: signed ? { 'X-MBX-APIKEY': this.creds.key } : {}, referrerPolicy: 'no-referrer', credentials: 'omit', cache: 'no-store', signal: ac.signal });
      body = await r.json().catch(e => { if (ac.signal.aborted) throw e; return null; });
    } catch {
      if (tries < (ac.signal.aborted ? 1 : 2)) { await sleep(800 * (tries + 1)); return this.get(path, params, weight, signed, tries + 1); }
      throw new ApiError(0, `${ac.signal.aborted ? 'Binance didn’t answer in time' : 'Couldn’t reach Binance'}. Try switching between Wi-Fi and mobile data, and turn off any VPN, ad blocker or iCloud Private Relay. Binance Futures is also unavailable from some countries. (${path.split('/').pop()}: ${ac.signal.aborted ? 'timed out' : 'blocked or offline'})`);
    } finally { clearTimeout(timer); }
    if (r.ok) return body;
    if (r.status === 451 || r.status === 403) throw new ApiError(0, 'Binance refused the request from your location or network.', r.status);
    if (r.status === 429 && tries < 1) { this.onWait?.(60_000); await sleep(60_000); return this.get(path, params, weight, signed, tries + 1); }
    if (body?.code === -1021 && tries < 1) { this.synced = false; return this.get(path, params, weight, signed, tries + 1); }
    if (r.status >= 500 && tries < 2) { await sleep(1000 * (tries + 1)); return this.get(path, params, weight, signed, tries + 1); }
    throw new ApiError(body?.code ?? -1, body?.msg ?? `HTTP ${r.status}`, r.status);
  }
  private async syncClock() {
    this.synced = true;
    const a = Date.now();
    try { const { serverTime } = await this.get('/fapi/v1/time', {}, 1, false); this.offset = serverTime - Math.round((a + Date.now()) / 2); }
    catch (e) { this.synced = false; throw e; }
  }

  /** Stable per-account code, so rotating API keys keeps the same history. */
  async alias(): Promise<string> { const b = await this.get('/fapi/v3/balance', {}, 5); return `${this.creds.env}:${b?.[0]?.accountAlias ?? this.creds.key.slice(0, 10)}`; }

  /** Order-agnostic pagination: if a window comes back full, halve it. Never silently drops rows. */
  private async window<T>(path: string, p: Params, from: number, to: number, w: number, map: (r: Raw) => T): Promise<T[]> {
    const rows: Raw[] = await this.get(path, { ...p, startTime: from, endTime: to, limit: 1000 }, w);
    if (rows.length < 1000 || to <= from) return rows.map(map);
    const mid = Math.floor((from + to) / 2);
    return [...await this.window(path, p, from, mid, w, map), ...await this.window(path, p, mid + 1, to, w, map)];
  }
  incomeWindow(from: number, to: number) { return this.window('/fapi/v1/income', {}, from, to, 30, mapIncome); }
  fillWindow(symbol: string, from: number, to: number) { return this.window('/fapi/v1/userTrades', { symbol }, from, to, 5, mapFill); }

  async candles(symbol: string, interval: string, from: number, to: number, limit = 500): Promise<Candle[]> {
    const r: any[][] = await this.get('/fapi/v1/klines', { symbol, interval, startTime: Math.floor(from), endTime: Math.ceil(to), limit }, limit > 499 ? 5 : 2, false);
    return r.map(k => ({ t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4] }));
  }
  private levers: { at: number; m: Map<string, number> } = { at: 0, m: new Map() };
  async live(latest: Record<string, number>): Promise<Live> {
    const [acc, pos, ord, algo] = await Promise.all([
      this.get('/fapi/v3/account', {}, 5), this.get('/fapi/v3/positionRisk', {}, 5),
      this.get('/fapi/v1/openOrders', {}, 40), this.get('/fapi/v1/openAlgoOrders', {}, 40).catch(() => null),
    ]);
    if (Date.now() - this.levers.at > 300_000) {
      const c: Raw[] = await this.get('/fapi/v1/symbolConfig', {}, 5).catch(() => []);
      this.levers = { at: Date.now(), m: new Map(c.map(x => [x.symbol, +x.leverage])) };
    }
    return mapLive(acc, pos, ord, algo, this.levers.m, latest);
  }
  async price(asset: string): Promise<number | null> {
    try { return +(await this.get('/fapi/v1/premiumIndex', { symbol: asset + 'USDT' }, 1, false)).markPrice || null; } catch { return null; }
  }
}

const mapIncome = (r: Raw): Income => ({ type: r.incomeType, symbol: r.symbol || '', amount: +r.income, asset: r.asset, time: +r.time, tranId: String(r.tranId), tradeId: String(r.tradeId ?? '') });
const mapFill = (r: Raw): Fill => ({
  symbol: r.symbol, id: +r.id, orderId: +r.orderId, side: r.side, positionSide: r.positionSide || 'BOTH', price: +r.price, qty: +r.qty,
  quote: +r.quoteQty || +r.price * +r.qty, realized: +r.realizedPnl, fee: +r.commission, feeAsset: r.commissionAsset || 'USDT', marginAsset: r.marginAsset || 'USDT', time: +r.time, maker: !!r.maker,
});
export function mapLive(acc: Raw, pos: Raw[], ord: Raw[], algo: any, lev: Map<string, number>, latest: Record<string, number>): Live {
  const usd = (a: string) => isStable(a) ? 1 : latest[a] ?? 0;
  const assets: Asset[] = (acc.assets ?? []).map((a: Raw) => ({ asset: a.asset, wallet: +a.walletBalance, upnl: +a.unrealizedProfit })).filter((a: Asset) => a.wallet || a.upnl);
  const positions: Position[] = pos.filter(p => +p.positionAmt).map(p => ({
    symbol: p.symbol, positionSide: p.positionSide, amt: +p.positionAmt, entry: +p.entryPrice, breakEven: +p.breakEvenPrice || +p.entryPrice, mark: +p.markPrice,
    upnl: +p.unRealizedProfit, liq: +p.liquidationPrice || 0, notional: Math.abs(+p.notional) || Math.abs(+p.positionAmt * +p.markPrice), margin: +p.initialMargin || +p.isolatedMargin || 0,
    maint: +p.maintMargin || 0, isolated: +p.isolatedMargin > 0, leverage: lev.get(p.symbol) ?? null, asset: p.marginAsset || 'USDT',
  }));
  const algoRows: Raw[] | null = algo == null ? null : Array.isArray(algo) ? algo : algo.orders ?? algo.data ?? null;
  const o1: OpenOrder[] = ord.map(o => ({ id: String(o.orderId), symbol: o.symbol, side: o.side, positionSide: o.positionSide, type: o.type, price: +o.price, trigger: +o.stopPrice || 0, qty: +o.origQty - +(o.executedQty ?? 0), closeAll: !!o.closePosition, reduceOnly: !!o.reduceOnly, time: +o.time }));
  const o2: OpenOrder[] = (algoRows ?? []).map(o => ({ id: 'a' + o.algoId, symbol: o.symbol, side: o.side, positionSide: o.positionSide, type: o.orderType ?? o.type ?? 'CONDITIONAL', price: +o.price || 0, trigger: +o.triggerPrice || +o.activatePrice || 0, qty: +o.quantity || 0, closeAll: o.closePosition === true || o.closePosition === 'true', reduceOnly: o.reduceOnly === true || o.reduceOnly === 'true', time: +o.createTime }));
  const walletUsd = assets.reduce((s, a) => s + a.wallet * usd(a.asset), 0), upnlUsd = assets.reduce((s, a) => s + a.upnl * usd(a.asset), 0);
  return { at: Date.now(), assets, positions, orders: [...o1, ...o2].sort((a, b) => b.time - a.time), stopsKnown: algoRows !== null, walletUsd, upnlUsd, marginUsd: walletUsd + upnlUsd, maintUsd: +acc.totalMaintMargin || positions.reduce((s, p) => s + p.maint, 0), availableUsd: +acc.availableBalance };
}

const incKey = (i: Income) => `${i.type}|${i.tranId}|${i.asset}|${i.symbol}|${i.time}`;
const fillKey = (f: Fill) => `${f.symbol}|${f.id}|${f.side}|${f.positionSide}`;
export function mergeBy<T extends { time: number }>(a: T[], b: T[], key: (x: T) => string): T[] {
  const m = new Map<string, T>(); for (const x of a) m.set(key(x), x); for (const x of b) m.set(key(x), x);
  return [...m.values()].sort((x, y) => x.time - y.time);
}
export function mergeVault(a: Vault, b: Vault): Vault {
  const cov = [...a.coverage, ...b.coverage].sort((x, y) => x[0] - y[0]).reduce<[number, number][]>((r, c) => {
    const l = r[r.length - 1]; if (l && c[0] <= l[1]) l[1] = Math.max(l[1], c[1]); else r.push([...c]); return r;
  }, []);
  const prices = { ...a.prices }; for (const k in b.prices) prices[k] = { ...prices[k], ...b.prices[k] };
  return { id: a.id, income: mergeBy(a.income, b.income, incKey), fills: mergeBy(a.fills, b.fills, fillKey), coverage: cov, prices, latest: { ...a.latest, ...b.latest }, notes: { ...b.notes, ...a.notes }, warnings: b.warnings };
}
export const emptyVault = (id: string): Vault => ({ id, income: [], fills: [], coverage: [], prices: {}, latest: {}, notes: {}, warnings: [] });

export interface Progress { label: string; done: number; total: number }
/** Pulls everything new since the last sync. Coverage only advances when the whole sync succeeds. */
export async function sync(api: Binance, v: Vault, heldSymbols: string[], report: (p: Progress) => void): Promise<Vault> {
  const now = Date.now(), oldest = now - RETENTION, last = v.coverage[v.coverage.length - 1];
  const from = last ? Math.max(oldest, last[1] - 600_000) : oldest;
  const wins: [number, number][] = []; for (let t = from; t <= now; t += WEEK + 1) wins.push([t, Math.min(now, t + WEEK)]);
  const income: Income[] = [], fills: Fill[] = [], warnings: string[] = [];
  for (let i = 0; i < wins.length; i++) { report({ label: 'Reading your income ledger', done: i, total: wins.length }); income.push(...await api.incomeWindow(...wins[i])); }
  // Only query a symbol in weeks where it had activity (plus the week before, for zero-fee entries).
  const active = new Map<string, Set<number>>();
  const mark = (s: string, i: number) => { if (i < 0 || i >= wins.length) return; if (!active.has(s)) active.set(s, new Set()); active.get(s)!.add(i); };
  for (const r of income) if (r.symbol && r.type !== 'TRANSFER') { const i = Math.floor((r.time - from) / (WEEK + 1)); mark(r.symbol, i); mark(r.symbol, i - 1); }
  for (const s of heldSymbols) wins.forEach((_, i) => mark(s, i));
  const jobs = [...active].flatMap(([s, set]) => [...set].map(i => [s, i] as const)); let done = 0;
  const worker = async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()) {
      const [s, i] = j; report({ label: `Reading fills for ${s}`, done, total: done + jobs.length + 1 });
      try { fills.push(...await api.fillWindow(s, ...wins[i])); }
      catch (e) {
        if (!(e instanceof ApiError) || e.auth || e.code === 0 || e.status === 429 || e.status === 418 || e.status >= 500) { jobs.length = 0; throw e; }
        const w = `Fills for ${s} could not be read: ${e.message}`; if (!warnings.includes(w)) warnings.push(w);
      }
      done++;
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  const prices: Vault['prices'] = {}, latest: Record<string, number> = {};
  const coins = new Set([...income.map(i => i.asset), ...fills.map(f => f.feeAsset), ...fills.map(f => f.marginAsset)].filter(a => a && !isStable(a)));
  for (const a of coins) {
    report({ label: `Pricing ${a} in dollars`, done: 0, total: 1 });
    try { const c = await api.candles(a + 'USDT', '1d', from - DAY, now, 200); prices[a] = Object.fromEntries(c.map(k => [k.t, (k.o + k.c) / 2])); if (c.length) latest[a] = c[c.length - 1].c; }
    catch { warnings.push(`No dollar price for ${a}, so its amounts are left out of totals.`); }
  }
  return mergeVault(v, { id: v.id, income, fills, coverage: [[from, now]], prices, latest, notes: {}, warnings });
}
