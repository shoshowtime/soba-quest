const $ = (s, el=document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,8);

/* ---------- 保存(この端末の中だけ) ---------- */
let db, visits = [], wishes = [];
const open = () => new Promise((ok, ng) => {
  const r = indexedDB.open('soba-quest', 1);
  r.onupgradeneeded = () => ['visits','wishes'].forEach(n => r.result.createObjectStore(n, {keyPath:'id'}));
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ng(r.error);
});
const tx = (store, mode, fn) => new Promise((ok, ng) => {
  const t = db.transaction(store, mode), req = fn(t.objectStore(store));
  t.oncomplete = () => ok(req && req.result);
  t.onerror = t.onabort = () => ng(t.error);
});
async function reload() {
  visits = (await tx('visits','readonly', s => s.getAll())).map(v => ({...v, region:'jp'}));
  assignPlaces(visits);
  wishes = await tx('wishes','readonly', s => s.getAll());
}

/* ---------- そばギャル(利用者のオリジナル画像。立ち絵PNG と 喜ぶGIF、各10レベル) ---------- */
const galFile = (stage, kind) => `lv${String(stage+1).padStart(2,'0')}_${kind}`;

// 立ち絵。画像は352×352で、キャラクターは中央の 200×312 に収まる
function gal(stage, branch, size=96, faceOnly=false) {
  const height = faceOnly ? size : Math.round(size*1.5), width = faceOnly ? size : Math.round(height*200/312);
  return `<svg class="gal" width="${width}" height="${height}" viewBox="${faceOnly ? '101 34 150 150' : '76 24 200 312'}" role="img" aria-label="そばギャル"><g class="${faceOnly ? '' : 'bob'}">
    <image href="${galFile(stage, 'idle.png')}" width="352" height="352"/></g></svg>`;
}

// 喜ぶGIFを2.4秒だけ再生して、立ち絵に戻す。毎回新しいURLにして最初のコマから動かす
async function dance(el, stage, size) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const play = el.dataset.play = String(+(el.dataset.play || 0) + 1);
  let url;
  try { url = URL.createObjectURL(await (await fetch(galFile(stage, 'happy.gif'))).blob()); } catch { return; }
  const side = Math.round(size*1.5*352/312), idle = el.innerHTML;
  if (el.dataset.play !== play) return URL.revokeObjectURL(url);
  el.innerHTML = `<img class="galgif" src="${url}" width="${side}" height="${side}" alt="喜んでそばを食べるそばギャル">`;
  setTimeout(() => { if (el.dataset.play === play) el.innerHTML = idle; URL.revokeObjectURL(url); }, 2400);
}

/* ---------- 画面 ---------- */
let view = 'map', period = 'all', year = +today().slice(0,4), map, layer, me, myPos;

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 3500);
}
const galName = p => STAGES[p.stage].name;
const bar = (p) => {
  if (!p.next) return '<div class="xp"><i style="width:100%"></i></div>';
  const from = STAGES[p.stage].xp;
  return `<div class="xp"><i style="width:${Math.round((p.xp-from)/(p.next.xp-from)*100)}%"></i></div>`;
};

function renderHud() {
  const p = progress(visits);
  $('#hud').innerHTML = `<img class="logo" src="logo.png" alt="そばっしょ！"><button id="galbtn" aria-label="相棒を見る">${gal(p.stage, p.branch, 46, true)}</button>
    <div class="grow"><b>Lv.${p.level}</b> ${esc(galName(p))}${bar(p)}</div><div class="pill">${p.xp} XP</div>`;
  $('#galbtn').onclick = () => show('gal');
}

const PIN_ICONS = ['⭐','❤️','🍜','🍤','🍶','🚩'];
const iconOf = w => PIN_ICONS.includes(w.icon) ? w.icon : PIN_ICONS[0];

// 店ごとにまとめて、点数は全部の記録の平均
function shopList() {
  const m = new Map();
  for (const v of [...visits].sort((a,b) => a.date.localeCompare(b.date) || a.created - b.created)) {
    const k = shopKey(v), r = m.get(k) || {key:k, sum:0, n:0, loc:null};
    Object.assign(r, {shop:v.label, latest:v, address: v.address || r.address || '', loc: v.loc || r.loc});
    r.n++; if (v.scores) { r.sum += average(v); r.rated = (r.rated || 0) + 1; } if (v.liked) r.liked = true; if (v.photo) r.photo = v.photo; m.set(k, r);
  }
  return [...m.values()].map(r => ({...r, score: r.rated ? (r.sum/r.rated).toFixed(1) : '—'}));
}
const mapsLink = (name, loc) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${loc.lat},${loc.lng}`)}`;

const markers = new Map();
function pins() {
  if (!map) return;
  layer.clearLayers(); markers.clear();
  shopList().filter(r => r.loc).forEach(r => {
    const icon = L.divIcon({className:'', html:`<div class="scorepin ${r.score >= 8 ? 'great' : ''}">${r.score}</div>`, iconSize:[44,36], iconAnchor:[22,36], popupAnchor:[0,-34]});
    const el = document.createElement('div');
    el.innerHTML = `<b>${esc(r.shop)}</b><br>自分の評価 ${r.score} 点(${r.n}回)${r.address ? `<br>${esc(r.address)}` : ''}<br><button class="btn small">記録を見る</button> <a class="btn small" href="${mapsLink(r.shop, r.loc)}" target="_blank" rel="noopener">道順</a>`;
    el.querySelector('button').onclick = () => shopPage(r.key);
    markers.set(r.key, L.marker([r.loc.lat, r.loc.lng], {icon, zIndexOffset:500}).bindPopup(el).addTo(layer));
  });
  wishes.filter(w => w.loc).forEach(w => {
    const icon = L.divIcon({className:'', html:`<div class="iconpin">${iconOf(w)}</div>`, iconSize:[36,42], iconAnchor:[18,42], popupAnchor:[0,-40]});
    const el = document.createElement('div');
    el.innerHTML = `<b>${esc(w.name)}</b><br>行きたい店${w.note ? `<br>${esc(w.note)}` : ''}<br><button class="btn small">編集</button> <a class="btn small" href="${mapsLink(w.name, w.loc)}" target="_blank" rel="noopener">道順</a>${safeUrl(w.url) ? ` <a class="btn small" href="${esc(w.url)}" target="_blank" rel="noopener">リンク</a>` : ''}`;
    el.querySelector('button').onclick = () => wishForm(w);
    L.marker([w.loc.lat, w.loc.lng], {icon}).bindPopup(el).addTo(layer);
  });
}

