// 山と王牌を作る。
import { createTiles } from './tiles.js';
import { shuffle } from './rng.js';

// 戻り値: { wall（先頭が次のツモ）, deadWall: { rinshan, doraIndicators, uraIndicators, extra } }
export function buildWall(rng) {
  const tiles = shuffle(rng, createTiles());
  // id から元の種類を逆算できないよう、シャッフル後の並び順で振り直す
  tiles.forEach((t, i) => { t.id = i; });
  const deadWall = {
    rinshan: tiles.splice(0, 4),
    doraIndicators: tiles.splice(0, 5),
    uraIndicators: tiles.splice(0, 5),
    extra: [], // カンのたびに山の最後尾から1枚移す
  };
  return { wall: tiles, deadWall };
}
