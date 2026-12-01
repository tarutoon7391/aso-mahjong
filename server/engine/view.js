// 視点別ステート。クライアントに送っていいのは、ここを通したものだけ。
// 他家の手牌は枚数だけ、山は残り枚数だけを渡す。
import { kindIndex } from './tiles.js';
import { waitsOf } from './game.js';
import { runHooks } from './hooks.js';
import { abilitiesOf, characterOf, describeAbility } from './abilities/index.js';

const pub = (t) => ({ id: t.id, kind: t.kind, red: t.red, wild: !!t.wild, cursed: t.cursedBy !== null && t.cursedBy !== undefined });

// 場にかかっている効果（全員に見える）
function effectsOf(state) {
  const e = state.roundEffects;
  const out = [];
  if (e.scoreMultiplier !== 1) out.push({ type: 'mult', value: e.scoreMultiplier });
  if (e.bannedKind !== null) out.push({ type: 'banned', kind: e.bannedKind });
  for (const pen of e.penalties) out.push({ type: 'allin', seat: pen.seat });
  if (e.extraTurn !== null) out.push({ type: 'extraTurn', seat: e.extraTurn });
  return out;
}

export function viewFor(state, seat) {
  const me = state.players[seat];
  const view = {
    seat,
    phase: state.phase,
    turn: state.turn,
    dealer: state.dealer,
    round: { ...state.round },
    wallLeft: state.wall.length,
    doraIndicators: state.deadWall.doraIndicators.slice(0, state.doraRevealed).map(pub),
    players: state.players.map((p) => ({
      seat: p.seat,
      score: p.score,
      wind: (p.seat - state.dealer + 4) % 4,
      riichi: p.riichi,
      character: p.characterId ? { id: p.characterId, name: characterOf(p.characterId).name } : null,
      usesLeft: p.characterId ? p.usesLeft : undefined,
      ultimateUsed: p.ultimateUsed,
      statuses: p.statuses.map((s) => s.label),
      handCount: p.hand.length,
      hasDrawn: !!p.drawn,
      hand: p.seat === seat ? p.hand.map(pub) : null,
      drawn: p.seat === seat && p.drawn ? pub(p.drawn) : null,
      melds: p.melds.map((m) => ({ type: m.type, from: m.from, tiles: m.tiles.map(pub) })),
      river: p.river.map((r) => ({ tile: pub(r.tile), riichi: r.riichi, tsumogiri: r.tsumogiri })),
    })),
    pending: state.pending && state.pending.kind === 'call'
      ? { discarder: state.pending.discarder, tile: pub(state.pending.tile) }
      : null,
    effects: effectsOf(state),
    myAbilities: abilitiesOf(me.characterId).map(describeAbility),
    peek: null,
    result: null,
    waits: [],
    furiten: false,
  };

  // 自分の待ちとフリテン（13枚のときだけ）
  const playing = state.phase !== 'ROUND_END' && state.phase !== 'GAME_END';
  if (!me.drawn && playing && me.hand.length % 3 === 1) {
    view.waits = waitsOf(state, seat);
    view.furiten = view.waits.length > 0 &&
      (me.tempFuriten || me.riichiFuriten || view.waits.some((k) => me.discardedKinds.includes(k)));
  }

  if (!playing) view.result = publicResult(state.result);
  // 能力による見え方の変更（千里眼など）
  if (playing) runHooks(state, 'modifyView', { seat, view });
  return view;
}

// 局の結果は全員に同じものを見せる
function publicResult(result) {
  if (!result) return null;
  if (result.type !== 'win') return result;
  return {
    ...result,
    uraIndicators: result.uraIndicators.map(pub),
    wins: result.wins.map((w) => ({
      ...w,
      hand: w.hand.map(pub).sort((a, b) => kindIndex(a.kind) - kindIndex(b.kind)),
      winTile: pub(w.winTile),
      melds: w.melds.map((m) => ({ type: m.type, tiles: m.tiles.map(pub) })),
    })),
  };
}

// イベントを席ごとに絞る。to 付きはその席だけ、secret は本人だけが受け取る。
export function eventsFor(events, seat) {
  const out = [];
  for (const e of events) {
    if (e.to !== undefined && e.to !== seat) continue;
    const { secret, ...rest } = e;
    out.push(secret && e.seat === seat ? { ...rest, ...secret } : rest);
  }
  return out;
}
