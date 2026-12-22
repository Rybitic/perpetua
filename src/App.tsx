import { Activity, CalendarDays, ChartNoAxesColumn, Command, Eye, EyeOff, FlaskConical, Layers, ListOrdered, LockKeyhole, Radio, Receipt, RefreshCw, Settings as Cog, Share2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TipLayer } from './charts/core';
import { Connect } from './Connect';
import { C, type App as Ctx } from './ctx';
import { Binance, DAY, emptyVault, explain, mergeVault, sync, type Progress } from './lib/binance';
import { buildTrades, dayStart, report } from './lib/engine';
import { date, dateTime, pct, plural, setHidden } from './lib/fmt';
import { eraseAll, loadPrefs, loadVault, savePrefs, saveLock, saveVault, type Lock, type Prefs } from './lib/store';
import type { Creds, Live, Note, Trade, Vault } from './lib/types';
import { biometric, canPasskey, createPasskey, hasPasskey, passkeyError, removePasskey } from './lib/passkey';
import { shareCard } from './share';
import { allowed, fingerprint } from './owner';
import { download, Seg, Sheet } from './ui';
import { Costs, Habits, Lab, Markets } from './views/Analysis';
import { CalendarView } from './views/Calendar';
import { LiveView } from './views/Live';
import { Overview } from './views/Overview';
import { DaySheet, TradeSheet, TradesView } from './views/Trades';

const VIEWS = [['overview', 'Overview', Activity, Overview], ['live', 'Live', Radio, LiveView], ['calendar', 'Calendar', CalendarDays, CalendarView], ['trades', 'Trades', ListOrdered, TradesView], ['markets', 'Markets', Layers, Markets], ['habits', 'Habits', ChartNoAxesColumn, Habits], ['lab', 'Lab', FlaskConical, Lab], ['costs', 'Costs', Receipt, Costs]] as const;
type Range = '7' | '30' | '90' | 'all' | 'custom';
const heldOf = (l: Live) => Object.fromEntries(l.positions.map(p => [`${p.symbol}|${p.positionSide}`, p.amt]));
const changed = (a: Record<string, number>, b: Record<string, number>) => [...new Set([...Object.keys(a), ...Object.keys(b)])].some(k => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) > 1e-9);
const hashView = () => VIEWS.find(v => v[0] === location.hash.slice(1))?.[0] ?? 'overview';

