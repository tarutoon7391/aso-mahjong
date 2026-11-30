// CPU4人で東風戦を1回回して結果を表示する。
//   npm run sim -- --seed 123            能力なし
//   npm run sim -- --seed 123 --chars    キャラをシードから決めて能力ありで回す
import { createGame, applyAction, nextRound } from '../server/engine/game.js';
import { chooseAction } from '../server/cpu.js';
import { tileName } from '../server/engine/tiles.js';
import { CHARACTERS } from '../server/engine/abilities/index.js';

// シードから4人のキャラを決める（テスト・sim用）
export function charactersFor(seed) {
  return [0, 1, 2, 3].map((i) => CHARACTERS[(seed * 3 + i * 5 + Math.floor(seed / 8)) % CHARACTERS.length].id);
}

const WINDS = ['東', '南', '西', '北'];

// 対局を最後まで自動で進める。onRoundEnd は局が終わるたびに呼ばれる。
export function runGame(seed, onRoundEnd = () => {}, onStep = () => {}, options = {}) {
  const state = createGame(seed, options);
  let guard = 0;
  while (state.phase !== 'GAME_END') {
    if (++guard > 100000) throw new Error('対局が終わらない');
    if (state.phase === 'ROUND_END') {
      onRoundEnd(state);
      nextRound(state);
      continue;
    }
    const pending = state.pending;
    const seats = pending ? Object.keys(pending.options).map(Number) : [state.turn];
    for (const seat of seats) {
      // 窓が閉じたら（全員の返事がそろったら）残りの人には聞かない
      if (state.pending !== pending) break;
      const action = chooseAction(state, seat);
      if (action) applyAction(state, seat, action);
    }
    onStep(state);
  }
  return state;
}

function printRound(state) {
  const r = state.round;
  const head = `${WINDS[r.wind - 27]}${r.number}局 ${r.honba}本場（親: 席${state.dealer}）`;
  const res = state.result;
  if (res.type === 'draw') {
    console.log(`${head}  流局 テンパイ: ${res.tenpai.length ? res.tenpai.map((s) => `席${s}`).join(' ') : 'なし'}`);
  } else {
    for (const w of res.wins) {
      const how = w.tsumo ? 'ツモ' : `ロン（席${w.from}から）`;
      const yaku = w.yaku.map(([n, h]) => (w.yakuman ? n : `${n}${h}`)).join(' ');
      const size = w.yakuman ? w.limit : `${w.han}翻${w.fu}符${w.limit ? ' ' + w.limit : ''}`;
      console.log(`${head}  席${w.seat} ${how} ${w.points}点  ${size}  [${yaku}]  和了牌: ${tileName(w.winTile)}`);
    }
  }
  console.log(`    点数: ${res.scores.map((s, i) => `席${i}=${s}`).join('  ')}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const i = process.argv.indexOf('--seed');
  const seed = i >= 0 ? Number(process.argv[i + 1]) : 1;
  console.log(`シード: ${seed}`);
  const chars = process.argv.includes('--chars');
  const options = chars ? { characters: charactersFor(seed) } : {};
  if (chars) console.log(`キャラ: ${options.characters.join(' / ')}`);
  const state = runGame(seed, printRound, () => {}, options);
  console.log('最終順位:');
  state.result.ranking.forEach((r, n) => console.log(`  ${n + 1}位 席${r.seat} ${r.score}点`));
}
