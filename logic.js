// 経験値・進化・ランキングの計算(画面に依存しない部分)
const AXES = [['aroma','香り'],['taste','味わい'],['tsuyu','つゆ'],['mood','雰囲気'],['cospa','コスパ'],['special','特別枠']];
const TYPES = ['せいろ・もり','十割','二八','田舎','更科','天せいろ','鴨せいろ','かけ・温そば','ご当地そば','その他'];
const SPECIAL_IDEAS = ['オリジナリティ','のどごし','そば湯','接客','また行きたい','薬味'];
const axisName = (v, k, n) => k === 'special' ? v.special || n : n;
const STAGES = [
  {xp:0, name:'見習いギャル'},
  {xp:60, name:'オタギャル'},
  {xp:180, name:'JKギャル'},
  {xp:400, name:'イケイケギャル'},
  {xp:750, name:'黒ギャル'},
  {xp:1250, name:'そば巡りギャル'},
  {xp:1950, name:'そば職人ギャル'},
  {xp:2900, name:'そばマスターギャル'},
  {xp:4150, name:'そばギャルクイーン'},
  {xp:5800, name:'そばギャル姫'},
];
const BRANCHES = {craft:'職人ギャル', travel:'旅ギャル', side:'そば前ギャル'};
const STAMP_METERS = 150, STAMP_ACCURACY = 100;

const norm = s => (s||'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const baseKey = v => norm(v.shop) + '|' + norm(v.branch);
const shopKey = v => v.place ?? baseKey(v);
const average = v => !v.scores ? null : Math.round(AXES.reduce((a,[k]) => a + v.scores[k], 0) / AXES.length * 10) / 10;

function meters(a, b) {
  const r = Math.PI/180, dLat = (b.lat-a.lat)*r, dLng = (b.lng-a.lng)*r;
  const h = Math.sin(dLat/2)**2 + Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dLng/2)**2;
  return 12742000 * Math.asin(Math.sqrt(h));
}

// 同じ名前でも150m以上離れていれば別のお店(チェーンの支店)。場所のない記録は最初のお店にまとめる
function assignPlaces(visits) {
  const groups = new Map(), sorted = [...visits].sort((a,b) => a.created - b.created);
  for (const v of sorted) {
    const g = groups.get(baseKey(v)) || {spots: [], list: []};
    if (v.loc) {
      let i = g.spots.findIndex(s => meters(s, v.loc) <= STAMP_METERS);
      if (i < 0) i = g.spots.push(v.loc) - 1;
      v.place = `${baseKey(v)}#${i}`;
    }
    g.list.push(v); groups.set(baseKey(v), g);
  }
  // 場所のない記録: 同じ名前の店が1か所ならそこへ。2か所以上ならどちらか分からないので別にする
  for (const g of groups.values()) for (const v of g.list) {
    if (!v.loc) v.place = `${baseKey(v)}#${g.spots.length > 1 ? 'x' : 0}`;
  }
  for (const g of groups.values()) for (const v of g.list) {
    const i = v.place.split('#').pop();
    const hint = g.spots.length > 1 && !v.branch ? i === 'x' ? '場所なし' : g.list.find(x => x.place === v.place && x.area)?.area || `${+i+1}か所目` : '';
    v.label = v.branch ? `${v.shop} ${v.branch}` : hint ? `${v.shop}(${hint})` : v.shop;
  }
  return visits;
}

// 同じ日の同じ店は1回だけ。写真のない記録は経験値なし。
function progress(visits) {
  const sorted = [...visits].sort((a,b) => a.date.localeCompare(b.date) || a.created - b.created);
  const shops = new Set(), types = new Set(), days = new Set(), xpOf = {};
  let xp = 0;
  for (const v of sorted) {
    const key = shopKey(v), day = v.date + key;
    let got = 0;
    if (v.photo && !days.has(day)) {
      days.add(day);
      got = 10;
      if (!shops.has(key)) { got += 20; shops.add(key); }
      if (!types.has(v.type)) { got += 15; types.add(v.type); }
      if (v.stamp) got += 10;
    }
    xpOf[v.id] = got; xp += got;
  }
  let stage = 0;
  STAGES.forEach((s,i) => { if (xp >= s.xp) stage = i; });
  return {xp, xpOf, stage, level: stage+1, next: STAGES[stage+1] || null, branch: branchOf(visits)};
}

