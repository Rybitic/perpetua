import { useMemo } from 'react';
import { useApp } from '../ctx';
import { heat, Columns } from '../charts';
import { useTip } from '../charts/core';
import { date, DOW, pct, plural, usd } from '../lib/fmt';
import { dowOf, sum, type Day } from '../lib/engine';
import { Card } from '../ui';
export function CalendarView() {
  const { r, prefs, openDay } = useApp(), tz = prefs.tz, tip = useTip(), max = Math.max(1, ...r.days.map(d => Math.abs(d.net)));
  const months = useMemo(() => { const m = new Map<string, Day[]>(); for (const d of r.days) { const k = date(d.t, tz, { month: 'long', year: 'numeric' }); (m.get(k) ?? m.set(k, []).get(k)!).push(d); } return [...m].reverse(); }, [r, tz]);
  const weeks = useMemo(() => { const o: { t: number; net: number; n: number }[] = []; for (const d of r.days) { if (!o.length || dowOf(d.t, tz) === 0) o.push({ t: d.t, net: 0, n: 0 }); const w = o[o.length - 1]; w.net += d.net; w.n += d.trades; } return o; }, [r, tz]);
  const best = r.days.reduce((b, d) => d.net > b.net ? d : b, r.days[0]), worst = r.days.reduce((b, d) => d.net < b.net ? d : b, r.days[0]);
  return <><div className="page-h"><h1>Calendar</h1>{best && <p>Best day {date(best.t, tz)} at {usd(best.net, { sign: true })}. Worst day {date(worst.t, tz)} at {usd(worst.net, { sign: true })}.{prefs.limit > 0 && ` You passed your ${usd(prefs.limit)} daily loss limit on ${plural(r.days.filter(d => d.net <= -prefs.limit).length, 'day')}.`}</p>}</div>
    <div className="months">{months.map(([k, ds]) => { const act = ds.filter(d => d.net); return <Card key={k} title={k} hint={`${usd(sum(ds.map(d => d.net)), { sign: true })} · ${act.length ? pct(act.filter(d => d.net > 0).length / act.length, 0) : '0%'} green days`}>
      <div className="cal">{DOW.map(d => <span key={d} className="cal-h">{d}</span>)}{Array.from({ length: dowOf(ds[0].t, tz) }, (_, i) => <span key={'p' + i} />)}
        {ds.map(d => { const title = date(d.t, tz, { weekday: 'long', month: 'short', day: 'numeric' }), show = (x: number, y: number) => tip({ x, y, title, rows: [{ k: 'Net', v: usd(d.net, { sign: true }) }, { k: 'Trades', v: String(d.trades) }, { k: 'Of balance', v: pct(d.ret, 2, true) }] }); return <button key={d.t} className="day" style={{ background: heat(d.net, max) }} aria-label={`${title}, ${usd(d.net, { sign: true })}, ${plural(d.trades, 'trade')}`} onClick={() => openDay(d.t)} onPointerMove={e => show(e.clientX, e.clientY)} onPointerLeave={() => tip(null)} onFocus={e => { const b = e.currentTarget.getBoundingClientRect(); show(b.right, b.top + 20); }} onBlur={() => tip(null)}><span>{date(d.t, tz, { day: 'numeric' })}{prefs.limit > 0 && d.net <= -prefs.limit && <em title="Past your daily loss limit">!</em>}</span>{d.net !== 0 && <b>{usd(d.net, { sign: true, compact: true })}</b>}</button>; })}</div></Card>; })}</div>
    <Card title="Week by week" table={{ cols: ['Week of', 'Net', 'Trades'], rows: weeks.map(w => [date(w.t, tz), usd(w.net, { sign: true }), w.n]) }}><Columns label="Net result by week" items={weeks.map(w => ({ k: date(w.t, tz), v: w.net, title: 'Week of ' + date(w.t, tz), rows: [{ k: 'Net', v: usd(w.net, { sign: true }) }, { k: 'Trades', v: String(w.n) }] }))} height={220} /></Card></>;
}
