/** 四本値（時刻はUTCのエポックms、古い→新しい順） */
export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

export type FxInterval = "1h" | "15m" | "5m" | "1m";

export interface FxRawData {
  provider: string;
  candles: Record<FxInterval, Candle[]>;
  /** プロバイダが返した最新値（なければ1分足の終値を使う） */
  lastPrice?: number;
  fetchedAt: string;
}

export interface FxProvider {
  name: string;
  fetchAll(): Promise<FxRawData>;
}

/** 各時間足で取得する本数（1H は前日高安の算出に3営業日分） */
export const OUTPUT_SIZE: Record<FxInterval, number> = {
  "1h": 80,
  "15m": 96,
  "5m": 120,
  "1m": 120,
};

export function sortAndClean(list: Candle[]): Candle[] {
  return list
    .filter((x) => [x.t, x.o, x.h, x.l, x.c].every((n) => Number.isFinite(n)) && x.h >= x.l)
    .sort((a, b) => a.t - b.t);
}