// 地図の下の一覧: 自分の点数が高い順
function scoreList() {
  const d = $('#dlg'), list = shopList().sort((a,b) => (parseFloat(b.score) || 0) - (parseFloat(a.score) || 0) || b.n - a.n);
  const dist = r => myPos && r.loc ? meters(myPos, r.loc) : null;
  d.innerHTML = `<div><h2>行ったお店(点数が高い順)</h2>
    ${list.map((r,i) => { const m = dist(r); return `<button class="place scored" data-i="${i}"><em>${r.score}</em><span><b>${esc(r.shop)}</b><small>${r.n}回${m != null ? `・現在地から${m < 1000 ? Math.round(m) + 'm' : (m/1000).toFixed(1) + 'km'}` : ''}${r.loc ? '' : '・場所の登録なし'}</small></span></button>`; }).join('') || '<p class="empty">まだ記録がありません。</p>'}
    <div class="actions"><button class="btn" id="close">閉じる</button></div></div>`;
  d.showModal(); d.scrollTop = 0; d.oncancel = null;
  $('#close').onclick = () => d.close();
  d.querySelectorAll('.scored').forEach(b => b.onclick = () => {
    const r = list[+b.dataset.i];
    d.close();
    if (!r.loc) return shopPage(r.key);
    map?.setView([r.loc.lat, r.loc.lng], 17);
    markers.get(r.key)?.openPopup();
  });
}

function initMap() {
  if (!window.L) { $('#mapmsg').hidden = false; $('#mapmsg').textContent = '地図を読み込めません。電波のある場所で開き直してください。記録はそのまま使えます。'; return; }
  map = L.map('map', {zoomControl:false}).setView([35.681, 139.767], 13);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:19, attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(map);
  layer = L.layerGroup().addTo(map);
  // 長押し(パソコンでは右クリック)でピンを置く
  map.on('contextmenu', e => wishForm(null, {loc: {lat:e.latlng.lat, lng:e.latlng.lng}}));
  locate(false);
}

const getPos = () => new Promise((ok, ng) => {
  if (!navigator.geolocation) return ng(new Error('unsupported'));
  navigator.geolocation.getCurrentPosition(p => ok({lat:p.coords.latitude, lng:p.coords.longitude, acc:p.coords.accuracy}), ng, {enableHighAccuracy:true, timeout:10000});
});
async function locate(loud) {
  try {
    myPos = await getPos();
    if (!map) return;
    const p = progress(visits);
    if (me) me.remove();
    me = L.marker([myPos.lat, myPos.lng], {icon: L.divIcon({className:'me', html: gal(p.stage, p.branch, 40, true), iconSize:[46,46], iconAnchor:[23,23]})}).addTo(map);
    map.setView([myPos.lat, myPos.lng], 15);
  } catch { if (loud) toast('現在地を取得できません。位置情報の許可を確認してください。'); }
}

let bookMode = 'shops';
const stars = v => v.scores ? `★${average(v).toFixed(1)}` : '記録のみ';
const visitsOf = key => visits.filter(v => shopKey(v) === key).sort((a,b) => a.date.localeCompare(b.date) || a.created - b.created);
const nth = v => visitsOf(shopKey(v)).findIndex(x => x.id === v.id) + 1;
const jpDate = d => `${+d.slice(0,4)}年${+d.slice(5,7)}月${+d.slice(8)}日`;
const liked = v => v.liked ? '<span class="liked" aria-label="お気に入り">♥</span>' : '';
const thumb = v => v.photo ? `<img src="${esc(v.photo)}" alt="">` : '<div class="nophoto">写真なし</div>';

// お気に入り4店: ♥を付けた店を点数順に(足りなければ点数の高い店)
function favorites(list) {
  const keys = new Set(list.map(shopKey)), fav = new Set(list.filter(v => v.liked).map(shopKey));
  return shopList().filter(r => keys.has(r.key)).sort((a,b) => fav.has(b.key) - fav.has(a.key) || (parseFloat(b.score) || 0) - (parseFloat(a.score) || 0)).slice(0, 4);
}

function diary(list) {
  let month = '';
  return list.map(v => {
    const m = v.date.slice(0,7), head = m === month ? '' : `<h3>${+m.slice(0,4)}年${+m.slice(5)}月</h3>`;
    month = m;
    return `${head}<button class="entry" data-id="${esc(v.id)}"><em>${+v.date.slice(8)}</em>${thumb(v)}
      <span><b>${esc(v.label)}</b><small><strong>${stars(v)}</strong> ${liked(v)} ${nth(v) > 1 ? `↻${nth(v)}回目` : ''} ${v.memo ? '✎' : ''}</small></span></button>`;
  }).join('');
}

function renderBook() {
  const list = [...visits].sort((a,b) => b.date.localeCompare(a.date) || b.created - a.created);
  const shops = new Set(list.map(shopKey)).size, areas = new Set(list.map(v => norm(v.area)).filter(Boolean)).size;
  const favs = favorites(list);
  $('#v-book').innerHTML = `<div class="stats"><div><b>${shops}</b>店</div><div><b>${list.length}</b>杯</div><div><b>${areas}</b>エリア</div></div>
    ${favs.length ? `<h3>お気に入りの4店</h3><div class="favs">${favs.map(r => `<button class="card" data-id="${esc(r.latest.id)}">${thumb(r.latest)}<b>${esc(r.shop)}</b><small>★${r.score}</small></button>`).join('')}</div>` : ''}
    <div class="seg tabs"><button data-m="shops" class="${bookMode==='shops'?'on':''}">お店</button><button data-m="diary" class="${bookMode==='diary'?'on':''}">日記</button></div>
    ${bookMode === 'diary' ? diary(list) : `<div class="grid">${shopList().sort((a,b) => b.latest.date.localeCompare(a.latest.date)).map(r => `<button class="card" data-shop="${esc(r.key)}">${r.photo ? `<img src="${esc(r.photo)}" alt="">` : '<div class="nophoto">写真なし</div>'}
      <span class="score">${r.score}</span><b>${esc(r.shop)}</b><small>${r.n}回・最新 ${esc(r.latest.date)} ${r.liked ? '<span class="liked">♥</span>' : ''}</small></button>`).join('')}</div>`}
    ${list.length ? '' : '<p class="empty">まだ記録がありません。下の「記録」から最初の一杯を残しましょう。</p>'}`;
  document.querySelectorAll('#v-book [data-m]').forEach(b => b.onclick = () => { bookMode = b.dataset.m; renderBook(); });
  document.querySelectorAll('#v-book [data-id]').forEach(b => b.onclick = () => shopPage(shopKey(visits.find(v => v.id === b.dataset.id))));
  document.querySelectorAll('#v-book [data-shop]').forEach(b => b.onclick = () => shopPage(b.dataset.shop));
}

// 自分の点数の分布(1〜10点)
function histogram(list) {
  if (!list.some(v => v.scores)) return '';
  const n = Array(10).fill(0);
  list.filter(v => v.scores).forEach(v => n[Math.min(9, Math.max(0, Math.round(average(v)) - 1))]++);
  const max = Math.max(...n);
  return `<h3>点数の分布</h3><div class="histo">${n.map((c,i) => `<div title="${i+1}点: ${c}杯"><small>${c || ''}</small><i style="height:${Math.round(c/max*70)}px"></i><span>${i+1}</span></div>`).join('')}</div>`;
}

