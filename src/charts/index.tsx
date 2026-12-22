import { useMemo, useRef } from 'react';
import type { Day } from '../lib/engine';
import type { Candle, Trade, TZ } from '../lib/types';
import { date, dateTime, price, usd, pct, plural } from '../lib/fmt';
import { ticks, tone, useIndex, useTip, useWidth } from './core';

export interface Series { name: string; color: string; vals: number[]; area?: boolean; dash?: boolean }
/** Line/area chart with crosshair, one shared tooltip and arrow-key navigation. */
export function Lines({ xs, series, height = 260, fmt = (n: number) => usd(n, { compact: true }), xfmt, label, onPick, zero = true, signed }: { xs: number[]; series: Series[]; height?: number; fmt?: (n: number) => string; xfmt: (x: number, long?: boolean) => string; label: string; onPick?: (i: number) => void; zero?: boolean; signed?: boolean }) {
  const [ref, w] = useWidth(), tip = useTip(), svg = useRef<SVGSVGElement>(null), n = xs.length;
  const L = 52, R = 14, T = 12, B = 26, W = Math.max(60, w - L - R), H = height - T - B;
  const all = series.flatMap(s => s.vals), lo0 = Math.min(...all, zero ? 0 : Infinity), hi0 = Math.max(...all, zero ? 0 : -Infinity), pad = (hi0 - lo0 || Math.abs(hi0) || 1) * .06, lo = lo0 === 0 && zero ? 0 : lo0 - pad, hi = hi0 === 0 && zero ? 0 : hi0 + pad;
  const X = (i: number) => L + (n < 2 ? W / 2 : i / (n - 1) * W), Y = (v: number) => T + H - (v - lo) / (hi - lo || 1) * H;
  const show = (i: number | null, x?: number, y?: number) => { if (i == null) return tip(null); tip({ x: x!, y: y!, title: xfmt(xs[i], true), rows: series.map(s => ({ k: s.name, v: fmt(s.vals[i]), c: s.color })), foot: onPick ? 'Click to open this day' : undefined }); };
  const ix = useIndex(n, show), base = Math.min(T + H, Math.max(T, Y(0)));
  const path = (v: number[]) => v.map((y, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(y).toFixed(1)}`).join('');
  const nx = Math.max(2, Math.min(n, Math.floor(W / 96))), id = useMemo(() => 'g' + Math.random().toString(36).slice(2), []);
  if (!n) return <div ref={ref} className="empty">Nothing in this range yet.</div>;
  return <div ref={ref} className="chart"><svg ref={svg} width={w} height={height} tabIndex={0} role="img" aria-label={label} className={onPick ? 'pick' : ''}
    onPointerMove={e => { const b = svg.current!.getBoundingClientRect(); ix.go(Math.max(0, Math.min(n - 1, Math.round((e.clientX - b.left - L) / W * (n - 1)))), e.clientX, e.clientY); }} onPointerLeave={ix.leave} onBlur={ix.leave}
    onClick={() => ix.i != null && onPick?.(ix.i)} onKeyDown={e => { if (e.key === 'Enter' && ix.i != null) onPick?.(ix.i); ix.key(e, i => { const b = svg.current!.getBoundingClientRect(); return [b.left + X(i), b.top + height / 2]; }); }}>
    {signed && <defs><clipPath id={id + 'u'}><rect x={0} y={0} width={w} height={base} /></clipPath><clipPath id={id + 'd'}><rect x={0} y={base} width={w} height={height} /></clipPath>
      <linearGradient id={id + 'gu'} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--gain)" stopOpacity=".34" /><stop offset="1" stopColor="var(--gain)" stopOpacity="0" /></linearGradient><linearGradient id={id + 'gd'} x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="var(--loss)" stopOpacity=".34" /><stop offset="1" stopColor="var(--loss)" stopOpacity="0" /></linearGradient></defs>}
    {ticks(lo, hi).map(v => <g key={v}><line x1={L} x2={w - R} y1={Y(v)} y2={Y(v)} className={v === 0 ? 'axis' : 'grid'} /><text x={L - 9} y={Y(v) + 4} className="tk" textAnchor="end">{fmt(v)}</text></g>)}
    {Array.from({ length: nx }, (_, k) => Math.round(k / (nx - 1 || 1) * (n - 1))).filter((v, i, a) => a.indexOf(v) === i).map((i, k, a) => <text key={i} x={X(i)} y={height - 6} className="tk" textAnchor={k === 0 ? 'start' : k === a.length - 1 ? 'end' : 'middle'}>{xfmt(xs[i])}</text>)}
    {signed ? <>{(['u', 'd'] as const).map(k => <g key={k} clipPath={`url(#${id + k})`}><path d={`${path(series[0].vals)}L${X(n - 1)},${base}L${X(0)},${base}Z`} fill={`url(#${id}g${k})`} /><path d={path(series[0].vals)} className="ln" stroke={k === 'u' ? 'var(--gain)' : 'var(--loss)'} /></g>)}</>
      : series.map(s => <g key={s.name}>{s.area && <path d={`${path(s.vals)}L${X(n - 1)},${base}L${X(0)},${base}Z`} fill={s.color} opacity=".16" />}<path d={path(s.vals)} className="ln" stroke={s.color} strokeDasharray={s.dash ? '5 4' : undefined} /></g>)}
    {ix.i != null && <><line x1={X(ix.i)} x2={X(ix.i)} y1={T} y2={T + H} className="cross" />{series.map(s => <circle key={s.name} cx={X(ix.i!)} cy={Y(s.vals[ix.i!])} r={4.5} fill={signed ? tone(s.vals[ix.i!]) : s.color} className="dot" />)}</>}
  </svg></div>;
}

/** Signed columns from a zero baseline. */
export function Columns({ items, height = 200, fmt = (n: number) => usd(n, { compact: true }), label, onPick, color }: { items: { k: string; v: number; title: string; rows?: { k: string; v: string }[] }[]; height?: number; fmt?: (n: number) => string; label: string; onPick?: (i: number) => void; color?: string }) {
  const [ref, w] = useWidth(), svg = useRef<SVGSVGElement>(null), tip = useTip(), n = items.length, L = 52, R = 6, T = 10, B = 24, W = Math.max(40, w - L - R), H = height - T - B;
  const lo = Math.min(0, ...items.map(i => i.v)), hi = Math.max(0, ...items.map(i => i.v)), sp = (hi - lo) || 1, Y = (v: number) => T + (hi - v) / sp * H, s = W / Math.max(1, n), bw = Math.max(1.5, Math.min(34, s - Math.max(2, s * .22)));
  const ix = useIndex(n, (i, x, y) => tip(i == null ? null : { x: x!, y: y!, title: items[i].title, rows: items[i].rows ?? [{ k: 'Net', v: fmt(items[i].v) }], foot: onPick ? 'Click to open' : undefined })), every = Math.max(1, Math.ceil(n / Math.floor(W / 52)));
  if (!n) return <div ref={ref} className="empty">Nothing in this range yet.</div>;
  return <div ref={ref} className="chart"><svg ref={svg} width={w} height={height} role="img" aria-label={label} tabIndex={0} className={onPick ? 'pick' : ''} onPointerMove={e => { const b = svg.current!.getBoundingClientRect(), i = Math.floor((e.clientX - b.left - L) / s); i >= 0 && i < n ? ix.go(i, e.clientX, e.clientY) : ix.leave(); }} onPointerLeave={ix.leave} onBlur={ix.leave} onClick={() => ix.i != null && onPick?.(ix.i)}
    onKeyDown={e => { if (e.key === 'Enter' && ix.i != null) onPick?.(ix.i); ix.key(e, i => { const b = svg.current!.getBoundingClientRect(); return [b.left + L + s * (i + .5), b.top + height / 2]; }); }}>
    {ticks(lo, hi, 3).map(v => <g key={v}><line x1={L} x2={w - R} y1={Y(v)} y2={Y(v)} className={v === 0 ? 'axis' : 'grid'} /><text x={L - 9} y={Y(v) + 4} textAnchor="end" className="tk">{fmt(v)}</text></g>)}
    {items.map((it, i) => { const x = L + s * i + (s - bw) / 2, h = Math.max(it.v ? 1.5 : 0, Math.abs(Y(it.v) - Y(0))), r = Math.min(4, bw / 2, h), y0 = Y(0), d = it.v >= 0 ? `M${x},${y0}v${-(h - r)}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}v${h - r}Z` : `M${x},${y0}v${h - r}q0,${r} ${r},${r}h${bw - 2 * r}q${r},0 ${r},${-r}v${-(h - r)}Z`; return <g key={i} opacity={ix.i == null || ix.i === i ? 1 : .45}>{h > 0 && <path d={d} fill={color ?? tone(it.v)} />}{i % every === 0 && <text x={x + bw / 2} y={height - 5} textAnchor="middle" className="tk">{it.k}</text>}</g>; })}
  </svg></div>;
}

/** The signature view: every day of the range around a circle. Out is a gain, in is a loss. */
export function Orbit({ days, tz, total, sub, onPick }: { days: Day[]; tz: TZ; total: string; sub: string; onPick: (t: number) => void }) {
  const tip = useTip(), S = 420, C = S / 2, R0 = 134, out = 66, inn = 40, n = Math.max(days.length, 1), gap = .16, span = Math.PI * 2 - gap, max = Math.max(1, ...days.map(d => Math.abs(d.net)));
  const pt = (r: number, a: number) => `${(C + r * Math.sin(a)).toFixed(2)},${(C - r * Math.cos(a)).toFixed(2)}`, wide = Math.max(2, Math.min(11, span * R0 / n * .62));
  const months = days.map((d, i) => ({ d, i })).filter(({ d, i }) => i === 0 || date(d.t, tz, { month: 'short' }) !== date(days[i - 1].t, tz, { month: 'short' }));
  const at = (i: number) => gap / 2 + (i + .5) / n * span;
  const show = (d: Day, x: number, y: number) => tip({ x, y, title: date(d.t, tz, { weekday: 'long', month: 'short', day: 'numeric' }), rows: [{ k: 'Net', v: usd(d.net, { sign: true }), c: tone(d.net) }, { k: 'Trades closed', v: String(d.trades) }], foot: 'Click to open this day' });
  return <div className="orbit"><svg viewBox={`0 0 ${S} ${S}`} role="group" aria-label="Daily results arranged around a circle, oldest to newest clockwise">
    <circle cx={C} cy={C} r={R0} className="orbit-base" />
    {days.map((d, i) => { const a = at(i), v = Math.sqrt(Math.abs(d.net) / max), r1 = d.net >= 0 ? R0 + 2 : R0 - 2, r2 = d.net >= 0 ? R0 + 2 + v * out : R0 - 2 - v * inn, h = span / n / 2;
      return <g key={d.t} className="ray" style={{ animationDelay: `${i * 6}ms` }} onPointerMove={e => show(d, e.clientX, e.clientY)} onPointerLeave={() => tip(null)} onClick={() => onPick(d.t)}>
        <path d={`M${pt(R0 - inn, a - h)}L${pt(R0 + out, a - h)}L${pt(R0 + out, a + h)}L${pt(R0 - inn, a + h)}Z`} fill="transparent" />
        {d.net !== 0 ? <path className="ray-l" d={`M${pt(r1, a)}L${pt(r2, a)}`} stroke={tone(d.net)} strokeWidth={wide} strokeLinecap="round" /> : <path d={`M${pt(R0 - 1, a)}L${pt(R0 + 1, a)}`} stroke="var(--line2)" strokeWidth={wide} />}</g>; })}
    {months.filter(({ i }, k) => k === 0 ? (months[1]?.i ?? 99) - i > n * .07 : true).map(({ d, i }) => <text key={d.t} className="tk" textAnchor="middle" x={C + (R0 + out + 9) * Math.sin(at(i))} y={C - (R0 + out + 9) * Math.cos(at(i)) + 4}>{date(d.t, tz, { month: 'short' })}</text>)}
  </svg><div className="orbit-c"><span>{sub}</span><b>{total}</b></div></div>;
}

export function Spark({ v, w = 96, h = 28 }: { v: number[]; w?: number; h?: number }) {
  if (v.length < 2) return <svg width={w} height={h} />; const lo = Math.min(0, ...v), hi = Math.max(0, ...v), s = hi - lo || 1, Y = (x: number) => 2 + (hi - x) / s * (h - 4);
  return <svg width={w} height={h} aria-hidden="true"><line x1={0} x2={w} y1={Y(0)} y2={Y(0)} className="grid" /><path d={v.map((y, i) => `${i ? 'L' : 'M'}${(i / (v.length - 1) * (w - 2) + 1).toFixed(1)},${Y(y).toFixed(1)}`).join('')} fill="none" stroke={tone(v[v.length - 1])} strokeWidth={1.75} strokeLinejoin="round" /></svg>;
}

export function heat(v: number, max: number) { if (!v) return 'var(--cell)'; const k = Math.round(18 + 70 * Math.sqrt(Math.min(1, Math.abs(v) / (max || 1)))); return `color-mix(in oklab, ${tone(v)} ${k}%, var(--cell))`; }

/** Hold time against result; nearest-point hover so small dots are easy to reach. */
export function Scatter({ ts, tz, onPick }: { ts: Trade[]; tz: TZ; onPick: (t: Trade) => void }) {
  const [ref, w] = useWidth(), svg = useRef<SVGSVGElement>(null), tip = useTip(), height = 280, L = 56, R = 14, T = 12, B = 30, W = Math.max(60, w - L - R), H = height - T - B;
  const m = ts.map(t => Math.max(1, t.hold / 60e3)), xl = Math.log10(Math.min(...m, 10)), xh = Math.log10(Math.max(...m, 100)), v = ts.map(t => t.net), lo = Math.min(0, ...v), hi = Math.max(0, ...v), X = (x: number) => L + (Math.log10(x) - xl) / (xh - xl) * W, Y = (y: number) => T + (hi - y) / (hi - lo || 1) * H;
  const near = (e: { clientX: number; clientY: number }) => { const b = svg.current!.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top; let k = -1, d = 900; ts.forEach((t, i) => { const q = (X(m[i]) - px) ** 2 + (Y(t.net) - py) ** 2; if (q < d) { d = q; k = i; } }); return k; };
  const ix = useIndex(ts.length, (i, x, y) => tip(i == null || i < 0 ? null : { x: x!, y: y!, title: `${ts[i].symbol} ${ts[i].side.toLowerCase()}`, rows: [{ k: 'Net', v: usd(ts[i].net, { sign: true }), c: tone(ts[i].net) }, { k: 'Held', v: hold(m[i]) }], foot: dateTime(ts[i].close!, tz) }));
  if (ts.length < 2) return <div ref={ref} className="empty">Not enough closed trades in this range.</div>;
  return <div ref={ref} className="chart"><svg ref={svg} width={w} height={height} role="img" aria-label="Scatter of holding time against result" tabIndex={0} className="pick" onPointerMove={e => { const k = near(e); k < 0 ? ix.leave() : ix.go(k, e.clientX, e.clientY); }} onPointerLeave={ix.leave} onBlur={ix.leave} onClick={e => { const k = near(e); if (k >= 0) onPick(ts[k]); }} onKeyDown={e => { if (e.key === 'Enter' && ix.i != null) onPick(ts[ix.i]); ix.key(e, i => { const b = svg.current!.getBoundingClientRect(); return [b.left + X(m[i]), b.top + Y(ts[i].net)]; }); }}>
    {ticks(lo, hi).map(y => <g key={y}><line x1={L} x2={w - R} y1={Y(y)} y2={Y(y)} className={y === 0 ? 'axis' : 'grid'} /><text x={L - 9} y={Y(y) + 4} className="tk" textAnchor="end">{usd(y, { compact: true })}</text></g>)}
    {[1, 5, 15, 60, 240, 1440, 10080, 43200].filter(x => Math.log10(x) >= xl && Math.log10(x) <= xh).map(x => <text key={x} x={X(x)} y={height - 8} className="tk" textAnchor="middle">{hold(x)}</text>)}
    {ts.map((t, i) => <circle key={t.id} cx={X(m[i])} cy={Y(t.net)} r={ix.i === i ? 7 : 4.5} fill={tone(t.net)} fillOpacity={ix.i === i ? 1 : .72} className="dot" />)}
  </svg></div>;
}
const hold = (m: number) => m < 60 ? `${Math.round(m)}m` : m < 1440 ? `${+(m / 60).toFixed(1)}h` : `${+(m / 1440).toFixed(1)}d`;

export function Fan({ bands, balance }: { bands: { i: number; p5: number; p25: number; p50: number; p75: number; p95: number }[]; balance: number }) {
  const [ref, w] = useWidth(), svg = useRef<SVGSVGElement>(null), tip = useTip(), height = 300, L = 56, R = 14, T = 12, B = 28, W = Math.max(60, w - L - R), H = height - T - B, n = bands.length - 1;
  const lo = Math.min(...bands.map(b => b.p5)), hi = Math.max(...bands.map(b => b.p95)), X = (i: number) => L + i / n * W, Y = (v: number) => T + (hi - v) / (hi - lo || 1) * H, area = (a: 'p5' | 'p25', b: 'p95' | 'p75') => bands.map((d, i) => `${i ? 'L' : 'M'}${X(i)},${Y(d[b])}`).join('') + [...bands].reverse().map(d => `L${X(d.i)},${Y(d[a])}`).join('') + 'Z';
  const ix = useIndex(n + 1, (i, x, y) => { if (i == null) return tip(null); const b = bands[i]; tip({ x: x!, y: y!, title: `After ${plural(i, 'more trade')}`, rows: [['Lucky (95th)', b.p95], ['Upper half', b.p75], ['Middle', b.p50], ['Lower half', b.p25], ['Unlucky (5th)', b.p5]].map(([k, v]) => ({ k: k as string, v: usd(v as number, { sign: true }) })), foot: balance > 0 ? `Middle outcome is ${pct(b.p50 / balance, 1, true)} of balance` : undefined }); });
  return <div ref={ref} className="chart"><svg ref={svg} width={w} height={height} tabIndex={0} role="img" aria-label="Simulated range of outcomes" onPointerMove={e => { const b = svg.current!.getBoundingClientRect(); ix.go(Math.max(0, Math.min(n, Math.round((e.clientX - b.left - L) / W * n))), e.clientX, e.clientY); }} onPointerLeave={ix.leave} onBlur={ix.leave} onKeyDown={e => ix.key(e, i => { const b = svg.current!.getBoundingClientRect(); return [b.left + X(i), b.top + 120]; })}>
    {ticks(lo, hi).map(y => <g key={y}><line x1={L} x2={w - R} y1={Y(y)} y2={Y(y)} className={y === 0 ? 'axis' : 'grid'} /><text x={L - 9} y={Y(y) + 4} className="tk" textAnchor="end">{usd(y, { compact: true })}</text></g>)}
    <path d={area('p5', 'p95')} fill="var(--accent)" opacity=".14" /><path d={area('p25', 'p75')} fill="var(--accent)" opacity=".24" /><path d={bands.map((d, i) => `${i ? 'L' : 'M'}${X(i)},${Y(d.p50)}`).join('')} className="ln" stroke="var(--accent)" />
    {[0, .25, .5, .75, 1].map(k => <text key={k} x={X(k * n)} y={height - 7} className="tk" textAnchor={k === 0 ? 'start' : k === 1 ? 'end' : 'middle'}>{k ? `${Math.round(k * n)} trades` : 'Now'}</text>)}
    {ix.i != null && <><line x1={X(ix.i)} x2={X(ix.i)} y1={T} y2={T + H} className="cross" /><circle cx={X(ix.i)} cy={Y(bands[ix.i].p50)} r={4.5} fill="var(--accent)" className="dot" /></>}
  </svg></div>;
}

export function Candles({ data, trade, tz }: { data: Candle[]; trade: Trade; tz: TZ }) {
  const [ref, w] = useWidth(), svg = useRef<SVGSVGElement>(null), tip = useTip(), height = 300, L = 8, R = 70, T = 14, B = 26, W = Math.max(60, w - L - R), H = height - T - B, n = data.length;
  const ps = trade.fills.map(f => f.price), lo = Math.min(...data.map(c => c.l), ...ps), hi = Math.max(...data.map(c => c.h), ...ps), s = W / n, Y = (v: number) => T + (hi - v) / (hi - lo || 1) * H, step = n > 1 ? data[1].t - data[0].t : 6e4, XT = (t: number) => L + Math.max(0, Math.min(n, (t - data[0].t) / step)) * s;
  const ix = useIndex(n, (i, x, y) => tip(i == null ? null : { x: x!, y: y!, title: dateTime(data[i].t, tz), rows: [{ k: 'Open', v: price(data[i].o) }, { k: 'High', v: price(data[i].h) }, { k: 'Low', v: price(data[i].l) }, { k: 'Close', v: price(data[i].c) }] }));
  return <div ref={ref} className="chart"><svg ref={svg} width={w} height={height} tabIndex={0} role="img" aria-label="Price chart with your entries and exits" onPointerMove={e => { const b = svg.current!.getBoundingClientRect(), i = Math.floor((e.clientX - b.left - L) / s); i >= 0 && i < n ? ix.go(i, e.clientX, e.clientY) : ix.leave(); }} onPointerLeave={ix.leave} onBlur={ix.leave} onKeyDown={e => ix.key(e, i => { const b = svg.current!.getBoundingClientRect(); return [b.left + L + s * i, b.top + 120]; })}>
    <rect x={XT(trade.open)} y={T} width={Math.max(2, XT(trade.close ?? Date.now()) - XT(trade.open))} height={H} fill={tone(trade.net)} opacity=".09" />
    {ticks(lo, hi).map(v => <g key={v}><line x1={L} x2={L + W} y1={Y(v)} y2={Y(v)} className="grid" /><text x={L + W + 8} y={Y(v) + 4} className="tk">{price(v)}</text></g>)}
    {data.map((c, i) => { const x = L + s * (i + .5), up = c.c >= c.o, k = up ? 'var(--ink3)' : 'var(--ink2)'; return <g key={c.t}><line x1={x} x2={x} y1={Y(c.h)} y2={Y(c.l)} stroke={k} strokeWidth={1} /><rect x={x - Math.max(.5, s * .32)} width={Math.max(1, s * .64)} y={Y(Math.max(c.o, c.c))} height={Math.max(1, Math.abs(Y(c.o) - Y(c.c)))} fill={up ? 'var(--panel)' : k} stroke={k} strokeWidth={s > 4 ? 1 : 0} /></g>; })}
    {trade.fills.map(f => { const x = XT(f.time), y = Y(f.price), b = f.side === 'BUY', k = b ? 1 : -1; return <path key={f.id + f.side} d={`M${x},${y + 3 * k}l6,${10 * k}h-12Z`} fill={b ? 'var(--gain)' : 'var(--loss)'} stroke="var(--panel)" strokeWidth={1.5}><title>{`${b ? 'Bought' : 'Sold'} at ${price(f.price)}`}</title></path>; })}
    {[0, .5, 1].map(k => <text key={k} x={L + k * W} y={height - 6} className="tk" textAnchor={k === 0 ? 'start' : k === 1 ? 'end' : 'middle'}>{dateTime(data[Math.min(n - 1, Math.round(k * (n - 1)))].t, tz)}</text>)}
  </svg></div>;
}
