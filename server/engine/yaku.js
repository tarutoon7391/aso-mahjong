// 役判定と符計算。能力による分岐はここに書かない（点数や和了可否の変更はフック側で行う）。
//
// evaluateHand(ctx) の ctx:
//   closed:   門前部分の種類番号の配列（和了牌を含む 3n+2 枚）
//   melds:    副露 [{ type: 'shun'|'ko'|'kan', kind, open }]（暗槓は open: false）
//   winKind:  和了牌の種類番号
//   tsumo, riichi, doubleRiichi, ippatsu, haitei, houtei, rinshan, chankan, tenhou, chiihou
//   seatWind, roundWind: 自風・場風の種類番号（27〜30）
//   doraKinds, uraKinds: ドラ・裏ドラの種類番号の配列
//   redCount: 赤ドラの枚数
//   wildKinds: 万能牌が化けた種類（ドラから除く） / forceUra: リーチなしでも裏ドラを数える
// 戻り値: { yaku: [[名前, 翻]], han, fu, yakuman, base } / 役なしは null
import { toCounts, isHonor, isTerminal, isYaochu } from './tiles.js';
import { decompose, isChiitoi, isKokushi } from './agari.js';
import { basePoints } from './score.js';

const GREEN = new Set([19, 20, 21, 23, 25, 32]);
const isDragon = (i) => i >= 31;
const isWind = (i) => i >= 27 && i <= 30;

function setKinds(s) {
  if (s.type === 'shun') return [s.kind, s.kind + 1, s.kind + 2];
  if (s.type === 'kan') return [s.kind, s.kind, s.kind, s.kind];
  return [s.kind, s.kind, s.kind];
}

// 和了牌がどの部分に入るか（待ちの形）の候補
function waitOptions(d, w) {
  const opts = [];
  if (d.pair === w) opts.push({ type: 'tanki', set: -1 });
  d.sets.forEach((s, j) => {
    if (s.type === 'ko') {
      if (s.kind === w) opts.push({ type: 'shanpon', set: j });
      return;
    }
    const n = s.kind % 9;
    if (w === s.kind) opts.push({ type: n === 6 ? 'penchan' : 'ryanmen', set: j });
    else if (w === s.kind + 1) opts.push({ type: 'kanchan', set: j });
    else if (w === s.kind + 2) opts.push({ type: n === 0 ? 'penchan' : 'ryanmen', set: j });
  });
  return opts;
}

// 状況役（リーチ、ツモなど）
function situational(ctx, menzen) {
  const y = [];
  if (ctx.doubleRiichi) y.push(['ダブルリーチ', 2]);
  else if (ctx.riichi) y.push(['リーチ', 1]);
  if (ctx.ippatsu && (ctx.riichi || ctx.doubleRiichi)) y.push(['一発', 1]);
  if (menzen && ctx.tsumo) y.push(['門前清自摸和', 1]);
  if (ctx.haitei) y.push(['海底摸月', 1]);
  if (ctx.houtei) y.push(['河底撈魚', 1]);
  if (ctx.rinshan) y.push(['嶺上開花', 1]);
  if (ctx.chankan) y.push(['槍槓', 1]);
  return y;
}

function finish(ctx, yaku, fu, allKinds) {
  let han = yaku.reduce((s, [, h]) => s + h, 0);
  if (han === 0) return null;
  // 万能牌が化けた牌はドラに数えない
  const wild = ctx.wildKinds || [];
  const count = (kinds) => kinds.reduce((s, k) =>
    s + allKinds.filter((x) => x === k).length - wild.filter((x) => x === k).length, 0);
  const dora = count(ctx.doraKinds || []);
  const ura = ctx.riichi || ctx.doubleRiichi || ctx.forceUra ? count(ctx.uraKinds || []) : 0;
  const red = ctx.redCount || 0;
  const list = yaku.slice();
  if (dora) list.push(['ドラ', dora]);
  if (ura) list.push(['裏ドラ', ura]);
  if (red) list.push(['赤ドラ', red]);
  han += dora + ura + red;
  return { yaku: list, han, fu, yakuman: 0, base: basePoints(han, fu, 0) };
}

