import { ArrowRight, ExternalLink, Fingerprint, KeyRound, LockKeyhole } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Creds, Env } from './lib/types';
import type { Progress } from './lib/binance';
import { eraseAll, makeLock, openLock, savedLock, type Lock } from './lib/store';
import { biometric, hasPasskey, passkeyError, unlockWithPasskey } from './lib/passkey';
import { OWNER } from './owner';
import { Seg } from './ui';
export function Connect({ onConnect, onDemo, progress, error, wait }: { onConnect: (c: Creds, l: Lock) => Promise<boolean>; onDemo: () => void; progress: Progress | null; error: string; wait: boolean }) {
  const [locked, setLocked] = useState(!!savedLock()), [key, setKey] = useState(''), [secret, setSecret] = useState(''), [env, setEnv] = useState<Env>('live'), [again, setAgain] = useState(''), [sure, setSure] = useState(false), [pass, setPass] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setErr('');
    if (!locked && pass.length < 3) { setErr('Use a passphrase of at least 3 characters.'); return; }
    if (!locked && pass !== again) { setErr('The two passphrases don’t match.'); return; }
    setBusy(true); try {
      if (locked) { let o; try { o = await openLock(savedLock()!, pass); } catch { setErr('That passphrase doesn’t match.'); return; } await onConnect(o.creds, o); return; }
      const c: Creds = { key: key.trim(), secret: secret.trim(), env }; await onConnect(c, await makeLock(c, pass));
    } finally { setBusy(false); setPass(''); setAgain(''); } };
  const [slow, setSlow] = useState(false), stage = progress?.label;
  useEffect(() => { setSlow(false); if (!busy || wait) return; const t = setTimeout(() => setSlow(true), 15_000); return () => clearTimeout(t); }, [busy, wait, stage, progress?.done]);
  const [pk] = useState(hasPasskey);
  const face = async () => { setErr(''); let o; try { o = await unlockWithPasskey(); } catch (e) { setErr(passkeyError(e)); return; } setBusy(true); try { await onConnect(o.creds, o); } finally { setBusy(false); } };
  return <main className="connect"><section className="cn-l"><div className="brand"><img src={import.meta.env.BASE_URL + "icon.svg"} alt="" width={34} height={34} />Perpetua</div><h1>See how you really trade.</h1><p className="lede">Connect Binance Futures and your fills, fees and funding become a clear picture of what works, what costs you, and what to change.</p><Rays />{!OWNER && <button className="btn big" onClick={onDemo} disabled={busy}>Explore with demo data <ArrowRight size={17} /></button>}</section>
    <section className="cn-r"><form onSubmit={submit} className="card" autoComplete="off"><h2>{locked ? 'Unlock your key' : 'Connect your account'}</h2>
      {busy ? <div className="prog" role="status"><p>{wait ? 'Pausing to stay within Binance’s limits. This continues by itself.' : progress?.label ?? 'Checking your key'}…</p><div className="bar"><i style={{ width: `${progress ? Math.max(4, progress.done / Math.max(1, progress.total) * 100) : 4}%`, background: 'var(--accent)' }} /></div><small>The first sync reads three months of history and can take a few minutes. Keep this tab open.</small>{slow && <p className="warn">This is taking longer than usual. <button type="button" className="link" onClick={() => location.reload()}>Start over</button></p>}</div> : <>
      {locked ? <>{pk && <><button type="button" className="btn pri" onClick={face}><Fingerprint size={18} /> Unlock with {biometric()}</button><p className="or">or use your passphrase</p></>}<label>Passphrase<input type="password" value={pass} onChange={e => setPass(e.target.value)} required autoFocus={!pk} autoComplete="off" /></label><button className={pk ? 'btn' : 'btn pri'}><LockKeyhole size={16} /> Unlock</button><button type="button" className="link" onClick={async () => { if (!sure) { setSure(true); return; } try { await eraseAll(); setLocked(false); setSure(false); setPass(''); } catch { setErr('The saved data couldn’t be erased.'); } }}>{sure ? 'Erase the saved key and history from this browser?' : 'Forgot it? Start again'}</button></> : <>
        <Seg label="Environment" v={env} set={setEnv} opts={[['live', 'Live account'], ['demo-trading', 'Binance demo trading']]} />
        <label>API key<input value={key} onChange={e => setKey(e.target.value)} required spellCheck={false} autoComplete="off" /></label><label>Secret key<input type="password" value={secret} onChange={e => setSecret(e.target.value)} required autoComplete="off" /></label>
        <label>Create a passphrase<input type="password" value={pass} onChange={e => setPass(e.target.value)} minLength={3} required autoComplete="new-password" /></label><label>Repeat passphrase<input type="password" value={again} onChange={e => setAgain(e.target.value)} required autoComplete="new-password" /></label><small className="mut">You’ll need it each time you open the dashboard. It encrypts your key and history on this device, and it can’t be recovered. At least 3 characters; longer is much safer.</small>
        <button className="btn pri"><KeyRound size={16} /> Connect</button></>}</>}
      {(err || error) && !busy && <p className="warn" role="alert">{err || error}</p>}</form>
      <div className="how"><h3>Make a read-only key</h3><ol><li>Open <a href="https://www.binance.com/en/my/settings/api-management" target="_blank" rel="noreferrer">API Management <ExternalLink size={13} /></a> on Binance and create a key.</li><li>Leave only <b>Enable Reading</b> on. Keep trading and withdrawals off.</li><li>Paste both parts here.</li></ol><p>Your keys stay in this browser. They sign requests here and go straight to Binance, never to a server of ours. This page can’t place orders. Anyone else who opens this link sees only this screen, never your data.</p></div></section></main>;
}
function Rays() { const n = 72; return <svg className="rays" viewBox="0 0 360 180" aria-hidden="true">{Array.from({ length: n }, (_, i) => { const a = -Math.PI / 2 + (i + .5) / n * Math.PI, v = Math.sin(i * 1.7) * .5 + Math.sin(i * .61 + 1) * .5, up = v > -.25, l = Math.abs(v + .25), r1 = up ? 102 : 98, r2 = up ? 104 + l * 58 : 96 - l * 50, p = (r: number) => `${(180 + r * Math.sin(a)).toFixed(1)},${(176 - r * Math.cos(a)).toFixed(1)}`; return <path key={i} d={`M${p(r1)}L${p(r2)}`} stroke={up ? 'var(--gain)' : 'var(--loss)'} strokeWidth={3} strokeLinecap="round" />; })}</svg>; }
