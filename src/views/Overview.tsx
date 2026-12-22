import { ArrowRight, ShieldAlert } from 'lucide-react';
import { useMemo } from 'react';
import { useApp } from '../ctx';
import { Columns, Lines, Orbit } from '../charts';
import { insights } from '../lib/insights';
import { dayStart, sum, TRADING, usdRate } from '../lib/engine';
import { coin, date, num, pct, plural, usd } from '../lib/fmt';
import { Card, Money, Side, Stat } from '../ui';

export function Overview() {
  const a = useApp(), { r, live, prefs } = a, tz = prefs.tz, S = r.stats, ins = useMemo(() => insights(r, tz), [r, tz]);
  const lead = r.symbols[0], lag = r.symbols[r.symbols.length - 1], xf = (x: number, long?: boolean) => date(x, tz, long ? { weekday: 'short', month: 'short', day: 'numeric' } : undefined);
  const story = r.net >= 0 ? (lead && lead.net > 0 ? `${coin(lead.symbol)} did the most to get you there, adding ${usd(lead.net)}.` : '') : (lag && lag.net < 0 ? `${coin(lag.symbol)} hurt the most, taking ${usd(-lag.net)}.` : '');
  const parts: [string, number][] = [['Price moves', r.realized], ['Trading fees', r.fees], ['Funding', r.funding], ...(Math.abs(r.other) > .005 ? [['Rebates and other', r.other] as [string, number]] : [])], mx = Math.max(...parts.map(p => Math.abs(p[1])), Math.abs(r.net), 1);
  return <>
    <section className="hero">
      <div className="hero-l">
        <p className="eyebrow">{a.rangeLabel}{a.symbol ? ` · ${a.symbol}` : ''}</p>
        <h1>{Math.abs(r.net) < .005 ? 'No trading result yet' : <>You’re {r.net > 0 ? 'up' : 'down'} <span className={r.net > 0 ? 'up' : 'dn'}>{usd(Math.abs(r.net))}</span></>}</h1>
        <p className="story">{r.trades.length ? `${plural(S.n, 'closed trade')}, ${pct(S.winRate, 0)} of them winners. ${story}` : 'Closed trades will show up here after your first sync.'}</p>
        <div className="stats">
          <Stat k="Return" v={pct(r.twr, 1, true)} tone={r.twr} sub="adjusted for deposits" />
          <Stat k="Profit factor" v={num(S.pf)} sub="won ÷ lost" />
          <Stat k="Average trade" v={usd(S.expectancy, { sign: true })} tone={S.expectancy} sub="after costs" />
          <Stat k="Deepest dip" v={usd(r.maxDD)} sub={pct(r.maxDDpct) + ' of equity'} />
          <Stat k="Sharpe" v={r.sharpe == null ? '–' : num(r.sharpe)} sub={r.sharpe == null ? 'needs 14 days' : 'daily, annualised'} />
          <Stat k="Green days" v={`${r.greenDays} of ${r.greenDays + r.redDays}`} sub="days with a result" />
        </div>
      </div>
      <Orbit days={r.days} tz={tz} total={usd(r.net, { sign: true })} sub={plural(r.days.length, 'day')} onPick={a.openDay} />
    </section>
    <div className="g g-main">
      <Card title="Net result over time" hint="Realised profit after fees and funding" table={{ cols: ['Day', 'Net', 'Running total', 'Below peak'], rows: [...r.days].reverse().map(d => [xf(d.t, true), usd(d.net, { sign: true }), usd(d.cum, { sign: true }), usd(d.dd)]) }}>
        <Lines signed xs={r.days.map(d => d.t)} series={[{ name: 'Running total', color: 'var(--gain)', vals: r.days.map(d => d.cum) }]} xfmt={xf} label="Cumulative net result" onPick={i => a.openDay(r.days[i].t)} height={270} />
        <h3 className="sub">Distance below your best point</h3>
        <Lines xs={r.days.map(d => d.t)} series={[{ name: 'Below peak', color: 'var(--loss)', vals: r.days.map(d => d.dd), area: true }]} xfmt={xf} label="Drawdown" height={120} />
      </Card>
      <div className="stack">
        <Guard />
        <Card title="Where the result came from">
          <div className="bridge">{[...parts, ['What you kept', r.net] as [string, number]].map(([k, v], i, all) => <div key={k} className={i === all.length - 1 ? 'tot' : ''}><span>{k}</span><div className="bt"><i style={{ width: `${Math.abs(v) / mx * 50}%`, [v >= 0 ? 'left' : 'right']: '50%', background: v >= 0 ? 'var(--gain)' : 'var(--loss)' }} /></div><Money v={v} /></div>)}</div>
        </Card>
      </div>
    </div>
    <div className="g g-2">
      <Card title="What stands out" right={<button className="link" onClick={() => a.go('habits')}>All findings <ArrowRight size={14} /></button>}>
        {ins.length ? <ul className="ins">{ins.slice(0, 4).map(i => <li key={i.id} className={i.tone}><h3>{i.title}</h3><p>{i.body}</p></li>)}</ul> : <p className="empty">Findings appear once you have at least 10 closed trades in this range.</p>}
      </Card>
      <Card title="Open right now" right={<button className="link" onClick={() => a.go('live')}>Live view <ArrowRight size={14} /></button>}>
        {live.positions.length ? <ul className="rows">{live.positions.map(p => <li key={p.symbol + p.positionSide}><div><b>{coin(p.symbol)}</b><Side s={p.amt > 0 ? 'LONG' : 'SHORT'} /></div><span className="mut">{usd(p.notional, { compact: true })}{p.leverage ? ` at ${p.leverage}×` : ''}</span><Money v={p.upnl} /></li>)}</ul> : <p className="empty">You have no open positions.</p>}
        <h3 className="sub">Trades closed per day</h3>
        <Columns height={130} color="var(--accent)" fmt={n => String(Math.round(n))} label="Trades per day" onPick={i => a.openDay(r.days.slice(-30)[i].t)} items={r.days.slice(-30).map(d => ({ k: date(d.t, tz, { day: 'numeric' }), v: d.trades, title: xf(d.t, true), rows: [{ k: 'Trades', v: String(d.trades) }, { k: 'Net', v: usd(d.net, { sign: true }) }] }))} />
      </Card>
    </div>
  </>;
}

