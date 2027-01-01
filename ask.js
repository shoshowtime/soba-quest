// ギャルに聞く(近くのそば屋をおすすめする)
// 読み込む順番が大事なので、index.html の script の並びを変えないこと
/* ---------- ギャルに聞く ---------- */
// 地図の中心の周りを Google で検索(送るのは中心の座標だけ)
async function findSoba(center, radius) {
  return (await gSearch('そば 蕎麦', {center, radius, restrict:true}))
    .filter(s => meters(center, s) <= radius && !/中華そば|支那そば|油そば|焼きそば|焼そば|まぜそば|ラーメン/.test(s.name));
}

// 同じ名前で近い店だけを「行った」とする(近くの別のそば屋は勧める)
const sameName = (a, b) => { a = norm(a); b = norm(b); return a === b || (a.length > 1 && b.length > 1 && (a.includes(b) || b.includes(a))); };
const visited = s => visits.some(v => v.loc ? sameName(v.shop, s.name) && meters(v.loc, s) <= STAMP_METERS : norm(v.shop) === norm(s.name));
let suggestMode = 'mix';
const SUGGEST = {mix:'おまかせ', near:'近い順', wish:'行きたい優先'};
function arrange(list, center) {
  for (let i = list.length-1; i > 0; i--) { const j = Math.floor(Math.random()*(i+1)); [list[i], list[j]] = [list[j], list[i]]; }
  if (suggestMode === 'near') list.sort((a,b) => meters(center,a) - meters(center,b));
  if (suggestMode === 'wish') list.sort((a,b) => !!b.wish - !!a.wish || meters(center,a) - meters(center,b));
  return list;
}

async function askGal(useMap) {
  if (!map) return toast('地図を読み込めていないので、探せません。');
  const b = $('#ask');
  b.disabled = true;
  loading(true);
  try {
    let center, from = '現在地';
    if (!useMap) {
      try { center = myPos = await getPos(); mapView(center, 15); }
      catch { toast('現在地が取れないので、地図の中心で探します。'); }
    }
    if (!center) { center = mapCenter(); from = '地図の中心'; }
    let found = [], radius = 1000;
    for (radius of [1000, 3000]) {
      const near = wishes.filter(w => w.loc && meters(center, w.loc) <= radius).map(w => ({name:w.name, ...w.loc, wish:true, url:w.url}));
      const names = new Set(near.map(s => norm(s.name)));
      found = [...near, ...(await findSoba(center, radius)).filter(s => !names.has(norm(s.name)))].filter(s => !visited(s));
      if (found.length) break;
    }
    if (!found.length) return toast('この辺りでは、まだ行っていないそば屋が見つかりませんでした。地図を動かして試してください。');
    arrange(found, center);
    suggest(found, 0, center, from);
  } catch (e) { toast(gError(e, 'お店を探せませんでした。電波を確認して、少し待ってからもう一度どうぞ。')); }
  finally { loading(false); b.disabled = false; }
}

const pick = a => a[Math.floor(Math.random()*a.length)];
// 季節のおすすめ(そば全般の話。お店のメニューではない)
function season(month = new Date().getMonth()+1) {
  if (month === 12) return {name:'年末', cold:'せいろ', hot:'鴨南蛮', big:'天せいろ', note:'てか年末じゃん！？年越しそばの下見とかアリよりのアリっしょ🎍✨'};
  if (month <= 2) return {name:'冬', cold:'せいろ', hot:'鴨南蛮', big:'かき揚げそば', note:'てかまじ寒くね！？🥶 あったかいの沁みみが深すぎて泣く〜'};
  if (month <= 5) return {name:'春', cold:'せいろ', hot:'山菜そば', big:'桜えびのかき揚げ', note:'春きたー！🌸 山菜と桜えびとかテンアゲすぎん？'};
  if (month <= 8) return {name:'夏', cold:'おろしそば', hot:'かけそば', big:'冷やしたぬき', note:'てか暑すぎて無理なんだけど🫠 冷たいの一択っしょまじで'};
  return {name:'秋', cold:'新そば(もり)', hot:'きのこそば', big:'舞茸天せいろ', note:'新そばの季節きちゃ〜🍁 香りがガチでエグいって！！'};
}
function order(mood) {
  const k = season();
  return {
    cold: `冷たい派！？わかる〜🫶 そしたら「${k.cold}」しか勝たん✨ 香りがまじでバイブス爆上げだから！`,
    hot: `あったかい派ね、りょ！🙆‍♀️「${k.hot}」とかどーよ♨️ ぽかぽかで優勝すぎん？`,
    big: `腹ペコまる！？ウケる🤣 なら「${k.big}」いっとこ！今日くらい盛ってこ〜ぜ🎉`,
    slow: `え、まったり飲みたいの？大人すぎてエモ〜🥹 板わさと玉子焼きで“そば前”して🍶 締めはせいろっしょ💕`,
  }[mood] + ' あ、てかメニューにあるかはお店でチェックしてね👀 なかったらぴえんだし！';
}
// 自分の記録から分かる好み
function myTaste() {
  const m = new Map();
  visits.filter(v => v.scores).forEach(v => { const r = m.get(v.type) || [0,0]; m.set(v.type, [r[0]+average(v), r[1]+1]); });
  const best = [...m].sort((x,y) => y[1][0]/y[1][1] - x[1][0]/x[1][1])[0];
  return best ? `てか待って、記録見たら「${best[0]}」の点高くね！？もはや好きピじゃん🫶 バレてるからね〜😏` : 'うちまだそっちの好み勉強中なう📝 食べたら秒で教えて！まじで！';
}

