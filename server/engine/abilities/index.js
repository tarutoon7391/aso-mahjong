// 能力とキャラクターの登録簿。エンジン本体は能力の中身を知らず、ここ経由で呼ぶだけ。
import * as renkinjutsushi from './renkinjutsushi.js';
import * as touzoku from './touzoku.js';
import * as bakudanma from './bakudanma.js';
import * as shihaisha from './shihaisha.js';
import * as yogensha from './yogensha.js';
import * as bakuto from './bakuto.js';
import * as shugosha from './shugosha.js';
import * as jujutsushi from './jujutsushi.js';

// 全キャラ共通「打ち消し」のコスト
export const COUNTER_COST = 4;
export const KI_MAX = 10;

export const ABILITIES = {};
for (const mod of [renkinjutsushi, touzoku, bakudanma, shihaisha, yogensha, bakuto, shugosha, jujutsushi]) {
  for (const a of Object.values(mod)) ABILITIES[a.id] = a;
}

export const CHARACTERS = [
  { id: 'renkinjutsushi', name: '錬金術師', type: '牌変化', abilities: ['hensei', 'renkin', 'fukusei', 'bannou'] },
  { id: 'touzoku', name: '盗賊', type: '強奪', abilities: ['suri', 'kawahiroi', 'goudatsu', 'oodorobou'] },
  { id: 'bakudanma', name: '爆弾魔', type: '破壊', abilities: ['yuubaku', 'bakuha', 'riichiyaburi', 'takugaeshi'] },
  { id: 'shihaisha', name: '支配者', type: '場操作', abilities: ['ounotoribun', 'dorashitei', 'kinpai', 'tokitome'] },
  { id: 'yogensha', name: '予言者', type: '山操作', abilities: ['senrigan', 'toushi', 'shoukan', 'unmeikaihen'] },
  { id: 'bakuto', name: '博徒', type: '打点', abilities: ['ichikabachika', 'baipush', 'dorabakudan', 'allin'] },
  { id: 'shugosha', name: '守護者', type: 'カウンター', abilities: ['teppeki', 'hansha', 'mikiri', 'gyakuron'] },
  { id: 'jujutsushi', name: '呪術師', type: '妨害', abilities: ['tatari', 'noroihai', 'chinmoku', 'daifuuin'] },
];

const BY_ID = Object.fromEntries(CHARACTERS.map((c) => [c.id, c]));

export const characterOf = (id) => BY_ID[id] || null;

export function abilitiesOf(characterId) {
  const c = BY_ID[characterId];
  return c ? c.abilities.map((id) => ABILITIES[id]) : [];
}

const KIND_LABEL = { passive: 'パッシブ', active: 'アクティブ', reaction: 'リアクション', ultimate: '奥義' };

// 画面に出す用の一覧
export function describeAbility(a) {
  return { id: a.id, name: a.name, kind: a.kind, kindLabel: KIND_LABEL[a.kind], cost: a.cost || 0, desc: a.desc };
}

export function describeCharacters() {
  return CHARACTERS.map((c) => ({
    id: c.id, name: c.name, type: c.type, abilities: c.abilities.map((id) => describeAbility(ABILITIES[id])),
  }));
}
