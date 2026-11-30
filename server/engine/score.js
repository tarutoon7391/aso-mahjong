// 点数計算。翻・符から基本点を出し、誰が誰にいくら払うかの一覧を作る。
// 支払いを一覧（{ from, to, amount }）で返すのは、後で能力のフックが書き換えられるようにするため。

const ceil100 = (n) => Math.ceil(n / 100) * 100;

// 基本点（子のロンなら ×4、親のロンなら ×6 する前の値）
export function basePoints(han, fu, yakuman = 0) {
  if (yakuman > 0) return 8000 * yakuman;
  if (han >= 13) return 8000;
  if (han >= 11) return 6000;
  if (han >= 8) return 4000;
  if (han >= 6) return 3000;
  if (han >= 5) return 2000;
  return Math.min(2000, fu * 2 ** (han + 2));
}

export function limitName(han, fu, yakuman = 0) {
  if (yakuman > 0) return yakuman > 1 ? `${yakuman}倍役満` : '役満';
  if (han >= 13) return '数え役満';
  if (han >= 11) return '三倍満';
  if (han >= 8) return '倍満';
  if (han >= 6) return '跳満';
  if (han >= 5 || fu * 2 ** (han + 2) >= 2000) return '満貫';
  return '';
}

// 支払い一覧。loser が null ならツモ。
export function calcPayments({ base, winner, loser = null, dealer, honba = 0 }) {
  if (loser !== null) {
    const amount = ceil100(base * (winner === dealer ? 6 : 4)) + 300 * honba;
    return [{ from: loser, to: winner, amount }];
  }
  const payments = [];
  for (let seat = 0; seat < 4; seat++) {
    if (seat === winner) continue;
    const mult = winner === dealer || seat === dealer ? 2 : 1;
    payments.push({ from: seat, to: winner, amount: ceil100(base * mult) + 100 * honba });
  }
  return payments;
}
