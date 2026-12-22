import { AlertTriangle, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '../ctx';
import { coin, dateTime, num, pct, price, qty, usd, plural } from '../lib/fmt';
import { sum } from '../lib/engine';
import type { OpenOrder, Position } from '../lib/types';
import { Card, Money, Side, Stat } from '../ui';

const isStop = (o: OpenOrder, p: Position) => {
  if (o.symbol !== p.symbol || o.side !== (p.amt > 0 ? 'SELL' : 'BUY') || (o.positionSide !== 'BOTH' && p.positionSide !== 'BOTH' && o.positionSide !== p.positionSide)) return false;
  return o.type.startsWith('TRAILING') || (o.type.startsWith('STOP') && o.trigger > 0);
};
const nice: Record<string, string> = { STOP_MARKET: 'Stop loss', STOP: 'Stop limit', TAKE_PROFIT_MARKET: 'Take profit', TAKE_PROFIT: 'Take profit limit', TRAILING_STOP_MARKET: 'Trailing stop', LIMIT: 'Limit', MARKET: 'Market' };
export function LiveView() {
  const { live: L, prefs } = useApp(), [shock, set] = useState(-5), ps = L.positions, signed = (p: Position) => Math.sign(p.amt) * p.notional;
  const long = sum(ps.filter(p => p.amt > 0).map(p => p.notional)), short = sum(ps.filter(p => p.amt < 0).map(p => p.notional)), ratio = L.marginUsd > 0 ? L.maintUsd / L.marginUsd : 0;
  const stops = (p: Position) => L.orders.filter(o => isStop(o, p)), hit = sum(ps.map(p => signed(p) * shock / 100)), after = L.marginUsd + hit, liq = ps.filter(p => p.liq > 0 && (p.amt > 0 ? p.mark * (1 + shock / 100) <= p.liq : p.mark * (1 + shock / 100) >= p.liq));
  const atStop = ps.map(p => { const s = stops(p).filter(o => o.trigger > 0 && (o.closeAll || !o.qty || o.qty >= Math.abs(p.amt) * .999)).map(o => o.trigger); return s.length ? (Math[p.amt > 0 ? 'max' : 'min'](...s) - p.mark) * p.amt : null; }), covered = atStop.filter(x => x != null) as number[];
  return <>
    <div className="page-h"><h1>Live</h1><p>Updated {dateTime(L.at, prefs.tz)}. Prices refresh while this page is open.</p></div>
    <div className="strip"><Stat k="Account value" v={usd(L.marginUsd)} sub={`${usd(L.walletUsd)} in wallet`} /><Stat k="Unrealised" v={usd(L.upnlUsd, { sign: true })} tone={L.upnlUsd} sub={plural(ps.length, 'open position')} /><Stat k="Available" v={usd(L.availableUsd)} sub="for new positions" /><Stat k="Effective leverage" v={num(L.marginUsd > 0 ? (long + short) / L.marginUsd : 0) + '×'} sub={usd(long + short, { compact: true }) + ' exposure'} /><Stat k="Margin ratio" v={pct(ratio)} sub={ratio > .5 ? 'High. Liquidation at 100%' : 'Liquidation at 100%'} tone={ratio > .5 ? -1 : undefined} /></div>
    {ps.length ? <div className="pos">{ps.map((p, i) => { const d = p.liq > 0 ? Math.abs(p.mark - p.liq) / p.mark : null, st = stops(p), lo = Math.min(p.liq || p.mark, p.entry, p.mark), hi = Math.max(p.liq || p.mark, p.entry, p.mark), at = (x: number) => 4 + (x - lo) / (hi - lo || 1) * 92;
      return <article className="card" key={p.symbol + p.positionSide}><header><div><h2>{coin(p.symbol)} <Side s={p.amt > 0 ? 'LONG' : 'SHORT'} /></h2><p>{qty(Math.abs(p.amt))} {coin(p.symbol)} · {usd(p.notional, { compact: true })}{p.leverage ? ` · ${p.leverage}×` : ''} · {p.isolated ? 'isolated' : 'cross'}</p></div><div className="big"><Money v={p.upnl} /><small>{p.margin ? pct(p.upnl / p.margin, 1, true) + ' on margin' : ''}</small></div></header>
        <div className="track" role="img" aria-label={`Entry ${price(p.entry)}, now ${price(p.mark)}${p.liq ? `, liquidation ${price(p.liq)}` : ''}`}><i className="seg-f" style={{ left: `${Math.min(at(p.entry), at(p.mark))}%`, width: `${Math.abs(at(p.entry) - at(p.mark))}%`, background: p.upnl >= 0 ? 'var(--gain)' : 'var(--loss)' }} />{p.liq > 0 && <i className="pin liq" style={{ left: `${at(p.liq)}%` }} />}<i className="pin" style={{ left: `${at(p.entry)}%` }} /><i className="pin now" style={{ left: `${at(p.mark)}%` }} /></div>
        <dl><div><dt>Entry</dt><dd>{price(p.entry)}</dd></div><div><dt>Now</dt><dd>{price(p.mark)}</dd></div><div><dt>Break-even</dt><dd>{price(p.breakEven)}</dd></div><div><dt>Liquidation</dt><dd>{p.liq > 0 ? price(p.liq) : 'None'}</dd></div><div><dt>Room to liquidation</dt><dd>{d == null ? '–' : pct(d)}</dd></div></dl>
        {!L.stopsKnown ? <p className="pnote">Stop orders couldn’t be read, so check your protection on Binance.</p> : st.length ? <p className="pnote ok"><ShieldCheck size={15} /> Stop at {st.map(s => s.trigger ? price(s.trigger) : 'trailing').join(', ')}{atStop[i] != null ? `, about ${usd(atStop[i]!, { sign: true })} from here` : ', covering part of the position'}</p> : <p className="pnote bad"><AlertTriangle size={15} /> No stop loss on this position</p>}
      </article>; })}</div> : <Card><p className="empty">You have no open positions. They’ll appear here as soon as you open one.</p></Card>}
    {ps.length > 0 && <div className="g g-2">
      <Card title="What if the market moves?" hint="Moves every coin by the same amount from its current price">
        <div className="shock"><input type="range" min={-30} max={30} step={1} value={shock} onChange={e => set(+e.target.value)} aria-label="Market move in percent" /><output>{shock > 0 ? '+' : shock < 0 ? '−' : ''}{Math.abs(shock)}%</output></div>
        <div className="strip in"><Stat k="Change in value" v={usd(hit, { sign: true })} tone={hit} /><Stat k="Account would be" v={usd(after)} sub={L.marginUsd ? pct(hit / L.marginUsd, 1, true) : ''} /></div>
        {liq.length > 0 && <p className="warn"><AlertTriangle size={16} /> {liq.map(p => coin(p.symbol)).join(', ')} would reach today’s liquidation price.</p>}
        <p className="mut sm">An estimate. It ignores stops, slippage and changing margin tiers{L.stopsKnown ? `. If every full stop filled at its trigger, you’d move ${usd(sum(covered), { sign: true })} from here, with ${plural(ps.length - covered.length, 'position')} left uncovered.` : '.'}</p>
      </Card>
      <Card title="Long against short" hint={`Net exposure ${usd(long - short, { sign: true, compact: true })}`}>
        <div className="ls"><i style={{ flex: long || .001, background: 'var(--gain)' }} /><i style={{ flex: short || .001, background: 'var(--loss)' }} /></div>
        <div className="ls-k"><span>↑ Long {usd(long, { compact: true })}</span><span>↓ Short {usd(short, { compact: true })}</span></div>
        <ul className="rows">{[...ps].sort((a, b) => b.notional - a.notional).map(p => <li key={p.symbol + p.positionSide}><div><b>{coin(p.symbol)}</b></div><div className="bar"><i style={{ width: `${p.notional / (long + short) * 100}%`, background: p.amt > 0 ? 'var(--gain)' : 'var(--loss)' }} /></div><span>{pct(p.notional / (long + short), 0)}</span></li>)}</ul>
      </Card></div>}
    <Card title="Open orders" hint={plural(L.orders.length, 'order')}>{L.orders.length ? <div className="tw"><table><thead><tr><th>Market</th><th>Type</th><th>Side</th><th className="r">Price</th><th className="r">Trigger</th><th className="r">Size</th><th className="r">Distance</th><th>Placed</th></tr></thead><tbody>{L.orders.map(o => { const m = ps.find(p => p.symbol === o.symbol)?.mark, x = o.trigger || o.price; return <tr key={o.id}><td><b>{coin(o.symbol)}</b></td><td>{nice[o.type] ?? o.type}</td><td>{o.side === 'BUY' ? 'Buy' : 'Sell'}</td><td className="r">{o.price ? price(o.price) : 'Market'}</td><td className="r">{o.trigger ? price(o.trigger) : '–'}</td><td className="r">{o.closeAll ? 'Whole position' : qty(o.qty)}</td><td className="r">{m && x ? pct(x / m - 1, 1, true) : '–'}</td><td>{dateTime(o.time, prefs.tz)}</td></tr>; })}</tbody></table></div> : <p className="empty">No open orders.</p>}</Card>
  </>;
}