function renderGal() {
  const p = progress(visits);
  const shops = new Set(visits.map(shopKey)).size, types = new Set(visits.map(v => v.type)).size;
  const badges = [
    ['初めての一杯', visits.length >= 1], ['10店制覇', shops >= 10], ['50店制覇', shops >= 50],
    ['現地スタンプ10', visits.filter(v => v.stamp).length >= 10], ['種類コンプ5', types >= 5],
    ['十割好き', visits.filter(v => v.type === '十割').length >= 5],
  ];
  const areas = {};
  visits.filter(v => v.area).forEach(v => (areas[v.area.trim()] ||= new Set()).add(shopKey(v)));
  $('#v-gal').innerHTML = `<div class="stage">${gal(p.stage, p.branch, 160)}<h2>Lv.${p.level} ${esc(galName(p))}</h2>${bar(p)}
      <p>${p.next ? `次の進化まで あと ${p.next.xp - p.xp} XP` : '最終形態になりました'}</p></div>
    <h3>進化の道</h3><div class="evo">${STAGES.map((s,i) => `<div class="${i>p.stage?'locked':''}">${gal(i, p.branch, 44)}<small>${i>p.stage ? '???' : s.name}</small></div>`).join('')}</div>
    <h3>バッジ</h3><div class="badges">${badges.map(([n,ok]) => `<span class="${ok?'on':''}">${n}</span>`).join('')}</div>
    <h3>エリア制覇</h3>${Object.entries(areas).sort((a,b) => b[1].size-a[1].size).map(([a,s]) => `<div class="row"><span>${esc(a)}</span><b>${s.size}店</b></div>`).join('') || '<p class="empty">記録にエリアを入れると、ここに並びます。</p>'}
    <h3>経験値の入り方</h3><p class="note">写真つき記録 +10、初めての店 +20、初めての種類 +15、現地スタンプ +10。写真のない記録と、同じ日の同じ店の2回目は 0 です。</p>
    <h3>データのバックアップ</h3><p class="note">記録はこのスマホの中だけに保存されます。ときどき書き出して保管してください。</p>
    <button class="btn" id="export">バックアップを書き出す</button><label class="btn">バックアップを読み込む<input type="file" id="import" accept="application/json,.json" hidden></label>`;
  $('#export').onclick = exportData;
  $('#import').onchange = e => importData(e.target.files[0]);
}

const PERIODS = {all:'総合', year:'年間', h1:'上半期', h2:'下半期'};
function renderRank() {
  const list = inPeriod(visits, period, year), top = ranking(list);
  const best = list.filter(v => v.scores).sort((a,b) => average(b) - average(a))[0];
  $('#v-rank').innerHTML = `<div class="seg">${Object.entries(PERIODS).map(([k,n]) => `<button data-p="${k}" class="${k===period?'on':''}">${n}</button>`).join('')}</div>
    ${period === 'all' ? '' : `<div class="year"><button data-y="-1">‹</button><b>${year}年</b><button data-y="1">›</button></div>`}
    <div class="wrapped"><h2>${period === 'all' ? '総合記録' : `${year}年 ${PERIODS[period]}`}</h2>
      <div class="stats"><div><b>${list.length}</b>杯</div><div><b>${new Set(list.map(shopKey)).size}</b>店</div></div>
      ${top.map((r,i) => `<div class="row"><span><em>${i+1}</em>${esc(r.shop)}</span><span>${r.count}回${r.avg != null ? `・${r.avg}点` : ''}</span></div>`).join('') || '<p>この期間の記録はまだありません。</p>'}
      ${best ? `<p>最高の一杯<br><b>${esc(best.label)} ${average(best)}点</b></p>` : ''}</div>
    ${histogram(list)}
    ${top.length ? '<button class="btn" id="share">画像でシェア</button>' : ''}`;
  document.querySelectorAll('#v-rank [data-p]').forEach(b => b.onclick = () => { period = b.dataset.p; renderRank(); });
  document.querySelectorAll('#v-rank [data-y]').forEach(b => b.onclick = () => { year += +b.dataset.y; renderRank(); });
  if (top.length) $('#share').onclick = () => shareImage($('#v-rank h2').textContent, list, top);
}

