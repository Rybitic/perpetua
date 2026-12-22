import { describe, expect, it, vi } from 'vitest';
import { buildTrades, report, sum, whatIf, monteCarlo, dayStart } from '../src/lib/engine';
import { Binance, emptyVault, hmacHex, mergeVault, sync, DAY, ApiError } from '../src/lib/binance';
import { makeDemo } from '../src/lib/demo';
import { insights } from '../src/lib/insights';
import { makeLock, openLock, seal, unseal } from '../src/lib/store';
import { allowed, fingerprint } from '../src/owner';
import type { Fill, Vault } from '../src/lib/types';

const T = Date.UTC(2026, 10, 2, 12); let n = 1;
const F = (side: 'BUY' | 'SELL', qty: number, price: number, realized = 0, o: Partial<Fill> = {}): Fill => ({ symbol: 'BTCUSDT', id: n, orderId: n, side, positionSide: 'BOTH', price, qty, quote: price * qty, realized, fee: 1, feeAsset: 'USDT', marginAsset: 'USDT', time: T + n++ * 60_000, maker: false, ...o });
const V = (fills: Fill[], x: Partial<Vault> = {}): Vault => ({ ...emptyVault('t'), fills, ...x });

describe('round trips', () => {
  it('scales in and out', () => {
    const [t] = buildTrades(V([F('BUY', 1, 100), F('BUY', 1, 110), F('SELL', 1, 120, 15), F('SELL', 1, 130, 25)]));
    expect(t).toMatchObject({ side: 'LONG', entry: 105, exit: 125, qty: 2, realized: 40, fees: 4, net: 36, partial: false });
  });
  it('splits a flip into two trades and shares the fee', () => {
    const ts = buildTrades(V([F('BUY', 1, 100), F('SELL', 3, 110, 10, { fee: 3 }), F('BUY', 2, 100, 20)]));
    expect(ts.map(t => [t.side, t.qty, t.realized, t.fees])).toEqual([['LONG', 1, 10, 2], ['SHORT', 2, 20, 3]]);
  });
  it('keeps hedge-mode legs apart', () => {
    const ts = buildTrades(V([F('BUY', 1, 100, 0, { positionSide: 'LONG' }), F('SELL', 1, 100, 0, { positionSide: 'SHORT' }), F('SELL', 1, 110, 10, { positionSide: 'LONG' }), F('BUY', 1, 110, -10, { positionSide: 'SHORT' })]));
    expect(ts.map(t => t.side + t.realized).sort()).toEqual(['LONG10', 'SHORT-10']);
  });
  it('infers entry for a position opened before history', () => {
    const [t] = buildTrades(V([F('SELL', 2, 110, 20)]));
    expect(t).toMatchObject({ side: 'LONG', partial: true, entry: 100, exit: 110, realized: 20 });
  });
  it('leaves held positions open, and handles float dust', () => {
    const ts = buildTrades(V([F('BUY', .1, 100), F('BUY', .2, 100), F('SELL', .3, 100, 1), F('SELL', 1, 100)]), { 'BTCUSDT|BOTH': -1 });
    expect(ts.map(t => [t.side, t.close !== null, t.partial])).toEqual([['LONG', true, false], ['SHORT', false, false]]);
  });
  it('allocates funding, and converts BNB fees', () => {
    const a = F('BUY', 1, 100, 0, { fee: .01, feeAsset: 'BNB' }), b = F('SELL', 1, 110, 10, { fee: 0, time: a.time + DAY });
    const d = Math.floor(a.time / DAY) * DAY, inc = { type: 'FUNDING_FEE', symbol: 'BTCUSDT', amount: -2, asset: 'USDT', time: a.time + 3600e3, tranId: '1', tradeId: '' };
    const [t] = buildTrades(V([a, b], { income: [inc], prices: { BNB: { [d]: 500 } } }));
    expect(t.fees).toBeCloseTo(5); expect(t.net).toBeCloseTo(10 - 5 - 2);
  });
});

