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

if (typeof module !== 'undefined') module.exports = {readReviews, galReview, assignPlaces, progress, ranking, inPeriod, meters, average};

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

/* ---------- Google の口コミを、ギャルの言葉でまとめる ---------- */
// 口コミの文は写さず、何がほめられているかだけを数えて、決まった言い方から選ぶ
const REVIEW_TOPICS = [
  {key:'soba', re:/そば(?!湯|つゆ|前|屋|店|茶)|蕎麦(?!湯|つゆ|前|屋|店|茶)|麺|コシ|喉ごし|喉越し|のどごし/, good:/コシ(が|も)(ある|あり|あっ|強|しっかり)|香り高/, bad:/コシ.{0,5}(な[いかく]|弱)|(?<!喉|の)(伸び|のび)(て|た|切|き)/,
    up:['そばがガチでうまいらしい🍜 もう優勝じゃん', '主役のそばがちゃんと褒められてるの、信頼しかなくない？🫶', 'そばの評判よすぎて、うちもうお腹すいたんだけど🤤'],
    down:['そばは好み分かれるっぽい👀 そこは自分の舌で確かめよ', 'そばにちょい辛口の声もあった🥲 正直に言っとくね']},
  {key:'tsuyu', re:/つゆ|ツユ|出汁|だし(?!た|て)|ダシ/,
    up:['つゆ褒められてた！絶対そば湯まで飲み干すやつ〜🥹', 'つゆがいい仕事してるらしいよ、沁みるやつじゃん✨'],
    down:['つゆは合わなかった人もいるみたい💦', 'つゆの味は好み出るっぽいよ👀']},
  {key:'tempura', re:/天ぷら|天麩羅|てんぷら|天せいろ|天ざる|海老天|えび天|かき揚げ|揚げたて/, good:/サクサク|さくさく|サクッ|揚げたて/,
    up:['天ぷらも推されてる🍤 頼まない選択肢なくね？', '天ぷらアツいって！ダイエットは明日からで🍤💕'],
    down:['天ぷらはちょい微妙って声もあったよ🥲', '天ぷらは意見割れてる感じ〜👀']},
  {key:'mood', re:/雰囲気|店内|内装|風情|空間|居心地/, good:/落ち着|おしゃれ|オシャレ|お洒落|きれい|綺麗|清潔/,
    up:['お店の雰囲気もいい感じらしい✨ デートでもいけるっしょ😏', '店内の空気感が褒められてた！エモい写真撮れそう📸'],
    down:['お店の雰囲気は、人によるかもって感じ💦']},
  {key:'service', re:/接客|店員|スタッフ|店主|大将|女将|対応|サービス/, good:/親切|丁寧|優し|やさし|笑顔|感じの?(良|よ|い)/, bad:/無愛想|不愛想|愛想が?(な|悪)|雑/,
    up:['お店の人が感じいいんだって〜🥰 それだけで通えるわ', '接客が神って！推せる〜💕'],
    down:['接客はちょい気になった人いるみたい😳 心広めでいこ', '接客に辛口の声あり…一応言っとくね🙏']},
  {key:'price', re:/値段|価格|料金|コスパ|リーズナブル|割高|お高|高め|お手頃|お手ごろ|安/, good:/リーズナブル|お手頃|お手ごろ|安(い|く|か)|コスパ.{0,3}(最高|抜群|良|い|◎)/, bad:/割高|お高|高め|(値段|価格|料金).{0,4}高/,
    up:['お財布にもやさしいらしい！神じゃん💰✨', 'コスパいいって声あり！浮いたお金で天ぷら足そ🍤'],
    down:['お値段はちょい強気っぽい💸 ごほうびの日に行こ', '高めって声あったから、お財布と相談ね👛']},
  {key:'volume', re:/ボリューム|量|大盛|満腹|お腹いっぱい/, good:/ボリューム(満点|が?あ|たっぷり)|量(が|も)(多|たっぷり)|たっぷり|満腹|お腹いっぱい/, bad:/量(が|は|も)?(少な|すくな|控えめ)|物足りな/,
    up:['量もしっかりあるって！腹ペコで行くのが正解😋'],
    down:['量は控えめらしい👀 大盛りか一品足すのアリかも']},
];
const REVIEW_GOOD = /美味し|おいし|うま(い|く|か|み)|旨|絶品|最高|良(い|か|く)|(が|も|は|て|で)(いい|よか)|好き|素晴らし|素敵|抜群|満足|気に入|オススメ|おすすめ|お勧め/;
const REVIEW_BAD = /不味|まず(い(?!ち)|かっ)|残念|いまいち|イマイチ|今ひとつ|微妙|ひど(い|か|く)|酷|悪(い|か|く)|最悪|がっかり|ガッカリ|しょっぱ|塩辛|不満|期待外れ|期待はずれ/;
const REVIEW_NOT = /(し|良|よ|旨|うま|高|安)く(は|も)?(な|あり?ませ)|(満足|おすすめ|オススメ|お勧め)(は|も)?(でき|出来|し)(な|ませ|ず|かね)|(?<!の|ん)(では|じゃ)(な[いかく]|ありませ)|とは(思|言|いえ)|ほどでは|わけでは/;
const REVIEW_MENUS = ['鴨せいろ','鴨南蛮','天せいろ','天ざる','せいろ','十割','二八','田舎そば','更科','おろしそば','とろろ','山菜','かき揚げ','玉子焼き','卵焼き','板わさ','そばがき','そば湯','親子丼','天丼','カツ丼','日本酒'];
// 話題ごとに、ほめている人と辛口の人の数を数える
function readReviews(texts) {
  const list = texts.map(t => (t || '').normalize('NFKC')).filter(t => t.trim()), topics = {}, menus = {};
  let wait = 0, noWait = 0;
  for (const text of list) {
    const seen = {};
    // 「味はいいが、接客は…」のような文を、別々に読む
    for (const part of text.split(/[。.!?\n、,…]|(?<=[いただす])が|けれども?|けど|しかし|ものの/)) {
      for (const t of REVIEW_TOPICS) {
        if (!t.re.test(part)) continue;
        const fine = /悪くな|悪くあり?ませ/.test(part);
        const bad = !fine && (REVIEW_BAD.test(part) || REVIEW_NOT.test(part) || t.bad?.test(part));
        const good = fine || REVIEW_GOOD.test(part) || t.good?.test(part);
        if (bad) (seen[t.key] ||= {}).down = true;
        else if (good) (seen[t.key] ||= {}).up = true;
      }
    }
    for (const [k, s] of Object.entries(seen)) { const r = topics[k] ||= {up:0, down:0}; if (s.down) r.down++; else r.up++; }
    if (/(並|待)(ば|た)(ず|な)|待ち時間(は|も)?な|行列(は|も|が)?な|並んで(は|も)?(い|お)?(な|ませ|りませ)|すぐに?(座|入)れ|すんなり/.test(text)) noWait++;
    else if (/行列|並(ん|び|ぶ)|待ち|待っ|待た/.test(text)) wait++;
    REVIEW_MENUS.filter(m => text.includes(m)).filter((m,_,a) => !a.some(x => x !== m && x.includes(m))).forEach(m => menus[m] = (menus[m] || 0) + 1);
  }
  return {n: list.length, topics, wait, noWait, menus};
}
// 押すたびに、話題の選び方と言い方が変わる。辛口の声があれば必ず1つは伝える
function galReview({texts = [], rating, count, rnd = Math.random}) {
  const any = a => a[Math.floor(rnd() * a.length)], mix = a => a.map(x => [rnd(), x]).sort((x,y) => x[0]-y[0]).map(x => x[1]);
  const r = readReviews(texts), out = [];
  const score = rating ? `Googleの星は${rating.toFixed(1)}${count ? `(${count}件)` : ''}` : '';
  const mood = !rating ? '' : rating >= 4.2 ? any(['え、高くね！？😳', 'これはガチ勢の店👑', '強すぎて笑う🤣']) : rating >= 3.5 ? any(['ふつーに良きじゃん🙆‍♀️', '安定感ある〜👍']) : any(['うーん、行って確かめるしかない🔥', 'ここは賭けかも🎲']);
  if (!r.n) return [score ? `${score}！${mood} でも口コミの文はまだないっぽい🥺` : 'まだ口コミがないみたい🥺 うちらが一番乗りじゃん！？'];
  out.push(`${any(['口コミ見てきたよ〜🔍✨', 'うち、口コミ読み込んできた📱💨', 'はい、ギャル調べいきま〜す💅'])} ${score ? `${score}！${mood}` : ''}`.trim());
  const all = REVIEW_TOPICS.filter(t => r.topics[t.key]).map(t => ({t, ...r.topics[t.key]}));
  const ups = mix(all.filter(x => x.up > x.down)).sort((a,b) => (b.up > 1) - (a.up > 1)), downs = mix(all.filter(x => x.down && x.down >= x.up));
  const lines = ups.slice(0, downs.length ? 2 : 3).map(x => any(x.t.up) + (x.up > 1 ? `(${r.n}人中${x.up}人が言ってた)` : ''));
  const extras = [], menu = mix(Object.entries(r.menus)).sort((a,b) => b[1]-a[1])[0];
  if (menu) extras.push(any([`あと「${menu[0]}」の話が出てた！気になる〜👀`, `口コミに「${menu[0]}」って書いてあったよ📝 あったら頼も！`]));
  if (r.wait > r.noWait) extras.push(any(['並んだり待ったりするかもだから、時間に余裕もってこ⏰', '待つこともあるっぽい！ずらして行くのが勝ち🏃‍♀️']));
  else if (r.noWait > r.wait) extras.push('すんなり入れたって人もいたよ🙌');
  out.push(...lines, ...mix(extras).slice(0, lines.length > 2 ? 1 : 2));
  if (downs.length) out.push(any(downs[0].t.down));
  if (out.length === 1) out.push('口コミはあるんだけど、うちにはうまくまとめらんなかった🥲 下の原文見てみて！');
  return out;
}

