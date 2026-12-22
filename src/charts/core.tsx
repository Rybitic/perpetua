import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
export type Tip = { x: number; y: number; title: string; rows: { k: string; v: string; c?: string }[]; foot?: string } | null;
const Ctx = createContext<(t: Tip) => void>(() => {});
export const useTip = () => useContext(Ctx);
export function TipLayer({ children }: { children: ReactNode }) {
  const [t, set] = useState<Tip>(null), ref = useRef<HTMLDivElement>(null), [p, setP] = useState({ l: 0, t: 0 });
  useLayoutEffect(() => { if (!t || !ref.current) return; if (!ref.current.matches(':popover-open')) ref.current.showPopover(); const r = ref.current.getBoundingClientRect(); let l = t.x + 16; if (l + r.width > innerWidth - 8) l = t.x - r.width - 16; setP({ l: Math.max(8, l), t: Math.min(innerHeight - r.height - 8, Math.max(8, t.y - r.height / 2)) }); }, [t]);
  useEffect(() => { const h = () => set(null); addEventListener('scroll', h, true); return () => removeEventListener('scroll', h, true); }, []);
  return <Ctx.Provider value={set}>{children}{t && <div ref={ref} popover="manual" className="tip" style={{ left: p.l, top: p.t }} role="status"><div className="tip-t">{t.title}</div>{t.rows.map((r, i) => <div className="tip-r" key={i}><b>{r.v}</b><span>{r.c && <i style={{ background: r.c }} />}{r.k}</span></div>)}{t.foot && <div className="tip-f">{t.foot}</div>}</div>}</Ctx.Provider>;
}
export function useWidth(init = 640) {
  const [w, set] = useState(init), ro = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => { ro.current?.disconnect(); if (!el) return; set(el.clientWidth || init); ro.current = new ResizeObserver(e => set(Math.round(e[0].contentRect.width) || init)); ro.current.observe(el); }, [init]);
  return [ref, w] as const;
}
export function ticks(lo: number, hi: number, n = 4) {
  if (lo === hi) { lo -= 1; hi += 1; } const s = (hi - lo) / n, m = 10 ** Math.floor(Math.log10(s)), k = [1, 2, 2.5, 5, 10].find(x => x * m >= s)! * m, a: number[] = [];
  for (let v = Math.ceil(lo / k - 1e-9) * k; v <= hi + k * 1e-6; v += k) a.push(Math.abs(v) < k * 1e-6 ? 0 : v); return a;
}
export const tone = (n: number) => n > 0 ? 'var(--gain)' : n < 0 ? 'var(--loss)' : 'var(--ink3)';
/** Keyboard + pointer helper: turns an index-based chart into something focusable and arrow-navigable. */
export function useIndex(n: number, show: (i: number | null, x?: number, y?: number) => void) {
  const [i, set] = useState<number | null>(null), tip = useTip();
  const go = (k: number | null, x?: number, y?: number) => { set(k); show(k, x, y); };
  return { i, go, leave: () => { set(null); tip(null); }, key: (e: React.KeyboardEvent, at: (i: number) => [number, number]) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d || !n) return; e.preventDefault(); const k = Math.max(0, Math.min(n - 1, (i ?? (d > 0 ? -1 : n)) + d)); go(k, ...at(k)); } };
}