describe('report on the demo ledger', () => {
  const now = Date.now(), { vault, live } = makeDemo(now), held = Object.fromEntries(live.positions.map(p => [`${p.symbol}|BOTH`, p.amt]));
  const ts = buildTrades(vault, held), r = report(vault, ts, { from: 0, to: now, symbol: null, tz: 'utc', walletNow: live.walletUsd });
  it('reconciles three ways', () => {
    const trading = sum(vault.income.filter(i => i.type !== 'TRANSFER').map(i => i.amount));
    expect(r.net).toBeCloseTo(trading, 6); expect(sum(ts.map(t => t.net))).toBeCloseTo(trading, 4);
    expect(sum(r.symbols.map(s => s.net))).toBeCloseTo(r.net, 6); expect(r.startBalance).toBeCloseTo(0, 6); expect(r.endBalance).toBeCloseTo(live.walletUsd, 6);
    expect(r.matched).toBeCloseTo(1); expect(r.open.length).toBe(live.positions.length); expect(ts.some(t => t.partial)).toBe(false);
  });
  it('is a believable demo', () => { console.log({ ...r.stats, best: 0, worst: 0, net: r.net, twr: r.twr, dd: r.maxDDpct, sharpe: r.sharpe, fees: r.fees, fund: r.funding }); console.log(insights(r, 'utc').map(i => `[${i.tone}] ${i.title} — ${i.body}`).join('\n')); expect(r.trades.length).toBeGreaterThan(80); });
  it('sub-range balance is consistent with the full range', () => {
    const s = report(vault, ts, { from: now - 20 * DAY, to: now, symbol: null, tz: 'utc', walletNow: live.walletUsd }), full = r.days.find(d => d.t === s.days[0].t)!;
    expect(s.days[0].balance).toBeCloseTo(full.balance, 6);
    const past = report(vault, ts, { from: now - 40 * DAY, to: now - 20 * DAY, symbol: null, tz: 'utc', walletNow: live.walletUsd });
    expect(past.endBalance).toBeCloseTo(r.days.find(d => d.t === dayStart(now - 20 * DAY, 'utc'))!.balance, 6);
  });
  it('what-if with no rules changes nothing; simulation is repeatable', () => {
    const w = whatIf(r.trades, { without: [], side: 'both', cooldown: 0, cap: 0, maxPerDay: 0, hours: null }, 'utc'); expect(w.sim).toBeCloseTo(w.actual, 6);
    const a = monteCarlo([1, -1], 50, 10, .5), b = monteCarlo([1, -1], 50, 10, .5); expect(a.ruin).toBe(b.ruin); expect(a.bands[50].p5).toBeLessThan(a.bands[50].p95);
  });
});

