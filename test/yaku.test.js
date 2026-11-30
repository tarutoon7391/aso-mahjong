// 役・符・点数の表テスト。既定は「子・自風南・場風東・ロン」。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { score, pon, chi, minkan, ankan, EAST, SOUTH, WEST } from './helpers.js';

// [説明, 手牌, 和了牌, オプション, 期待 { han, fu, total, pays, has, yakuman }]
const CASES = [
  ['平和ツモ断么九 3翻20符', '234m456p678s234s55p', '4s', { tsumo: true }, { han: 3, fu: 20, pays: [700, 700, 1300], has: ['平和', '断么九', '門前清自摸和'] }],
  ['リーチ平和 2翻30符', '123m456p789s123s99m', '1s', { riichi: true }, { han: 2, fu: 30, total: 2000, has: ['リーチ', '平和'] }],
  ['リーチのみ 役牌雀頭で40符', '123m456p789s123s11z', '1s', { riichi: true }, { han: 1, fu: 40, total: 1300 }],
  ['リーチのみ 自風雀頭で40符', '123m456p789s123s22z', '1s', { riichi: true }, { han: 1, fu: 40, total: 1300 }],
  ['リーチのみ カンチャン待ち40符', '123m456p789s123s99m', '2s', { riichi: true }, { han: 1, fu: 40, total: 1300 }],
  ['リーチのみ ペンチャン待ち40符', '123m456p789s123s99m', '3s', { riichi: true }, { han: 1, fu: 40, total: 1300 }],
  ['リーチのみ 単騎待ち40符', '123m456p789s234s9m9m', '9m', { riichi: true }, { han: 1, fu: 40, total: 1300 }],
  ['七対子ロン 2翻25符', '1122m3344p5566s77z', '7z', {}, { han: 2, fu: 25, total: 1600, has: ['七対子'] }],
  ['七対子ツモ 3翻25符', '1122m3344p5566s77z', '7z', { tsumo: true }, { han: 3, fu: 25, pays: [800, 800, 1600] }],
  ['七対子リーチツモ 4翻25符', '1122m3344p5566s77z', '7z', { tsumo: true, riichi: true }, { han: 4, fu: 25, pays: [1600, 1600, 3200] }],
  ['七対子断么九', '2233m4455p6677s88s', '8s', {}, { han: 3, fu: 25, total: 3200, has: ['七対子', '断么九'] }],
  ['七対子混一色', '1133m5577m99m1122z', '2z', {}, { han: 5, total: 8000, has: ['七対子', '混一色'] }],
  ['喰いタン 1翻30符', '345p678s44s567m', '7m', { melds: [pon('2m')] }, { han: 1, fu: 30, total: 1000, has: ['断么九'] }],
  ['役牌のみ（白ポン）', '123m456p789s99m', '9s', { melds: [pon('5z')] }, { han: 1, fu: 30, total: 1000, has: ['役牌 白'] }],
  ['役牌 發', '123m456p789s99m', '9s', { melds: [pon('6z')] }, { han: 1, has: ['役牌 發'] }],
  ['役牌 中 暗刻ツモ', '123m456p789s99m777z', '9s', { tsumo: true }, { han: 2, fu: 30, pays: [500, 500, 1000], has: ['役牌 中', '門前清自摸和'] }],
  ['自風牌', '123m456p789s99m', '9s', { melds: [pon('2z')] }, { han: 1, has: ['自風牌'] }],
  ['場風牌', '123m456p789s99m', '9s', { melds: [pon('1z')] }, { han: 1, has: ['場風牌'] }],
  ['ダブ東', '123m456p789s99m', '9s', { melds: [pon('1z')], seatWind: EAST, dealer: true }, { han: 2, total: 2900, has: ['自風牌', '場風牌'] }],
  ['客風のポンは役なし', '123m456p789s99m', '9s', { melds: [pon('3z')] }, null],
  ['鳴いて役なし', '123m456p78s99m', '9s', { melds: [chi('1s')] }, null],
  ['門前ロン役なし', '123m456p789s123s99m', '2s', {}, null],
  ['門前ツモのみ', '123m456p789s123s99m', '2s', { tsumo: true }, { han: 1, fu: 30, pays: [300, 300, 500] }],
  ['四暗刻ツモ', '111m222p333s444m55z', '4m', { tsumo: true }, { yakuman: 1, pays: [8000, 8000, 16000], has: ['四暗刻'] }],
  ['四暗刻単騎', '111m222p333s444m55z', '5z', {}, { yakuman: 1, total: 32000 }],
  ['シャンポンロンは三暗刻対々和', '111m222p333s444m55z', '4m', {}, { han: 4, fu: 50, total: 8000, has: ['三暗刻', '対々和'] }],
  ['国士無双', '19m19p19s1234567z1m', '1m', {}, { yakuman: 1, total: 32000, has: ['国士無双'] }],
  ['国士無双 親', '19m19p19s1234567z7z', '7z', { dealer: true, seatWind: EAST }, { yakuman: 1, total: 48000 }],
  ['大三元', '555666777z123m99p', '1m', {}, { yakuman: 1, total: 32000, has: ['大三元'] }],
  ['大三元 鳴き', '777z123m99p', '9p', { melds: [pon('5z'), pon('6z')] }, { yakuman: 1, has: ['大三元'] }],
  ['小三元', '555666z77z123m999p', '1m', {}, { has: ['小三元', '役牌 白', '役牌 發'], han: 8, total: 16000 }],
  ['字一色', '111222333z55566z', '6z', { tsumo: true }, { yakuman: 2 }],
  ['字一色七対子', '11223344556677z', '7z', {}, { yakuman: 1, has: ['字一色'] }],
  ['小四喜', '111222333z44z123m', '1m', {}, { yakuman: 1, has: ['小四喜'] }],
  ['大四喜', '111222333444z11m', '1m', {}, { has: ['大四喜'] }],
  ['清老頭', '111999m111p99s', '9s', { melds: [pon('9p')] }, { yakuman: 1, has: ['清老頭'] }],
  ['緑一色', '223344s666s888s66z', '6z', {}, { has: ['緑一色'] }],
  ['九蓮宝燈', '11123456789995m', '5m', {}, { has: ['九蓮宝燈'] }],
  ['四槓子', '11m', '1m', { melds: [minkan('2m'), minkan('5p'), ankan('7s'), minkan('1z')] }, { yakuman: 1, has: ['四槓子'] }],
  ['天和', '123m456p789s123s99m', '2s', { tsumo: true, tenhou: true, dealer: true, seatWind: EAST }, { yakuman: 1, pays: [16000, 16000, 16000] }],
  ['地和', '123m456p789s123s99m', '2s', { tsumo: true, chiihou: true }, { yakuman: 1, has: ['地和'] }],
  ['混一色 門前', '123m456m789m11z222z', '1m', { seatWind: WEST }, { han: 5, total: 8000, has: ['混一色', '一気通貫'] }],
  ['混一色 鳴き 2翻', '123m456m11z', '1z', { melds: [pon('9m'), pon('3z')], seatWind: WEST }, { han: 3, has: ['混一色', '自風牌'] }],
  ['清一色 門前', '123m456m789m234m55m', '2m', { tsumo: true }, { pays: [4000, 4000, 8000], has: ['清一色', '一気通貫', '平和'] }],
  ['清一色 鳴き 5翻', '123m55m678m', '8m', { melds: [pon('9m'), chi('2m')] }, { han: 5, total: 8000, has: ['清一色'] }],
  ['純全帯么九三色平和', '123m123p123s789m99p', '9m', {}, { han: 6, total: 12000, has: ['純全帯么九', '三色同順', '平和'] }],
  ['純全帯么九三色 ペンチャン', '123m123p123s789m99p', '3m', {}, { han: 5, total: 8000 }],
  ['混全帯么九 門前', '123m789p123s333z99m', '1m', {}, { han: 2, has: ['混全帯么九'] }],
  ['混全帯么九 鳴き 1翻', '123m789p99m', '9m', { melds: [chi('1s'), pon('3z')] }, { han: 1, has: ['混全帯么九'] }],
  ['三色同順 門前 2翻', '234m234p234s678m55p', '8m', {}, { has: ['三色同順', '断么九', '平和'], han: 4, total: 7700 }],
  ['三色同順 鳴き 1翻', '234m234p55p678m', '8m', { melds: [chi('2s')] }, { han: 2, has: ['三色同順', '断么九'] }],
  ['一気通貫 門前 2翻', '123456789m234p55s', '4p', {}, { has: ['一気通貫', '平和'], han: 3 }],
  ['一気通貫 鳴き 1翻', '123456m234p55s', '4p', { melds: [chi('7m')] }, { han: 1, has: ['一気通貫'] }],
  ['一盃口', '112233m456p789s55p', '9s', {}, { has: ['一盃口', '平和'], han: 2 }],
  ['二盃口', '112233m445566p77s', '6p', {}, { han: 4, fu: 30, total: 7700, has: ['二盃口', '平和'] }],
  ['鳴くと一盃口は付かない', '112233m55p789s', '9s', { melds: [pon('5z')] }, { han: 1, has: ['役牌 白'] }],
  ['対々和', '222m44p555s', '5s', { melds: [pon('8p'), pon('3s')] }, { han: 3, has: ['対々和', '断么九'] }],
  ['三暗刻 ツモ', '222m444p666s345m88s', '5m', { tsumo: true }, { has: ['三暗刻', '門前清自摸和', '断么九'], han: 4 }],
  ['三色同刻', '222m222p222s345m88s', '5m', { tsumo: true }, { has: ['三色同刻', '三暗刻'] }],
  ['三槓子', '345m88s', '8s', { melds: [minkan('2m'), minkan('5p'), minkan('1z')] }, { has: ['三槓子', '場風牌'], han: 3 }],
  ['混老頭対々和', '111m999p111z99s', '9s', { melds: [pon('9m')] }, { has: ['混老頭', '対々和', '場風牌', '三暗刻'], han: 7 }],
  ['混老頭七対子', '1199m1199p11s1122z', '2z', {}, { has: ['混老頭', '七対子'], han: 4 }],
  ['暗槓の符 1翻70符', '456p789s123s99m', '1s', { riichi: true, melds: [ankan('1m')] }, { han: 1, fu: 70, total: 2300 }],
  ['明槓の符', '456p789s123s99m', '1s', { melds: [minkan('5z')] }, { han: 1, fu: 40, total: 1300 }],
  ['同じ牌5枚の手', '11111m234p567s888s', '4p', { tsumo: true }, { han: 1, fu: 40, pays: [400, 400, 700] }],
  ['同じ牌6枚（刻子2つ）', '111111m234p567s88s', '8s', { tsumo: true }, { has: ['門前清自摸和'] }],
  ['一発', '123m456p789s123s99m', '1s', { riichi: true, ippatsu: true }, { han: 3, has: ['一発'] }],
  ['ダブルリーチ', '123m456p789s123s99m', '1s', { doubleRiichi: true }, { han: 3, has: ['ダブルリーチ'] }],
  ['海底摸月', '123m456p789s123s99m', '2s', { tsumo: true, haitei: true }, { han: 2, has: ['海底摸月'] }],
  ['河底撈魚', '123m456p789s123s99m', '2s', { houtei: true }, { han: 1, has: ['河底撈魚'] }],
  ['嶺上開花', '456p789s123s99m', '2s', { tsumo: true, rinshan: true, melds: [minkan('2m')] }, { han: 1, has: ['嶺上開花'] }],
  ['槍槓', '123m456p789s123s99m', '2s', { chankan: true }, { han: 1, has: ['槍槓'] }],
  ['ドラ', '123m456p789s123s99m', '1s', { riichi: true, dora: '9m' }, { han: 4, has: ['ドラ'] }],
  ['ドラだけでは和了れない', '123m456p789s123s99m', '2s', { dora: '9m' }, null],
  ['裏ドラはリーチ時だけ', '123m456p789s123s99m', '2s', { tsumo: true, ura: '9m' }, { han: 1 }],
  ['裏ドラ', '123m456p789s123s99m', '1s', { riichi: true, ura: '1m' }, { han: 3, has: ['裏ドラ'] }],
  ['赤ドラ', '123m456p789s123s99m', '1s', { riichi: true, red: 2 }, { han: 4, has: ['赤ドラ'] }],
  ['満貫 子ロン', '234m456p678s234s55p', '4s', { riichi: true, dora: '8s', red: 1 }, { han: 5, total: 8000 }],
  ['満貫 親ロン', '234m456p678s234s55p', '4s', { riichi: true, dora: '8s', red: 1, dealer: true, seatWind: EAST }, { total: 12000 }],
  ['満貫 子ツモ', '234m456p678s234s55p', '4s', { riichi: true, tsumo: true, red: 1 }, { han: 5, pays: [2000, 2000, 4000] }],
  ['跳満', '234m456p678s234s55p', '4s', { riichi: true, tsumo: true, dora: '8s', red: 1 }, { han: 6, pays: [3000, 3000, 6000] }],
  ['倍満', '234m456p678s234s55p', '4s', { riichi: true, tsumo: true, dora: '8s', ura: '8s', red: 2 }, { han: 8, pays: [4000, 4000, 8000] }],
  ['三倍満', '234m456p678s234s55p', '4s', { riichi: true, tsumo: true, ippatsu: true, dora: '8s', ura: '8s', red: 4 }, { han: 11, pays: [6000, 6000, 12000] }],
  ['数え役満', '234m456p678s234s55p', '4s', { riichi: true, tsumo: true, ippatsu: true, dora: '5p', ura: '8s', red: 4 }, { han: 13, pays: [8000, 8000, 16000] }],
  ['4翻30符は満貫にしない 子ロン7700', '234m456p678s234s55p', '4s', { riichi: true, red: 1 }, { han: 4, fu: 30, total: 7700 }],
  ['4翻30符 親ロン11600', '234m456p678s234s55p', '4s', { riichi: true, red: 1, dealer: true, seatWind: EAST }, { total: 11600 }],
  ['3翻60符 子ロン7700', '456p789s11z', '1z', { melds: [ankan('9m'), pon('5z')], dora: '1z' }, { han: 3, fu: 60, total: 7700 }],
  ['4翻40符は満貫', '123m456p789s123s11z', '1s', { riichi: true, red: 3 }, { han: 4, fu: 40, total: 8000 }],
  ['2翻30符 親ロン2900', '123m456p789s123s99m', '1s', { riichi: true, dealer: true, seatWind: EAST }, { total: 2900 }],
  ['3翻20符 親ツモ1300オール', '234m456p678s234s55p', '4s', { tsumo: true, dealer: true, seatWind: EAST }, { pays: [1300, 1300, 1300] }],
  ['1翻30符 親ツモ500オール', '123m456p789s123s99m', '2s', { tsumo: true, dealer: true, seatWind: EAST }, { pays: [500, 500, 500] }],
  ['本場 ロンは+300', '123m456p789s123s99m', '1s', { riichi: true, honba: 2 }, { total: 2600 }],
  ['本場 ツモは各+100', '123m456p789s123s99m', '2s', { tsumo: true, honba: 1 }, { pays: [400, 400, 600] }],
  ['喰い平和形は30符', '123m456p789s99m', '9s', { melds: [chi('1s')], houtei: true }, { han: 1, fu: 30 }],
  ['ツモ平和以外は符ハネ', '123m456p789s456s99m', '9m', { tsumo: true }, { han: 1, fu: 30 }],
  ['高点法：ペンチャンよりリャンメン平和を取る', '123m456p789s12344s', '1s', { riichi: true }, { han: 2, fu: 30, has: ['平和'] }],
  ['高点法：二盃口は七対子より高い', '223344m556677p88s', '8s', {}, { has: ['二盃口'] }],
  ['役牌 + 対々 + 混一色', '111m55m', '5m', { melds: [pon('9m'), pon('5z'), pon('2z')] }, { has: ['対々和', '混一色', '役牌 白', '自風牌'], han: 6 }],
  ['連風牌の雀頭は+4符', '123m456p789s234s11z', '4s', { riichi: true, seatWind: EAST, dealer: true }, { fu: 40 }],
  ['中張暗刻の符', '222m456p789s123s99m', '1s', { riichi: true }, { han: 1, fu: 40 }],
  ['么九暗刻2つで符ハネ', '111m999p789s123s55m', '1s', { riichi: true }, { han: 1, fu: 50, total: 1600 }],
];

for (const [name, hand, win, opts, expected] of CASES) {
  test(name, () => {
    const r = score(hand, win, opts);
    if (expected === null) {
      assert.equal(r, null);
      return;
    }
    assert.ok(r, '役が付くはず');
    if ('han' in expected) assert.equal(r.han, expected.han, `翻 [${r.names}]`);
    if ('fu' in expected) assert.equal(r.fu, expected.fu, '符');
    if ('yakuman' in expected) assert.equal(r.yakuman, expected.yakuman, `役満 [${r.names}]`);
    if ('total' in expected) assert.equal(r.total, expected.total, `点数 ${r.han}翻${r.fu}符 [${r.names}]`);
    if ('pays' in expected) assert.deepEqual(r.pays, expected.pays, `支払い ${r.han}翻${r.fu}符`);
    for (const y of expected.has || []) assert.ok(r.names.includes(y), `${y} が付くはず [${r.names}]`);
  });
}

test('表テストが100ケース以上ある', () => assert.ok(CASES.length >= 100, `${CASES.length}件`));