export function App() {
  const [prefs, setP] = useState<Prefs>(loadPrefs), [vault, setVault] = useState<Vault | null>(null), [live, setLive] = useState<Live | null>(null), [snap, setSnap] = useState<{ at: number; wallet: number; held: Record<string, number> } | null>(null);
  const [demo, setDemo] = useState(false), [progress, setProg] = useState<Progress | null>(null), [wait, setWait] = useState(false), [error, setError] = useState(''), [syncing, setSyncing] = useState(false);
  const [view, setView] = useState<string>(hashView), [range, setRange] = useState<Range>('90'), [cust, setCust] = useState<[string, string]>(['', '']), [symbol, setSymbol] = useState<string | null>(null);
  const [day, setDay] = useState<number | null>(null), [tradeId, setTrade] = useState<string | null>(null), [panel, setPanel] = useState<'' | 'settings' | 'share' | 'cmd'>('');
  const api = useRef<Binance | null>(null), lock = useRef<Lock | null>(null), vref = useRef<Vault | null>(null), busy = useRef(false), sref = useRef<typeof snap>(null), gen = useRef(0), noSave = useRef(false); vref.current = vault; sref.current = snap;
  setHidden(prefs.hide);
  const setPrefs = useCallback((p: Partial<Prefs>) => setP(o => { const n = { ...o, ...p }; savePrefs(n); return n; }), []);
  useEffect(() => { const d = document.documentElement; if (prefs.theme === 'auto') delete d.dataset.theme; else d.dataset.theme = prefs.theme; }, [prefs.theme]);
  useEffect(() => { const h = () => { setView(hashView()); scrollTo(0, 0); }; addEventListener('hashchange', h); return () => removeEventListener('hashchange', h); }, []);
  const go = useCallback((v: string) => { location.hash = v; scrollTo(0, 0); }, []);

  const pull = useCallback(async (v: Vault, a: Binance, k: CryptoKey) => {
    const g = gen.current; setProg({ label: 'Reading your positions', done: 0, total: 1 }); const before = await a.live(v.latest); let nv = await sync(a, v, before.positions.map(p => p.symbol), p => { setWait(false); setProg(p); });
    const now = await a.live(nv.latest); if (g !== gen.current) return;
    nv = { ...nv, notes: { ...nv.notes, ...(vref.current?.id === nv.id ? vref.current.notes : {}) } };
    if (noSave.current) nv = { ...nv, warnings: [...nv.warnings, 'Your saved history couldn’t be opened, so it’s missing here and new notes won’t be kept. It hasn’t been changed. Close and reopen the app to try again.'] };
    vref.current = nv; setVault(nv); setLive(now); setSnap({ at: Date.now(), wallet: now.walletUsd, held: heldOf(now) });
    // Saving happens after the page is shown, so slow storage can't hold it up.
    if (!noSave.current) saveVault(nv, k).catch(() => { if (g === gen.current) setError('This browser couldn’t save your history, so it will be read again next time.'); });
  }, []);
  const connect = useCallback(async (c: Creds, l: Lock) => {
    setError(''); setProg({ label: 'Contacting Binance', done: 0, total: 1 }); setWait(false); noSave.current = false; const a = new Binance(c); a.onWait = () => setWait(true); gen.current++;
    try { const id = await a.alias(); if (!allowed(await fingerprint(id))) throw new Error('This is a private dashboard. It only opens for its owner’s Binance account.'); setProg({ label: 'Opening your saved history', done: 0, total: 1 }); const v = await loadVault(id, l.key).catch(() => { noSave.current = true; return undefined; }) ?? emptyVault(id); await pull(v, a, l.key); saveLock(l); lock.current = l; api.current = a; setDemo(false); return true; }
    catch (e) { setError(explain(e)); return false; } finally { setProg(null); setWait(false); }
  }, [pull]);
  const refresh = useCallback(async () => { const a = api.current, v = vref.current, l = lock.current; if (!a || !v || !l || busy.current) return; busy.current = true; setSyncing(true); try { await pull(v, a, l.key); setError(''); } catch (e) { setError(explain(e)); } finally { busy.current = false; setSyncing(false); setProg(null); } }, [pull]);
  const startDemo = async () => { gen.current++; const { makeDemo } = await import('./lib/demo'), d = makeDemo(); setVault(d.vault); setLive(d.live); setSnap({ at: d.live.at, wallet: d.live.walletUsd, held: heldOf(d.live) }); setDemo(true); setError(''); };
  useEffect(() => sessionStorage.removeItem('perpetua.session'), []); // left by the first version
  useEffect(() => {
    if (demo || !snap) return; let off = false;
    const poll = async () => { const a = api.current, v = vref.current; if (!a || !v || document.hidden || busy.current) return; try { const l = await a.live(v.latest); if (off) return; setLive(l); setError(''); if (sref.current && changed(sref.current.held, heldOf(l))) refresh(); } catch (e) { if (!off) setError(explain(e)); } };
    const t = setInterval(poll, 15_000), s = setInterval(() => { if (!document.hidden) refresh(); }, 300_000); return () => { off = true; clearInterval(t); clearInterval(s); };
  }, [demo, !!snap, refresh]);
  useEffect(() => { const h = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPanel('cmd'); return; } if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest?.('input,textarea,select,dialog')) return; const n = +e.key; if (n >= 1 && n <= VIEWS.length) go(VIEWS[n - 1][0]); if (e.key === 'h') setP(o => { const x = { ...o, hide: !o.hide }; savePrefs(x); return x; }); }; addEventListener('keydown', h); return () => removeEventListener('keydown', h); }, [go]);

  const leave = () => { gen.current++; api.current = null; lock.current = null; vref.current = null; setVault(null); setLive(null); setSnap(null); setDemo(false); setSymbol(null); setPanel(''); setDay(null); setTrade(null); setError(''); };
  const leaveRef = useRef(leave); leaveRef.current = leave;
  // Lock after a spell without input. Checked against the clock, so a sleeping laptop locks on wake.
  const active = !!vault && !demo;
  useEffect(() => { if (!active) return; let last = Date.now(); const check = () => { if (Date.now() - last > prefs.idle * 60_000) leaveRef.current(); }, hit = () => { check(); last = Date.now(); }, evs = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const; evs.forEach(e => addEventListener(e, hit, { passive: true, capture: true })); document.addEventListener('visibilitychange', check); const t = setInterval(check, 5_000); return () => { evs.forEach(e => removeEventListener(e, hit, true)); document.removeEventListener('visibilitychange', check); clearInterval(t); }; }, [active, prefs.idle]);
  const [pkOffer, setPkOffer] = useState(false);
  useEffect(() => { if (active) canPasskey().then(ok => setPkOffer(ok && !hasPasskey())); }, [active, panel]);
  const trades = useMemo(() => vault && snap ? buildTrades(vault, snap.held) : [], [vault?.fills, vault?.income, snap]);
  const [from, to] = useMemo(() => { const now = snap?.at ?? Date.now(), p = (s: string, end: boolean) => new Date(s + (end ? 'T23:59:59.999' : 'T00:00:00') + (prefs.tz === 'utc' ? 'Z' : '')).getTime(); if (range === 'custom') { const a = cust[0] ? p(cust[0], false) : 0, b = cust[1] ? Math.min(now, p(cust[1], true)) : now; return a <= b ? [a, b] : [dayStart(b, prefs.tz), b]; } return [range === 'all' ? 0 : dayStart(now - (+range - 1) * DAY, prefs.tz), now]; }, [range, cust, snap, prefs.tz]);
  const r = useMemo(() => vault && snap ? report(vault, trades, { from, to, symbol, tz: prefs.tz, walletNow: snap.wallet }) : null, [vault?.fills, vault?.income, trades, from, to, symbol, prefs.tz, snap]);
  if (!vault || !live || !snap || !r) return <Connect onConnect={connect} onDemo={startDemo} progress={progress} error={error} wait={wait} />;

  const setNote = (id: string, n: Note) => { const v = vref.current!, notes = { ...v.notes }; if (n.note || n.tags.length) notes[id] = n; else delete notes[id]; const nv = { ...v, notes }; vref.current = nv; setVault(nv); if (!demo && lock.current && !noSave.current) saveVault(nv, lock.current.key).catch(() => setError('Your note couldn’t be saved in this browser.')); };
  const label = { '7': 'Last 7 days', '30': 'Last 30 days', '90': 'Last 90 days', all: 'All history', custom: `${date(from || r.from, prefs.tz)} to ${date(to, prefs.tz)}` }[range];
  const ctx: Ctx = { v: vault, trades, r, live, prefs, setPrefs, demo, symbol, setSymbol: s => { setSymbol(s); scrollTo({ top: 0, behavior: 'smooth' }); }, openDay: setDay, openTrade: t => setTrade(t.id), go, setNote, rangeLabel: label,
    candles: async (s, step, a, b) => demo ? (await import('./lib/demo')).demoCandles(s, a, b, step) : api.current!.candles(s, { 6e4: '1m', 3e5: '5m', 9e5: '15m', 36e5: '1h', 144e5: '4h', 864e5: '1d' }[step] ?? '1d', a, b, 499) };
  const V = VIEWS.find(x => x[0] === view)![3], syms = [...new Set(vault.income.filter(i => i.symbol).map(i => i.symbol))].sort(), open: Trade | undefined = trades.find(t => t.id === tradeId);
  return <C.Provider value={ctx}><TipLayer><div className="app">
    <nav className="nav" aria-label="Main"><div className="brand"><img src={import.meta.env.BASE_URL + "icon.svg"} alt="" width={28} height={28} /><span>Perpetua</span></div>{VIEWS.map(([id, l, I]) => <a key={id} href={'#' + id} aria-current={view === id ? 'page' : undefined} onClick={() => scrollTo(0, 0)}><I size={18} /><span>{l}</span>{id === 'live' && live.positions.length > 0 && <em>{live.positions.length}</em>}</a>)}</nav>
    <div className="main"><header className="bar-top"><div className="filters"><Seg label="Date range" v={range} set={setRange} opts={[['7', '7D'], ['30', '30D'], ['90', '90D'], ['all', 'All'], ['custom', 'Custom']]} />{range === 'custom' && <span className="dates"><input type="date" aria-label="From" value={cust[0]} onChange={e => setCust([e.target.value, cust[1]])} /><span>to</span><input type="date" aria-label="To" value={cust[1]} onChange={e => setCust([cust[0], e.target.value])} /></span>}<select aria-label="Market" value={symbol ?? ''} onChange={e => setSymbol(e.target.value || null)}><option value="">All markets</option>{syms.map(s => <option key={s} value={s}>{s}</option>)}</select></div>
      <div className="acts"><button className="ib" onClick={() => setPanel('cmd')} aria-label="Quick search" title="Quick search (⌘K)"><Command size={17} /></button><button className="ib" onClick={() => setPrefs({ hide: !prefs.hide })} aria-pressed={prefs.hide} aria-label={prefs.hide ? 'Show amounts' : 'Hide amounts'} title={(prefs.hide ? 'Show' : 'Hide') + ' amounts (H)'}>{prefs.hide ? <EyeOff size={17} /> : <Eye size={17} />}</button><button className="ib" onClick={() => setPanel('share')} aria-label="Share card" title="Share card"><Share2 size={17} /></button>{!demo && <button className={'ib' + (syncing ? ' spin' : '')} onClick={refresh} disabled={syncing} aria-label="Sync now" title={`Synced ${dateTime(snap.at, prefs.tz)}`}><RefreshCw size={17} /></button>}{!demo && <button className="ib" onClick={leave} aria-label="Lock now" title="Lock now"><LockKeyhole size={17} /></button>}<button className="ib" onClick={() => setPanel('settings')} aria-label="Settings" title="Settings"><Cog size={17} /></button></div></header>
      {demo && <div className="banner"><span><b>Demo data.</b> These trades and prices are invented.</span><button className="btn pri sm" onClick={leave}>Connect your account</button></div>}{pkOffer && !demo && !prefs.pkAsked && <div className="banner"><span>Next time, unlock with {biometric()} instead of typing your passphrase.</span><span className="row"><button className="btn pri sm" onClick={() => { setPrefs({ pkAsked: true }); setPanel('settings'); }}>Set up</button><button className="ib" onClick={() => setPrefs({ pkAsked: true })} aria-label="Dismiss"><X size={16} /></button></span></div>}{error && <div className="banner err" role="alert"><span>{error}</span><button className="ib" onClick={() => setError('')} aria-label="Dismiss"><X size={16} /></button></div>}{vault.warnings.length > 0 && <div className="banner"><span>{vault.warnings.length === 1 ? vault.warnings[0] : `${vault.warnings.length} things couldn’t be read. See Settings for details.`}</span></div>}
      <main key={view} className="view"><V /></main></div>
    {day != null && !open && <DaySheet key={day} t={day} onClose={() => setDay(null)} />}{open && <TradeSheet key={open.id} t={open} onClose={() => setTrade(null)} />}
    {panel === 'settings' && <Settings close={() => setPanel('')} leave={leave} ctx={ctx} store={async v => { if (!lock.current) throw 0; await saveVault(v, lock.current.key); setVault(v); }} snapAt={snap.at} />}{panel === 'share' && <Share close={() => setPanel('')} ctx={ctx} />}
    {panel === 'cmd' && <Cmd close={() => setPanel('')} items={[...VIEWS.map(([id, l], i) => ({ k: l, h: String(i + 1), f: () => go(id) })), ...syms.map(s => ({ k: `Filter to ${s}`, h: '', f: () => setSymbol(s) })), { k: 'Show all markets', h: '', f: () => setSymbol(null) }, { k: prefs.hide ? 'Show amounts' : 'Hide amounts', h: 'H', f: () => setPrefs({ hide: !prefs.hide }) }, ...(['light', 'dark', 'auto'] as const).map(t => ({ k: `Theme: ${t === 'auto' ? 'match system' : t}`, h: '', f: () => setPrefs({ theme: t }) }))]} />}
  </div></TipLayer></C.Provider>;
}
function Passkey() {
  const [can, setCan] = useState<boolean | null>(null), [on, setOn] = useState(hasPasskey), [pass, setPass] = useState(''), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [msg, setMsg] = useState(''), [fin, setFin] = useState<(() => Promise<void>) | null>(null), n = biometric();
  useEffect(() => { canPasskey().then(setCan); }, []);
  const ok = () => { setOn(true); setOpen(false); setPass(''); setFin(null); setMsg(''); };
  const start = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setMsg(''); try { const r = await createPasskey(pass); if (r.done) ok(); else { setPass(''); setFin(() => r.finish); } } catch (x) { setMsg(passkeyError(x)); } finally { setBusy(false); } };
  const finish = async () => { setBusy(true); setMsg(''); try { await fin!(); ok(); } catch (x) { setMsg(passkeyError(x)); } finally { setBusy(false); } };
  if (can === null) return null;
  return <div className="pk">{on ? <div className="tools"><span className="up">✓ {n} unlock is on</span><button className="btn" onClick={() => { removePasskey(); setOn(false); }}>Turn off</button></div> : !can ? <p className="mut sm">Face ID or fingerprint unlock isn’t available in this browser.</p> : fin ? <div className="tools"><span>Passkey created. Confirm once more to finish.</span><button className="btn pri" disabled={busy} onClick={finish}>Finish setup</button></div> : open ? <form onSubmit={start} className="tools"><input type="password" autoFocus required value={pass} onChange={e => setPass(e.target.value)} placeholder="Your current passphrase" aria-label="Your current passphrase" autoComplete="off" /><button className="btn pri" disabled={busy}>{busy ? 'Waiting…' : 'Continue'}</button></form> : <button className="btn" onClick={() => setOpen(true)}>Turn on {n} unlock</button>}{msg && <p className="warn" role="alert">{msg}</p>}</div>;
}
function Cmd({ items, close }: { items: { k: string; h: string; f: () => void }[]; close: () => void }) {
  const [q, set] = useState(''), [i, setI] = useState(0), m = items.filter(x => x.k.toLowerCase().includes(q.toLowerCase())).slice(0, 9), run = (x?: typeof m[0]) => { if (x) { close(); x.f(); } };
  return <Sheet title="Quick search" onClose={close}><input className="cmd-i" autoFocus value={q} placeholder="Go to a page, filter a market, change theme" aria-label="Quick search" onChange={e => { set(e.target.value); setI(0); }} onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setI(Math.min(m.length - 1, i + 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setI(Math.max(0, i - 1)); } if (e.key === 'Enter') run(m[i]); }} /><ul className="cmd">{m.map((x, j) => <li key={x.k}><button className={i === j ? 'on' : ''} onClick={() => run(x)}><span>{x.k}</span>{x.h && <kbd>{x.h}</kbd>}</button></li>)}</ul></Sheet>;
}
function Share({ ctx, close }: { ctx: Ctx; close: () => void }) {
  const [money, setMoney] = useState(false), [img, setImg] = useState<{ u: string; b: Blob } | null>(null);
  useEffect(() => { let u = '', on = true; setHidden(false); const p = shareCard(ctx.r, ctx.symbol ? `${ctx.symbol}, ${ctx.rangeLabel}` : ctx.rangeLabel, ctx.prefs.tz, money, ctx.demo); setHidden(ctx.prefs.hide); p.then(b => { if (on) { u = URL.createObjectURL(b); setImg({ u, b }); } }); return () => { on = false; if (u) URL.revokeObjectURL(u); }; }, [money, ctx.r]);
  return <Sheet title="Share card" sub="An image of this range. Nothing is uploaded." onClose={close}>{img && <img className="shot" src={img.u} alt="Preview of your share card" />}<div className="tools"><Seg label="Amounts" v={money ? 1 : 0} set={v => setMoney(!!v)} opts={[[0, 'Percentages only'], [1, 'Include dollar amounts']]} /><button className="btn pri" disabled={!img} onClick={() => img && download('perpetua.png', img.b)}>Download image</button></div></Sheet>;
}
function Settings({ close, leave, ctx, store, snapAt }: { close: () => void; leave: () => void; ctx: Ctx; store: (v: Vault) => Promise<void>; snapAt: number }) {
  const { v, prefs, setPrefs, demo, r } = ctx, [msg, setMsg] = useState(''), [sure, setSure] = useState(false), [fp, setFp] = useState('');
  useEffect(() => { if (!demo) fingerprint(v.id).then(setFp); }, [v.id, demo]);
  const restore = async (f?: File) => { if (!f) return; try { const o = JSON.parse(await f.text()) as Vault, ok = (a: unknown) => Array.isArray(a) && a.every(x => x && Number.isFinite(x.time)); if (o?.id !== v.id) { setMsg('That backup belongs to a different account.'); return; } if (!ok(o.income) || !ok(o.fills) || !Array.isArray(o.coverage)) throw 0; const m = { ...mergeVault({ ...o, prices: o.prices ?? {}, latest: o.latest ?? {}, notes: o.notes ?? {} }, v), warnings: v.warnings }; await store(m); setMsg('Backup restored and merged.'); } catch { setMsg('That file isn’t a readable Perpetua backup.'); } };
  return <Sheet title="Settings" onClose={close}><div className="set">
    <div><h3>Theme</h3><Seg label="Theme" v={prefs.theme} set={theme => setPrefs({ theme })} opts={[['auto', 'Match system'], ['light', 'Light'], ['dark', 'Dark']]} /></div><div><h3>Days and hours</h3><Seg label="Time zone" v={prefs.tz} set={tz => setPrefs({ tz })} opts={[['local', 'My time zone'], ['utc', 'UTC, like Binance']]} /></div></div>
    <h3 className="sub">Your data</h3><dl className="kv"><div><dt>History saved</dt><dd>{v.coverage.map(c => `${date(c[0], prefs.tz)} to ${date(c[1], prefs.tz)}`).join(', ')}</dd></div><div><dt>Records</dt><dd>{plural(v.fills.length, 'fill')}, {plural(v.income.length, 'ledger entry').replace('entrys', 'entries')}</dd></div><div><dt>Last sync</dt><dd>{dateTime(snapAt, prefs.tz)}</dd></div><div><dt>Fills matched to ledger</dt><dd>{r.matched == null ? '–' : pct(r.matched, 1)}</dd></div></dl>
    <p className="mut sm">Binance only shares the last three months. Perpetua keeps what it has already read in this browser, so your history grows if you visit at least once a month. Saved history is encrypted with your passphrase. Backup files are not, so keep them somewhere safe.</p>{v.warnings.map(w => <p key={w} className="warn">{w}</p>)}
    {!demo && <><div className="tools"><button className="btn" onClick={() => download('perpetua-backup.json', JSON.stringify(v), 'application/json')}>Download backup</button><label className="btn">Restore backup<input type="file" accept="application/json" hidden onChange={e => restore(e.target.files?.[0])} /></label></div>{msg && <p role="status" className="pnote">{msg}</p>}</>}
    {!demo && <><h3 className="sub">Security</h3><Passkey /><Seg label="Lock after" v={prefs.idle} set={idle => setPrefs({ idle })} opts={[[5, 'Lock after 5 min'], [15, '15 min'], [60, '1 hour']]} /><p className="mut sm">Account fingerprint, used to lock this dashboard to your account. It can’t be turned back into your key or account number.</p><code className="fp">{fp}</code></>}<h3 className="sub">Connection</h3><div className="tools">{demo ? <button className="btn" onClick={leave}>Leave demo</button> : <><button className="btn" onClick={leave}>Lock now</button><button className="btn bad" onClick={async () => { if (!sure) { setSure(true); return; } try { leave(); await eraseAll(); } catch { setMsg('The saved history couldn’t be erased.'); } }}>{sure ? 'Erase history, notes and key for good?' : 'Disconnect and erase everything'}</button></>}</div></Sheet>;
}
