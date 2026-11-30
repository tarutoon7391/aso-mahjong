// 向聴数・待ち牌・和了形のテスト
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { h } from './helpers.js';
import { toCounts } from '../server/engine/tiles.js';
import { shanten, waits } from '../server/engine/shanten.js';
import { isAgari, decompose } from '../server/engine/agari.js';

const S = (str, melds = 0) => shanten(toCounts(h(str)), melds);
const W = (str, melds = 0) => waits(toCounts(h(str)), melds);

const SHANTEN = [
  ['和了形は-1', '123m456p789s123s99m', 0, -1],
  ['七対子の和了は-1', '1122m3344p5566s77z', 0, -1],
  ['国士の和了は-1', '19m19p19s1234567z1m', 0, -1],
  ['リャンメンテンパイ', '123m456p789s23s99m', 0, 0],
  ['単騎テンパイ', '123m456p789s111z2z', 0, 0],
  ['国士13面待ち', '19m19p19s1234567z', 0, 0],
  ['七対子テンパイ', '1122m3344p5566s7z', 0, 0],
  ['一向聴', '123m456p789s2s5s99m', 0, 1],
  ['一向聴（くっつき）', '123m456p789s22s5m8p', 0, 1],
  ['七対子一向聴', '1122m3344p55s6s7z8z', 0, 1],
  ['三向聴', '123m456p79s2s5s9m1z2z', 0, 3],
  ['二向聴', '123m456p79s22s5s9m1z', 0, 2],
  ['バラバラは七対子・国士の6', '147m258p369s1234z', 0, 6],
  ['国士一向聴', '19m19p19s123456z5p', 0, 1],
  ['副露1つでテンパイ', '456p789s23s99m', 1, 0],
  ['副露2つで一向聴', '456p2s5s99m', 2, 1],
  ['副露3つで単騎テンパイ', '5m123s', 3, 0],
  ['裸単騎', '5m', 4, 0],
  ['同じ牌5枚でもテンパイ', '11111m234p567s88s', 0, 0],
  ['九蓮テンパイ', '1112345678999m', 0, 0],
  ['対子5つは七対子の一向聴', '1122m3344p55s147z', 0, 1],
];

for (const [name, hand, melds, expected] of SHANTEN) {
  test(`向聴数: ${name}`, () => assert.equal(S(hand, melds), expected));
}

test('向聴数のケースが20以上ある', () => assert.ok(SHANTEN.length >= 20));

const WAITS = [
  ['リャンメン', '123m456p789s23s99m', 0, '14s'],
  ['カンチャン', '123m456p789s13s99m', 0, '2s'],
  ['ペンチャン', '123m456p789s12s99m', 0, '3s'],
  ['シャンポン', '123m456p789s11s99m', 0, '1s9m'],
  ['単騎', '123m456p789s111z2z', 0, '2z'],
  ['ノベタン', '2345m111p222s333z', 0, '25m'],
  ['三面張', '23456m111p222s33z', 0, '147m'],
  ['九蓮は9面', '1112345678999m', 0, '123456789m'],
  ['国士13面', '19m19p19s1234567z', 0, '19m19p19s1234567z'],
  ['七対子', '1122m3344p5566s7z', 0, '7z'],
  ['副露あり', '23s99m', 3, '14s'],
  ['ノーテンは空', '123m456p789s2s5s9m1z', 0, ''],
];

for (const [name, hand, melds, expected] of WAITS) {
  test(`待ち: ${name}`, () => assert.deepEqual(W(hand, melds), h(expected).sort((a, b) => a - b)));
}

test('和了形の分解：同じ牌5枚は雀頭＋刻子に分かれる', () => {
  const d = decompose(toCounts(h('11111m234p567s888s')));
  assert.equal(d.length, 1);
  assert.equal(d[0].pair, 0);
  assert.ok(d[0].sets.some((s) => s.type === 'ko' && s.kind === 0));
});

test('和了形の分解：複数の取り方を全部返す', () => {
  // 111222333m は「刻子3つ」と「順子3つ」の2通り
  const d = decompose(toCounts(h('111222333m456p99s')));
  assert.equal(d.length, 2);
});

test('同じ牌4枚は七対子にならない', () => {
  assert.equal(isAgari(toCounts(h('1111m3344p5566s77z')), 0), false);
});
