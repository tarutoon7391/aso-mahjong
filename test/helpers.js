// テスト用の小道具
import { parseKinds } from '../server/engine/tiles.js';
import { evaluateHand } from '../server/engine/yaku.js';
import { calcPayments } from '../server/engine/score.js';

export const h = parseKinds;
export const EAST = 27, SOUTH = 28, WEST = 29, NORTH = 30;

// 手牌文字列から役と点数を出す。
//   hand: 門前部分（和了牌を含む） / win: 和了牌（1枚ぶんの文字列）
//   opts: melds, tsumo, riichi, dealer など
export function score(hand, win, opts = {}) {
  const result = evaluateHand({
    closed: h(hand),
    melds: opts.melds || [],
    winKind: h(win)[0],
    tsumo: !!opts.tsumo,
    riichi: !!opts.riichi,
    doubleRiichi: !!opts.doubleRiichi,
    ippatsu: !!opts.ippatsu,
    haitei: !!opts.haitei,
    houtei: !!opts.houtei,
    rinshan: !!opts.rinshan,
    chankan: !!opts.chankan,
    tenhou: !!opts.tenhou,
    chiihou: !!opts.chiihou,
    seatWind: opts.seatWind ?? SOUTH,
    roundWind: opts.roundWind ?? EAST,
    doraKinds: opts.dora ? h(opts.dora) : [],
    uraKinds: opts.ura ? h(opts.ura) : [],
    redCount: opts.red || 0,
  });
  if (!result) return null;
  const dealer = opts.dealer ? 0 : 1;
  const payments = calcPayments({ base: result.base, winner: 0, loser: opts.tsumo ? null : 2, dealer, honba: opts.honba || 0 });
  return {
    ...result,
    names: result.yaku.map(([n]) => n),
    total: payments.reduce((s, p) => s + p.amount, 0),
    pays: payments.map((p) => p.amount).sort((a, b) => a - b),
  };
}

export const pon = (k) => ({ type: 'ko', kind: h(k)[0], open: true });
export const chi = (k) => ({ type: 'shun', kind: h(k)[0], open: true });
export const minkan = (k) => ({ type: 'kan', kind: h(k)[0], open: true });
export const ankan = (k) => ({ type: 'kan', kind: h(k)[0], open: false });
