import { createContext, useContext } from 'react';
import type { Report } from './lib/engine';
import type { Candle, Live, Note, Trade, Vault } from './lib/types';
import type { Prefs } from './lib/store';
export interface App { v: Vault; trades: Trade[]; r: Report; live: Live; prefs: Prefs; setPrefs: (p: Partial<Prefs>) => void; demo: boolean; symbol: string | null; setSymbol: (s: string | null) => void; openDay: (t: number) => void; openTrade: (t: Trade) => void; go: (v: string) => void; setNote: (id: string, n: Note) => void; candles: (s: string, step: number, from: number, to: number) => Promise<Candle[]>; rangeLabel: string }
export const C = createContext<App>(null as unknown as App);
export const useApp = () => useContext(C);
