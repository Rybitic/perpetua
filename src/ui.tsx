import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Table2, X, LineChart as LC } from 'lucide-react';
import { usd } from './lib/fmt';
export interface TableData { cols: string[]; rows: (string | number)[][] }
export function Card({ title, hint, children, table, className = '', right }: { title?: string; hint?: string; children: ReactNode; table?: TableData; className?: string; right?: ReactNode }) {
  const [t, set] = useState(false);
  return <section className={'card ' + className}>{title && <header><div><h2>{title}</h2>{hint && <p>{hint}</p>}</div><div className="card-r">{right}{table && <button className="ib" onClick={() => set(!t)} aria-pressed={t} aria-label={t ? 'Show chart' : 'Show as table'} title={t ? 'Show chart' : 'Show as table'}>{t ? <LC size={16} /> : <Table2 size={16} />}</button>}</div></header>}
    {t && table ? <div className="tw short"><table><thead><tr>{table.cols.map(c => <th key={c}>{c}</th>)}</tr></thead><tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table></div> : children}</section>;
}
export const Money = ({ v, sign = true, dp }: { v: number; sign?: boolean; dp?: number }) => <span className={'m ' + (v > 0 ? 'up' : v < 0 ? 'dn' : '')}>{usd(v, { sign, dp })}</span>;
export const Stat = ({ k, v, sub, tone }: { k: string; v: ReactNode; sub?: ReactNode; tone?: number }) => <div className="stat"><span>{k}</span><b className={tone == null ? '' : tone > 0 ? 'up' : tone < 0 ? 'dn' : ''}>{v}</b>{sub && <small>{sub}</small>}</div>;
export const Side = ({ s }: { s: 'LONG' | 'SHORT' }) => <span className={'side ' + (s === 'LONG' ? 'l' : 's')}>{s === 'LONG' ? '↑ Long' : '↓ Short'}</span>;
export function Seg<T extends string | number>({ v, set, opts, label }: { v: T; set: (v: T) => void; opts: [T, string][]; label: string }) { return <div className="seg" role="group" aria-label={label}>{opts.map(([k, l]) => <button key={String(k)} aria-pressed={v === k} onClick={() => set(k)}>{l}</button>)}</div>; }
export function Sheet({ title, sub, onClose, children }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} className="sheet" onCancel={e => { e.preventDefault(); onClose(); }} onClick={e => { if (e.target === ref.current) onClose(); }}><div className="sheet-in"><header><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div><button className="ib" onClick={onClose} aria-label="Close"><X size={18} /></button></header>{children}</div></dialog>;
}
export function download(name: string, data: string | Blob, type = 'text/plain') { const u = URL.createObjectURL(typeof data === 'string' ? new Blob([data], { type }) : data), a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); }