describe('Binance client', () => {
  it('signs like the documented example', async () => {
    expect(await hmacHex('NhqPtmdSJYdKjVHjA7PZj4Mge3R5YNiP1e3UZjInClVN65XAbvqqM6A7H5fATj0j', 'symbol=LTCBTC&side=BUY&type=LIMIT&timeInForce=GTC&quantity=1&price=0.1&recvWindow=5000&timestamp=1499827319559')).toBe('c8db56825ae71d6d79447849e617115f4a920fa2acdcab2b053c4b2838bd6b71');
  });
  const { vault, live } = makeDemo(Date.now() - 1000);
  const server = (log: string[]) => vi.fn(async (u: any, init: any) => {
    expect(init.method).toBe('GET'); const url = new URL(u), q = url.searchParams, p = url.pathname; log.push(p + url.search); const a = +q.get('startTime')!, b = +q.get('endTime')!, L = +q.get('limit')!;
    const J = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
    if (p.endsWith('/time')) return J({ serverTime: Date.now() });
    if (p.endsWith('/balance')) return J([{ accountAlias: 'abc' }]);
    if (p.endsWith('/income')) return J(vault.income.filter(i => i.time >= a && i.time <= b).slice(0, L).map(i => ({ incomeType: i.type, symbol: i.symbol, income: String(i.amount), asset: i.asset, time: i.time, tranId: i.tranId, tradeId: i.tradeId })));
    if (p.endsWith('/userTrades')) { expect(b - a).toBeLessThan(7 * DAY); return J(vault.fills.filter(f => f.symbol === q.get('symbol') && f.time >= a && f.time <= b).slice(0, L).map(f => ({ ...f, quoteQty: String(f.quote), realizedPnl: String(f.realized), commission: String(f.fee), commissionAsset: f.feeAsset, price: String(f.price), qty: String(f.qty) }))); }
    return J({ code: -1, msg: 'nope' }, 400);
  });
  it('syncs everything, then syncs incrementally without duplicates', async () => {
    const log: string[] = [], api = new Binance({ key: 'k', secret: 's', env: 'live' }, server(log) as any); api.budget = 1e9;
    let v = await sync(api, emptyVault(await api.alias()), live.positions.map(p => p.symbol), () => {});
    // the client's window starts a moment later than the generated ledger, never missing more than that sliver
    expect(v.fills.length).toBe(vault.fills.length); expect(v.income.length).toBe(vault.income.length);
    const c = log.length; v = await sync(api, v, [], () => {}); expect(v.fills.length).toBe(vault.fills.length); expect(log.length - c).toBeLessThan(6); expect(v.coverage.length).toBe(1);
    expect(log.join()).not.toContain('secret');
  });
  it('halves full windows so no rows are dropped', async () => {
    const rows = Array.from({ length: 3500 }, (_, i) => ({ incomeType: 'COMMISSION', income: '-1', asset: 'USDT', symbol: 'X', time: T + i * 1000, tranId: i }));
    const f = async (u: any) => { const q = new URL(u).searchParams; return new Response(JSON.stringify(u.includes('/time') ? { serverTime: Date.now() } : rows.filter(r => r.time >= +q.get('startTime')! && r.time <= +q.get('endTime')!).slice(-1000))); };
    const api = new Binance({ key: 'k', secret: 's', env: 'live' }, f as any); api.budget = 1e9; const got = await api.incomeWindow(T, T + DAY); expect(new Set(got.map(g => g.tranId)).size).toBe(3500);
  });
  it('reports a bad key', async () => { const api = new Binance({ key: 'k', secret: 's', env: 'live' }, (async (u: string) => u.includes('/time') ? new Response('{"serverTime":1}') : new Response('{"code":-2015,"msg":"x"}', { status: 401 })) as any); await expect(api.alias()).rejects.toMatchObject({ code: -2015, auth: true } as Partial<ApiError>); });
  it('gives up on a request that never answers', async () => {
    let n = 0; const api = new Binance({ key: 'k', secret: 's', env: 'live' }, ((_: string, o: RequestInit) => { n++; return new Promise((_, no) => o.signal!.addEventListener('abort', () => no(new Error('aborted')))); }) as any); api.timeout = 20;
    await expect(api.alias()).rejects.toMatchObject({ code: 0, message: expect.stringContaining('timed out') }); expect(n).toBe(2);
  });
  it('keeps history gaps as separate coverage', () => { const a = { ...emptyVault('x'), coverage: [[0, 10]] as [number, number][] }, b = { ...emptyVault('x'), coverage: [[20, 30]] as [number, number][] }; expect(mergeVault(a, b).coverage).toEqual([[0, 10], [20, 30]]); });
  it('seals the key and history behind the passphrase', async () => {
    const c = { key: 'KEYKEY', secret: 'SECSEC', env: 'live' as const }, l = await makeLock(c, 'correct horse battery'); expect(l.blob).not.toContain('SECSEC'); expect(l.key.extractable).toBe(false);
    const o = await openLock(l.blob, 'correct horse battery'); expect(o.creds).toEqual(c); await expect(openLock(l.blob, 'wrong')).rejects.toThrow();
    const s = await seal(l.key, { hello: 'HISTORY' }); expect(new TextDecoder().decode(s.data)).not.toContain('HISTORY'); expect(await unseal(o.key, s)).toEqual({ hello: 'HISTORY' });
    await expect(unseal((await makeLock(c, 'correct horse battery')).key, s)).rejects.toThrow();
  });
  it('only opens for the owner once claimed', async () => { const me = await fingerprint('live:me'); expect(me).toMatch(/^[0-9a-f]{64}$/); expect(allowed(me, me)).toBe(true); expect(allowed(await fingerprint('live:other'), me)).toBe(false); expect(allowed(me, '')).toBe(true); });
});
