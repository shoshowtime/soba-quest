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
    r.days.add(v.date); if (v.scores) { r.sum += average(v); r.n++; } m.set(k, r);
  }
  return [...m.values()]
    .map(r => ({shop: r.shop, count: r.days.size, avg: r.n ? Math.round(r.sum/r.n*10)/10 : null}))
    .sort((a,b) => by === 'avg' ? (b.avg ?? 0) - (a.avg ?? 0) || b.count - a.count : b.count - a.count || (b.avg ?? 0) - (a.avg ?? 0))
    .slice(0, 10);
}

// そば道: 段位はお店・種類・エリアなどの「幅」で上がる。杯数や連続記録では上がらない
const RANKS = [['5級',0],['4級',10],['3級',20],['2級',30],['1級',40],['初段',50],['二段',60],['三段',70],['四段',80],['五段',90]];
const seasonOf = d => Math.floor((+d.slice(5,7) % 12) / 3);  // 0=冬 1=春 2=夏 3=秋
function sobaRank(visits) {
  const uniq = (list, f = shopKey) => new Set(list.map(f)).size;
  const parts = [
    ['いろいろなお店', uniq(visits) * 2, 20],
    ['そばの種類', uniq(visits, v => v.type) * 3, 24],
    ['エリア', uniq(visits.filter(v => norm(v.area)), v => norm(v.area)) * 3, 15],
    ['6項目の採点', uniq(visits.filter(v => v.scores)) * 3, 15],
    ['写真', uniq(visits.filter(v => v.photo)) * 2, 10],
    ['現地スタンプ', uniq(visits.filter(v => v.stamp)) * 2, 6],
    ['季節', uniq(visits, v => seasonOf(v.date)) * 2.5, 10],
  ].map(([name, n, max]) => ({name, pt: Math.min(n, max), max}));
  const pt = Math.floor(parts.reduce((a, x) => a + x.pt, 0));
  let i = 0;
  RANKS.forEach((r, n) => { if (pt >= r[1]) i = n; });
  const next = RANKS[i+1];
  return {pt, i, name: RANKS[i][0], next: next ? {name: next[0], left: next[1] - pt} : null,
    pct: next ? Math.round((pt - RANKS[i][1]) / (next[1] - RANKS[i][1]) * 100) : 100, parts};
}

// そば技。上にあるものほど珍しく、同時に出た時はカットインで優先する
const TECHS = [
  ['six','六星極み','6項目すべて9点以上', v => v.scores && AXES.every(([k]) => v.scores[k] >= 9), 'あたまおかしいって！全部神じゃん！？'],
  ['seasons','四季繚乱','同じ店で春夏秋冬そろえる', (v, c) => c.seasons === 4 && c.newSeason, '一年ずっと通ってんの、愛じゃん…'],
  ['juwari','十割の境地','十割そばで香り9点以上', v => v.type === '十割' && v.scores?.aroma >= 9, '十割の香り、鼻が優勝🏆'],
  ['tempura','黄金天翔','天せいろで天ぷら9点以上', v => v.type === '天せいろ' && v.side >= 9, '海老天、空飛んでない！？🍤'],
  ['area','未知の一歩','初めてのエリアで食べる', (v, c) => c.newArea, '新エリア開拓きた〜！🗾'],
  ['again','再会の一枚','90日以上あけて同じ店へ', (v, c) => c.gap >= 90, 'おかえり〜！久々の味どうよ？'],
  ['aroma','香気一閃','香り9点以上', v => v.scores?.aroma >= 9, '香り強すぎて飛ぶんだが！？'],
  ['tsuyu','つゆ覚醒','つゆ9点以上', v => v.scores?.tsuyu >= 9, 'つゆしか勝たん🥹'],
  ['kamo','鴨乃舞','鴨せいろを食べる', v => v.type === '鴨せいろ', '鴨ちゃん参戦🦆'],
  ['sarashina','雪白一閃','更科そばを食べる', v => v.type === '更科', '白っ！上品すぎ✨'],
  ['yuge','湯気乱舞','冬に温そばを食べる', v => v.type === 'かけ・温そば' && seasonOf(v.date) === 0, 'あったまる〜♨️'],
  ['shamen','写麺奥義','写真・6項目・現地スタンプ', v => v.photo && v.scores && v.stamp, '証拠も点数も完璧じゃん📸'],
].map(([id, name, how, test, line]) => ({id, name, how, test, line}));
// 技ID -> 出した記録のID(古い順)
function techniques(visits) {
  const got = Object.fromEntries(TECHS.map(t => [t.id, []])), shops = new Map(), areas = new Set();
  for (const v of [...visits].sort((a,b) => a.date.localeCompare(b.date) || a.created - b.created)) {
    const key = shopKey(v), shop = shops.get(key) || {seasons: new Set(), last: ''};
    const area = norm(v.area), season = seasonOf(v.date);
    const ctx = {newSeason: !shop.seasons.has(season), newArea: !!area && areas.size > 0 && !areas.has(area),
      gap: shop.last ? (Date.parse(v.date) - Date.parse(shop.last)) / 86400000 : 0};
    shop.seasons.add(season); ctx.seasons = shop.seasons.size; shop.last = v.date; shops.set(key, shop); if (area) areas.add(area);
    for (const t of TECHS) if (t.test(v, ctx)) got[t.id].push(v.id);
  }
  return got;
}