/* ---------- エリアの分類(東京などのカテゴリー → エリア) ---------- */
// 東京の定番エリア: 名前・中心の緯度経度・その範囲(m)
const TOKYO_AREAS = [
  ['新宿',35.6905,139.6995,2000],['渋谷',35.6585,139.7015,1500],['恵比寿・目黒',35.6410,139.7110,1700],['原宿・青山',35.6680,139.7110,1500],
  ['六本木・麻布',35.6600,139.7325,1500],['赤坂・虎ノ門',35.6705,139.7415,1300],['新橋・浜松町',35.6615,139.7575,1500],['銀座・有楽町',35.6720,139.7650,1200],
  ['丸の内・大手町',35.6830,139.7640,900],['日本橋・人形町',35.6850,139.7790,1300],['神田・神保町',35.6950,139.7640,1200],['秋葉原・御茶ノ水',35.7000,139.7720,900],
  ['上野',35.7100,139.7760,1500],['浅草',35.7120,139.7950,1500],['本郷・谷根千',35.7180,139.7600,1600],['両国・錦糸町',35.6965,139.8040,2000],['深川・豊洲',35.6680,139.7970,2500],
  ['神楽坂・早稲田',35.7040,139.7300,1900],['池袋',35.7295,139.7110,2200],['赤羽・王子',35.7650,139.7290,3000],['北千住',35.7490,139.8050,2800],['練馬',35.7370,139.6540,3500],
  ['中野・高円寺',35.7055,139.6580,2300],['荻窪・吉祥寺',35.7040,139.6000,3800],['下北沢・三軒茶屋',35.6520,139.6680,2300],['自由が丘・二子玉川',35.6090,139.6480,3500],
  ['品川・五反田',35.6270,139.7320,2300],['蒲田・大森',35.5700,139.7230,3500],['調布・深大寺',35.6600,139.5500,4500],['立川・国分寺',35.6990,139.4400,6000],['八王子・高尾',35.6450,139.3000,9000],
];
const areaName = v => (v.area || '').trim();
const prefOf = address => {
  const m = (address || '').normalize('NFKC').match(/北海道|東京都|京都府|大阪府|(?:神奈川|和歌山|鹿児島|[一-龠]{2})県/)?.[0];
  return !m ? '' : m === '北海道' ? m : m.slice(0, -1);
};
// 場所から東京の定番エリアを探す。範囲が重なる所は、中心にいちばん近い方
const tokyoNear = loc => !loc ? '' : TOKYO_AREAS.map(([name, lat, lng, r]) => [name, meters(loc, {lat, lng}) / r]).filter(x => x[1] <= 1).sort((a,b) => a[1]-b[1])[0]?.[0] || '';
const tokyoNamed = text => TOKYO_AREAS.find(([n]) => n.split('・').some(p => (text || '').includes(p)))?.[0] || '';
// エリアごとに、カテゴリーとお店をまとめる。カテゴリーは自分で決めたもの → 住所の都道府県 → 場所 の順で決める
function areaIndex(visits) {
  const m = new Map();
  for (const v of visits) {
    const name = areaName(v);
    if (!name) continue;
    const a = m.get(name) || {name, shops: new Set(), n: 0, own: {}, auto: {}};
    a.shops.add(shopKey(v)); a.n++;
    if (v.areaGroup) a.own[v.areaGroup] = (a.own[v.areaGroup] || 0) + 1;
    const g = prefOf(v.address) || (tokyoNear(v.loc) ? '東京' : '');
    if (g) a.auto[g] = (a.auto[g] || 0) + 1;
    m.set(name, a);
  }
  const top = o => Object.entries(o).sort((x,y) => y[1]-x[1])[0]?.[0];
  for (const a of m.values()) a.group = top(a.own) || top(a.auto) || (tokyoNamed(a.name) ? '東京' : 'その他');
  return m;
}
// カテゴリーの並び: 東京が先頭、その他は最後、あとは店の多い順
function areaGroups(visits) {
  const g = new Map();
  for (const a of areaIndex(visits).values()) g.set(a.group, [...(g.get(a.group) || []), a]);
  const size = list => new Set(list.flatMap(a => [...a.shops])).size, rank = n => n === '東京' ? 0 : n === 'その他' ? 2 : 1;
  return [...g].map(([name, areas]) => ({name, areas: areas.sort((x,y) => y.shops.size-x.shops.size || x.name.localeCompare(y.name, 'ja')), size: size(areas)}))
    .sort((x,y) => rank(x.name)-rank(y.name) || y.size-x.size);
}
// お店の場所に合いそうなエリア(近くのお店と同じ → 住所に入っている自分のエリア → 東京の定番)
function suggestAreas(visits, {loc, address} = {}) {
  const near = !loc ? null : visits.filter(v => areaName(v) && v.loc).map(v => [meters(v.loc, loc), v]).filter(x => x[0] <= 500).sort((a,b) => a[0]-b[0])[0]?.[1];
  const text = norm(address), mine = !text ? null : [...areaIndex(visits).values()].filter(a => a.name.length > 1 && a.name !== a.group && text.includes(norm(a.name))).sort((a,b) => b.name.length-a.name.length)[0];
  const pref = prefOf(address), fixed = pref && pref !== '東京' ? '' : tokyoNear(loc) || (pref ? tokyoNamed(address) : '');
  return [...new Set([near && areaName(near), mine?.name, fixed].filter(Boolean))];
}