// 食べログは自動取り込みをせず、検索ページを開くだけ
const tabelog = name => `https://tabelog.com/rstLst/?vs=1&sw=${encodeURIComponent(name)}`;

function suggest(list, i, center, from) {
  const s = list[i], p = progress(visits), d = $('#dlg'), k = season(), hour = new Date().getHours();
  const m = Math.round(meters(center, s)/10)*10, walk = Math.max(1, Math.ceil(m/80));
  const time = hour < 11 ? '朝からそばとか最高かよ！' : hour < 15 ? 'ランチなう？' : hour < 18 ? '小腹すいた系？' : '夜ごはんまだっしょ？';
  const sister = shopList().find(r => norm(r.latest.shop) === norm(s.name));
  const first = s.wish ? 'え、待って待って！！ここ「行きたい」って言ってた店じゃん😳 今行かないでいつ行くん！？運命すぎ〜💕'
    : sister ? `てか「${s.name}」の別の店、前行ってなかった！？👀 味くらべとかガチアツじゃん🔥 行くしかなくね？`
    : pick([`やっほ〜🙌 てかさ、「${s.name}」行ったことある！？🥺 ないならまじで行ってみなって〜！`, `${time}✨「${s.name}」とかどーよ！？うち的にガチでアリ寄りのアリなんだけど🫶`, `ねぇねぇ聞いて！「${s.name}」気になりすぎてやばい🥹 うちと開拓しに行かん？`]);
  d.innerHTML = `<button type="button" class="xclose" id="close" aria-label="閉じる">✕</button><div class="talk"><div id="face">${gal(p.stage, p.branch, 110)}</div><div class="shopname"><h2>${esc(s.name)}</h2></div></div>
    <div id="chat" aria-live="polite"></div>
    <div id="replies" class="replies"></div>
    <a class="btn small" href="${mapsLink(s.name, s)}" target="_blank" rel="noopener">クチコミ・道順</a>
    <a class="btn small" href="${tabelog(s.name)}" target="_blank" rel="noopener">食べログで見る</a>
    <button class="btn small" id="next" ${list.length > 1 ? '' : 'hidden'}>別の店は？</button>
    ${from === '現在地' ? '<button class="btn small" id="bymap">地図の場所で探す</button>' : ''}
    <div class="seg modes">${Object.entries(SUGGEST).map(([k,n]) => `<button data-mode="${k}" class="${suggestMode===k?'on':''}">${n}</button>`).join('')}</div>
    <p class="note">お店の情報は <span translate="no">Google Maps</span> によるものです。行く前に営業しているか確認してね。</p>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0; d.oncancel = null;
  $('#close').onclick = () => d.close();
  $('#next').onclick = () => suggest(list, (i+1) % list.length, center, from);
  d.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { suggestMode = b.dataset.mode; suggest(arrange(list, center), 0, center, from); });
  if (from === '現在地') $('#bymap').onclick = () => { d.close(); askGal(true); };

  // 直線距離と方角。道順そのものは地図アプリにまかせる
  const dir = ['北','北東','東','南東','南','南西','西','北西'][Math.round(Math.atan2((s.lng - center.lng) * Math.cos(center.lat * Math.PI/180), s.lat - center.lat) / (Math.PI/4) + 8) % 8];
  const far = walk > 20;
  const here = from === '現在地' ? '今いるとこ' : '地図の真ん中';
  const distance = `てか${here}から${dir}のほうに約${m}mだって！${far ? `歩いたら${walk}分とか無理ゲーすぎ🫠 電車かバス使お〜🚃` : walk <= 5 ? `歩いて${walk}分とか秒じゃん！ほぼ目の前でウケる🤣` : `歩いて${walk}分くらい！全然よゆーっしょ🚶‍♀️💨`}`;
  const route = () => {
    say(`おけまる水産🐟 ${distance} あ、これまっすぐ測ったやつだから、ガチで歩くともうちょいかかるかも🙏 道は下のボタンぽちったら地図ちゃんが案内してくれるよん🗺️✨`);
    const origin = from === '現在地' ? `&origin=${center.lat},${center.lng}` : '';
    $('#chat').insertAdjacentHTML('beforeend', `<a class="btn small" href="https://www.google.com/maps/dir/?api=1${origin}&destination=${s.lat},${s.lng}&travelmode=${far ? 'transit' : 'walking'}" target="_blank" rel="noopener">${far ? '🚃 電車での行き方' : '🚶 歩きの道順'}を開く</a>`);
    $('#chat').lastElementChild.scrollIntoView({block:'nearest'});
  };
  const say = (text, mine) => {
    $('#chat').insertAdjacentHTML('beforeend', `<div class="bubble ${mine ? 'mine' : ''}">${esc(text)}</div>`);
    $('#chat').lastElementChild.scrollIntoView({block:'nearest'});
  };
  const choices = items => {
    $('#replies').innerHTML = items.map(([t], n) => `<button class="btn small reply" data-n="${n}">${esc(t)}</button>`).join('');
    $('#replies').querySelectorAll('button').forEach(b => b.onclick = () => { const [t, fn] = items[+b.dataset.n]; say(t, true); fn(); });
  };
  const top = () => choices([
    ['どうやって行くの？', () => { route(); top(); }],
    ['何食べたらいい？', () => {
      say(`${k.note} で、今どんな気分な感じ？🤔💭`);
      choices([['冷たいの','cold'], ['温かいの','hot'], ['がっつり','big'], ['のんびり飲みたい','slow']].map(([t, mood]) => [t, () => { say(order(mood)); say(myTaste()); top(); }]));
    }],
    ['名物はなに？', () => {
      say('ごめ〜んまじで🙏🥺 ここの名物、うちガチで知らんのよ〜！テキトー言うのはダサいから、一緒にググろ🔍✨');
      $('#chat').insertAdjacentHTML('beforeend', `<a class="btn small" href="https://www.google.com/search?q=${encodeURIComponent(`${s.name} そば おすすめ メニュー`)}" target="_blank" rel="noopener">おすすめメニューを検索</a>`);
      top();
    }],
    ['どんなお店？', async () => {
      $('#replies').innerHTML = '';
      const mine = sister ? `てか別の店舗は★${sister.score}(${sister.n}回)つけてたじゃん！覚えてるうちすごくない？📝` : 'うちら初見のお店じゃん！行ったら経験値爆上がりでアツすぎ📈🔥';
      let text = '営業時間、調べられなくてぴえん🥲 閉まってたら萎えるから行く前に見てこ！', html = '';
      if (s.gid) try { const g = await gDetails(s.gid); html = gInfoHtml(g); text = 'Googleの情報、持ってきたよ〜🔍✨ 下見てみ！'; } catch {}
      if (!$('#chat')) return;
      say(`${text} ${mine}`);
      if (html) $('#chat').insertAdjacentHTML('beforeend', html);
      top();
    }],
    ['行く！', () => {
      dance($('#face'), p.stage, 110);
      say('きゃ〜〜決まり！！🎉 テンアゲすぎる〜💕 食べたら秒で写真撮ってよ？うちにも見せなかったら病むから📸');
      $('#replies').innerHTML = '';
      route();
      if (!s.wish) tx('wishes','readwrite', st => st.put({id:uid(), created:Date.now(), name:s.name, url:'', note:GAL_PICK, loc:gLoc(s)}))
        .then(async () => { s.wish = true; await reload(); pins(); syncSoon(); say('てか「行きたい」にメモって地図にピンも立てといた📍 うち仕事早すぎん？神じゃん？😎✨'); });
    }],
  ]);
  say(first);
  say(distance);
  top();
}
