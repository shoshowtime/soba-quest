// 経験値・進化・ランキングの計算(画面に依存しない部分)
const AXES = [['aroma','香り'],['taste','味わい'],['tsuyu','つゆ'],['mood','雰囲気'],['cospa','コスパ'],['special','特別枠']];
const TYPES = ['せいろ・もり','十割','二八','田舎','更科','天せいろ','鴨せいろ','かけ・温そば','ご当地そば','その他'];
const SPECIAL_IDEAS = ['オリジナリティ','のどごし','そば湯','接客','また行きたい','薬味'];
const axisName = (v, k, n) => k === 'special' ? v.special || n : n;
const REGIONS = {jp:'日本', us:'アメリカ', home:'自宅'};
const STAGES = [
  {xp:0,    name:'見習いそばギャル'},
  {xp:120,  name:'のれんギャル'},
  {xp:350,  name:'手繰りギャル'},
  {xp:700,  name:'そば湯ギャル'},
  {xp:1100, name:'そば通ギャル'},
  {xp:1800, name:'そば姫'},
];
const BRANCHES = {craft:'職人ギャル', travel:'旅ギャル', side:'そば前ギャル'};
const STAMP_METERS = 150, STAMP_ACCURACY = 100;

const norm = s => (s||'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
const shopKey = v => v.region + '|' + norm(v.shop);
const average = v => Math.round(AXES.reduce((a,[k]) => a + v.scores[k], 0) / AXES.length * 10) / 10;

function meters(a, b) {
  const r = Math.PI/180, dLat = (b.lat-a.lat)*r, dLng = (b.lng-a.lng)*r;
  const h = Math.sin(dLat/2)**2 + Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dLng/2)**2;
  return 12742000 * Math.asin(Math.sqrt(h));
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
  return {xp, xpOf, stage, level: Math.floor(xp/50)+1, next: STAGES[stage+1] || null, branch: branchOf(visits)};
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

function ranking(visits) {
  const m = new Map();
  for (const v of visits) {
    const k = shopKey(v), r = m.get(k) || {shop: v.shop, days: new Set(), sum: 0, n: 0};
    r.days.add(v.date); r.sum += average(v); r.n++; m.set(k, r);
  }
  return [...m.values()]
    .map(r => ({shop: r.shop, count: r.days.size, avg: Math.round(r.sum/r.n*10)/10}))
    .sort((a,b) => b.count - a.count || b.avg - a.avg)
    .slice(0, 10);
}

if (typeof module !== 'undefined') module.exports = {progress, ranking, inPeriod, meters, average};
