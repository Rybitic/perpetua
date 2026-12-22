export type Env = 'live' | 'demo-trading';
export interface Creds { key: string; secret: string; env: Env }

export interface Income { type: string; symbol: string; amount: number; asset: string; time: number; tranId: string; tradeId: string }
export interface Fill {
  symbol: string; id: number; orderId: number; side: 'BUY' | 'SELL'; positionSide: string;
  price: number; qty: number; quote: number; realized: number; fee: number; feeAsset: string;
  marginAsset: string; time: number; maker: boolean;
}
export interface Position {
  symbol: string; positionSide: string; amt: number; entry: number; breakEven: number; mark: number; upnl: number;
  liq: number; notional: number; margin: number; maint: number; isolated: boolean; leverage: number | null; asset: string;
}
export interface OpenOrder {
  id: string; symbol: string; side: 'BUY' | 'SELL'; positionSide: string; type: string; price: number; trigger: number;
  qty: number; closeAll: boolean; reduceOnly: boolean; time: number;
}
export interface Asset { asset: string; wallet: number; upnl: number }
export interface Live {
  at: number; assets: Asset[]; positions: Position[]; orders: OpenOrder[]; stopsKnown: boolean;
  walletUsd: number; upnlUsd: number; maintUsd: number; marginUsd: number; availableUsd: number;
}
export interface Note { note: string; tags: string[]; rating: number }
export interface Vault {
  id: string; income: Income[]; fills: Fill[]; coverage: [number, number][];
  /** USD price of non-stable assets, by asset then UTC day start (ms) */
  prices: Record<string, Record<number, number>>;
  latest: Record<string, number>; notes: Record<string, Note>; warnings: string[];
}
export interface Candle { t: number; o: number; h: number; l: number; c: number }
export interface Trade {
  id: string; symbol: string; side: 'LONG' | 'SHORT'; open: number; close: number | null; entry: number; exit: number;
  qty: number; notional: number; realized: number; fees: number; funding: number; net: number; fills: Fill[];
  /** opened before the available history, so entry data is incomplete */
  partial: boolean; roi: number; hold: number;
}
export type TZ = 'local' | 'utc';