function shareImage(title, list, top) {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1350;
  const g = c.getContext('2d');
  g.fillStyle = '#1f2a63'; g.fillRect(0,0,1080,1350);
  g.fillStyle = '#ffd447'; g.font = 'bold 72px sans-serif'; g.fillText(title, 70, 140);
  g.fillStyle = '#fff'; g.font = '44px sans-serif'; g.fillText(`${list.length}杯 / ${new Set(list.map(shopKey)).size}店`, 70, 220);
  top.forEach((r,i) => {
    const y = 340 + i*92;
    g.fillStyle = '#35d6c2'; g.font = 'bold 48px sans-serif'; g.fillText(i+1, 70, y);
    g.fillStyle = '#fff'; g.font = '46px sans-serif'; g.fillText(r.shop, 170, y, 640);
    g.textAlign = 'right'; g.fillText(`${r.count}回`, 1010, y); g.textAlign = 'left';
  });
  const logo = $('.logo');
  if (logo?.complete && logo.naturalWidth) g.drawImage(logo, 330, 1195, 420, 420*logo.naturalHeight/logo.naturalWidth);
  c.toBlob(async blob => {
    const file = new File([blob], 'soba-ranking.png', {type:'image/png'});
    if (navigator.canShare?.({files:[file]})) return navigator.share({files:[file]}).catch(() => {});
    download(blob, file.name);
  }, 'image/png');
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/* ---------- ギャルに聞く ---------- */
// 地図の中心の周りを OpenStreetMap で検索(送るのは中心の座標だけ)
async function findSoba(center, radius) {
  const around = `(around:${radius},${center.lat.toFixed(4)},${center.lng.toFixed(4)})`;
  const q = `[out:json][timeout:20];(nwr${around}[amenity~"^(restaurant|fast_food)$"][cuisine~"soba"];nwr${around}[amenity~"^(restaurant|fast_food)$"][name~"そば|蕎麦"];);out center 200;`;
  const res = await fetch('https://overpass-api.de/api/interpreter', {method:'POST', body: new URLSearchParams({data:q}), signal: AbortSignal.timeout(25000)});
  if (!res.ok) throw new Error(res.status);
  return (await res.json()).elements.map(e => ({
    name: e.tags?.name, lat: e.lat ?? e.center?.lat, lng: e.lon ?? e.center?.lon,
    cuisine: e.tags?.cuisine || '', hours: e.tags?.opening_hours || '', tags: e.tags || {},
  })).filter(s => s.name && Number.isFinite(s.lat) && !/中華そば|支那そば|油そば|焼きそば|焼そば|まぜそば|ラーメン/.test(s.name) && !/ramen|chinese/.test(s.cuisine));
}

const visited = s => visits.some(v => !v.loc ? norm(v.shop) === norm(s.name) : meters(v.loc, s) < 30 || (norm(v.shop) === norm(s.name) && meters(v.loc, s) <= STAMP_METERS));

async function askGal(useMap) {
  if (!map) return toast('地図を読み込めていないので、探せません。');
  const b = $('#ask');
  b.disabled = true; b.textContent = '探してる…';
  try {
    let center, from = '現在地';
    if (!useMap) {
      try { center = myPos = await getPos(); map.setView([center.lat, center.lng], 15); }
      catch { toast('現在地が取れないので、地図の中心で探します。'); }
    }
    if (!center) { const c = map.getCenter(); center = {lat:c.lat, lng:c.lng}; from = '地図の中心'; }
    let found = [], radius = 1000;
    for (radius of [1000, 3000]) {
      const near = wishes.filter(w => w.loc && meters(center, w.loc) <= radius).map(w => ({name:w.name, ...w.loc, wish:true, url:w.url, hours:''}));
      const names = new Set(near.map(s => norm(s.name)));
      found = [...near, ...(await findSoba(center, radius)).filter(s => !names.has(norm(s.name)))].filter(s => !visited(s));
      if (found.length) break;
    }
    if (!found.length) return toast('この辺りでは、まだ行っていないそば屋が見つかりませんでした。地図を動かして試してください。');
    // 順番を混ぜて、行きたい店を先に出す
    for (let i = found.length-1; i > 0; i--) { const j = Math.floor(Math.random()*(i+1)); [found[i], found[j]] = [found[j], found[i]]; }
    found.sort((a,b) => !!b.wish - !!a.wish);
    suggest(found, 0, center, from);
  } catch { toast('お店を探せませんでした。電波を確認して、少し待ってからもう一度どうぞ。'); }
  finally { b.disabled = false; b.textContent = 'ギャルに聞く'; }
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
  d.innerHTML = `<div class="talk"><div id="face">${gal(p.stage, p.branch, 110)}</div><div class="shopname"><h2>${esc(s.name)}</h2></div></div>
    <div id="chat" aria-live="polite"></div>
    <div id="replies" class="replies"></div>
    <a class="btn small" href="${mapsLink(s.name, s)}" target="_blank" rel="noopener">クチコミ・道順</a>
    <a class="btn small" href="${tabelog(s.name)}" target="_blank" rel="noopener">食べログで見る</a>
    <button class="btn small" id="next" ${list.length > 1 ? '' : 'hidden'}>別の店は？</button>
    ${from === '現在地' ? '<button class="btn small" id="bymap">地図の場所で探す</button>' : ''}
    <p class="note">お店の情報は © OpenStreetMap の協力者によるものです。行く前に営業しているか確認してね。</p>
    <div class="actions"><button class="btn" id="close">閉じる</button></div>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0; d.oncancel = null;
  $('#close').onclick = () => d.close();
  $('#next').onclick = () => suggest(list, (i+1) % list.length, center, from);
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
      $('#chat').insertAdjacentHTML('beforeend', `<a class="btn small" href="https://www.google.com/search?q=${encodeURIComponent(`${s.name} ${s.tags?.['addr:city'] || ''} そば おすすめ メニュー`)}" target="_blank" rel="noopener">おすすめメニューを検索</a>`);
      top();
    }],
    ['どんなお店？', () => {
      say([s.hours ? `営業時間は「${s.hours}」らしいよ⏰ チェックしたうち、えらくね？` : '営業時間、載ってなくてぴえん🥲 閉まってたら萎えるから行く前に見てこ！',
        sister ? `てか別の店舗は★${sister.score}(${sister.n}回)つけてたじゃん！覚えてるうちすごくない？📝` : 'うちら初見のお店じゃん！行ったら経験値爆上がりでアツすぎ📈🔥'].join(' '));
      top();
    }],
    ['行く！', () => {
      dance($('#face'), p.stage, 110);
      say('きゃ〜〜決まり！！🎉 テンアゲすぎる〜💕 食べたら秒で写真撮ってよ？うちにも見せなかったら病むから📸');
      $('#replies').innerHTML = '';
      route();
      if (!s.wish) tx('wishes','readwrite', st => st.put({id:uid(), created:Date.now(), name:s.name, url:'', note:'ギャルのおすすめ', loc:{lat:s.lat, lng:s.lng}}))
        .then(async () => { s.wish = true; await reload(); pins(); say('てか「行きたい」にメモって地図にピンも立てといた📍 うち仕事早すぎん？神じゃん？😎✨'); });
    }],
  ]);
  say(first);
  say(distance);
  top();
}

/* ---------- ロケーション(お店の名前と住所) ---------- */
// 住所の部品を日本の順番(アメリカは英語の順番)に並べる
function formatAddress(a = {}) {
  if (a.country_code && a.country_code !== 'jp')
    return [[a.house_number, a.road].filter(Boolean).join(' '), a.city || a.town || a.village, a.state, a.postcode].filter(Boolean).join(', ');
  const parts = [a.province || a.state || (a['ISO3166-2-lvl4'] === 'JP-13' ? '東京都' : ''), a.county, a.city || a.town || a.village, a.city_district, a.suburb, a.quarter, a.neighbourhood,
    [a.block_number, a.house_number].filter(Boolean).join('-')];
  return parts.filter((p, i) => p && !parts.some((q, j) => q && (j > i ? q.startsWith(p) : j < i && q === p))).join('');
}
const areaOf = (a = {}) => a.suburb || a.quarter || a.city_district || a.city || a.town || a.village || '';
const nominatim = async (path, params) => {
  const res = await fetch(`https://nominatim.openstreetmap.org/${path}?` + new URLSearchParams({format:'jsonv2', addressdetails:'1', 'accept-language':'ja', ...params}), {signal: AbortSignal.timeout(20000)});
  if (!res.ok) throw new Error(res.status);
  return res.json();
};
async function searchPlaces(q, near) {
  const box = near ? {viewbox: [near.lng-.05, near.lat+.05, near.lng+.05, near.lat-.05].join(',')} : {};
  return (await nominatim('search', {q, limit:'15', ...box})).map(r => ({
    name: r.name || r.display_name.split(',')[0], lat: +r.lat, lng: +r.lon, address: formatAddress(r.address), area: areaOf(r.address)}));
}

function locationPicker(box, onPick) {
  let here = myPos || null;
  box.hidden = false;
  box.innerHTML = `<div class="findrow"><input id="q" placeholder="店名で検索(例: 神田まつや)"><button type="button" class="btn small" id="qgo">検索</button></div>
    <p class="note" id="qmsg">近くのお店を探しています…</p><div id="qlist"></div><p class="note">© OpenStreetMap の協力者の情報です。出ないお店は、手で入力してください。</p>`;
  const msg = t => { const el = box.querySelector('#qmsg'); if (el) el.textContent = t; };
  let run = 0;
  const show = (list, empty) => {
    const el = box.querySelector('#qlist');
    if (!el) return;
    if (here) list.sort((a,b) => meters(here,a) - meters(here,b));
    el.innerHTML = list.map((p,i) => `<button type="button" class="place" data-i="${i}"><b>${esc(p.name)} ${esc(p.branch || '')}</b><small>${here ? Math.round(meters(here,p)) + 'm ' : ''}${esc(p.address || '')}</small></button>`).join('');
    msg(list.length ? 'お店を選んでください。' : empty);
    el.querySelectorAll('.place').forEach(b => b.onclick = async () => {
      const p = list[+b.dataset.i];
      box.hidden = true; box.innerHTML = '';
      onPick(p, here);
      if (p.address) return;
      try { const r = await nominatim('reverse', {lat:p.lat, lon:p.lng, zoom:'18'}); onPick({...p, address: formatAddress(r.address), area: areaOf(r.address)}, here, true); }
      catch { toast('住所を取得できませんでした。手で入力してください。'); }
    });
  };
  const search = async () => {
    const q = box.querySelector('#q').value.trim();
    if (!q) return;
    const id = ++run; msg('検索中…');
    try { const list = await searchPlaces(q, here); if (id === run) show(list, '見つかりませんでした。'); }
    catch { if (id === run) msg('検索できませんでした。少し待ってからもう一度どうぞ。'); }
  };
  box.querySelector('#qgo').onclick = search;
  box.querySelector('#q').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); search(); } };
  (async () => {
    const id = ++run;
    try { here = myPos = await getPos(); } catch { if (id === run) msg('現在地が取れません。店名で検索してください。'); return; }
    try {
      const list = (await findSoba(here, 500)).map(p => {
        const t = p.tags, num = [t['addr:block_number'], t['addr:housenumber']].filter(Boolean).join('-');
        // 番地まで登録されている時だけ使い、なければ座標から調べる
        const address = t['addr:full'] || (num && t['addr:city'] ? formatAddress({state:t['addr:province'], city:t['addr:city'], suburb:t['addr:suburb'], quarter:t['addr:quarter'], neighbourhood:t['addr:neighbourhood'], house_number:num}) : '');
        return {name:p.name, branch:t['branch:ja'] || t.branch || '', lat:p.lat, lng:p.lng, address, area:t['addr:suburb'] || ''};
      });
      if (id === run) show(list, '500m以内にそば屋の登録がありません。店名で検索してください。');
    } catch { if (id === run) msg('近くのお店を取得できません。店名で検索してください。'); }
  })();
}