// 最終形に近づくと、食べ方で系統が分かれる
function branchOf(visits) {
  const n = visits.length || 1;
  const craft = visits.filter(v => v.type==='十割' || v.type==='せいろ・もり').length / n;
  const side = visits.filter(v => v.side != null).length / n;
  const travel = Math.min(1, new Set(visits.map(v => norm(v.area)).filter(Boolean)).size / 8);
  return [['craft',craft],['side',side],['travel',travel]].sort((a,b) => b[1]-a[1])[0][0];
}

function inPeriod(visits, period, year) {
  if (period === 'all') return visits;
  return visits.filter(v => {
    if (!v.date.startsWith(year + '-')) return false;
    const m = +v.date.slice(5,7);
    return period === 'h1' ? m <= 6 : period === 'h2' ? m >= 7 : true;
  });
}

function ranking(visits, by = 'count') {
  const m = new Map();
  for (const v of visits) {
    const k = shopKey(v), r = m.get(k) || {shop: v.label || v.shop, days: new Set(), sum: 0, n: 0};
    r.days.add(v.date); if (v.scores) { r.sum += average(v); r.n++; }
    // 順位表に出す写真は、いちばん点の高い記録のもの
    if (v.photo && (!r.pic || (average(v) ?? -1) > (average(r.pic) ?? -1))) r.pic = v;
    m.set(k, r);
  }
  return [...m.values()]
    .map(r => ({shop: r.shop, count: r.days.size, avg: r.n ? Math.round(r.sum/r.n*10)/10 : null, pic: r.pic || null}))
    .sort((a,b) => by === 'avg' ? (b.avg ?? 0) - (a.avg ?? 0) || b.count - a.count : b.count - a.count || (b.avg ?? 0) - (a.avg ?? 0))
    .slice(0, 10);
}

if (typeof module !== 'undefined') module.exports = {assignPlaces, progress, ranking, inPeriod, meters, average};

// 話した言葉から点数を読み取り、残りをレビューの文にする
function parseSpeech(text, special) {
  const names = [['aroma','香り|かおり'], ['taste','味わい|味'], ['tsuyu','つゆ|ツユ|汁|出汁|だし'], ['mood','雰囲気|ふんいき'], ['cospa','コスパ|コストパフォーマンス'], ['side','天ぷら|てんぷら|天麩羅|一品']];
  const own = (special || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (own) names.push(['special', own]);
  names.push(['special', '特別枠']);
  const kanji = {零:0, ゼロ:0, 一:1, 二:2, 三:3, 四:4, 五:5, 六:6, 七:7, 八:8, 九:9, 十:10};
  const num = '(10|[0-9]|十|[零一二三四五六七八九]|ゼロ|満点)';
  const scores = {};
  let t = text.replace(/[０-９]/g, c => '0123456789'[c.charCodeAt(0) - 0xff10]).replace(/(えーっと|えっと|えーと|ええと|あのー+|えー+|うーん+と?|まあー+)[、,\s]*/g, '');
  for (const [key, words] of names) {
    const re = new RegExp(`(?:${words})(?:の点数|の点|の評価)?(?:は|が|も)?[、:：\\s]*(?:10点(?:満点)?中[、\\s]*)?${num}(?![0-9.]|回|人|時|分|円|年|月|日|杯|枚|つ)(点(?:満点)?)?(です|かな|だね|だな|だ)?([。、,.!！?？\\s])?`, 'g');
    t = t.replace(re, (all, n, ten, tail, mark, at, str) => {
      const end = mark !== undefined || at + all.length === str.length;  // そこで言い切っているか
      if (!ten && !end) return all;  // 点数かどうか分からないものは、そのまま残す
      scores[key] = n === '満点' ? 10 : n in kanji ? kanji[n] : +n;
      // 点数だけの言い方は文から外し、文の一部なら残す
      return end ? '' : all;
    });
  }
  t = t.replace(/^[\s、。,.]+|[\s、,]+$/g, '').replace(/([。！？!?])[、。\s]+/g, '$1');
  if (t && !/[。！？!?…]$/.test(t)) t += '。';
  return {scores, memo: t};
}