function yakumanResult(names) {
  return {
    yaku: names.map((n) => [n, 13]),
    han: 13 * names.length,
    fu: 0,
    yakuman: names.length,
    base: basePoints(0, 0, names.length),
  };
}

function suitInfo(allKinds) {
  const suits = new Set();
  let honor = false;
  for (const k of allKinds) {
    if (isHonor(k)) honor = true;
    else suits.add(Math.floor(k / 9));
  }
  return { suits, honor };
}

function evalChiitoi(ctx) {
  const all = ctx.closed;
  if (all.every(isHonor)) return yakumanResult(['字一色']);
  if (ctx.tenhou) return yakumanResult(['天和']);
  if (ctx.chiihou) return yakumanResult(['地和']);
  const yaku = situational(ctx, true);
  yaku.push(['七対子', 2]);
  if (all.every((k) => !isYaochu(k))) yaku.push(['断么九', 1]);
  if (all.every(isYaochu)) yaku.push(['混老頭', 2]);
  const { suits, honor } = suitInfo(all);
  if (suits.size === 1) yaku.push(honor ? ['混一色', 3] : ['清一色', 6]);
  return finish(ctx, yaku, 25, all);
}

function evalRegular(ctx, d, wait, menzen) {
  const sets = d.sets.map((s, j) => ({
    type: s.type,
    kind: s.kind,
    // ロンで完成した刻子は明刻扱い
    concealed: !(!ctx.tsumo && wait.type === 'shanpon' && wait.set === j),
  }));
  for (const m of ctx.melds) sets.push({ type: m.type, kind: m.kind, concealed: !m.open });
  const pair = d.pair;
  const all = [pair, pair, ...sets.flatMap(setKinds)];
  const kos = sets.filter((s) => s.type !== 'shun');
  const shuns = sets.filter((s) => s.type === 'shun');
  const kans = sets.filter((s) => s.type === 'kan');
  const concealedKos = kos.filter((s) => s.concealed).length;
  const hasKo = (k) => kos.some((s) => s.kind === k);
  const hasShun = (k) => shuns.some((s) => s.kind === k);
  const { suits, honor } = suitInfo(all);

  // ---- 役満 ----
  const ym = [];
  if (ctx.tenhou) ym.push('天和');
  if (ctx.chiihou) ym.push('地和');
  if (concealedKos === 4) ym.push('四暗刻');
  if (hasKo(31) && hasKo(32) && hasKo(33)) ym.push('大三元');
  const windKos = [27, 28, 29, 30].filter(hasKo).length;
  if (windKos === 4) ym.push('大四喜');
  else if (windKos === 3 && isWind(pair)) ym.push('小四喜');
  if (all.every(isHonor)) ym.push('字一色');
  if (all.every(isTerminal)) ym.push('清老頭');
  if (all.every((k) => GREEN.has(k))) ym.push('緑一色');
  if (kans.length === 4) ym.push('四槓子');
  if (menzen && ctx.melds.length === 0 && suits.size === 1 && !honor) {
    const base = [...suits][0] * 9;
    const c = toCounts(all);
    let ok = c[base] >= 3 && c[base + 8] >= 3;
    for (let i = 1; i <= 7; i++) if (c[base + i] < 1) ok = false;
    if (ok) ym.push('九蓮宝燈');
  }
  if (ym.length) return yakumanResult(ym);

  // ---- 通常役 ----
  const yaku = situational(ctx, menzen);
  const yakuhaiPair = isDragon(pair) || pair === ctx.seatWind || pair === ctx.roundWind;
  const pinfu = menzen && shuns.length === 4 && !yakuhaiPair && wait.type === 'ryanmen';

  if (all.every((k) => !isYaochu(k))) yaku.push(['断么九', 1]);
  if (pinfu) yaku.push(['平和', 1]);

  if (menzen) {
    const shunCount = {};
    for (const s of d.sets) if (s.type === 'shun') shunCount[s.kind] = (shunCount[s.kind] || 0) + 1;
    const same = Object.values(shunCount).reduce((s, n) => s + Math.floor(n / 2), 0);
    if (same >= 2) yaku.push(['二盃口', 3]);
    else if (same === 1) yaku.push(['一盃口', 1]);
  }

  for (const [k, name] of [[31, '白'], [32, '發'], [33, '中']]) if (hasKo(k)) yaku.push([`役牌 ${name}`, 1]);
  if (hasKo(ctx.seatWind)) yaku.push(['自風牌', 1]);
  if (hasKo(ctx.roundWind)) yaku.push(['場風牌', 1]);

  for (let n = 0; n < 7; n++) {
    if (hasShun(n) && hasShun(n + 9) && hasShun(n + 18)) {
      yaku.push(['三色同順', menzen ? 2 : 1]);
      break;
    }
  }
  for (let b = 0; b < 27; b += 9) {
    if (hasShun(b) && hasShun(b + 3) && hasShun(b + 6)) {
      yaku.push(['一気通貫', menzen ? 2 : 1]);
      break;
    }
  }

  const everySetYaochu = isYaochu(pair) && sets.every((s) => setKinds(s).some(isYaochu));
  if (everySetYaochu && shuns.length > 0) {
    if (honor) yaku.push(['混全帯么九', menzen ? 2 : 1]);
    else yaku.push(['純全帯么九', menzen ? 3 : 2]);
  }

  if (shuns.length === 0) yaku.push(['対々和', 2]);
  if (concealedKos === 3) yaku.push(['三暗刻', 2]);
  for (let n = 0; n < 9; n++) {
    if (hasKo(n) && hasKo(n + 9) && hasKo(n + 18)) {
      yaku.push(['三色同刻', 2]);
      break;
    }
  }
  if (kans.length === 3) yaku.push(['三槓子', 2]);
  const dragonKos = [31, 32, 33].filter(hasKo).length;
  if (dragonKos === 2 && isDragon(pair)) yaku.push(['小三元', 2]);
  if (all.every(isYaochu)) yaku.push(['混老頭', 2]);
  if (suits.size === 1) yaku.push(honor ? ['混一色', menzen ? 3 : 2] : ['清一色', menzen ? 6 : 5]);

  // ---- 符 ----
  let fu;
  if (pinfu) {
    fu = ctx.tsumo ? 20 : 30;
  } else {
    fu = 20;
    if (menzen && !ctx.tsumo) fu += 10;
    if (ctx.tsumo) fu += 2;
    for (const s of sets) {
      if (s.type === 'shun') continue;
      let f = s.type === 'kan' ? 8 : 2;
      if (s.concealed) f *= 2;
      if (isYaochu(s.kind)) f *= 2;
      fu += f;
    }
    if (isDragon(pair)) fu += 2;
    if (pair === ctx.seatWind) fu += 2;
    if (pair === ctx.roundWind) fu += 2;
    if (wait.type === 'tanki' || wait.type === 'kanchan' || wait.type === 'penchan') fu += 2;
    fu = Math.ceil(fu / 10) * 10;
    if (!menzen && fu === 20) fu = 30; // 喰い平和形
  }

  return finish(ctx, yaku, fu, all);
}

export function evaluateHand(ctx) {
  const counts = toCounts(ctx.closed);
  const menzen = ctx.melds.every((m) => !m.open);
  let best = null;
  const consider = (r) => {
    if (!r) return;
    if (!best || r.base > best.base || (r.base === best.base && r.han > best.han) ||
        (r.base === best.base && r.han === best.han && r.fu > best.fu)) best = r;
  };

  if (ctx.melds.length === 0) {
    if (isKokushi(counts)) consider(yakumanResult(['国士無双']));
    if (isChiitoi(counts)) consider(evalChiitoi(ctx));
  }
  for (const d of decompose(counts)) {
    for (const wait of waitOptions(d, ctx.winKind)) {
      consider(evalRegular(ctx, d, wait, menzen));
    }
  }
  return best;
}