/* ---------- 行きたい店 ---------- */
function renderWish() {
  $('#v-wish').innerHTML = `<button class="btn primary" id="neww">行きたい店を追加</button>
    ${[...wishes].sort((a,b) => b.created - a.created).map(w => `<div class="wish"><b>${esc(w.name)}</b>${w.note ? `<p>${esc(w.note)}</p>` : ''}
      <div>${safeUrl(w.url) ? `<a class="btn small" href="${esc(w.url)}" target="_blank" rel="noopener">リンク</a>` : ''}
      <a class="btn small" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(w.name)}" target="_blank" rel="noopener">地図アプリで探す</a>
      <button class="btn small" data-go="${esc(w.id)}">行った</button><button class="btn small" data-ed="${esc(w.id)}">編集</button></div></div>`).join('') || '<p class="empty">インスタなどで気になった店を、リンクと一緒に残せます。</p>'}`;
  $('#neww').onclick = () => wishForm();
  document.querySelectorAll('#v-wish [data-go]').forEach(b => b.onclick = () => visitForm(null, wishes.find(w => w.id === b.dataset.go)));
  document.querySelectorAll('#v-wish [data-ed]').forEach(b => b.onclick = () => wishForm(wishes.find(w => w.id === b.dataset.ed)));
}

function wishForm(w, preset={}) {
  const d = $('#dlg'), cur = w || {name:'', url:'', note:'', loc:null, ...preset};
  let loc = cur.loc;
  d.innerHTML = `<form><h2>行きたい店</h2>
    <label>店名<input name="name" required value="${esc(cur.name)}"></label>
    <div class="icons">${PIN_ICONS.map(i => `<label><input type="radio" name="icon" value="${i}" ${i === iconOf(cur) ? 'checked' : ''}><span>${i}</span></label>`).join('')}</div>
    <label>リンク(インスタなど)<input name="url" type="url" inputmode="url" value="${esc(cur.url)}" placeholder="https://"></label>
    <label>メモ<textarea name="note">${esc(cur.note)}</textarea></label>
    <p class="note">地図をタップすると、店の場所にピンを置けます(任意)。</p><div id="pick"></div>
    <div class="actions">${w ? '<button type="button" class="btn danger" id="del">削除</button>' : ''}<button type="button" class="btn" id="cancel">閉じる</button><button class="btn primary">保存</button></div></form>`;
  d.showModal();
  let pm;
  if (window.L) {
    const center = loc || myPos || {lat:35.681, lng:139.767};
    pm = L.map('pick').setView([center.lat, center.lng], 14);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {attribution:'&copy; OpenStreetMap'}).addTo(pm);
    let mk = loc && L.circleMarker([loc.lat, loc.lng], {color:'#e83e78'}).addTo(pm);
    pm.on('click', e => { loc = {lat:e.latlng.lat, lng:e.latlng.lng}; mk?.remove(); mk = L.circleMarker(e.latlng, {color:'#e83e78'}).addTo(pm); });
  }
  const close = () => { pm?.remove(); d.close(); };
  d.oncancel = () => pm?.remove();
  $('#cancel').onclick = close;
  if (w) $('#del').onclick = async () => { if (!confirm(`「${w.name}」を削除しますか？`)) return; await tx('wishes','readwrite', s => s.delete(w.id)); close(); await refresh(); };
  $('form', d).onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), name = f.get('name').trim();
    if (!name) return toast('店名を入れてください。');
    await tx('wishes','readwrite', s => s.put({id: w?.id || uid(), created: w?.created || Date.now(), name, url: safeUrl(f.get('url').trim()), note: f.get('note'), icon: f.get('icon'), loc}));
    close(); await refresh();
  };
}