/** Today and this month, measured against the limits the user set. Uses the whole account, not the filters. */
function Guard() {
  const { v, prefs, setPrefs, trades } = useApp(), tz = prefs.tz, now = Date.now(), td = dayStart(now, tz);
  const { today, month } = useMemo(() => {
    const d = new Date(now), ms = tz === 'utc' ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) : new Date(d.getFullYear(), d.getMonth(), 1).getTime(), f = (t0: number) => sum(v.income.filter(i => i.time >= t0 && TRADING.has(i.type)).map(i => i.amount * usdRate(v, i.asset, i.time)));
    return { today: f(td), month: f(ms) };
  }, [v, td, tz]);
  const n = trades.filter(t => t.close && t.close >= td).length, over = prefs.limit > 0 && today <= -prefs.limit;
  return <Card title="Today and this month">
    <div className="guard"><div><span>Today</span><Money v={today} /><small>{plural(n, 'trade')} closed</small></div><div><span>This month</span><Money v={month} /><small>{date(now, tz, { month: 'long' })}</small></div></div>
    {over && <p className="warn"><ShieldAlert size={16} /> You’ve passed your daily loss limit. Consider stopping for today.</p>}
    <Meter label="Daily loss limit" val={prefs.limit} set={x => setPrefs({ limit: x })} used={Math.max(0, -today)} c="var(--loss)" text={l => `${usd(Math.max(0, l + Math.min(0, today)))} left today`} />
    <Meter label="Monthly target" val={prefs.target} set={x => setPrefs({ target: x })} used={Math.max(0, month)} c="var(--gain)" text={l => month >= l ? 'Reached' : `${usd(l - month)} to go`} />
  </Card>;
}
function Meter({ label, val, set, used, c, text }: { label: string; val: number; set: (n: number) => void; used: number; c: string; text: (l: number) => string }) {
  return <div className="meter"><label>{label}<span className="money-in">$<input type="number" min={0} inputMode="decimal" placeholder="Set" value={val || ''} onChange={e => set(Math.max(0, +e.target.value))} /></span></label>{val > 0 && <><div className="bar"><i style={{ width: `${Math.min(100, used / val * 100)}%`, background: c }} /></div><small>{text(val)}</small></>}</div>;
}
