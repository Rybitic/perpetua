import type { Report } from './engine';
import { dowOf, hourOf, sinceLoss, statsOf, sum, median } from './engine';
import type { Trade, TZ } from './types';
import { coin, dur, DOW, hh, pct, usd, num } from './fmt';

export interface Insight { id: string; tone: 'good' | 'bad' | 'note'; title: string; body: string; impact: number; n: number }
/** Every insight states its sample size and only appears past a minimum one. */
export function insights(r: Report, tz: TZ): Insight[] {
  const out: Insight[] = [], ts = r.trades, S = r.stats; if (ts.length < 10) return out;
  const add = (id: string, tone: Insight['tone'], title: string, body: string, impact: number, n: number) => out.push({ id, tone, title, body, impact: Math.abs(impact), n });
  const avg = (a: Trade[]) => a.length ? sum(a.map(t => t.net)) / a.length : 0;

  const sl = sinceLoss(ts), hot = ts.filter(t => sl.get(t.id)! < 30), cool = ts.filter(t => sl.get(t.id)! >= 30);
  if (hot.length >= 6 && cool.length >= 6) {
    const a = avg(hot), b = avg(cool), tot = sum(hot.map(t => t.net));
    if (a < b && tot < 0) add('revenge', 'bad', 'Quick re-entries after a loss cost you', `${hot.length} trades opened within 30 minutes of a losing exit averaged ${usd(a, { sign: true })}, against ${usd(b, { sign: true })} for the rest. Together they made ${usd(tot, { sign: true })}.`, tot, hot.length);
    else if (a >= b) add('revenge', 'good', 'You stay composed after losses', `Trades opened within 30 minutes of a loss averaged ${usd(a, { sign: true })}, no worse than your other trades at ${usd(b, { sign: true })}.`, sum(hot.map(t => t.net)), hot.length);
  }
  if (S.wins >= 5 && S.losses >= 5) {
    const k = S.holdLoss / Math.max(1, S.holdWin);
    if (k > 1.3) add('hold', 'bad', `You hold losers ${num(k, 1)}× longer than winners`, `Typical losing trade: ${dur(S.holdLoss)}. Typical winner: ${dur(S.holdWin)}. A time-based exit on trades that haven't worked is worth testing.`, S.avgLoss * S.losses * .15, ts.length);
    else if (k < .77) add('hold', 'good', 'You cut losers faster than winners', `Typical losing trade lasts ${dur(S.holdLoss)}; winners get ${dur(S.holdWin)}.`, S.net * .2, ts.length);
    const need = 1 / (1 + S.payoff);
    add('edge', S.winRate > need ? 'good' : 'bad', S.winRate > need ? 'Your win rate clears break-even' : 'Your win rate is below break-even', `Your average win is ${num(S.payoff)}× your average loss, so you need to win ${pct(need, 0)} of trades to break even. You win ${pct(S.winRate, 0)}.`, S.net, ts.length);
  }
  const big = r.symbols.filter(s => s.stats.n >= 5), w = big[big.length - 1], b = big[0];
  if (w && w.net < 0 && big.length > 1) add('worst', 'bad', `${coin(w.symbol)} is your most expensive market`, `${w.stats.n} trades, ${pct(w.stats.winRate, 0)} won, ${usd(w.net, { sign: true })} after costs. Without it your result would be ${usd(r.net - w.net, { sign: true })}.`, w.net, w.stats.n);
  if (b && b.net > 0 && big.length > 1) add('best', 'good', `${coin(b.symbol)} is your strongest market`, `${b.stats.n} trades, ${pct(b.stats.winRate, 0)} won, ${usd(b.net, { sign: true })} after costs.`, b.net, b.stats.n);

  const blocks = Array.from({ length: 6 }, (_, i) => ts.filter(t => Math.floor(hourOf(t.open, tz) / 4) === i)), tot = blocks.map(x => sum(x.map(t => t.net)));
  const wi = tot.reduce((m, x, i) => blocks[i].length >= 6 && (m < 0 || x < tot[m]) ? i : m, -1);
  if (wi >= 0 && tot[wi] < 0) add('hour', 'bad', `${hh(wi * 4)} to ${hh((wi * 4 + 4) % 24)} is your weakest window`, `${blocks[wi].length} trades opened then made ${usd(tot[wi], { sign: true })}, winning ${pct(statsOf(blocks[wi]).winRate, 0)}.`, tot[wi], blocks[wi].length);
  const dw = DOW.map((_, i) => ts.filter(t => dowOf(t.open, tz) === i)), di = dw.reduce((m, x, i) => x.length >= 6 && (m < 0 || sum(x.map(t => t.net)) > sum(dw[m].map(t => t.net))) ? i : m, -1);
  if (di >= 0) { const x = sum(dw[di].map(t => t.net)); if (x > 0) add('dow', 'good', `${['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'][di]} are your best day`, `${dw[di].length} trades opened on that day made ${usd(x, { sign: true })}.`, x, dw[di].length); }

  if (r.long.n >= 8 && r.short.n >= 8) { const l = r.long, s = r.short, better = l.expectancy > s.expectancy ? 'long' : 'short'; add('side', 'note', `You trade better ${better}`, `Longs average ${usd(l.expectancy, { sign: true })} over ${l.n} trades; shorts average ${usd(s.expectancy, { sign: true })} over ${s.n}.`, (l.expectancy - s.expectancy) * Math.min(l.n, s.n), ts.length); }
  const wins = ts.filter(t => t.net > 0).map(t => t.net), gw = sum(wins);
  if (gw > 0 && r.fees < 0) { const f = -r.fees / gw; add('fees', f > .15 ? 'bad' : 'note', `Trading fees equal ${pct(f, 0)} of your winnings`, `You paid ${usd(-r.fees)} in commission, and ${pct(S.maker, 0)} of your volume used cheaper maker orders.`, r.fees * (f > .15 ? 1 : .3), ts.length); }
  if (r.net > 0 && ts.length >= 20) { const top = [...wins].sort((a, b) => b - a).slice(0, 3), c = sum(top) / r.net; if (c > .5) add('conc', 'note', 'A few trades made most of the money', `Your three best trades equal ${pct(c, 0)} of your net result. Remove them and you'd be at ${usd(r.net - sum(top), { sign: true })}.`, sum(top) * .4, 3); }
  const act = r.days.filter(d => d.trades > 0);
  if (act.length >= 12) { const q = [...act].sort((a, b) => b.trades - a.trades), k = Math.ceil(act.length / 4), busy = q.slice(0, k), calm = q.slice(k), m = (x: typeof act) => sum(x.map(d => d.net)) / x.length; if (m(busy) < 0 && m(calm) > m(busy)) add('busy', 'bad', 'Your busiest days are your worst', `On your ${k} busiest days (${busy[busy.length - 1].trades}+ trades) you averaged ${usd(m(busy), { sign: true })}. On other trading days: ${usd(m(calm), { sign: true })}.`, m(busy) * k, act.length); }
  const after = ts.map((t, i) => [ts[i - 1], t] as const).filter(([p, t]) => p && t.open >= p.close!), ml = median(after.filter(([p]) => p.net < 0).map(([, t]) => t.notional)), mw = median(after.filter(([p]) => p.net > 0).map(([, t]) => t.notional));
  if (after.length >= 20 && mw > 0 && ml / mw > 1.2) add('size', 'bad', 'You size up after losing', `Your typical position is ${pct(ml / mw - 1, 0)} larger right after a loss than after a win.`, S.avgLoss * 3, after.length);
  return out.sort((a, b) => b.impact - a.impact);
}