/* ---------- 記録 ---------- */
// 縮小して描き直すので、写真の位置情報(EXIF)は残らない
async function shrink(file) {
  const img = await createImageBitmap(file, {imageOrientation:'from-image'});
  const k = Math.min(1, 1280 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width*k); c.height = Math.round(img.height*k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}

// 写真の撮影日(EXIF)。読めない時は空
async function takenDate(file) {
  const head = new TextDecoder('latin1').decode(await file.slice(0, 262144).arrayBuffer());
  if (!head.includes('Exif')) return '';
  const found = [...head.matchAll(/((?:19|20)\d\d):(0[1-9]|1[0-2]):(0[1-9]|[12]\d|3[01]) \d\d:\d\d:\d\d/g)].map(m => `${m[1]}-${m[2]}-${m[3]}`).sort()[0];
  return found && found <= today() ? found : '';
}

const photosOf = v => v.photos?.length ? v.photos : v.photo ? [v.photo] : [];

function visitForm(v, wish, again) {
  const d = $('#dlg');
  const base = again ? {shop:again.shop, branch:again.branch || '', region:again.region, area:again.area, address:again.address || '', type:again.type, date: today(), scores:null, special:again.special || '', side:null, price:'', memo:'', photo:'', visibility:'private', loc:again.loc, stamp:false} : null;
  const cur = v || base || {shop: wish?.name || '', region:'jp', area:'', type: TYPES[0], date: today(), scores:{}, special:'', side:null, price:'', memo:'', photo:'', visibility:'private', loc: null, stamp:false};
  const MAX_PHOTOS = 8;
  let photos = [...photosOf(cur)], gps = null, busy = false, picked = null;
  const names = [...new Set(visits.map(x => x.shop))];
  const slider = (k, n, val) => `<label class="sl"><span>${n}</span><input type="range" name="${k}" min="1" max="10" value="${val}"><output>${val}</output></label>`;
  d.innerHTML = `<form><h2>${v ? '記録を編集' : again ? `また来た！ ${visitsOf(shopKey(again)).length + 1}回目` : 'そばを記録'}</h2>
    <p class="note" id="revisit" hidden></p>
    <div id="thumbs" class="thumbs"></div>
    <label class="photo"><span>写真を追加(${MAX_PHOTOS}枚まで)<small>経験値には写真が必要です</small></span><input type="file" id="file" accept="image/*" multiple hidden></label>
    <button type="button" class="btn stampbtn" id="locbtn">📍 ロケーション(お店を選ぶ)</button><div id="picker" class="picker" hidden></div>
    <label>店名<input name="shop" required list="shops" value="${esc(cur.shop)}"><datalist id="shops">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
    <label>支店名(チェーン店のとき)<input name="branch" value="${esc(cur.branch || '')}" placeholder="例: 神田店"></label>
    <label>住所<input name="address" value="${esc(cur.address || '')}" placeholder="ロケーションで自動入力"></label>
    <label>エリア<input name="area" value="${esc(cur.area)}" placeholder="例: 神田"></label>
    <div class="two"><label>そばの種類<select name="type">${TYPES.map(t => `<option ${t===cur.type?'selected':''}>${t}</option>`).join('')}</select></label>
      <label>日付<input name="date" type="date" required max="${today()}" value="${esc(cur.date)}"></label></div>
    ${v ? '' : '<button type="button" class="btn stampbtn" id="gps">お店にいる今、現地スタンプを押す</button>'}
    <label class="check rate"><input type="checkbox" id="rate" ${(v ? cur.scores : !again) ? 'checked' : ''}>点数とレビューも書く</label><div id="ratebox">
    <p class="note">香り・味わいは、そばの評価です。</p>
    ${AXES.slice(0,-1).map(([k,n]) => slider(k, n, cur.scores?.[k] ?? 7)).join('')}
    <label>特別枠の名前(自由に入力)<input name="specialName" maxlength="12" list="ideas" value="${esc(cur.special)}" placeholder="例: オリジナリティ"><datalist id="ideas">${SPECIAL_IDEAS.map(n => `<option value="${n}">`).join('')}</datalist></label>
    ${slider('special','特別枠', cur.scores?.special ?? 7)}
    <label class="check"><input type="checkbox" id="hasside" ${cur.side != null ? 'checked' : ''}>天ぷら・一品も評価する(平均には入りません)</label>
    <div id="sidebox" ${cur.side != null ? '' : 'hidden'}>${slider('side','天ぷら・一品', cur.side ?? 7)}</div>
    <div class="total">総合 <b id="avg"></b> / 10</div>
    <label>値段<input name="price" inputmode="decimal" value="${esc(cur.price)}" placeholder="例: 1200円"></label>
    <label>レビュー<textarea name="memo" rows="4" placeholder="ひとことでもOK。香り高くて最高だった、など">${esc(cur.memo)}</textarea></label>
    <label>タグ(空白で区切る)<input name="tags" value="${esc((cur.tags || []).join(' '))}" placeholder="例: ひとり飲み 出張 また行く"></label>
    <label class="check"><input type="checkbox" name="liked" ${cur.liked ? 'checked' : ''}>♥ お気に入りにする</label></div>
    <label>公開設定<select name="visibility"><option value="private" ${cur.visibility==='private'?'selected':''}>自分だけ</option><option value="public" ${cur.visibility==='public'?'selected':''}>公開する(公開機能ができたら)</option></select></label>
    <div class="actions"><button type="button" class="btn" id="cancel">閉じる</button><button class="btn primary">保存</button></div></form>`;
  d.showModal(); d.scrollTop = 0; d.oncancel = null;
  const form = $('form', d);
  let dateTouched = false;
  form.elements.date.oninput = () => dateTouched = true;
  const update = () => {
    form.querySelectorAll('input[type=range]').forEach(r => r.nextElementSibling.textContent = r.value);
    $('#avg').textContent = average({scores: Object.fromEntries(AXES.map(([k]) => [k, +form.elements[k].value]))}).toFixed(1);
  };
  // 特別枠の名前: スライダーの表示に反映し、同じ店なら前回の名前を入れる
  const nameBox = form.elements.specialName;
  let typed = !!cur.special;
  const label = () => form.elements.special.previousElementSibling.textContent = nameBox.value.trim() || '特別枠';
  nameBox.oninput = () => { typed = true; label(); };
  form.elements.shop.onchange = () => {
    if (typed) return;
    const last = visits.filter(x => x.special && norm(x.shop) === norm(form.elements.shop.value)).sort((a,b) => b.created - a.created)[0];
    nameBox.value = last?.special || ''; label();
  };
  if (wish && !v) form.elements.shop.onchange();
  label();
  form.oninput = update; update();
  let rateTouched = false;
  const rateBox = () => $('#ratebox').hidden = !$('#rate').checked;
  $('#rate').onchange = () => { rateTouched = true; rateBox(); };
  rateBox();
  // 前に行った店なら、何回目かを知らせて、点数は任意にする
  const shopChanged = form.elements.shop.onchange;
  form.elements.shop.onchange = () => {
    shopChanged();
    if (v || again) return;
    const name = norm(form.elements.shop.value), br = norm(form.elements.branch.value);
    const n = visits.filter(x => norm(x.shop) === name && norm(x.branch) === br && (!picked || !x.loc || meters(x.loc, picked) <= STAMP_METERS)).length;
    $('#revisit').hidden = !n;
    $('#revisit').textContent = n ? `${n+1}回目の訪問！写真だけでもOKです。` : '';
    if (!rateTouched) { $('#rate').checked = !n; rateBox(); }
  };
  form.elements.branch.onchange = () => form.elements.shop.onchange();
  // 「また来た！」は、お店にいれば自動で現地スタンプの対象にする
  if (again) getPos().then(p => { if (p.acc <= STAMP_ACCURACY) gps = p; }).catch(() => {});
  $('#hasside').onchange = e => $('#sidebox').hidden = !e.target.checked;
  $('#cancel').onclick = () => d.close();
  const thumbs = () => {
    const el = $('#thumbs');
    el.innerHTML = photos.map((p,i) => `<div><img src="${esc(p)}" alt="写真${i+1}"><button type="button" data-i="${i}" aria-label="写真を外す">×</button></div>`).join('');
    el.querySelectorAll('button').forEach(x => x.onclick = () => { photos.splice(+x.dataset.i, 1); thumbs(); });
  };
  thumbs();
  $('#file').onchange = async e => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    if (photos.length + files.length > MAX_PHOTOS) toast(`写真は${MAX_PHOTOS}枚までです。`);
    busy = true;
    let failed = 0;
    for (const file of files.slice(0, MAX_PHOTOS - photos.length)) {
      try {
        const taken = v || dateTouched || photos.length ? '' : await takenDate(file);
        if (taken && !dateTouched) { form.elements.date.value = taken; if (taken !== today()) toast('写真の撮影日を入れました。'); }
        photos.push(await shrink(file)); thumbs();
      } catch { failed++; }
    }
    if (failed) toast(`${failed}枚の写真は読み込めませんでした。`);
    busy = false;
  };
  $('#locbtn').onclick = () => locationPicker($('#picker'), (p, here, addressOnly) => {
    if (addressOnly && (!picked || picked.name !== p.name || form.elements.shop.value !== p.name)) return;
    picked = p;
    if (!addressOnly) { form.elements.shop.value = p.name; form.elements.shop.onchange(); }
    form.elements.address.value = p.address || '';
    if (!addressOnly) form.elements.branch.value = p.branch || '';
    if (p.area) form.elements.area.value = p.area;
    // お店の近くにいれば、そのまま現地スタンプの対象にする
    if (here && here.acc <= STAMP_ACCURACY && !v) { gps = here; if (meters(here, p) <= STAMP_METERS) $('#gps').textContent = 'お店の近くにいます(現地スタンプ対象)'; }
  });
  if (!v) $('#gps').onclick = async e => {
    const b = e.target; b.textContent = '現在地を確認中…';
    try {
      gps = await getPos();
      b.textContent = gps.acc <= STAMP_ACCURACY ? '現在地を取得しました' : '位置があいまいです。もう一度押してください';
    } catch { gps = null; b.textContent = '取得できません。もう一度押す'; }
  };
  form.onsubmit = async e => {
    e.preventDefault();
    if (busy) return toast('写真の読み込み中です。少し待ってください。');
    const f = new FormData(form), shop = f.get('shop').trim();
    if (!shop) return toast('店名を入れてください。');
    const rec = {
      id: v?.id || uid(), created: v?.created || Date.now(), shop, photo: photos[0] || '', photos,
      address: f.get('address').trim(), branch: f.get('branch').trim(),
      region: 'jp', area: f.get('area').trim(), type: f.get('type'), date: f.get('date'),
      scores: $('#rate').checked ? Object.fromEntries(AXES.map(([k]) => [k, +f.get(k)])) : null,
      special: f.get('specialName').trim(),
      side: $('#hasside').checked ? +f.get('side') : null,
      price: f.get('price'), memo: f.get('memo'), visibility: f.get('visibility'),
      liked: f.has('liked'), tags: [...new Set(f.get('tags').split(/[\s、,#＃]+/).filter(Boolean))].slice(0, 10),
      loc: cur.loc, stamp: cur.stamp,
    };
    // 店の場所。同じ名前の別の支店の場所は引き継がない
    const same = visits.filter(x => x.id !== rec.id && x.loc && baseKey(x) === baseKey(rec));
    const near = ref => same.find(x => meters(x.loc, ref) <= STAMP_METERS)?.loc;
    const chosen = picked && norm(picked.name) === norm(shop) ? {lat: picked.lat, lng: picked.lng} : null;
    const kept = (v || again) && baseKey(v || again) === baseKey(rec) ? cur.loc : null;
    const fix = gps && gps.acc <= STAMP_ACCURACY && rec.date === today() ? {lat: gps.lat, lng: gps.lng} : null;
    const only = same.length && same.every(x => meters(x.loc, same[0].loc) <= STAMP_METERS) ? same[0].loc : null;
    const pin = wishes.find(w => w.loc && norm(w.name) === norm(shop))?.loc;
    const known = chosen ? near(chosen) || chosen : kept || (fix && near(fix)) || only || pin || null;
    let note = '';
    rec.loc = known;
    if (v) {
      if (baseKey(v) !== baseKey(rec) || v.date !== rec.date) rec.stamp = false;
    } else if (fix) {
      if (!known || meters(known, fix) <= STAMP_METERS) { rec.stamp = true; rec.loc = known || fix; }
      else if (!chosen && !again) { rec.stamp = true; rec.loc = fix; } // 同じ名前の別の支店
      else note = '登録された店の場所から離れているので、スタンプは付きません。';
    }
    const before = progress(visits);
    try { await tx('visits','readwrite', s => s.put(rec)); }
    catch { return toast('保存できませんでした。スマホの空き容量を確認してください。'); }
    const done = wishes.find(w => norm(w.name) === norm(shop) && (!w.loc || !rec.loc || meters(w.loc, rec.loc) <= STAMP_METERS));
    if (done && !v) await tx('wishes','readwrite', s => s.delete(done.id));
    d.close(); await refresh();
    const after = progress(visits);
    if (!v) feed(before, after, note);
    else if (after.stage > before.stage) evolved(after);
    else toast(note || (after.xp > before.xp ? `+${after.xp - before.xp} XP！` : '保存しました。'));
    navigator.storage?.persist?.();
  };
}

function evolved(p) {
  const d = $('#dlg');
  d.innerHTML = `<div class="evolved">${gal(p.stage, p.branch, 160)}<h2>進化しちゃったんだけど！？🥹✨</h2><p>${esc(galName(p))}</p><button class="btn primary" id="ok">あげ〜🎉</button></div>`;
  d.showModal(); $('#ok').onclick = () => d.close();
}

function shopPage(key) {
  const d = $('#dlg'), r = shopList().find(x => x.key === key);
  if (!r) return d.close();
  const list = visitsOf(key);
  d.innerHTML = `<div><div class="review-head"><div><h2>${esc(r.shop)}</h2><p class="note">訪問 ${list.length}回${r.address ? '<br>📍 ' + esc(r.address) : ''}</p></div><div class="bigscore">★${r.score}</div></div>
    <button class="btn primary again" id="again">📸 また来た！(写真で記録)</button>
    <a class="btn small" href="${tabelog(`${r.latest.shop} ${r.latest.branch || ''}`.trim())}" target="_blank" rel="noopener">食べログで見る</a>
    ${list.map((v,i) => `<div class="visit"><div class="visit-head"><b>${i+1}回目</b><span>${jpDate(v.date)}</span><strong>${stars(v)}</strong></div>
      ${photosOf(v).length ? `<div class="thumbs">${photosOf(v).map(p => `<img src="${esc(p)}" alt="">`).join('')}</div>` : ''}
      ${v.memo ? `<p class="memo">${esc(v.memo)}</p>` : ''}
      <button class="btn small" data-id="${esc(v.id)}">${v.scores ? 'くわしく見る' : '見る・レビューを書く'}</button></div>`).join('')}
    <div class="actions"><button class="btn" id="close">閉じる</button></div></div>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0; d.oncancel = null;
  $('#close').onclick = () => d.close();
  $('#again').onclick = () => { d.close(); visitForm(null, null, r.latest); };
  d.querySelectorAll('[data-id]').forEach(b => b.onclick = () => detail(visits.find(v => v.id === b.dataset.id)));
}

function detail(v) {
  const d = $('#dlg'), photos = photosOf(v);
  d.innerHTML = `<div>${photos.length ? `<div class="gallery">${photos.map(p => `<img class="big" src="${esc(p)}" alt="">`).join('')}</div>` : ''}
    <div class="review-head"><div><h2>${esc(v.label)}</h2><p class="note">${nth(v)}回目・${esc(v.date)}・${esc(v.type)}${v.area ? '・' + esc(v.area) : ''}${v.price ? '・' + esc(v.price) : ''}${v.stamp ? '・現地スタンプ' : ''}</p></div>
      <div class="bigscore">${v.scores ? stars(v) : ''}</div></div>
    <button class="btn small likebtn ${v.liked ? 'on' : ''}" id="like" aria-pressed="${!!v.liked}">${v.liked ? '♥ お気に入り' : '♡ お気に入りにする'}</button>
    ${v.memo ? `<p class="memo">${esc(v.memo)}</p>` : ''}
    ${v.tags?.length ? `<div class="tags">${v.tags.map(t => `<span>#${esc(t)}</span>`).join('')}</div>` : ''}
    ${!v.scores ? '<p class="note">この日は記録のみです。「編集」で点数とレビューを足せます。</p>' : AXES.map(([k,n]) => `<div class="meter"><span>${esc(axisName(v,k,n))}</span><i><u style="width:${v.scores[k]*10}%"></u></i><b>${esc(v.scores[k])}</b></div>`).join('')}
    ${v.side != null ? `<div class="meter"><span>天ぷら・一品</span><i><u style="width:${v.side*10}%"></u></i><b>${esc(v.side)}</b></div>` : ''}
    ${v.address ? `<p class="note">📍 <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.shop + ' ' + v.address)}" target="_blank" rel="noopener">${esc(v.address)}</a></p>` : ''}
    <div class="actions"><button class="btn danger" id="del">削除</button><button class="btn" id="close">閉じる</button><button class="btn primary" id="edit">編集</button></div></div>`;
  d.showModal(); d.scrollTop = 0; d.oncancel = null;
  $('#like').onclick = async e => {
    v.liked = !v.liked;
    await tx('visits','readwrite', s => s.put(v)); await refresh();
    e.target.classList.toggle('on', v.liked); e.target.setAttribute('aria-pressed', v.liked);
    e.target.textContent = v.liked ? '♥ お気に入り' : '♡ お気に入りにする';
  };
  $('#close').onclick = () => shopPage(shopKey(v));
  $('#edit').onclick = () => { d.close(); visitForm(v); };
  $('#del').onclick = async () => { if (!confirm('この記録を削除しますか？元に戻せません。')) return; await tx('visits','readwrite', s => s.delete(v.id)); d.close(); await refresh(); };
}

/* ---------- そばをあげる演出 ---------- */
function feed(before, after, note) {
  const d = $('#dlg'), gain = after.xp - before.xp, evolves = after.stage > before.stage, timers = [];
  const pct = p => p.next ? Math.round((p.xp - STAGES[p.stage].xp) / (p.next.xp - STAGES[p.stage].xp) * 100) : 100;
  d.innerHTML = `<div class="feed"><div class="yard"><div id="who">${gal(before.stage, before.branch, 160)}</div><div id="fx"></div></div>
    <h2 id="say" aria-live="polite">え、そばくれんの！？神〜🍜✨</h2><div class="xp"><i id="gauge" style="width:${pct(before)}%"></i></div>
    <p class="note" id="sub">Lv.${before.level} ${esc(galName(before))}</p><button class="btn primary" id="ok">とじる</button></div>`;
  d.showModal(); d.scrollTop = 0;
  const stop = () => timers.forEach(clearTimeout);
  d.oncancel = stop;
  $('#ok').onclick = () => { stop(); d.close(); };
  const quick = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const at = (ms, fn) => quick ? fn() : timers.push(setTimeout(fn, ms));
  const who = $('#who');
  at(1000, () => { dance(who, before.stage, 160); $('#say').textContent = 'ずずっ…ずずずっ！！🤤'; });
  at(2400, () => {
    $('#say').textContent = 'んんん〜っ！！うますぎて滅🥹 まじ優勝💕';
    $('#fx').innerHTML = gain > 0 ? `<b class="gain">+${gain} XP</b>` : '';
    $('#gauge').style.width = (evolves ? 100 : pct(after)) + '%';
    $('#sub').textContent = gain > 0 ? `経験値もらえて超あげぽよ📈✨ +${gain} XP` : note || '経験値は、写真つきの記録で入ります(同じ店は1日1回)。';
    if (gain > 0 && note) $('#sub').textContent += ' ' + note;
  });
  if (evolves) {
    at(4200, () => { $('.yard').classList.add('flash'); $('#say').textContent = 'え、待って待って！？うち光ってね！？😳💫'; });
    at(5400, () => {
      $('.yard').classList.remove('flash'); who.dataset.play = '0'; who.innerHTML = gal(after.stage, after.branch, 160);
      dance(who, after.stage, 160); $('#say').textContent = 'やばやばやば！！進化したんだけど〜🥹✨';
      $('#gauge').style.width = pct(after) + '%';
      $('#sub').textContent = `Lv.${after.level} ${galName(after)}`;
    });
  }
}

/* ---------- バックアップ ---------- */
function exportData() {
  download(new Blob([JSON.stringify({app:'soba-quest', visits, wishes})], {type:'application/json'}), `soba-backup-${today()}.json`);
}
async function importData(file) {
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const okLoc = l => l == null || (Number.isFinite(l.lat) && Number.isFinite(l.lng));
    const okImg = p => /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p);
    const okV = v => v && typeof v.id === 'string' && typeof v.shop === 'string' && /^\d{4}-\d\d-\d\d$/.test(v.date)
      && (v.scores === null || AXES.every(([k]) => Number.isFinite(v.scores?.[k]))) && (!v.photo || okImg(v.photo)) && (v.tags == null || (Array.isArray(v.tags) && v.tags.every(t => typeof t === 'string'))) && (v.photos == null || (Array.isArray(v.photos) && v.photos.every(okImg))) && okLoc(v.loc);
    const okW = w => w && typeof w.id === 'string' && typeof w.name === 'string' && okLoc(w.loc);
    if (data.app !== 'soba-quest' || !data.visits.every(okV) || !data.wishes.every(okW)) throw new Error('format');
    for (const v of data.visits) await tx('visits','readwrite', s => s.put(v));
    for (const w of data.wishes) await tx('wishes','readwrite', s => s.put(w));
    await refresh(); toast(`${data.visits.length}件の記録を読み込みました。`);
  } catch { toast('このファイルは読み込めませんでした。'); }
}

/* ---------- 起動 ---------- */
function show(name) {
  view = name;
  document.querySelectorAll('.view').forEach(s => s.hidden = s.id !== 'v-' + name);
  document.querySelectorAll('nav [data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === name));
  ({book: renderBook, gal: renderGal, rank: renderRank, wish: renderWish, map: () => map?.invalidateSize()})[name]();
}
async function refresh() { await reload(); renderHud(); pins(); show(view); }

(async () => {
  try { db = await open(); }
  catch { document.body.textContent = 'このブラウザでは記録を保存できません。通常モードの Chrome で開いてください。'; return; }
  await reload(); renderHud(); initMap(); pins();
  document.querySelectorAll('nav [data-v]').forEach(b => b.onclick = () => show(b.dataset.v));
  $('#add').onclick = () => visitForm();
  $('#locate').onclick = () => locate(true);
  $('#ask').onclick = () => askGal(false);
  $('#list').onclick = scoreList;
  // インスタなどから「共有」で受け取る
  const q = new URLSearchParams(location.search);
  const shared = [q.get('url'), q.get('text'), q.get('title')].filter(Boolean).join(' ');
  if (shared) {
    const url = shared.match(/https?:\/\/\S+/)?.[0] || '';
    history.replaceState(null, '', location.pathname);
    show('wish'); wishForm(null, {name: q.get('title') || '', url});
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
