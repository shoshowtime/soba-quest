// 経験値・段位・音声の点数読み取りのテスト。実行: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

let n = 0;
const visit = (o = {}) => ({id: 'v' + (++n), created: n, shop: 'まつや', branch: '', type: 'せいろ・もり', date: '2026-05-01', photo: 'x', ...o});
const scores = v => ({aroma: v, taste: v, tsuyu: v, mood: v, cospa: v, special: v});

test('写真のない記録には経験値が付かない', () => {
  const p = L.progress([visit({photo: ''})]);
  assert.equal(p.xp, 0);
  assert.equal(p.level, 1);
});

test('初めての店・初めての種類・現地スタンプの経験値', () => {
  const v = visit({stamp: true});
  assert.equal(L.progress([v]).xpOf[v.id], 10 + 20 + 15 + 10);
});

test('同じ日の同じ店は1回だけ数える', () => {
  const a = visit(), b = visit();
  const p = L.progress([a, b]);
  assert.equal(p.xpOf[b.id], 0);
});

test('別の日の同じ店は基本の10点だけ', () => {
  const a = visit(), b = visit({date: '2026-05-02'});
  assert.equal(L.progress([a, b]).xpOf[b.id], 10);
});

test('経験値が閾値を超えるとレベルが上がる', () => {
  // 店も種類も毎回ちがう → 45点ずつ。2件で90点 → 60点以上なので Lv.2
  const list = [visit({shop: 'A', type: '十割'}), visit({shop: 'B', type: '二八'})];
  const p = L.progress(list);
  assert.equal(p.xp, 90);
  assert.equal(p.level, 2);
  assert.equal(p.next.xp, L.STAGES[2].xp);
});

test('150m以上離れた同じ名前の店は別の支店として扱う', () => {
  const a = visit({loc: {lat: 35.0, lng: 139.0}}), b = visit({loc: {lat: 35.01, lng: 139.0}});
  L.assignPlaces([a, b]);
  assert.notEqual(a.place, b.place);
});

test('近い同じ名前の店は同じ店にまとめる', () => {
  const a = visit({loc: {lat: 35.0, lng: 139.0}}), b = visit({loc: {lat: 35.0005, lng: 139.0}});
  L.assignPlaces([a, b]);
  assert.equal(a.place, b.place);
});

test('平均点は小数1桁', () => {
  assert.equal(L.average({scores: {aroma: 8, taste: 7, tsuyu: 7, mood: 7, cospa: 7, special: 7}}), 7.2);
  assert.equal(L.average({scores: null}), null);
});

test('ランキングは回数順と平均点順で並ぶ', () => {
  const list = L.assignPlaces([
    visit({shop: 'A', scores: scores(6)}), visit({shop: 'A', date: '2026-05-02', scores: scores(6)}),
    visit({shop: 'B', scores: scores(9)}),
  ]);
  assert.deepEqual(L.ranking(list, 'count').map(r => r.shop), ['A', 'B']);
  assert.deepEqual(L.ranking(list, 'avg').map(r => r.shop), ['B', 'A']);
});

test('期間で絞る', () => {
  const list = [visit({date: '2026-03-01'}), visit({date: '2026-08-01'}), visit({date: '2025-08-01'})];
  assert.equal(L.inPeriod(list, 'h1', 2026).length, 1);
  assert.equal(L.inPeriod(list, 'h2', 2026).length, 1);
  assert.equal(L.inPeriod(list, 'year', 2026).length, 2);
  assert.equal(L.inPeriod(list, 'all', 2026).length, 3);
});

test('段位は幅で上がり、最初は5級', () => {
  assert.equal(L.sobaRank([]).name, '5級');
  const many = Array.from({length: 10}, (_, i) => visit({shop: '店' + i, type: ['十割','二八','田舎','更科'][i % 4], area: 'エリア' + i, photo: 'x', scores: scores(7)}));
  assert.ok(L.sobaRank(L.assignPlaces(many)).pt > L.sobaRank([]).pt);
});

test('話した言葉から点数とレビューを分ける', () => {
  const r = L.parseSpeech('香り8点、つゆは7点。のどごしが最高だった');
  assert.equal(r.scores.aroma, 8);
  assert.equal(r.scores.tsuyu, 7);
  assert.match(r.memo, /のどごしが最高だった/);
});

test('漢数字と満点も読める', () => {
  const r = L.parseSpeech('味は九点、コスパは満点');
  assert.equal(r.scores.taste, 9);
  assert.equal(r.scores.cospa, 10);
});

test('点数ではない数字はそのまま残す', () => {
  const r = L.parseSpeech('つゆ3回おかわりした');
  assert.equal(r.scores.tsuyu, undefined);
});

test('そば技: 六星極み', () => {
  const v = visit({scores: scores(9)});
  assert.deepEqual(L.techniques([v]).six, [v.id]);
});

test('御三家めぐり: 店名で系譜を見分ける', () => {
  const list = L.assignPlaces([visit({shop: 'かんだやぶそば'}), visit({shop: '更科堀井'})]);
  const p = L.pilgrimage(list);
  assert.equal(p.find(x => x.name === '藪').shops.length, 1);
  assert.equal(p.find(x => x.name === '砂場').shops.length, 0);
});