function titles(visits) {
  const count = f => new Set(visits.filter(f).map(shopKey)).size;
  const span = new Map();
  for (const v of visits) { const k = shopKey(v), t = Date.parse(v.date), r = span.get(k) || [t, t]; span.set(k, [Math.min(r[0], t), Math.max(r[1], t)]); }
  return [
    ['香りの求道者', '香り9点以上の店が3店', count(v => v.scores?.aroma >= 9) >= 3],
    ['つゆしか勝たん', 'つゆ9点以上の店が3店', count(v => v.scores?.tsuyu >= 9) >= 3],
    ['十割ガチ勢', '十割を3店で', count(v => v.type === '十割') >= 3],
    ['そば旅ギャル', '5エリアを記録', new Set(visits.map(v => norm(v.area)).filter(Boolean)).size >= 5],
    ['推し店一途', '同じ店に180日以上', [...span.values()].some(([a,b]) => b - a >= 180 * 86400000)],
    ['映え麺クリエイター', '写真つきが5店', count(v => v.photo) >= 5],
    ['四季のそば人', '春夏秋冬すべてに記録', new Set(visits.map(v => seasonOf(v.date))).size === 4],
    ['御三家めぐり', '藪・更科・砂場を全部', pilgrimage(visits).every(x => x.shops.length)],
    ['技のデパート', 'そば技を8種類', Object.values(techniques(visits)).filter(a => a.length).length >= 8],
  ].map(([name, how, ok]) => ({name, how, ok}));
}

// そば前と、お店のひとことメモの選択肢
const SOBAMAE = ['日本酒','ビール','焼酎・そば湯割り','板わさ','焼き味噌','卵焼き','そばがき','鴨抜き','天ぬき'];
const TIPS = ['現金のみ','行列あり','早めに売り切れ','予約できる','昼のみ','駅から近い'];
// お店のメモは、メモのある一番新しい記録のもの
const shopTips = list => [...list].sort((a,b) => a.date.localeCompare(b.date) || a.created - b.created).filter(v => v.tips).at(-1)?.tips || [];

// 老舗の系譜。店名で見分ける
const LINEAGES = [['藪', /藪|薮|やぶ/], ['更科', /更科|更級|さらしな/], ['砂場', /砂場|すなば/]];
function pilgrimage(visits) {
  return LINEAGES.map(([name, re]) => {
    const shops = new Map();
    for (const v of visits) if (re.test(v.shop)) shops.set(shopKey(v), v.label || v.shop);
    return {name, shops: [...shops].map(([key, shop]) => ({key, shop}))};
  });
}

// 写真(JPEG)の位置情報(EXIF の GPS)。なければ null。スマホによっては写真を選ぶ時に位置が消される
function exifGps(buf) {
  const d = new DataView(buf);
  if (d.byteLength < 4 || d.getUint16(0) !== 0xFFD8) return null;
  let p = 2;
  while (p + 4 <= d.byteLength) {
    const marker = d.getUint16(p), size = d.getUint16(p + 2);
    if ((marker & 0xFF00) !== 0xFF00 || size < 2) return null;
    if (marker === 0xFFE1 && p + 10 <= d.byteLength && d.getUint32(p + 4) === 0x45786966) return tiffGps(d, p + 10, p + 2 + size);  // "Exif"
    if (marker === 0xFFDA) return null;  // 画像の本体に入ったら終わり
    p += 2 + size;
  }
  return null;
}
function tiffGps(d, t, end) {
  if (t + 8 > Math.min(end, d.byteLength)) return null;
  const le = d.getUint16(t) === 0x4949, u16 = o => d.getUint16(t + o, le), u32 = o => d.getUint32(t + o, le);
  const ok = (o, n) => t + o + n <= Math.min(end, d.byteLength);
  const entries = ifd => { if (!ok(ifd, 2)) return []; const n = u16(ifd); return Array.from({length: n}, (_, i) => ifd + 2 + i * 12).filter(o => ok(o, 12)).map(o => ({tag: u16(o), type: u16(o + 2), count: u32(o + 4), at: o + 8})); };
  const gpsTag = entries(u32(4)).find(e => e.tag === 0x8825);
  if (!gpsTag) return null;
  const gps = Object.fromEntries(entries(u32(gpsTag.at)).map(e => [e.tag, e]));
  const ref = e => e && ok(e.at, 1) ? String.fromCharCode(d.getUint8(t + e.at)) : '';
  const dms = e => {
    if (!e || e.type !== 5 || e.count !== 3) return null;
    const o = u32(e.at);
    if (!ok(o, 24)) return null;
    const [deg, min, sec] = [0, 1, 2].map(i => { const den = u32(o + i * 8 + 4); return den ? u32(o + i * 8) / den : NaN; });
    return deg + min / 60 + sec / 3600;
  };
  let lat = dms(gps[2]), lng = dms(gps[4]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
  if (ref(gps[1]) === 'S') lat = -lat;
  if (ref(gps[3]) === 'W') lng = -lng;
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? {lat, lng} : null;
}

if (typeof module !== 'undefined') module.exports = {assignPlaces, progress, ranking, inPeriod, meters, average, branchOf, sobaRank, techniques, titles, pilgrimage, parseSpeech, exifGps, STAGES, RANKS};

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
