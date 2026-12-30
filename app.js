const $ = (s, el=document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,8);

/* ---------- 保存(この端末の中だけ) ---------- */
let db, visits = [], wishes = [];
// 版2: 写真の本体は photos に分け、記録には小さな見本(サムネイル)だけを持つ
const open = () => new Promise((ok, ng) => {
  const r = indexedDB.open('soba-quest', 2);
  r.onupgradeneeded = () => ['visits','wishes','photos'].forEach(n => { if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, {keyPath:'id'}); });
  r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); };
  r.onerror = () => ng(r.error);
});
const tx = (store, mode, fn) => new Promise((ok, ng) => {
  const t = db.transaction(store, mode), req = fn(t.objectStore(store));
  t.oncomplete = () => ok(req && req.result);
  t.onerror = t.onabort = () => ng(t.error);
});
// 複数の書き込みをまとめて実行する。どれか失敗したら全部取り消される
const txAll = fn => new Promise((ok, ng) => {
  const t = db.transaction(['visits','wishes','photos'], 'readwrite');
  t.oncomplete = () => ok();
  t.onerror = t.onabort = () => ng(t.error);
  try { fn(n => t.objectStore(n)); } catch (e) { t.abort(); ng(e); }
});
async function fullPhotos(v) {
  const p = await tx('photos','readonly', s => s.get(v.id));
  return p?.list || v.photos || (v.photo ? [v.photo] : []);
}
async function thumbnail(url) {
  const img = await createImageBitmap(await (await fetch(url)).blob());
  const k = Math.min(1, 360 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width*k); c.height = Math.round(img.height*k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.75);
}
// 版1の記録の写真を分けて保存し直す。失敗した記録は元のまま残す
async function migrate() {
  for (const v of await tx('visits','readonly', s => s.getAll())) {
    const list = v.photos || (v.photo && v.photoCount == null ? [v.photo] : null);
    if (!list) continue;
    try {
      const {photos, ...rest} = v, photo = list[0] ? await thumbnail(list[0]) : '';
      await txAll(store => { store('photos').put({id:v.id, list}); store('visits').put({...rest, photo, photoCount:list.length}); });
    } catch (e) { console.warn('migrate', e); }
  }
}
async function reload() {
  visits = (await tx('visits','readonly', s => s.getAll())).map(v => ({...v, region:'jp'}));
  assignPlaces(visits);
  wishes = await tx('wishes','readonly', s => s.getAll());
}
// 画面用に足した項目を除いて保存する
const stored = v => { const {label, place, ...rest} = v; return {...rest, updated: Date.now()}; };

/* ---------- そばギャル(利用者のオリジナル画像。全身PNG・喜ぶWebP・顔PNG、各10レベル) ---------- */
const galFile = (stage, kind) => `lv${String(stage+1).padStart(2,'0')}_${kind}`;
// 全身の画像は320×560。キャラクターの左右の中心はレベルごとに違う
const GAL_CENTER = [190,174,156,152,134,179,171,161,145,138];
const galBox = stage => `${GAL_CENTER[stage]-120} 20 240 525`;
const galSvg = (stage, href, height, cls='') => `<svg class="gal" width="${Math.round(height*240/525)}" height="${height}" viewBox="${galBox(stage)}" role="img" aria-label="そばギャル"><g class="${cls}"><image href="${href}" width="320" height="560"/></g></svg>`;

function gal(stage, branch, size=96, faceOnly=false) {
  if (faceOnly) return `<img class="gal face" src="${galFile(stage, 'face.png')}" width="${size}" height="${size}" alt="そばギャル">`;
  return galSvg(stage, galFile(stage, 'idle.png'), Math.round(size*1.5), 'bob');
}

// 喜ぶ動きを1回(約1.5秒)再生して、立ち絵に戻す。毎回新しいURLにして最初のコマから動かす
async function dance(el, stage, size) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const play = el.dataset.play = String(+(el.dataset.play || 0) + 1);
  let url;
  try { url = URL.createObjectURL(await (await fetch(galFile(stage, 'happy.webp'))).blob()); } catch { return; }
  if (el.dataset.play !== play) return URL.revokeObjectURL(url);
  el.innerHTML = galSvg(stage, url, Math.round(size*1.5));
  setTimeout(() => { if (el.dataset.play === play) el.innerHTML = gal(stage, null, size); URL.revokeObjectURL(url); }, 1450);
}

/* ---------- 画面 ---------- */
let view = 'map', period = 'all', year = +today().slice(0,4), map, layer, me, myPos;

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  // 入力画面(dialog)より上の層に出す。対応していない古いブラウザでは普通に表示する
  try { t.hidePopover(); t.showPopover(); } catch { t.style.display = 'block'; }
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.textContent = ''; try { t.hidePopover(); } catch { t.style.display = ''; } }, 3500);
}
const galName = p => STAGES[p.stage].name;
const bar = (p) => {
  if (!p.next) return '<div class="xp"><i style="width:100%"></i></div>';
  const from = STAGES[p.stage].xp;
  return `<div class="xp"><i style="width:${Math.round((p.xp-from)/(p.next.xp-from)*100)}%"></i></div>`;
};

function renderHud() {
  const p = progress(visits);
  const askPic = $('#ask img'), askSrc = galFile(p.stage, 'ask.png');
  if (askPic.getAttribute('src') !== askSrc) askPic.src = askSrc;
  $('#hud').innerHTML = `<img class="logo" src="logo.png" alt="そばっしょ！"><button id="galbtn" class="${view === 'gal' ? 'on' : ''}" aria-label="相棒を見る">${gal(p.stage, p.branch, 50, true)}</button>
    <div class="grow"><b>Lv.${p.level}</b> ${esc(galName(p))}${bar(p)}</div><div class="pill">${p.xp} XP</div>`;
  $('#galbtn').onclick = () => show('gal');
}

const PIN_ICONS = ['soba','❤️','🍜','🍤','🍶','🚩']; // soba は利用者のざるそばアイコン(前の ⭐ もこれになる)
const iconHtml = i => i === 'soba' ? '<img class="sobaicon" src="soba-icon.png" alt="そば">' : i;
const iconOf = w => PIN_ICONS.includes(w.icon) ? w.icon : PIN_ICONS[0];

// 店ごとにまとめて、点数は全部の記録の平均
function shopList() {
  const m = new Map();
  for (const v of [...visits].sort((a,b) => a.date.localeCompare(b.date) || a.created - b.created)) {
    const k = shopKey(v), r = m.get(k) || {key:k, sum:0, n:0, loc:null};
    Object.assign(r, {shop:v.label, latest:v, address: v.address || r.address || '', loc: v.loc || r.loc});
    r.n++; if (v.scores) { r.sum += average(v); r.rated = (r.rated || 0) + 1; } if (v.liked) r.liked = true; if (v.mata) r.mata = true; if (v.menu) r.menu = v.menu; if (v.photo) r.photo = v.photo; m.set(k, r);
  }
  return [...m.values()].map(r => ({...r, score: r.rated ? (r.sum/r.rated).toFixed(1) : '—'}));
}
const mapsLink = (name, loc) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${loc.lat},${loc.lng}`)}${loc.gid ? `&query_place_id=${encodeURIComponent(loc.gid)}` : ''}`;
const mapView = (p, zoom) => { map?.setCenter({lat:p.lat, lng:p.lng}); map?.setZoom(zoom); };
const mapCenter = () => { const c = map.getCenter(); return {lat:c.lat(), lng:c.lng()}; };
let info, drawn = [];
function popup(el, pos) {
  info.setContent(el); info.setPosition({lat:pos.lat, lng:pos.lng}); info.open(map);
}

const markers = new Map();
function pins() {
  if (!map) return;
  drawn.forEach(m => m.remove()); drawn = []; markers.clear(); info.close();
  shopList().filter(r => r.loc).forEach(r => {
    const el = document.createElement('div');
    el.innerHTML = `<b>${esc(r.shop)}</b><br>自分の評価 ${r.score} 点(${r.n}回)${r.address ? `<br>${esc(r.address)}` : ''}<br><button class="btn small">記録を見る</button> <a class="btn small" href="${mapsLink(r.shop, r.loc)}" target="_blank" rel="noopener">道順</a>`;
    el.querySelector('button').onclick = () => shopPage(r.key);
    const open = () => popup(el, r.loc);
    drawn.push(htmlMarker(map, r.loc, {html:`<div class="scorepin ${r.score >= 8 ? 'great' : ''}">${r.score}</div>`, size:[44,36], anchor:[22,36], z:3, onClick:open}));
    markers.set(r.key, {open});
  });
  wishes.filter(w => w.loc).forEach(w => {
    const el = document.createElement('div');
    el.innerHTML = `<b>${esc(w.name)}</b><br>行きたい店${w.note ? `<br>${esc(w.note)}` : ''}<br><button class="btn small">編集</button> <a class="btn small" href="${mapsLink(w.name, w.loc)}" target="_blank" rel="noopener">道順</a>${safeUrl(w.url) ? ` <a class="btn small" href="${esc(w.url)}" target="_blank" rel="noopener">リンク</a>` : ''}`;
    el.querySelector('button').onclick = () => wishForm(w);
    drawn.push(htmlMarker(map, w.loc, {html:`<div class="iconpin">${iconHtml(iconOf(w))}</div>`, size:[36,42], anchor:[18,42], z:2, onClick:() => popup(el, w.loc)}));
  });
}

/* ---------- 場所のないお店を地図に載せる ---------- */
const NOLOC = 'soba-noloc2';  // 調べても分からなかった店(住所が変わるまで調べ直さない)
const tried = () => { try { return JSON.parse(localStorage.getItem(NOLOC)) || {}; } catch { return {}; } };
const noLoc = () => shopList().filter(r => !r.loc);
// 住所は国土地理院の住所検索で調べる(番地のない住所は大まかすぎるので使わない)
async function geoAddress(address) {
  const q = address.normalize('NFKC').replace(/〒\s*\d{3}-?\d{4}/, '').trim().split(/\s+/)[0];
  if (!/\d|[一二三四五六七八九十]丁目/.test(q)) return null;
  const res = await fetch('https://msearch.gsi.go.jp/address-search/AddressSearch?q=' + encodeURIComponent(q), {signal: AbortSignal.timeout(15000)});
  if (!res.ok) throw new Error(res.status);
  const town = s => norm(s).replace(/^(北海道|東京都|大阪府|京都府|.{2,3}県)/, '').slice(0, 3);
  const hit = (await res.json()).find(x => town(x.properties?.title || '') === town(q));
  return hit ? {lat: hit.geometry.coordinates[1], lng: hit.geometry.coordinates[0]} : null;
}
// 住所がない店は店名で調べる。同じ名前の店が何か所もある時は決めつけない
async function geoName(r) {
  const name = r.latest.shop, list = (await gSearch(`${name} ${r.latest.branch || ''}`.trim())).filter(x => sameName(x.name, name));
  return list.length && list.every(p => meters(p, list[0]) <= 300) ? gLoc(list[0]) : null;
}
// お店の全記録に場所を書き込む
async function setShopLoc(key, loc) {
  const list = visitsOf(key).filter(v => !v.loc);
  if (!list.length) return;
  await txAll(s => list.forEach(v => s('visits').put({...stored(v), loc: gLoc(loc), address: v.address || ''})));
}
let locating = false;
async function locateShops() {
  if (locating || !navigator.onLine) return;
  locating = true;
  let found = 0;
  try {
    for (const r of noLoc()) {
      const id = norm(r.latest.shop) + '|' + norm(r.latest.branch), mark = r.address || '-';
      if (tried()[id] === mark) continue;
      const loc = (r.address ? await geoAddress(r.address) : null) || await geoName(r);
      if (loc) {
        // 調べている間に直された場合に備えて、もう一度確かめる
        if (noLoc().some(x => x.key === r.key && (x.address || '-') === mark)) { await setShopLoc(r.key, loc); await reload(); found++; }
      } else localStorage.setItem(NOLOC, JSON.stringify({...tried(), [id]: mark}));
      await new Promise(ok => setTimeout(ok, 1100));  // 検索先の決まり: 1秒に1回まで
    }
  } catch { /* 電波がない時などは、次に開いた時にやり直す */ }
  locating = false;
  if (found) { await refresh(); toast(`${found}軒のお店を地図に載せました。`); }
  else noLocButton();
}
function noLocButton() {
  const n = noLoc().length, b = $('#noloc');
  b.hidden = !n;
  b.textContent = `📍 地図にないお店 ${n}軒`;
}
function noLocList() {
  const d = $('#dlg'), list = noLoc();
  if (!list.length) return d.close();
  d.innerHTML = `<div>${xClose('close')}<h2>地図にないお店</h2><p class="note">お店を選んで、場所を登録してね。</p>
    ${list.map((r,i) => `<button class="place" data-i="${i}"><b>${esc(r.shop)}</b><small>${esc(r.address || '住所の登録なし')}</small></button>`).join('')}</div>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0; d.oncancel = null;
  $('#close').onclick = () => d.close();
  d.querySelectorAll('[data-i]').forEach(b => b.onclick = () => placeShop(list[+b.dataset.i].key));
}
// 検索するか、地図を動かして場所を決める
function placeShop(key) {
  const d = $('#dlg'), r = shopList().find(x => x.key === key);
  if (!r) return d.close();
  d.innerHTML = `<div>${xClose('close')}<h2>${esc(r.shop)}</h2><p class="note">${esc(r.address || '')}</p>
    <button class="btn primary again" id="onmap">🗺 地図を動かして指定する</button><div id="picker" class="picker"></div></div>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0; d.oncancel = null;
  $('#close').onclick = () => d.close();
  const done = async loc => { await setShopLoc(key, loc); d.close(); await refresh(); show('map'); mapView(loc, 17); toast('地図に載せました。'); };
  $('#onmap').onclick = () => { d.close(); pickOnMap(r.shop, done); };
  locationPicker($('#picker'), (p, here, addressOnly) => { if (!addressOnly) done(p); });
  $('#q').value = `${r.latest.shop} ${r.latest.branch || ''}`.trim();
}
function pickOnMap(name, done) {
  if (!map) return toast('地図を読み込めていないので、指定できません。');
  show('map');
  $('#pickbar')?.remove();
  $('#v-map').insertAdjacentHTML('beforeend', `<div id="pickbar"><i aria-hidden="true">📍</i><div><b>${esc(name)}</b><small>地図を動かして、ピンをお店に合わせてね</small><button type="button" class="btn small" id="pickno">やめる</button><button type="button" class="btn small primary" id="pickok">ここにする</button></div></div>`);
  $('#pickno').onclick = () => $('#pickbar').remove();
  $('#pickok').onclick = () => { const c = mapCenter(); $('#pickbar').remove(); done(c); };
}

// 地図の下の一覧: 自分の点数が高い順
function scoreList() {
  const d = $('#dlg'), list = shopList().sort((a,b) => (parseFloat(b.score) || 0) - (parseFloat(a.score) || 0) || b.n - a.n);
  const dist = r => myPos && r.loc ? meters(myPos, r.loc) : null;
  d.innerHTML = `<div>${xClose('close')}<h2>行ったお店(点数が高い順)</h2>
    ${list.map((r,i) => { const m = dist(r); return `<button class="place scored" data-i="${i}"><em>${r.score}</em><span><b>${esc(r.shop)}</b><small>${r.n}回${m != null ? `・現在地から${m < 1000 ? Math.round(m) + 'm' : (m/1000).toFixed(1) + 'km'}` : ''}${r.loc ? '' : '・場所の登録なし'}</small></span></button>`; }).join('') || '<p class="empty">まだ記録がありません。</p>'}</div>`;
  d.showModal(); d.scrollTop = 0; d.oncancel = null;
  $('#close').onclick = () => d.close();
  d.querySelectorAll('.scored').forEach(b => b.onclick = () => {
    const r = list[+b.dataset.i];
    d.close();
    if (!r.loc) return placeShop(r.key);
    mapView(r.loc, 17);
    markers.get(r.key)?.open();
  });
}

async function initMap() {
  const fail = text => { $('#mapmsg').hidden = false; $('#mapmsg').textContent = text; };
  window.gm_authFailure = () => fail('Google マップを表示できません(キーの設定を確認してください)。記録はそのまま使えます。');
  try {
    await loadGoogle();
    map = newMap($('#map'), {lat:35.681, lng:139.767}, 13);
  } catch (e) { return fail(gError(e, '地図を読み込めません。電波のある場所で開き直してください。記録はそのまま使えます。')); }
  info = new google.maps.InfoWindow({pixelOffset: new google.maps.Size(0, -34)});
  // 長押し(パソコンでは右クリック)でピンを置く
  let timer;
  const stop = () => clearTimeout(timer), drop = p => { stop(); if (!$('#dlg').open && !$('#pickbar')) wishForm(null, {loc: {lat:p.lat(), lng:p.lng()}}); };
  map.addListener('contextmenu', e => drop(e.latLng));
  map.addListener('mousedown', e => { stop(); timer = setTimeout(() => drop(e.latLng), 700); });
  ['mouseup','dragstart','zoom_changed','click'].forEach(n => map.addListener(n, stop));
  $('#map').addEventListener('touchstart', e => { if (e.touches.length > 1) setTimeout(stop); }, {passive:true});
  pins();
  locate(false);
}

const getPos = () => new Promise((ok, ng) => {
  if (!navigator.geolocation) return ng(new Error('unsupported'));
  navigator.geolocation.getCurrentPosition(p => ok({lat:p.coords.latitude, lng:p.coords.longitude, acc:p.coords.accuracy}), ng, {enableHighAccuracy:true, timeout:10000});
});
const meHtml = () => { const p = progress(visits); return gal(p.stage, p.branch, 40, true); };
async function locate(loud) {
  try {
    myPos = await getPos();
    if (!map) return;
    me?.remove();
    me = htmlMarker(map, myPos, {html: meHtml(), cls:'me', size:[46,46], anchor:[23,23], z:4});
    mapView(myPos, 15);
  } catch { if (loud) toast('現在地を取得できません。位置情報の許可を確認してください。'); }
}

let bookMode = 'shops', bookQuery = '', bookArea = '', bookTag = '', bookFav = false, calMonth = today().slice(0,7);
const stars = v => v.scores ? `★${average(v).toFixed(1)}` : '記録のみ';
const visitsOf = key => visits.filter(v => shopKey(v) === key).sort((a,b) => a.date.localeCompare(b.date) || a.created - b.created);
const nth = v => visitsOf(shopKey(v)).findIndex(x => x.id === v.id) + 1;
const jpDate = d => `${+d.slice(0,4)}年${+d.slice(5,7)}月${+d.slice(8)}日`;
const liked = v => v.liked ? '<span class="liked" aria-label="お気に入り">♥</span>' : '';
// 写真のない記録は、そばの種類やメニューに合わせて、温かい丼か冷たいざるの挿絵を出す
const isHot = v => /温|かけ|南蛮|あったか/.test(`${v.type || ''}${v.menu || ''}`) && !/冷/.test(v.menu || '');
const plate = v => `<div class="nophoto"><img src="plate_${isHot(v) ? 'hot' : 'cold'}.webp" alt="写真なし"></div>`;
const thumb = v => v.photo ? `<img src="${esc(v.photo)}" alt="">` : plate(v);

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
      <span><b>${esc(v.label)}</b><small><strong>${stars(v)}</strong> ${liked(v)} ${v.menu ? esc(v.menu) : ''} ${nth(v) > 1 ? `↻${nth(v)}回目` : ''} ${v.memo ? '✎' : ''}</small></span></button>`;
  }).join('');
}

function filtered() {
  const index = areaIndex(visits), inArea = v => !bookArea || (bookArea[0] === 'g' ? index.get(areaName(v))?.group === bookArea.slice(2) : areaName(v) === bookArea.slice(2));
  const q = norm(bookQuery);
  return visits.filter(v => (!q || norm([v.label, v.area, v.menu, v.memo, (v.tags || []).join(' '), v.address].join(' ')).includes(q))
    && inArea(v) && (!bookTag || v.tags?.includes(bookTag)) && (!bookFav || v.liked))
    .sort((a,b) => b.date.localeCompare(a.date) || b.created - a.created);
}

function calendar(list) {
  const [y, m] = calMonth.split('-').map(Number), first = new Date(y, m-1, 1).getDay(), days = new Date(y, m, 0).getDate();
  const cells = Array(first).fill('<span></span>');
  for (let d = 1; d <= days; d++) {
    const day = `${calMonth}-${String(d).padStart(2,'0')}`, on = list.filter(v => v.date === day), v = on.find(x => x.photo) || on[0];
    cells.push(v ? `<button data-day="${day}">${v.photo ? `<img src="${esc(v.photo)}" alt="${esc(v.label)}">` : plate(v)}<em>${d}<img src="mark_hashi.webp" alt=""></em>${on.length > 1 ? `<b>${on.length}</b>` : ''}</button>` : `<span><em>${d}</em></span>`);
  }
  return `<div class="year"><button data-cal="-1" aria-label="前の月">‹</button><b>${y}年${m}月</b><button data-cal="1" aria-label="次の月">›</button></div>
    <div class="cal">${[...'日月火水木金土'].map(x => `<i>${x}</i>`).join('')}${cells.join('')}</div><div id="daylist"></div>`;
}

function renderBook() {
  const shops = new Set(visits.map(shopKey)).size, groups = areaGroups(visits), areas = groups.flatMap(g => g.areas);
  if (bookArea && !groups.some(g => bookArea === 'g:' + g.name || g.areas.some(a => bookArea === 'a:' + a.name))) bookArea = '';
  const areaOption = (val, text) => `<option value="${esc(val)}" ${val === bookArea ? 'selected' : ''}>${esc(text)}</option>`;
  const tags = [...new Set(visits.flatMap(v => v.tags || []))].sort();
  const favs = favorites(visits);
  const options = (list, cur, all) => `<option value="">${all}</option>${list.map(x => `<option ${x === cur ? 'selected' : ''}>${esc(x)}</option>`).join('')}`;
  $('#v-book').innerHTML = `<div class="stats"><div><b>${shops}</b>店</div><div><b>${visits.length}</b>杯</div><div><b>${areas.length}</b>エリア</div></div>
    ${favs.length ? `<h3>わたしの推しそば</h3><div class="favs">${favs.map(r => `<button class="card" data-shop="${esc(r.key)}">${thumb(r)}<b>${esc(r.shop)}</b><small>★${r.score}</small></button>`).join('')}</div>` : ''}
    <input id="bq" type="search" placeholder="店名・エリア・メニュー・タグで検索" value="${esc(bookQuery)}">
    <div class="filters"><select id="barea" aria-label="エリアで絞る"><option value="">全エリア</option>${groups.map(g => `<optgroup label="${esc(g.name)}">${areaOption('g:' + g.name, `${g.name} すべて(${g.size}店)`)}${g.areas.map(a => areaOption('a:' + a.name, `${a.name}(${a.shops.size}店)`)).join('')}</optgroup>`).join('')}</select><select id="btag" aria-label="タグで絞る">${options(tags, bookTag, '全タグ')}</select>
      <button class="btn small likebtn ${bookFav ? 'on' : ''}" id="bfav" aria-pressed="${bookFav}">♥だけ</button></div>
    ${visits.length ? '<button class="btn small" id="bareas">🗂 エリアを整理する</button>' : ''}
    <div class="seg tabs">${[['shops','お店'],['diary','日記'],['cal','カレンダー']].map(([k,n]) => `<button data-m="${k}" class="${bookMode===k?'on':''}">${n}</button>`).join('')}</div>
    <div id="blist"></div>`;
  $('#v-book').querySelectorAll('.favs [data-shop]').forEach(b => b.onclick = () => shopPage(b.dataset.shop));
  $('#bq').oninput = e => { bookQuery = e.target.value; renderBookList(); };
  $('#barea').onchange = e => { bookArea = e.target.value; renderBookList(); };
  if ($('#bareas')) $('#bareas').onclick = areaManager;
  $('#btag').onchange = e => { bookTag = e.target.value; renderBookList(); };
  $('#bfav').onclick = () => { bookFav = !bookFav; renderBook(); };
  document.querySelectorAll('#v-book [data-m]').forEach(b => b.onclick = () => { bookMode = b.dataset.m; renderBook(); });
  renderBookList();
}

function renderBookList() {
  const list = filtered(), keys = new Set(list.map(shopKey)), el = $('#blist');
  el.innerHTML = (bookMode === 'cal' ? calendar(list) : bookMode === 'diary' ? diary(list) :
    `<div class="grid">${shopList().filter(r => keys.has(r.key)).sort((a,b) => b.latest.date.localeCompare(a.latest.date)).map(r => `<button class="card" data-shop="${esc(r.key)}">${r.photo ? `<img src="${esc(r.photo)}" alt="">` : plate(r.latest)}
      <span class="score">${r.score}</span><b>${esc(r.shop)}</b><small>${r.n}回・最新 ${esc(r.latest.date)} ${r.liked ? '<span class="liked">♥</span>' : ''}</small></button>`).join('')}</div>`)
    + (list.length ? '' : `<p class="empty">${visits.length ? '条件に合う記録がありません。' : 'まだ記録がありません。下の「記録」から最初の一杯を残しましょう。'}</p>`);
  const openShop = id => shopPage(shopKey(visits.find(v => v.id === id)));
  el.querySelectorAll('[data-id]').forEach(b => b.onclick = () => openShop(b.dataset.id));
  el.querySelectorAll('[data-shop]').forEach(b => b.onclick = () => shopPage(b.dataset.shop));
  el.querySelectorAll('[data-cal]').forEach(b => b.onclick = () => {
    const [y, m] = calMonth.split('-').map(Number), d = new Date(y, m-1 + +b.dataset.cal, 1);
    calMonth = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; renderBookList();
  });
  el.querySelectorAll('[data-day]').forEach(b => b.onclick = () => {
    $('#daylist').innerHTML = diary(list.filter(v => v.date === b.dataset.day));
    $('#daylist').querySelectorAll('[data-id]').forEach(x => x.onclick = () => openShop(x.dataset.id));
  });
}

// 自分の点数の分布(1〜10点)
function histogram(list) {
  if (!list.some(v => v.scores)) return '';
  const n = Array(11).fill(0);
  list.filter(v => v.scores).forEach(v => n[Math.min(10, Math.max(0, Math.round(average(v))))]++);
  const max = Math.max(...n);
  return `<h3>点数の分布</h3><div class="histo">${n.map((c,i) => `<div title="${i}点: ${c}杯"><small>${c || ''}</small><i style="height:${Math.round(c/max*70)}px"></i><span>${i}</span></div>`).join('')}</div>`;
}

// ごほうびスタンプ: 名前・今の数・もらえる数。絵は stamp_01〜12
function stampBook() {
  const shops = new Set(visits.map(shopKey)).size, types = new Set(visits.map(v => v.type)).size, count = f => visits.filter(f).length;
  const inMonths = (...m) => count(v => m.includes(+v.date.slice(5,7)));
  return [
    ['初めての一杯', visits.length, 1], ['10店制覇', shops, 10], ['50店制覇', shops, 50], ['現地スタンプ10', count(v => v.stamp), 10],
    ['種類コンプ5', types, 5], ['十割好き', count(v => v.type === '十割'), 5], ['常連さん', Math.max(0, ...shopList().map(r => r.n)), 5], ['春そば3杯', inMonths(3,4,5), 3],
    ['夏そば5杯', inMonths(6,7,8), 5], ['新そばハンター', inMonths(9,10,11), 3], ['冬そば3杯', inMonths(12,1,2), 3], ['年越しそば', count(v => v.date.endsWith('-12-31')), 1],
  ].map(([name, now, goal], i) => ({name, now: Math.min(now, goal), goal, got: now >= goal, img: `stamp_${String(i+1).padStart(2,'0')}.webp`}));
}
// 動く飾り。画像が無い時や、動きを減らす設定の時は出さない
const fx = name => {
  if (calmMotion()) return '';
  const id = 'fx' + uid();
  // 毎回新しい URL にして、最初のコマから再生する
  fetch(name + '.webp').then(r => r.ok ? r.blob() : Promise.reject()).then(b => {
    const el = document.getElementById(id), url = URL.createObjectURL(b);
    if (!el) return URL.revokeObjectURL(url);
    el.onload = () => { el.hidden = false; URL.revokeObjectURL(url); }; el.src = url;
  }).catch(() => {});
  return `<img class="fx" id="${id}" alt="" hidden>`;
};
// 新しくもらったスタンプを、1つずつ押して見せる
function stampGet(list) {
  const d = $('#dlg'), [s, ...rest] = list;
  if (!s) return d.close();
  const got = stampBook().filter(x => x.got).length;
  d.innerHTML = `<div class="stampget"><h2 class="goldbar">スタンプGET！</h2><div class="press">${fx('fx_stamp')}<img class="ink" src="${s.img}" alt=""></div><h3>${esc(s.name)}</h3><p class="note">スタンプ帳 ${got} / 12</p><button class="btn primary" id="ok">${rest.length ? '次のスタンプ' : 'やった〜🎉'}</button></div>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0; d.oncancel = null;
  $('#ok').onclick = () => stampGet(rest);
}

function renderGal() {
  const p = progress(visits);
  const book = stampBook();
  const hime = p.next ? 0 : 1 + Math.floor((p.xp - STAGES[p.stage].xp) / 1000);
  $('#v-gal').innerHTML = `<div class="stage">${gal(p.stage, p.branch, 160)}${userName() ? `<p class="hello">${esc(userName())}っち、おつ〜💖</p>` : ''}<h2>Lv.${p.level} ${esc(galName(p))}</h2>${bar(p)}
      <p>${p.next ? `次の進化まで あと ${p.next.xp - p.xp} XP` : `姫ランク ★${hime}(次の★まで ${1000 - (p.xp - STAGES[p.stage].xp) % 1000} XP)`}</p></div>
    ${accountCard()}
    <button class="btn" id="tofriends">👥 フレンズ</button>
    <h3>進化の道</h3><div class="evo">${STAGES.map((s,i) => `<div class="${i>p.stage?'locked':''}">${gal(i, p.branch, 60)}<small>${i>p.stage ? '???' : s.name}</small></div>`).join('')}</div>
    <h3>スタンプ帳 ${book.filter(s => s.got).length} / ${book.length}</h3><div class="stampbook">${book.map(s => `<div class="${s.got ? 'got' : ''}"><i><img src="${s.img}" alt="" loading="lazy"></i><b>${s.name}</b><small>${s.got ? 'GET！' : `${s.now} / ${s.goal}`}</small></div>`).join('')}</div>
    <h3>エリア制覇</h3>${areaGroups(visits).map(g => `<details class="agroup" ${g.name === '東京' ? 'open' : ''}><summary><b>${esc(g.name)}</b><small>${g.areas.length}エリア・${g.size}店</small></summary>${g.areas.map(a => `<div class="row"><span>${esc(a.name)}</span><b>${a.shops.size}店</b></div>`).join('')}</details>`).join('') || '<p class="empty">記録にエリアを入れると、ここに並びます。</p>'}
    ${visits.length ? '<button class="btn small" id="gareas">🗂 エリアを整理する</button>' : ''}
    <h3>経験値の入り方</h3><p class="note">レベルが上がるほど、次のレベルまでに必要な XP は増えます。写真つき記録 +10、初めての店 +20、初めての種類 +15、現地スタンプ +10。写真のない記録と、同じ日の同じ店の2回目は 0 です。</p>
    <h3>データのバックアップ</h3><p class="note">ログインしていない時、記録はこのスマホの中だけに保存されます。クラウドに保存していても、ときどき書き出して保管してください。</p>
    <p class="note">${backupStatus()}<br><span id="persist"></span></p>
    <button class="btn" id="export">バックアップを書き出す</button><label class="btn">バックアップを読み込む<input type="file" id="import" accept="application/json,.json" hidden></label><label class="btn">ファイルの中身を確認<input type="file" id="verify" accept="application/json,.json" hidden></label>`;
  navigator.storage?.persisted?.().then(ok => { const el = $('#persist'); if (el) el.textContent = ok ? '自動削除からの保護: オン' : '自動削除からの保護: オフ(ホーム画面に追加して使うと、オンになりやすいです)'; });
  $('#verify').onchange = e => { verifyBackup(e.target.files[0]); e.target.value = ''; };
  $('#export').onclick = exportData;
  $('#account').onclick = accountForm;
  if ($('#gareas')) $('#gareas').onclick = areaManager;
  $('#tofriends').onclick = () => show('friends');
  $('#import').onchange = e => importData(e.target.files[0]);
}

const PERIODS = {all:'総合', year:'年間', h1:'上半期', h2:'下半期'};
let rankBy = 'count';
const xClose = id => `<div class="xbar"><button type="button" class="xclose" id="${id}" aria-label="閉じる">✕</button></div>`;
// 住所(なければ座標)を押すと Google マップが開く
const addressLink = (shop, address, loc) => !address && !loc ? '' : `<a class="addr" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address ? `${shop} ${address}` : `${loc.lat},${loc.lng}`)}" target="_blank" rel="noopener">📍 ${esc(address || 'Google Mapsで見る')}</a>`;
const openYears = new Set();
// 年ごとに、月別の全記録を見返せる
function archive() {
  if (!visits.length) return '';
  const years = [...new Set(visits.map(v => v.date.slice(0,4)))].sort().reverse();
  return `<h3>🗂 年ごとのアーカイブ</h3>${years.map(y => {
    const list = visits.filter(v => v.date.startsWith(y)).sort((a,b) => b.date.localeCompare(a.date) || b.created - a.created);
    const rated = list.filter(v => v.scores);
    const avg = rated.length ? `・平均${(rated.reduce((s,v) => s + average(v), 0) / rated.length).toFixed(1)}点` : '';
    const months = [...new Set(list.map(v => v.date.slice(5,7)))];
    return `<details class="arch" data-year="${esc(y)}" ${openYears.has(y) ? 'open' : ''}><summary><b>${esc(y)}年</b><small>${list.length}杯・${new Set(list.map(shopKey)).size}店${avg}</small></summary>
      ${months.map(m => `<h4>${+m}月</h4>${list.filter(v => v.date.slice(5,7) === m).map(v => `<button class="archrow" data-visit="${esc(v.id)}">${thumb(v)}<span><b>${esc(v.label)}</b><small>${+m}/${+v.date.slice(8)}${v.menu ? '・' + esc(v.menu) : ''}</small></span><strong>${stars(v)}</strong></button>`).join('')}`).join('')}</details>`;
  }).join('')}`;
}
// ランキング表。1位は大きな写真、2位からは額縁の行。回数と点数は店名の下に必ず1行で出す
const LAUREL = '<svg class="laurel" viewBox="0 0 24 44" aria-hidden="true"><path d="M20 42C8 36 4 24 8 4" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 4c-4 3-4 6-1 9 3-3 3-6 1-9ZM6 14c-5 0-6 3-5 7 4 0 6-3 5-7Zm1 9c-5 0-6 3-4 7 4-1 6-3 4-7Zm4 8c-5 0-6 3-3 7 4-1 5-4 3-7ZM8 13c5-1 6-4 6-8-5 1-7 4-6 8Zm-1 9c5 0 7-3 7-7-5 0-7 3-7 7Zm3 8c5 0 7-3 7-7-5 0-8 3-7 7Zm5 7c5 0 6-3 6-7-5 1-7 3-6 7Z" fill="currentColor"/></svg>';
const CROWN = '<svg class="crown" viewBox="0 0 48 32" aria-hidden="true"><path d="M5 26 2 8l12 8L24 2l10 14 12-8-3 18Zm0 2h38v3H5Z" fill="currentColor"/></svg>';
const rankPic = r => r.pic ? `<img src="${esc(r.pic.photo)}" alt="">` : '<img class="none" src="soba-icon.png" alt="">';
const rankNums = r => `<span class="nums"><span>${r.count}回</span>${r.avg != null ? `<b>${r.avg.toFixed(1)}<small>点</small></b>` : ''}</span>`;
const rankBoard = top => `<ol class="board">${top.map((r,i) => i
  ? `<li><em>${i+1}</em>${rankPic(r)}<div><strong>${esc(r.shop)}</strong>${rankNums(r)}</div></li>`
  : `<li class="first">${CROWN}<div class="hero">${rankPic(r)}</div><div class="cap"><strong><em>1</em>${esc(r.shop)}</strong>${rankNums(r)}</div></li>`).join('')}</ol>`;
function renderRank() {
  const list = inPeriod(visits, period, year), top = ranking(list, rankBy);
  const mata = shopList().filter(r => r.mata).sort((a,b) => b.n - a.n);
  const best = list.filter(v => v.scores).sort((a,b) => average(b) - average(a))[0];
  $('#v-rank').innerHTML = `<div class="seg">${Object.entries(PERIODS).map(([k,n]) => `<button data-p="${k}" class="${k===period?'on':''}">${n}</button>`).join('')}</div>
    ${period === 'all' ? '' : `<div class="year"><button data-y="-1">‹</button><b>${year}年</b><button data-y="1">›</button></div>`}
    <div class="seg"><button data-s="count" class="${rankBy==='count'?'on':''}">行った回数順</button><button data-s="avg" class="${rankBy==='avg'?'on':''}">平均点順</button></div>
    <div class="wrapped"><div class="title">${LAUREL}<h2>${period === 'all' ? '総合記録' : `${year}年 ${PERIODS[period]}`}</h2>${LAUREL}</div>
      <div class="stats"><div><b>${list.length}</b>杯</div><div><b>${new Set(list.map(shopKey)).size}</b>店</div></div>
      ${top.length ? rankBoard(top) : '<p>この期間の記録はまだありません。</p>'}
      ${best ? `<p class="bestbowl"><small>最高の一杯</small><b>${esc(best.label)}</b><span class="nums"><b>${average(best).toFixed(1)}<small>点</small></b></span></p>` : ''}</div>
    <h3>🔁 また食べたいお店</h3>${mata.map(r => `<button class="place" data-mata="${esc(r.key)}"><b>${esc(r.shop)}</b><small>★${r.score}・${r.n}回${r.menu ? '・' + esc(r.menu) : ''}</small></button>`).join('') || '<p class="empty">記録で「また食べたい」にチェックすると、ここに並びます。</p>'}
    ${histogram(list)}
    ${top.length ? '<button class="btn" id="share">画像でシェア</button>' : ''}
    ${archive()}`;
  document.querySelectorAll('#v-rank details').forEach(el => el.ontoggle = () => openYears[el.open ? 'add' : 'delete'](el.dataset.year));
  document.querySelectorAll('#v-rank [data-visit]').forEach(b => b.onclick = () => detail(visits.find(v => v.id === b.dataset.visit)));
  document.querySelectorAll('#v-rank [data-p]').forEach(b => b.onclick = () => { period = b.dataset.p; renderRank(); });
  document.querySelectorAll('#v-rank [data-y]').forEach(b => b.onclick = () => { year += +b.dataset.y; renderRank(); });
  document.querySelectorAll('#v-rank [data-s]').forEach(b => b.onclick = () => { rankBy = b.dataset.s; renderRank(); });
  document.querySelectorAll('#v-rank [data-mata]').forEach(b => b.onclick = () => shopPage(b.dataset.mata));
  // 1位は大きく出すので、見本ではなく元の写真に差し替える
  const hero = $('#v-rank .hero img');
  if (top[0]?.pic) fullPhotos(top[0].pic).then(([p]) => { if (p && hero.isConnected) hero.src = p; }).catch(() => {});
  if (top.length) $('#share').onclick = () => shareImage($('#v-rank h2').textContent, list, top);
}

async function shareImage(title, list, top) {
  const corner = await loadImage('corner_gold.webp').catch(() => null);
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1350;
  const g = c.getContext('2d');
  g.fillStyle = '#710f0d'; g.fillRect(0,0,1080,1350);
  g.strokeStyle = '#c8953f'; g.lineWidth = 3; g.strokeRect(28, 28, 1024, 1294);
  // 左上用の飾りを、4つの角に向きを変えて置く
  if (corner) for (const [x, y, sx, sy] of [[18,18,1,1], [1062,18,-1,1], [18,1332,1,-1], [1062,1332,-1,-1]]) {
    g.save(); g.translate(x, y); g.scale(sx, sy); g.drawImage(corner, 0, 0, 210, 210); g.restore();
  }
  g.textAlign = 'center';
  g.fillStyle = '#f7be3c'; g.font = 'bold 72px sans-serif'; g.fillText(title, 540, 150, 640);
  g.fillStyle = '#fff'; g.font = '44px sans-serif'; g.fillText(`${userName() ? userName() + 'の ' : ''}${list.length}杯 / ${new Set(list.map(shopKey)).size}店`, 540, 226, 640);
  g.textAlign = 'left';
  top.forEach((r,i) => {
    const y = 338 + i*84;
    g.fillStyle = '#ffe3a0'; g.font = 'bold 46px sans-serif'; g.fillText(i+1, 90, y);
    // 長い店名は、つぶさずに文字を小さくして、それでも入らなければ「…」にする
    g.fillStyle = '#fff'; g.font = '44px sans-serif';
    if (g.measureText(r.shop).width > 560) g.font = '34px sans-serif';
    const [name, more] = wrapText(g, r.shop, 560);
    g.fillText(more ? name.slice(0, -1) + '…' : name, 170, y);
    g.textAlign = 'right'; g.fillStyle = '#e6d3bd'; g.font = '38px sans-serif'; g.fillText(`${r.count}回`, 830, y);
    if (r.avg != null) { g.fillStyle = '#f7be3c'; g.font = 'bold 48px sans-serif'; g.fillText(`${r.avg.toFixed(1)}点`, 990, y); }
    g.textAlign = 'left';
  });
  const logo = $('.logo');
  if (logo?.complete && logo.naturalWidth) g.drawImage(logo, 330, 1160, 420, 420*logo.naturalHeight/logo.naturalWidth);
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
  loadingBox?.insertAdjacentHTML('beforeend', `<div class="searching"><div>${fx('fx_steam')}<img src="choko.webp" alt=""></div><b>そば屋さがし中…</b></div>`);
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
  let info = null;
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
      const chat = $('#chat');
      // 同じお店をもう一度聞いた時は、取り直さずに言い方だけ変える
      if (s.gid) try { info ||= await gDetails(s.gid); } catch {}
      if (!chat.isConnected) return;
      if (!info) say(`お店の情報、調べられなくてぴえん🥲 閉まってたら萎えるから行く前に見てこ！ ${mine}`);
      else {
        const today = info.regularOpeningHours?.weekdayDescriptions?.[(new Date().getDay() + 6) % 7]?.replace(/^[^:：]*[:：]\s*/, '');
        const gone = info.businessStatus === 'CLOSED_PERMANENTLY';
        if (gone) say('待って、ここ閉業してるって…😭 別の店にしよ！');
        else if (info.businessStatus === 'CLOSED_TEMPORARILY') say('いま一時休業中らしい🥲 行く前に絶対チェックして！');
        if (!gone) galReview({texts: (info.reviews || []).map(r => r.text), rating: info.rating, count: info.userRatingCount}).forEach(t => say(t));
        if (today && (!info.businessStatus || info.businessStatus === 'OPERATIONAL')) say(/休/.test(today) ? 'あ、今日は定休日っぽい！！😱 別の日にしよ' : `ちなみに今日の営業は ${today} だよ⏰`);
        if (!gone) say(mine);
        chat.insertAdjacentHTML('beforeend', `<details class="gmore"><summary>営業時間・口コミの原文を見る</summary>${gInfoHtml(info)}</details><p class="gattr">口コミ・評価: <span translate="no">Google Maps</span></p>`);
        // 長い口コミはタップで全部読める
        chat.onclick = e => e.target.closest('.greview p')?.classList.toggle('open');
      }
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
function locationPicker(box, onPick) {
  let here = myPos || null;
  box.hidden = false;
  box.innerHTML = `<div class="findrow"><input id="q" placeholder="店名で検索(例: 神田まつや)"><button type="button" class="btn small" id="qgo">検索</button></div>
    <p class="note" id="qmsg">近くのお店を探しています…</p><div id="qlist"></div><p class="note">お店の情報: <span translate="no">Google Maps</span>。出ないお店は、手で入力してください。</p>`;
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
      // Google の住所は保存しない。お店にいる時だけ、自分の現在地から住所を入れる
      const picked = {...p, address:'', area:''};
      onPick(picked, here);
      if (!here || here.acc > STAMP_ACCURACY || meters(here, p) > STAMP_METERS) return;
      try { const r = await nominatim('reverse', {lat:here.lat, lon:here.lng, zoom:'18'}); onPick({...picked, address: formatAddress(r.address), area: areaOf(r.address)}, here, true); }
      catch { toast('住所を取得できませんでした。手で入力してください。'); }
    });
  };
  const search = async () => {
    const q = box.querySelector('#q').value.trim();
    if (!q) return;
    const id = ++run; msg('検索中…');
    try { const list = await gSearch(q, here ? {center: here} : {}); if (id === run) show(list, '見つかりませんでした。'); }
    catch (e) { if (id === run) msg(gError(e, '検索できませんでした。少し待ってからもう一度どうぞ。')); }
  };
  box.querySelector('#qgo').onclick = search;
  box.querySelector('#q').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); search(); } };
  (async () => {
    const id = ++run;
    try { here = myPos = await getPos(); } catch { if (id === run) msg('現在地が取れません。店名で検索してください。'); return; }
    try {
      const list = await findSoba(here, 500);
      if (id === run) show(list, '500m以内にそば屋が見つかりません。店名で検索してください。');
    } catch (e) { if (id === run) msg(gError(e, '近くのお店を取得できません。店名で検索してください。')); }
  })();
}

/* ---------- 行きたい店 ---------- */
const dist = m => m < 1000 ? Math.round(m) + 'm' : (m/1000).toFixed(1) + 'km';
/* ---------- 行きたいお店を探す(Google) ---------- */
let found = {q:'', list:[], title:'', busy:false};
// 店名・駅名・町名を、そば屋に絞って探す
async function searchSoba(q) {
  const list = (await gSearch(/そば|蕎麦/.test(q) ? q : `${q} そば`)).map(s => ({...s, note: s.address}));
  return {list, title: list.length ? `「${q}」の検索結果` : ''};
}
async function sobaAround(center, from) {
  let list = [];
  for (const radius of [800, 2000]) { list = await findSoba(center, radius); if (list.length) break; }
  list.sort((x,y) => meters(center, x) - meters(center, y));
  return {list: list.map(s => ({...s, note: `${from}から${dist(meters(center, s))}`})), title: `${from}の近くのそば屋`};
}
async function runSearch(job) {
  if (found.busy) return;
  found = {...found, list: [], title: '探してる…', busy: true};
  paintFound();
  try { const r = await job(); found = {...found, list: r.list, title: r.list.length ? r.title : '見つかりませんでした。別の言葉で試すか、食べログで探してみてください。'}; }
  catch (e) { found = {...found, list: [], title: gError(e, '探せませんでした。電波を確認して、少し待ってからもう一度どうぞ。')}; }
  found.busy = false;
  paintFound();
}
function paintFound() {
  const el = $('#found');
  if (!el) return;
  const added = new Set(wishes.map(w => norm(w.name)));
  el.innerHTML = `${found.title ? `<p class="note">${esc(found.title)}</p>` : ''}
    ${found.list.map((s,i) => `<div class="wish"><b>${esc(s.name)}</b>${visited(s) ? '<small>　✅ 行った</small>' : ''}<p class="note">${esc(s.note)}</p>
      <div><button class="btn small ${added.has(norm(s.name)) ? '' : 'primary'}" data-add="${i}" ${added.has(norm(s.name)) ? 'disabled' : ''}>${added.has(norm(s.name)) ? '追加済み' : '行きたいに追加'}</button>
      <a class="btn small" href="${mapsLink(s.name, s)}" target="_blank" rel="noopener">地図</a>
      <a class="btn small" href="${tabelog(s.name)}" target="_blank" rel="noopener">食べログ</a></div></div>`).join('')}
    ${found.q && !found.busy ? `<a class="btn small" href="${tabelog(found.q)}" target="_blank" rel="noopener">食べログで「${esc(found.q)}」を探す</a>` : ''}
    ${found.list.length ? '<p class="note">お店の情報: <span translate="no">Google Maps</span></p>' : ''}`;
  el.querySelectorAll('[data-add]').forEach(b => b.onclick = async () => {
    const s = found.list[+b.dataset.add];
    await tx('wishes','readwrite', st => st.put({id:uid(), created:Date.now(), name:s.name, url:'', note:'', loc:gLoc(s)}));
    await refresh(); toast('「行きたい」に追加したよ📍');
  });
}

// Google マップは店名と住所(なければ座標)で開くと、お店のページと写真が出やすい
const placeLink = w => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(w.address ? `${w.name} ${w.address}` : w.loc ? `${w.name} ${w.loc.lat},${w.loc.lng}` : w.name)}${w.loc?.gid ? `&query_place_id=${encodeURIComponent(w.loc.gid)}` : ''}`;
const GAL_PICK = 'ギャルのおすすめ'; // このメモの店は、一覧ではギャルの顔で表す
const WISH_ICONS = {
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7-5.6-7-11a7 7 0 0 1 14 0c0 5.4-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>',
  bowl: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11h18a9 9 0 0 1-18 0zM8 21h8M8 3l1 5M14 3l-1 5"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 13 4 4L19 7"/></svg>',
  edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3"/></svg>',
  link: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18-3-3-3-15 0-18z"/></svg>',
};
function wishCard(w, m) {
  const site = safeUrl(w.url);
  return `<div class="wish slim"><img class="shiori" src="shiori.webp" alt=""><div class="wishhead"><span class="wishname"><b>${esc(w.name)}</b>${w.note === GAL_PICK ? `<img class="galmark" src="${galFile(progress(visits).stage, 'face.png')}" alt="ギャルのおすすめ" title="ギャルのおすすめ">` : ''}${m < 1e9 ? `<small>${dist(m)}</small>` : ''}</span>${site ? `<a class="wicon" href="${esc(site)}" target="_blank" rel="noopener" aria-label="お店のリンク">${WISH_ICONS.link}</a>` : ''}<button class="wicon" data-ed="${esc(w.id)}" aria-label="編集">${WISH_ICONS.edit}</button></div>${w.note && w.note !== GAL_PICK ? `<p>${esc(w.note)}</p>` : ''}
    <div class="wishbtns"><a class="chip" href="${esc(placeLink(w))}" target="_blank" rel="noopener">${WISH_ICONS.pin}Maps</a><a class="chip" href="${tabelog(w.name)}" target="_blank" rel="noopener">${WISH_ICONS.bowl}食べログ</a><button class="chip" data-go="${esc(w.id)}">${WISH_ICONS.check}行った</button><button class="chip" data-info="${esc(w.id)}">★ 口コミ</button></div></div>`;
}

function renderWish() {
  const far = w => myPos && w.loc ? meters(myPos, w.loc) : 1e9;
  $('#v-wish').innerHTML = `<form id="wsearch" class="addfriend"><input name="q" type="search" enterkeyhint="search" placeholder="店名・駅名・町名で探す" value="${esc(found.q)}" required><button class="btn primary small">検索</button></form>
    <button class="btn small" id="wnear">📍 現在地の近くを探す</button>
    <div id="found"></div>
    <h3>行きたいリスト</h3>
    <button class="btn" id="neww">自分で入力して追加</button>
    ${[...wishes].sort((a,b) => (far(a) - far(b)) || b.created - a.created).map(w => wishCard(w, far(w))).join('') || '<p class="empty">インスタなどで気になった店を、リンクと一緒に残せます。</p>'}`;
  $('#neww').onclick = () => wishForm();
  $('#wsearch').onsubmit = e => { e.preventDefault(); const q = e.target.q.value.trim(); if (!q) return; e.target.q.blur(); found.q = q; runSearch(() => searchSoba(q)); };
  $('#wnear').onclick = () => runSearch(async () => { found.q = ''; myPos = await getPos(); return sobaAround(myPos, '現在地'); });
  paintFound();
  document.querySelectorAll('#v-wish [data-go]').forEach(b => b.onclick = () => visitForm(null, wishes.find(w => w.id === b.dataset.go)));
  document.querySelectorAll('#v-wish [data-ed]').forEach(b => b.onclick = () => wishForm(wishes.find(w => w.id === b.dataset.ed)));
  document.querySelectorAll('#v-wish [data-info]').forEach(b => b.onclick = () => wishInfo(wishes.find(w => w.id === b.dataset.info)));
}
function wishInfo(w) {
  const d = $('#dlg');
  d.innerHTML = `<div>${xClose('close')}<h2>${esc(w.name)}</h2><div id="ginfobox"></div></div>`;
  d.showModal(); d.scrollTop = 0; d.oncancel = null;
  $('#close').onclick = () => d.close();
  gInfo($('#ginfobox'), {name: w.name, loc: w.loc, gid: w.loc?.gid}, async s => {
    w.loc = w.loc && !w.loc.at ? {...w.loc, gid: s.gid} : gLoc(s);
    await tx('wishes','readwrite', st => st.put({...w, updated: Date.now()}));
    await reload(); pins(); syncSoon();
  });
}

function wishForm(w, preset={}) {
  const d = $('#dlg'), cur = w || {name:'', url:'', note:'', loc:null, ...preset};
  let loc = cur.loc;
  d.innerHTML = `<form>${xClose('cancel')}<h2>行きたい店</h2>
    <label>店名<input name="name" required value="${esc(cur.name)}"></label>
    <p class="note">地図のピンのアイコン</p><div class="icons">${PIN_ICONS.map(i => `<label><input type="radio" name="icon" value="${i}" ${i === iconOf(cur) ? 'checked' : ''}><span>${iconHtml(i)}</span></label>`).join('')}</div>
    <label>リンク(インスタなど)<input name="url" type="url" inputmode="url" value="${esc(cur.url)}" placeholder="https://"></label>
    <label>メモ<textarea name="note">${esc(cur.note)}</textarea></label>
    <p class="note">地図をタップすると、店の場所にピンを置けます(任意)。</p><div id="pick"></div>
    <div class="actions">${w ? '<button type="button" class="btn danger" id="del">削除</button>' : ''}<button class="btn primary">保存</button></div></form>`;
  d.showModal();
  let mk;
  const dot = () => { mk?.remove(); if (loc) mk = htmlMarker(pm, loc, {html:'', cls:'dot', size:[18,18], anchor:[9,9]}); };
  let pm;
  loadGoogle().then(() => {
    const el = $('#pick');
    if (!el) return;
    pm = newMap(el, loc || myPos || {lat:35.681, lng:139.767}, 14);
    dot();
    pm.addListener('click', e => { loc = {lat:e.latLng.lat(), lng:e.latLng.lng()}; dot(); });
  }).catch(() => { const el = $('#pick'); if (el) el.textContent = '地図を読み込めません。'; });
  const close = () => d.close();
  d.oncancel = null;
  $('#cancel').onclick = close;
  if (w) $('#del').onclick = async () => { if (!confirm(`「${w.name}」を削除しますか？`)) return; await tx('wishes','readwrite', s => s.delete(w.id)); close(); await refresh(); };
  $('form', d).onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), name = f.get('name').trim();
    if (!name) return toast('店名を入れてください。');
    await tx('wishes','readwrite', s => s.put({id: w?.id || uid(), created: w?.created || Date.now(), updated: Date.now(), name, url: safeUrl(f.get('url').trim()), ...(cur.img ? {img: cur.img} : {}), address: cur.address || '', note: f.get('note'), icon: f.get('icon'), loc}));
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

const getDraft = () => tx('photos','readonly', s => s.get('draft'));
const dropDraft = () => tx('photos','readwrite', s => s.delete('draft'));

async function visitForm(v, wish, again, draft) {
  const d = $('#dlg');
  const base = again ? {shop:again.shop, branch:again.branch || '', area:again.area, areaGroup:again.areaGroup || '', address:again.address || '', type:again.type, date: today(), scores:null, special:again.special || '', side:null, price:'', memo:'', menu:'', photo:'', visibility: shareDefault() ? 'public' : 'private', loc:again.loc, stamp:false} : null;
  const cur = v || base || {shop: wish?.name || '', area:'', type: TYPES[0], date: today(), scores:{}, special:'', side:null, price:'', memo:'', menu:'', photo:'', visibility: shareDefault() ? 'public' : 'private', loc: null, stamp:false};
  const MAX_PHOTOS = 8;
  let photos = v ? [...await fullPhotos(v)] : [], gps = null, busy = false, saving = false, picked = null, dirty = false, draftTimer, holdDraft = !v && !draft;
  const names = [...new Set(visits.map(x => x.shop))];
  const menus = [...new Set(visits.map(x => x.menu).filter(Boolean))];
  // 点数はタップで選ぶ(なぞって動かす方式は、画面を送る時に値が変わってしまう)
  const slider = (k, n, val) => `<div class="rating" data-k="${k}" role="group" aria-label="${n}の点数"><div class="rhead"><span>${n}</span><button type="button" data-step="-1" aria-label="1点下げる">−</button><output>${val}</output><button type="button" data-step="1" aria-label="1点上げる">＋</button></div>
    <div class="cells">${Array.from({length:11}, (_, i) => `<button type="button" data-n="${i}" aria-label="${i}点">${i}</button>`).join('')}</div><input type="hidden" name="${k}" value="${val}"></div>`;
  // 「また来た！」では、写真・日付・保存を先に出して、お店の情報はたたんでおく
  const shopFields = `<label>店名<input name="shop" required list="shops" value="${esc(cur.shop)}"><datalist id="shops">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
    <label>支店名(チェーン店のとき)<input name="branch" value="${esc(cur.branch || '')}" placeholder="例: 神田店"></label>
    <label id="whichbox" hidden>どのお店？<select id="which"></select></label>
    <label>住所<input name="address" value="${esc(cur.address || '')}" placeholder="ロケーションで自動入力"></label>
    <div class="areabox"><span>エリア</span><input type="hidden" name="area" value="${esc(cur.area)}"><input type="hidden" name="areaGroup" value="${esc(cur.areaGroup || '')}">
      <button type="button" class="areabtn" id="areabtn" aria-expanded="false"></button><div id="areapick" class="areapick" hidden></div></div>
    <label>そばの種類<select name="type">${TYPES.map(t => `<option ${t===cur.type?'selected':''}>${t}</option>`).join('')}</select></label>`;
  d.innerHTML = `<form>${xClose('cancel')}<h2>${v ? '記録を編集' : again ? `また来た！ ${visitsOf(shopKey(again)).length + 1}回目` : 'そばを記録'}</h2>
    ${again ? `<p class="note"><b>${esc(again.label)}</b></p>` : ''}
    <div id="draftbar" class="chips" hidden></div><div id="nearby" class="chips" hidden></div>
    <p class="note" id="revisit" hidden></p>
    <div id="thumbs" class="thumbs"></div>
    <label class="photo"><span>写真を追加(${MAX_PHOTOS}枚まで)<small>経験値には写真が必要です</small></span><input type="file" id="file" accept="image/*" multiple hidden></label>
    ${again ? '' : '<button type="button" class="btn stampbtn" id="locbtn">📍 ロケーション(お店を選ぶ)</button><div id="picker" class="picker" hidden></div>'}
    <label>日付<input name="date" type="date" required max="${today()}" value="${esc(cur.date)}"></label>
    ${again ? `<details class="more"><summary>お店の情報を直す</summary>${shopFields}</details>` : shopFields}
    <label>注文したメニュー<input name="menu" list="menus" value="${esc(cur.menu || '')}" placeholder="例: 鴨せいろ"><datalist id="menus">${menus.map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
    ${v ? '' : '<button type="button" class="btn stampbtn" id="gps">お店にいる今、現地スタンプを押す</button>'}
    <label class="check rate"><input type="checkbox" id="rate" name="rate" ${(v ? cur.scores : !again) ? 'checked' : ''}>点数とレビューも書く</label><div id="ratebox">
    ${Speech ? '<button type="button" class="btn stampbtn" id="voice" aria-pressed="false">🎤 話して評価する</button><p class="note" id="heard">例:「香り8点、つゆは7点。のどごしが最高だった」</p>' : '<p class="note">キーボードのマイクを使うと、レビューを声で書けます。</p>'}
    <p class="note">香り・味わいは、そばの評価です。</p>
    ${AXES.slice(0,-1).map(([k,n]) => slider(k, n, cur.scores?.[k] ?? 7)).join('')}
    <label>特別枠の名前(自由に入力)<input name="specialName" maxlength="12" list="ideas" value="${esc(cur.special)}" placeholder="例: オリジナリティ"><datalist id="ideas">${SPECIAL_IDEAS.map(n => `<option value="${n}">`).join('')}</datalist></label>
    ${slider('special','特別枠', cur.scores?.special ?? 7)}
    <label class="check"><input type="checkbox" id="hasside" name="hasside" ${cur.side != null ? 'checked' : ''}>天ぷら・一品も評価する(平均には入りません)</label>
    <div id="sidebox" ${cur.side != null ? '' : 'hidden'}>${slider('side','天ぷら・一品', cur.side ?? 7)}</div>
    <div class="total">総合 <b id="avg"></b> / 10</div>
    <label>値段<input name="price" inputmode="decimal" value="${esc(cur.price)}" placeholder="例: 1200円"></label>
    <label>レビュー<textarea name="memo" rows="4" placeholder="ひとことでもOK。香り高くて最高だった、など">${esc(cur.memo)}</textarea></label>
    <label>タグ(空白で区切る)<input name="tags" value="${esc((cur.tags || []).join(' '))}" placeholder="例: ひとり飲み 出張"></label>
    <label class="check"><input type="checkbox" name="liked" ${cur.liked ? 'checked' : ''}>♥ お気に入りにする</label>
    <label class="check"><input type="checkbox" name="mata" ${cur.mata ? 'checked' : ''}>🔁 また食べたい</label></div>
    <label>公開設定<select name="visibility"><option value="private" ${cur.visibility==='private'?'selected':''}>自分だけ</option><option value="public" ${cur.visibility==='public'?'selected':''}>フレンドに見せる</option></select></label>
    <div class="actions"><button class="btn primary" id="save">保存</button></div></form>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  const form = $('form', d);
  const fields = () => Object.fromEntries([...form.elements].filter(e => e.name && e.type !== 'file').map(e => [e.name, e.type === 'checkbox' ? e.checked : e.value]));
  // 下書き: 新しい記録は、入力するたびに端末に残す(戻るボタンで閉じても消えない)
  const writeDraft = () => {
    clearTimeout(draftTimer); draftTimer = null;
    if (v || saving || holdDraft || !form.isConnected || !dirty) return;
    return tx('photos','readwrite', s => s.put({id:'draft', fields:fields(), photos, againId:again?.id || '', wishId:wish?.id || '', loc:picked ? {...gLoc(picked), name:picked.name} : null}))
      .then(() => true, () => { toast('下書きを保存できませんでした。スマホの空き容量を確認してね。'); return false; });
  };
  const touch = () => { dirty = true; clearTimeout(draftTimer); if (!v) draftTimer = setTimeout(writeDraft, 400); };
  const leave = () => {
    if (v && dirty && !confirm('直した内容を保存せずに閉じますか？')) return false;
    if (!v && dirty && holdDraft) return confirm('前の書きかけを残して、今の入力は捨てて閉じますか？');
    if (!v && dirty) writeDraft()?.then(ok => ok && toast('下書きに残しました。'));
    return true;
  };
  d.oncancel = e => { if (!leave()) e.preventDefault(); };
  // エリア: 一覧から選ぶか、新しく作る
  let areaByHand = !!cur.area;
  const showArea = () => $('#areabtn').innerHTML = form.elements.area.value ? `<b>${esc(form.elements.area.value)}</b><i>変える</i>` : '<span>エリアを選ぶ・作る</span><i>▾</i>';
  const setArea = (name, group = '') => { form.elements.area.value = name; form.elements.areaGroup.value = group; showArea(); };
  const areaOpen = on => { $('#areapick').hidden = !on; $('#areabtn').setAttribute('aria-expanded', on); };
  $('#areabtn').onclick = () => {
    if (!$('#areapick').hidden) return areaOpen(false);
    const loc = picked || cur.loc || visits.find(x => x.loc && norm(x.shop) === norm(form.elements.shop.value))?.loc;
    areaPicker($('#areapick'), {area: form.elements.area.value, loc, address: form.elements.address.value}, (name, group) => { areaByHand = true; setArea(name, group); areaOpen(false); touch(); });
    areaOpen(true);
  };
  showArea();
  let dateTouched = false;
  form.elements.date.oninput = () => dateTouched = true;
  const update = () => {
    form.querySelectorAll('.rating').forEach(box => {
      const val = +form.elements[box.dataset.k].value;
      box.querySelector('output').textContent = val;
      box.querySelectorAll('[data-n]').forEach(b => { const n = +b.dataset.n; b.classList.toggle('fill', n < val); b.classList.toggle('now', n === val); b.setAttribute('aria-pressed', n === val); });
    });
    $('#avg').textContent = average({scores: Object.fromEntries(AXES.map(([k]) => [k, +form.elements[k].value]))}).toFixed(1);
  };
  // 特別枠の名前: スライダーの表示に反映し、同じ店なら前回の名前を入れる
  const nameBox = form.elements.specialName;
  let typed = !!cur.special, rateTouched = false;
  const label = () => $('.rating[data-k="special"] .rhead span', form).textContent = nameBox.value.trim() || '特別枠';
  form.querySelectorAll('.rating button').forEach(b => b.onclick = () => {
    const input = b.closest('.rating').querySelector('input');
    input.value = b.dataset.n ?? Math.min(10, Math.max(0, +input.value + +b.dataset.step));
    update(); touch();
  });
  nameBox.oninput = () => { typed = true; label(); };
  const rateBox = () => $('#ratebox').hidden = !$('#rate').checked;
  $('#rate').onchange = () => { rateTouched = true; rateBox(); };
  form.elements.shop.onchange = () => {
    const name = norm(form.elements.shop.value), br = norm(form.elements.branch.value);
    if (!typed) {
      const last = visits.filter(x => x.special && norm(x.shop) === name).sort((a,b) => b.created - a.created)[0];
      nameBox.value = last?.special || ''; label();
    }
    if (v || again) return;
    // 同じ名前の店が2か所以上あるときは、どれかを選んでもらう
    const spots = shopList().filter(r => r.loc && norm(r.latest.shop) === name && norm(r.latest.branch) === br);
    $('#whichbox').hidden = spots.length < 2;
    $('#which').innerHTML = spots.length < 2 ? '' : `<option value="">別の場所・わからない</option>${spots.map(r => `<option value="${esc(r.latest.id)}">${esc(r.shop)}${r.address ? ' ' + esc(r.address) : ''}</option>`).join('')}`;
    // 前に行った店なら、何回目かを知らせて、点数は任意にする
    const n = visits.filter(x => norm(x.shop) === name && norm(x.branch) === br && (!picked || !x.loc || meters(x.loc, picked) <= STAMP_METERS)).length;
    $('#revisit').hidden = !n;
    $('#revisit').textContent = n ? `${n+1}回目の訪問！写真だけでもOKです。` : '';
    if (!rateTouched) { $('#rate').checked = !n; rateBox(); }
  };
  form.elements.branch.onchange = () => form.elements.shop.onchange();
  if (wish && !v) form.elements.shop.onchange();
  label();
  form.oninput = e => { update(); if (e.target.id !== 'file') touch(); }; update();
  rateBox();
  // 「また来た！」は、お店にいれば自動で現地スタンプの対象にする
  if (again) getPos().then(p => { if (p.acc <= STAMP_ACCURACY) gps = p; }).catch(() => {});
  $('#hasside').onchange = e => $('#sidebox').hidden = !e.target.checked;
  if ($('#voice')) voiceInput($('#voice'), $('#heard'), said => {
    const {scores, memo} = parseSpeech(said, form.elements.specialName.value);
    for (const [k, n] of Object.entries(scores)) {
      if (k === 'side') { $('#hasside').checked = true; $('#sidebox').hidden = false; }
      form.elements[k].value = n;
    }
    if (memo) form.elements.memo.value = [form.elements.memo.value.trim(), memo].filter(Boolean).join('');
    update(); touch();
    const got = Object.entries(scores).map(([k, n]) => `${k === 'side' ? '天ぷら・一品' : k === 'special' ? form.elements.specialName.value || '特別枠' : AXES.find(x => x[0] === k)[1]} ${n}点`);
    return [got.join('・'), memo && 'レビューに追加'].filter(Boolean).join(' / ');
  });
  $('#cancel').onclick = () => { if (leave()) d.close(); };
  const thumbs = () => {
    const el = $('#thumbs');
    el.innerHTML = photos.map((p,i) => `<div><img src="${esc(p)}" alt="写真${i+1}"><button type="button" data-i="${i}" aria-label="写真を外す">×</button>${photos.length > 1 ? `<span class="order"><button type="button" data-move="${i}" data-to="${i-1}" aria-label="写真${i+1}を前へ" ${i ? '' : 'disabled'}>◀</button><small>${i ? i+1 : '表紙'}</small><button type="button" data-move="${i}" data-to="${i+1}" aria-label="写真${i+1}を後ろへ" ${i < photos.length-1 ? '' : 'disabled'}>▶</button></span>` : ''}</div>`).join('');
    el.querySelectorAll('[data-i]').forEach(x => x.onclick = () => { photos.splice(+x.dataset.i, 1); thumbs(); touch(); });
    el.querySelectorAll('[data-move]').forEach(x => x.onclick = () => { const [p] = photos.splice(+x.dataset.move, 1); photos.splice(+x.dataset.to, 0, p); thumbs(); touch(); });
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
        photos.push(await shrink(file)); thumbs(); touch();
      } catch { failed++; }
    }
    if (failed) toast(`${failed}枚の写真は読み込めませんでした。`);
    busy = false;
  };
  if ($('#locbtn')) $('#locbtn').onclick = () => locationPicker($('#picker'), (p, here, addressOnly) => {
    if (addressOnly && (!picked || picked.name !== p.name || form.elements.shop.value !== p.name)) return;
    picked = p;
    if (!addressOnly) { form.elements.shop.value = p.name; form.elements.branch.value = p.branch || ''; form.elements.shop.onchange(); }
    form.elements.address.value = p.address || '';
    // 場所に合うエリアを入れておく(自分で選んだ後は変えない)
    if (!areaByHand) { const name = suggestAreas(visits, {loc:p, address:p.address})[0] || (p.area || '').replace(/[0-9０-９一二三四五六七八九十]+丁目.*$/, ''); setArea(name); areaOpen(false); }
    touch();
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

  // 下書きの続き、または近くの行ったお店を出す
  const applyDraft = () => {
    for (const [k, val] of Object.entries(draft.fields)) {
      const e = form.elements[k];
      if (!e) continue;
      if (e.type === 'checkbox') e.checked = val; else e.value = val;
    }
    photos = [...draft.photos]; picked = draft.loc; dirty = true; typed = true; rateTouched = true; dateTouched = true; areaByHand = !!form.elements.area.value; showArea();
    thumbs(); update(); label(); rateBox(); $('#sidebox').hidden = !$('#hasside').checked;
  };
  if (draft) applyDraft();
  else if (!v) {
    getDraft().then(x => {
      if (!x) { holdDraft = false; if (dirty) touch(); return; }
      if (!form.isConnected) return;
      const bar = $('#draftbar');
      bar.hidden = false;
      bar.innerHTML = `書きかけの記録があります(${esc(x.fields.shop || '店名なし')}・写真${x.photos.length}枚)<br><button type="button" class="btn small primary" id="resume">続きから</button><button type="button" class="btn small" id="discard">消して新しく記録</button>`;
      $('#resume').onclick = () => visitForm(null, wishes.find(w => w.id === x.wishId), visits.find(y => y.id === x.againId), x);
      $('#discard').onclick = async () => { await dropDraft(); bar.hidden = true; holdDraft = false; if (dirty) touch(); };
    }).catch(() => { holdDraft = false; });
    if (!wish && !again) getPos().then(p => {
      myPos = p;
      const near = shopList().filter(r => r.loc && meters(p, r.loc) <= 300).sort((a,b) => meters(p, a.loc) - meters(p, b.loc)).slice(0, 4);
      if (!near.length || !form.isConnected || dirty) return;
      const el = $('#nearby');
      el.hidden = false;
      el.innerHTML = `近くの行ったお店(タップで「また来た！」)${near.map(r => `<button type="button" class="place" data-k="${esc(r.key)}"><b>${esc(r.shop)}</b><small>${r.n}回・${dist(meters(p, r.loc))}</small></button>`).join('')}`;
      el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => visitForm(null, null, near.find(r => r.key === b.dataset.k).latest));
    }).catch(() => {});
  }

  form.onsubmit = async e => {
    e.preventDefault();
    if (saving) return;  // 連打しても1回だけ保存する
    if (busy) return toast('写真の読み込み中です。少し待ってください。');
    const f = new FormData(form), shop = f.get('shop').trim();
    if (!shop) return toast('店名を入れてください。');
    if (v?.scores && !$('#rate').checked && !confirm('点数を消して「記録のみ」にします。よいですか？')) return;
    saving = true; $('#save').disabled = true; clearTimeout(draftTimer);
    const fail = () => { saving = false; $('#save').disabled = false; toast('保存できませんでした。スマホの空き容量を確認してください。'); };
    let thumbUrl = '';
    try { thumbUrl = photos[0] ? await thumbnail(photos[0]) : ''; } catch { return fail(); }
    const rec = {
      id: v?.id || uid(), created: v?.created || Date.now(), updated: Date.now(), shop, photo: thumbUrl, photoCount: photos.length,
      address: f.get('address').trim(), branch: f.get('branch').trim(), menu: f.get('menu').trim(),
      region: 'jp', area: f.get('area').trim(), areaGroup: f.get('areaGroup'), type: f.get('type'), date: f.get('date'),
      scores: $('#rate').checked ? Object.fromEntries(AXES.map(([k]) => [k, +f.get(k)])) : null,
      special: f.get('specialName').trim(),
      side: $('#hasside').checked ? +f.get('side') : null,
      price: f.get('price'), memo: f.get('memo'), visibility: f.get('visibility'),
      liked: f.has('liked'), mata: f.has('mata'), tags: [...new Set(f.get('tags').split(/[\s、,#＃]+/).filter(Boolean))].slice(0, 10),
      loc: cur.loc, stamp: cur.stamp,
    };
    // 店の場所。同じ名前の別の支店の場所は引き継がない
    const same = visits.filter(x => x.id !== rec.id && x.loc && baseKey(x) === baseKey(rec));
    const near = ref => same.find(x => meters(x.loc, ref) <= STAMP_METERS)?.loc;
    const which = visits.find(x => x.id === $('#which')?.value)?.loc;
    const gid = picked && norm(picked.name) === norm(shop) ? picked.gid : '';
    const chosen = picked && norm(picked.name) === norm(shop) ? gLoc(picked) : which || null;
    const kept = (v || again) && baseKey(v || again) === baseKey(rec) ? cur.loc : null;
    const fix = gps && gps.acc <= STAMP_ACCURACY && rec.date === today() ? {lat: gps.lat, lng: gps.lng} : null;
    const only = same.length && same.every(x => meters(x.loc, same[0].loc) <= STAMP_METERS) ? same[0].loc : null;
    // 「行きたい」から記録したときは、その店の場所を使う
    const byName = wishes.filter(w => w.loc && norm(w.name) === norm(shop));
    const wished = wish && norm(wish.name) === norm(shop) ? wish : byName.length === 1 ? byName[0] : null;
    const known = chosen ? near(chosen) || chosen : kept || (wish && wished?.loc) || (fix && near(fix)) || only || wished?.loc || null;
    let note = '';
    rec.loc = known;
    if (v) {
      if (baseKey(v) !== baseKey(rec) || v.date !== rec.date) rec.stamp = false;
    } else if (fix) {
      // Google の座標しかない時は、自分の現在地を使う(期限なしで残せる)
      if (!known || meters(known, fix) <= STAMP_METERS) { rec.stamp = true; rec.loc = !known || known.at ? fix : known; }
      else if (!chosen && !again && !wish) { rec.stamp = true; rec.loc = fix; } // 同じ名前の別の支店
      else note = '登録された店の場所から離れているので、スタンプは付きません。';
    }
    if (gid && rec.loc) rec.loc = {...rec.loc, gid};
    const before = progress(visits), had = new Set(stampBook().filter(s => s.got).map(s => s.name));
    const done = !v && (wish ? wished : wishes.find(w => norm(w.name) === norm(shop) && (!w.loc || !rec.loc || meters(w.loc, rec.loc) <= STAMP_METERS)));
    try {
      await txAll(store => {
        store('visits').put(rec); store('photos').put({id:rec.id, list:photos});
        if (done) store('wishes').delete(done.id);
        if (!v && !holdDraft) store('photos').delete('draft');
      });
    } catch { return fail(); }
    d.oncancel = null; d.close(); await refresh();
    const after = progress(visits);
    const undo = async () => { await txAll(store => { store('visits').delete(rec.id); store('photos').delete(rec.id); if (done) store('wishes').put(done); }); await refresh(); };
    const finish = () => {
      if (!v) feed(before, after, note, undo, stampBook().filter(s => s.got && !had.has(s.name)));
      else if (after.stage > before.stage) evolved(after);
      else toast(note || (after.xp > before.xp ? `+${after.xp - before.xp} XP！` : '保存しました。'));
    };
    // 点数をつけた時(編集なら点数を変えた時)は、先に評価のグラフを見せる
    const points = x => JSON.stringify([x?.scores && AXES.map(([k]) => +x.scores[k]), x?.side ?? null]);
    if (rec.scores && points(v) !== points(rec)) result(visits.find(x => x.id === rec.id) || rec, v ? 'OK' : 'そばをあげる 🍜', finish);
    else finish();
    navigator.storage?.persist?.();
  };
}

/* ---------- 評価のレーダーチャート ---------- */
function radar(v) {
  const cx = 160, cy = 145, R = 98;
  const at = (i, n) => { const a = Math.PI/3*i - Math.PI/2; return [cx + Math.cos(a)*R*n/10, cy + Math.sin(a)*R*n/10].map(x => x.toFixed(1)).join(); };
  const shape = f => AXES.map((_, i) => at(i, f(i))).join(' ');
  const labels = AXES.map(([k,n], i) => {
    const full = axisName(v,k,n), chars = [...full], name = chars.length > 8 ? chars.slice(0,7).join('') + '…' : full;
    // 長い項目名でも、図の外にはみ出さない位置に置く
    const side = [0,1,1,0,-1,-1][i], out = Math.min(98, 156 - [...name].length*7);
    return `<text x="${cx + side*out}" y="${[36,72,222,266,222,72][i]}">${esc(name)}</text>`;
  }).join('');
  return `<svg class="radar" viewBox="0 0 320 280" role="img" aria-label="${esc(AXES.map(([k,n]) => `${axisName(v,k,n)} ${v.scores[k]}点`).join('、'))}">
    <g class="web">${[2,4,6,8,10].map(n => `<polygon points="${shape(() => n)}"/>`).join('')}${AXES.map((_, i) => `<path d="M${cx},${cy}L${at(i,10)}"/>`).join('')}</g>
    <polygon class="area" points="${shape(i => +v.scores[AXES[i][0]])}"/>${labels}</svg>`;
}
// いちばん高い点は緑、低い点はオレンジ(全部同じ点なら色は付けない)
function radarPanel(v) {
  const all = AXES.map(([k]) => +v.scores[k]), hi = Math.max(...all), lo = Math.min(...all);
  return `<div class="radarbox">${radar(v)}<dl>${AXES.map(([k,n], i) => `<div class="${hi === lo ? '' : all[i] === hi ? 'hi' : all[i] === lo ? 'lo' : ''}"><dt>${esc(axisName(v,k,n))}</dt><dd>${all[i]}</dd></div>`).join('')}
    ${v.side != null ? `<div class="wide"><dt>天ぷら・一品</dt><dd>${esc(v.side)}</dd></div>` : ''}</dl></div>`;
}
// お店ページ用に、点数のある記録を項目ごとに平均する
function shopScores(rated) {
  const mean = a => Math.round(a.reduce((s,n) => s + n, 0) / a.length * 10) / 10;
  const names = new Set(rated.map(v => v.special || '')), sides = rated.filter(v => v.side != null);
  return {scores: Object.fromEntries(AXES.map(([k]) => [k, mean(rated.map(v => +v.scores[k]))])),
    special: names.size === 1 ? [...names][0] : '', // 特別枠の名前が記録ごとに違う時は「特別枠」と出す
    side: sides.length ? mean(sides.map(v => +v.side)) : null};
}
// 評価を保存した直後の結果画面。どの方法で閉じても next に進む
function result(v, label, next) {
  const d = $('#dlg'), go = () => { d.oncancel = null; d.close(); next(); };
  d.innerHTML = `<div class="result"><h2 class="goldbar">評価チャート(${average(v).toFixed(1)})</h2><p><b>${esc(v.label || v.shop)}</b>${v.menu ? `<small>${esc(v.menu)}</small>` : ''}</p>${radarPanel(v)}<button class="btn primary" id="ok">${label}</button></div>`;
  d.showModal(); d.scrollTop = 0;
  d.oncancel = e => { e.preventDefault(); go(); };
  $('#ok').onclick = go;
}

function evolved(p) {
  const d = $('#dlg');
  d.innerHTML = `<div class="evolved">${fx('fx_levelup')}${gal(p.stage, p.branch, 160)}<h2>進化しちゃったんだけど！？🥹✨</h2><p>${esc(galName(p))}</p><button class="btn primary" id="ok">あげ〜🎉</button></div>`;
  d.showModal(); $('#ok').onclick = () => d.close();
}

/* ---------- エリアを選ぶ・整理する ---------- */
const PREFS = '北海道 青森 岩手 宮城 秋田 山形 福島 茨城 栃木 群馬 埼玉 千葉 東京 神奈川 新潟 富山 石川 福井 山梨 長野 岐阜 静岡 愛知 三重 滋賀 京都 大阪 兵庫 奈良 和歌山 鳥取 島根 岡山 広島 山口 徳島 香川 愛媛 高知 福岡 佐賀 長崎 熊本 大分 宮崎 鹿児島 沖縄'.split(' ');
const groupList = groups => `<datalist id="agroups">${[...new Set([...groups.map(g => g.name), ...PREFS])].map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
// カテゴリーのタブ → エリアの順に選ぶ。無ければ、その場で新しく作る
function areaPicker(box, {area, loc, address}, onPick) {
  const index = areaIndex(visits), groups = areaGroups(visits), tips = suggestAreas(visits, {loc, address});
  if (!groups.some(g => g.name === '東京')) groups.unshift({name:'東京', areas:[], size:0});
  let tab = index.get(area)?.group || index.get(tips[0])?.group || (tips.length ? '東京' : groups.find(g => g.name === prefOf(address))?.name) || groups[0].name;
  const chip = (name, small = '', cls = '') => `<button type="button" class="chip ${cls} ${name === area ? 'on' : ''}" data-area="${esc(name)}">${esc(name)}${small ? `<small>${small}</small>` : ''}</button>`;
  // 定番のエリアを選んだ時は東京、自分のエリアを選んだ時は、今のカテゴリーを引き継ぐ
  const choose = name => { const a = index.get(name); onPick(name, a ? Object.keys(a.own).length ? a.group : '' : TOKYO_AREAS.some(t => t[0] === name) ? '東京' : ''); };
  const draw = () => {
    const now = groups.find(g => g.name === tab), preset = tab === '東京' ? TOKYO_AREAS.map(t => t[0]).filter(n => !index.has(n)) : [];
    box.innerHTML = `${tips.length ? `<p class="note">📍 この場所なら</p><div class="chiprow">${tips.map(n => chip(n, '', 'tip')).join('')}</div>` : ''}
      <div class="atabs">${groups.map(g => `<button type="button" data-tab="${esc(g.name)}" class="${g.name === tab ? 'on' : ''}">${esc(g.name)}</button>`).join('')}</div>
      ${now.areas.length ? `<div class="chiprow">${now.areas.map(a => chip(a.name, `${a.shops.size}店`)).join('')}</div>` : ''}
      ${preset.length ? `<details ${now.areas.length ? '' : 'open'}><summary>東京の定番エリアから選ぶ</summary><div class="chiprow">${preset.map(n => chip(n, '', 'preset')).join('')}</div></details>` : ''}
      <p class="note">＋ 新しく作る</p><div class="anew"><input id="anew" maxlength="20" placeholder="エリア名" aria-label="新しいエリア名"><input id="anewg" maxlength="12" list="agroups" value="${esc(tab === 'その他' ? prefOf(address) : tab)}" placeholder="カテゴリー" aria-label="カテゴリー">${groupList(groups)}<button type="button" class="btn small primary" id="aadd">決定</button></div>
      ${area ? '<button type="button" class="btn small" id="aclear">エリアなしにする</button>' : ''}`;
    box.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; draw(); });
    box.querySelectorAll('[data-area]').forEach(b => b.onclick = () => choose(b.dataset.area));
    const add = () => {
      const name = box.querySelector('#anew').value.trim(), group = box.querySelector('#anewg').value.trim();
      if (!name) return toast('エリア名を入れてください。');
      // 同じ名前がもうあれば、新しく作らずにそれを使う
      const same = [...index.keys()].find(n => norm(n) === norm(name));
      if (same) choose(same); else onPick(name, group);
    };
    box.querySelector('#aadd').onclick = add;
    box.querySelectorAll('.anew input').forEach(i => { i.oninput = e => e.stopPropagation(); i.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(); } }; });
    if (area) box.querySelector('#aclear').onclick = () => onPick('', '');
  };
  draw();
}
async function putArea(list, area, areaGroup) {
  try { await txAll(store => list.forEach(v => store('visits').put(stored({...v, area, areaGroup})))); }
  catch { toast('保存できませんでした。'); return false; }
  await refresh(); return true;
}
// 今までの記録のエリアを、まとめて直す画面
function areaManager() {
  const d = $('#dlg'), top = d.open ? d.scrollTop : 0, groups = areaGroups(visits), shops = shopList(), none = shops.filter(r => !areaName(r.latest));
  const shopBtn = r => `<button class="place" data-shop="${esc(r.key)}"><b>${esc(r.shop)}</b><small>${areaName(r.latest) ? 'タップでエリアを変える' : suggestAreas(visits, {loc:r.loc, address:r.address})[0] ? `おすすめ: ${esc(suggestAreas(visits, {loc:r.loc, address:r.address})[0])}` : 'タップでエリアを選ぶ'}</small></button>`;
  d.innerHTML = `<div class="amanage">${xClose('close')}<h2>エリアを整理する</h2>
    ${none.length ? `<h3>エリアがまだのお店</h3>${none.map(shopBtn).join('')}` : ''}
    ${groups.map(g => `<h3>${esc(g.name)}<small>${g.size}店</small></h3>${g.areas.map(a => `<details><summary><b>${esc(a.name)}</b><small>${a.shops.size}店</small></summary><button class="btn small" data-edit="${esc(a.name)}">✎ 名前・カテゴリーを直す</button>${shops.filter(r => areaName(r.latest) === a.name).map(shopBtn).join('')}</details>`).join('')}`).join('')}</div>`;
  if (!d.open) d.showModal();
  d.scrollTop = top; d.oncancel = null;
  $('#close').onclick = () => d.close();
  d.querySelectorAll('[data-shop]').forEach(b => b.onclick = () => {
    const r = shops.find(x => x.key === b.dataset.shop);
    d.innerHTML = `<div>${xClose('close')}<h2>${esc(r.shop)}</h2><p class="note">エリアを選んでね(この店の記録 ${r.n}件に入ります)</p><div id="areapick" class="areapick"></div><div class="actions"><button class="btn" id="back">戻る</button></div></div>`;
    d.scrollTop = 0;
    $('#close').onclick = () => d.close(); $('#back').onclick = areaManager;
    areaPicker($('#areapick'), {area: areaName(r.latest), loc: r.loc, address: r.address}, async (name, group) => { if (await putArea(visitsOf(r.key), name, group)) areaManager(); });
  });
  d.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => {
    const a = areaIndex(visits).get(b.dataset.edit);
    d.innerHTML = `<form><h2>エリアを直す</h2><p class="note">${a.shops.size}店・記録 ${a.n}件をまとめて直します。ほかのエリアと同じ名前にすると、ひとつにまとまります。</p>
      <label>エリア名<input name="area" required maxlength="20" value="${esc(a.name)}"></label>
      <label>カテゴリー<input name="group" maxlength="12" list="agroups" value="${esc(a.group)}" placeholder="例: 東京"></label>${groupList(groups)}
      <div class="actions"><button type="button" class="btn" id="cancel">やめる</button><button class="btn primary">保存</button></div></form>`;
    d.scrollTop = 0;
    $('#cancel').onclick = areaManager;
    $('form', d).onsubmit = async e => {
      e.preventDefault();
      const f = new FormData(e.target), typed = f.get('area').trim(), index = areaIndex(visits);
      if (!typed) return toast('エリア名を入れてください。');
      const name = [...index.keys()].find(n => n !== a.name && norm(n) === norm(typed)) || typed, group = f.get('group').trim(), into = name !== a.name && index.get(name);
      if (into && !confirm(`「${a.name}」を「${name}」にまとめます。よいですか？`)) return;
      // カテゴリーが混ざらないように、まとめ先の記録にも同じカテゴリーを入れる
      const cat = into && group === a.group ? into.group : group;
      if (await putArea(visits.filter(v => areaName(v) === a.name || (into && areaName(v) === name)), name, cat)) areaManager();
    };
  });
}

// お店の名前・支店をまとめて直す(記録と点数はそのまま)
function renameShop(key) {
  const d = $('#dlg'), list = visitsOf(key), last = list.at(-1);
  d.innerHTML = `<form><h2>お店の名前を直す</h2><p class="note">この店の記録 ${list.length}件をまとめて直します。</p>
    <label>店名<input name="shop" required value="${esc(last.shop)}"></label>
    <label>支店名<input name="branch" value="${esc(last.branch || '')}"></label>
    <div class="actions"><button type="button" class="btn" id="cancel">やめる</button><button class="btn primary">保存</button></div></form>`;
  d.oncancel = null;
  $('#cancel').onclick = () => shopPage(key);
  $('form', d).onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), shop = f.get('shop').trim(), branch = f.get('branch').trim();
    if (!shop) return toast('店名を入れてください。');
    try { await txAll(store => list.forEach(v => store('visits').put(stored({...v, shop, branch})))); }
    catch { return toast('保存できませんでした。'); }
    await refresh();
    const now = visits.find(v => v.id === last.id);
    shopPage(shopKey(now));
  };
}

async function shopPage(key) {
  const d = $('#dlg'), r = shopList().find(x => x.key === key);
  if (!r) return d.close();
  const list = visitsOf(key);
  const pics = new Map(await Promise.all(list.map(async v => [v.id, await fullPhotos(v)])));
  const last = list.at(-1), rated = list.filter(v => v.scores);
  const menus = new Map();
  list.filter(v => v.menu).forEach(v => { const m = menus.get(v.menu) || {n:0, sum:0, rated:0}; m.n++; if (v.scores) { m.sum += average(v); m.rated++; } menus.set(v.menu, m); });
  d.innerHTML = `<div>${xClose('close')}<div class="review-head"><div><h2>${esc(r.shop)}</h2><p class="note">訪問 ${list.length}回</p></div><div class="bigscore">★${r.score}</div></div>
    ${addressLink(r.shop, r.address, r.loc)}
    ${rated.length ? radarPanel(shopScores(rated)) : ''}
    ${r.loc ? '' : '<button class="btn small" id="toMap">📍 地図に載せる</button>'}
    <button class="btn primary again" id="again">📸 また来た！(写真で記録)</button>
    <button class="btn small" id="ginfo">🕒 営業時間・口コミ(Google)</button><div id="ginfobox"></div>
    <a class="btn small" href="${tabelog(`${r.latest.shop} ${r.latest.branch || ''}`.trim())}" target="_blank" rel="noopener">食べログで見る</a>
    <button class="btn small" id="recommend">💌 おすすめを送る</button>
    ${list.some(v => pics.get(v.id).length) ? '<button class="btn small" id="shopshare">📤 SNSでシェア</button>' : ''}
    <button class="btn small" id="rename">お店の名前を直す</button>
    <div class="last"><b>前回(${jpDate(last.date)})</b><br>${esc(last.menu || last.type)}・${stars(last)}${last.memo ? `<br>「${esc(last.memo)}」` : ''}</div>
    ${rated.length > 1 ? `<h3>点数の移り変わり</h3><div class="trend">${rated.slice(-12).map(v => `<i style="height:${average(v)*10}%" title="${esc(v.date)}">${average(v)}</i>`).join('')}</div>` : ''}
    ${menus.size ? `<h3>メニュー別</h3>${[...menus].map(([n,m]) => `<div class="row"><span>${esc(n)}</span><span>${m.n}回${m.rated ? `・★${(m.sum/m.rated).toFixed(1)}` : ''}</span></div>`).join('')}` : ''}
    ${list.map((v,i) => `<div class="visit"><div class="visit-head"><b>${i+1}回目</b><span>${jpDate(v.date)}</span><strong>${stars(v)}</strong></div>
      ${pics.get(v.id).length ? `<div class="thumbs">${pics.get(v.id).map(p => `<img src="${esc(p)}" alt="">`).join('')}</div>` : ''}
      ${v.menu ? `<p class="note">${esc(v.menu)}</p>` : ''}${v.memo ? `<p class="memo">${esc(v.memo)}</p>` : ''}
      <button class="btn small" data-id="${esc(v.id)}">${v.scores ? 'くわしく見る' : '見る・レビューを書く'}</button></div>`).join('')}</div>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0; d.oncancel = null;
  $('#close').onclick = () => d.close();
  $('#again').onclick = () => visitForm(null, null, r.latest);
  $('#rename').onclick = () => renameShop(key);
  if ($('#toMap')) $('#toMap').onclick = () => placeShop(key);
  $('#recommend').onclick = () => recommend(key);
  $('#ginfo').onclick = () => gInfo($('#ginfobox'), {name: `${r.latest.shop} ${r.latest.branch || ''}`.trim(), loc: r.loc, gid: list.map(v => v.loc?.gid).filter(Boolean).at(-1)}, async s => { await setShopGid(key, s); $('#toMap')?.remove(); });
  if ($('#shopshare')) $('#shopshare').onclick = async () => {
    const withPics = list.filter(v => pics.get(v.id).length);
    await detail(withPics.filter(v => v.scores).at(-1) || withPics.at(-1));
    d.querySelector('.sharebox').scrollIntoView({block:'center'});
  };
  d.querySelectorAll('[data-id]').forEach(b => b.onclick = () => detail(visits.find(v => v.id === b.dataset.id)));
}

// 選んだ Google のお店の ID を覚える。自分で取った場所はそのまま残す
async function setShopGid(key, s) {
  const list = visitsOf(key);
  await txAll(st => list.forEach(v => st('visits').put({...stored(v), loc: v.loc && !v.loc.at ? {...v.loc, gid: s.gid} : gLoc(s)})));
  await reload(); pins(); noLocButton(); syncSoon();
}

/* ---------- Instagram などへのシェア ---------- */
// 住所や場所の情報は入れない。文章は貼り付けられるようにコピーしておく
const scoreLine = v => !v.scores ? '' : [...AXES.map(([k,n]) => `${axisName(v,k,n)} ${v.scores[k]}`), ...(v.side != null ? [`天ぷら・一品 ${v.side}`] : [])].join(' / ');
// 総合点に合わせた表情(8点以上は笑顔、5点未満はツン顔)
const galMood = v => !v.scores ? 'normal' : average(v) >= 8 ? 'high' : average(v) < 5 ? 'low' : 'normal';
// 幅に合わせて文字を折り返す(絵文字は途中で切らない)
function wrapText(g, text, width) {
  const lines = [];
  let line = '';
  for (const ch of text.replace(/\s+/g, ' ')) {
    if (line && g.measureText(line + ch).width > width) { lines.push(line); line = ''; }
    line += ch;
  }
  if (line) lines.push(line);
  return lines;
}
const caption = v => [`${v.label}${v.scores ? ` ★${average(v).toFixed(1)}` : ''}`, v.menu, scoreLine(v), v.memo, '#そばっしょ #蕎麦 #そば活'].filter(Boolean).join('\n');
const loadImage = src => new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ng; i.src = src; });
const toFile = async (url, name) => new File([await (await fetch(url)).blob()], name, {type:'image/jpeg'});

// 選んだ写真に、店名・点数の内訳と、ギャルが紹介する吹き出しを入れた 1080×1350 の画像
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
// 声の聞き取り。区切りごとに onText に渡し、ボタンをもう一度押すまで続ける
function voiceInput(button, note, onText) {
  let rec = null;
  const stop = () => { const r = rec; rec = null; r?.stop(); button.textContent = '🎤 話して評価する'; button.classList.remove('listening'); button.setAttribute('aria-pressed', 'false'); };
  const listen = () => {
    const r = new Speech();
    r.lang = 'ja-JP'; r.interimResults = true; r.continuous = false;
    r.onresult = e => {
      if (!button.isConnected) return stop();
      const last = e.results[e.results.length - 1], said = last[0].transcript;
      note.textContent = last.isFinal ? `✓ ${onText(said) || said}` : `…${said}`;
    };
    r.onerror = e => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      note.textContent = e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'マイクが使えません。ブラウザのマイクの許可を確認してね。' : '聞き取れませんでした。電波を確認して、もう一度押してね。';
      stop();
    };
    // 少し黙ると聞き取りが終わるので、止めるまで始め直す
    r.onend = () => { if (rec !== r) return; if (button.isConnected && $('#dlg').open && !document.hidden) listen(); else stop(); };
    rec = r; r.start();
  };
  button.onclick = () => {
    if (rec) return stop();
    button.textContent = '⏹ 話し終わったら押す'; button.classList.add('listening'); button.setAttribute('aria-pressed', 'true');
    note.textContent = '聞いてるよ！どうぞ👂';
    try { listen(); } catch { stop(); note.textContent = 'マイクを始められませんでした。'; }
  };
  $('#dlg').addEventListener('close', stop, {once:true});
  $('#save').addEventListener('click', stop);
}

// Instagramストーリーの大きさ(9:16)
const STORY_W = 1080, STORY_H = 1920;
// 写真を枠いっぱいに広げる(はみ出す端は切り抜く)
function drawPhoto(g, img, height) {
  const k = Math.max(STORY_W / img.width, height / img.height), w = STORY_W / k, h = height / k;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, (img.width-w)/2, (img.height-h)/2, w, h, 0, 0, STORY_W, height);
}
async function storyPhoto(photo) {
  const c = document.createElement('canvas'); c.width = STORY_W; c.height = STORY_H;
  drawPhoto(c.getContext('2d'), await loadImage(photo), STORY_H);
  return toFile(c.toDataURL('image/jpeg', 0.92), 'soba-story.jpg');
}

async function reviewCard(v, photo) {
  const c = document.createElement('canvas'); c.width = STORY_W; c.height = STORY_H;
  const g = c.getContext('2d'), img = await loadImage(photo);
  const stage = progress(visits).stage;
  const face = await loadImage(galFile(stage, `${galMood(v)}.png`)).catch(() => loadImage(galFile(stage, 'ask.png'))).catch(() => null);
  const rows = v.scores ? AXES.map(([key,n]) => [axisName(v,key,n), v.scores[key]]) : [];
  if (v.scores && v.side != null) rows.push(['天ぷら・一品', v.side]);
  const memo = (v.memo || '').trim(), lineCount = Math.ceil(rows.length/2);
  // 吹き出しはレビューの長さに合わせ、残りの高さは全部写真に使う
  g.font = '40px sans-serif';
  const talk = memo ? Math.min(380, Math.max(230, wrapText(g, memo, 710).length * 52 + 50)) : 230;
  const panel = 170 + (lineCount ? lineCount * 58 + 14 : 0) + 24 + talk + 130;
  const photoH = STORY_H - panel;
  g.fillStyle = '#710f0d'; g.fillRect(0, 0, STORY_W, STORY_H);
  drawPhoto(g, img, photoH);
  g.fillStyle = '#fff'; g.font = 'bold 60px sans-serif'; g.fillText(v.label, 60, photoH + 84, v.scores ? 720 : 960);
  if (v.scores) { g.fillStyle = '#f7be3c'; g.font = 'bold 84px sans-serif'; g.textAlign = 'right'; g.fillText(`★${average(v).toFixed(1)}`, 1020, photoH + 92); g.textAlign = 'left'; }
  g.fillStyle = '#ffe3a0'; g.font = '40px sans-serif'; g.fillText([jpDate(v.date), v.menu].filter(Boolean).join('・'), 60, photoH + 138, 960);
  rows.forEach(([name, val], i) => {
    const x = i % 2 ? 570 : 60, y = photoH + 208 + Math.floor(i/2) * 58;
    g.fillStyle = '#fff'; g.font = '40px sans-serif'; g.fillText(name, x, y, 195);
    g.fillStyle = '#ffffff33'; g.fillRect(x+210, y-21, 175, 18);
    g.fillStyle = '#f7be3c'; g.fillRect(x+210, y-21, 17.5*val, 18);
    g.font = 'bold 44px sans-serif'; g.textAlign = 'right'; g.fillText(val, x+450, y); g.textAlign = 'left';
  });
  const top = STORY_H - 130 - talk;  // 吹き出しの上端
  const height = talk;
  if (face) g.drawImage(face, memo ? 18 : 428, top + (height-224)/2, 224, 224);
  if (memo) {
    g.fillStyle = '#fffaf0';
    g.beginPath(); g.roundRect(268, top, 772, height, 34); g.fill();
    g.beginPath(); g.moveTo(270, top + height/2 - 24); g.lineTo(232, top + height/2); g.lineTo(270, top + height/2 + 24); g.fill();
    // 長いレビューは文字を小さくして、なるべく全部入れる
    let size, step, max, lines;
    for (size of [40, 34, 29, 25]) {
      g.font = `${size}px sans-serif`;
      step = Math.round(size * 1.3); max = Math.max(1, Math.floor((height - 24) / step));
      lines = wrapText(g, memo, 710);
      if (lines.length <= max) break;
    }
    if (lines.length > max) { lines.length = max; lines[max-1] = lines[max-1].slice(0,-1) + '…'; }
    const first = top + (height - lines.length * step) / 2 + size;
    g.fillStyle = '#2b1a14';
    lines.forEach((t, i) => g.fillText(t, 300, first + i * step));
  }
  if (userName()) { g.fillStyle = '#ffe3a0'; g.font = 'bold 36px sans-serif'; g.fillText(`by ${userName()}`, 60, STORY_H - 50, 660); }
  const logo = $('.logo');
  if (logo?.complete && logo.naturalWidth) g.drawImage(logo, 750, STORY_H - 122, 290, 290*logo.naturalHeight/logo.naturalWidth);
  return toFile(c.toDataURL('image/jpeg', 0.92), 'soba-review.jpg');
}

async function share(files, text) {
  navigator.clipboard?.writeText(text).catch(() => {});
  if (!navigator.canShare?.({files})) {
    files.forEach(f => download(f, f.name));
    return toast('画像を保存しました。Instagramから投稿してね(文章はコピー済み)。');
  }
  toast('文章はコピーしたよ📋 投稿画面で貼り付けてね！');
  try { await navigator.share({files}); }
  catch (e) { if (e.name !== 'AbortError') toast('シェアできませんでした。もう一度押してください。'); }
}

async function detail(v) {
  const d = $('#dlg'), photos = await fullPhotos(v);
  d.innerHTML = `<div>${xClose('xdetail')}${photos.length ? `<div class="gallery">${photos.map(p => `<img class="big" src="${esc(p)}" alt="">`).join('')}</div>` : ''}
    ${photos.length > 1 ? '<button class="btn small" id="reorder">⇄ 写真の順番を入れ換える</button>' : ''}
    <div class="review-head"><div><h2>${esc(v.label)}</h2><p class="note">${jpDate(v.date)} · ${nth(v)}回目</p>${addressLink(v.shop, v.address, v.loc)}</div>
      <div class="bigscore">${v.scores ? stars(v) : ''}</div></div>
    <div class="tags">${[v.type, v.menu, v.area, v.price, v.stamp && '現地スタンプ', v.mata && '🔁 また食べたい'].filter(Boolean).map(t => `<span>${esc(t)}</span>`).join('')}</div>
    <button class="btn small likebtn ${v.liked ? 'on' : ''}" id="like" aria-pressed="${!!v.liked}">${v.liked ? '♥ お気に入り' : '♡ お気に入りにする'}</button>
    ${v.memo ? `<p class="memo">${esc(v.memo)}</p>` : ''}
    ${v.tags?.length ? `<div class="tags">${v.tags.map(t => `<span>#${esc(t)}</span>`).join('')}</div>` : ''}
    ${!v.scores ? '<p class="note">この日は記録のみです。「編集」で点数とレビューを足せます。</p>' : AXES.map(([k,n]) => `<div class="meter"><span>${esc(axisName(v,k,n))}</span><i><u style="width:${v.scores[k]*10}%"></u></i><b>${esc(v.scores[k])}</b></div>`).join('')}
    ${v.side != null ? `<div class="meter"><span>天ぷら・一品</span><i><u style="width:${v.side*10}%"></u></i><b>${esc(v.side)}</b></div>` : ''}
    ${photos.length ? `<div class="sharebox"><b>📤 Instagramなどにシェア</b>${photos.length > 1 ? `<p class="note">シェアする写真を1枚選んでね</p><div class="pickpic">${photos.map((p,i) => `<button type="button" data-pic="${i}" class="${i ? '' : 'on'}" aria-pressed="${!i}" aria-label="写真${i+1}"><img src="${esc(p)}" alt=""></button>`).join('')}</div>` : '<br>'}<button class="btn small" id="sharecard">評価入りの画像</button><button class="btn small" id="sharephoto">写真だけ</button></div>` : ''}
    <div class="actions"><button class="btn danger" id="del">削除</button><button class="btn" id="close">お店に戻る</button><button class="btn primary" id="edit">編集</button></div></div>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0; d.oncancel = null;
  $('#like').onclick = async e => {
    const b = e.target;
    v.liked = !v.liked;
    await tx('visits','readwrite', s => s.put(stored(v))); await refresh();
    b.classList.toggle('on', v.liked); b.setAttribute('aria-pressed', v.liked);
    b.textContent = v.liked ? '♥ お気に入り' : '♡ お気に入りにする';
  };
  if (photos.length) {
    let chosen = 0;
    const pics = d.querySelectorAll('[data-pic]');
    pics.forEach(b => b.onclick = () => { chosen = +b.dataset.pic; pics.forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); });
    $('#sharecard').onclick = async () => share([await reviewCard(v, photos[chosen])], caption(v));
    $('#sharephoto').onclick = async () => share([await storyPhoto(photos[chosen])], caption(v));
  }
  $('#xdetail').onclick = () => d.close();
  if ($('#reorder')) $('#reorder').onclick = () => visitForm(v);
  $('#close').onclick = () => shopPage(shopKey(v));
  $('#edit').onclick = () => visitForm(v);
  $('#del').onclick = async () => { if (!confirm('この記録を削除しますか？元に戻せません。')) return; await txAll(store => { store('visits').delete(v.id); store('photos').delete(v.id); }); d.close(); await refresh(); };
}

/* ---------- そばをあげる演出 ---------- */
function feed(before, after, note, undo, stamps = []) {
  const d = $('#dlg'), gain = after.xp - before.xp, evolves = after.stage > before.stage, timers = [];
  const pct = p => p.next ? Math.round((p.xp - STAGES[p.stage].xp) / (p.next.xp - STAGES[p.stage].xp) * 100) : 100;
  d.innerHTML = `<div class="feed"><div class="yard"><div id="who">${gal(before.stage, before.branch, 160)}</div><div id="fx"></div><div class="steam">${fx('fx_steam')}<img src="stamp_01.webp" alt=""></div></div>
    <h2 id="say" aria-live="polite">え、そばくれんの！？神〜🍜✨</h2><div class="xp"><i id="gauge" style="width:${pct(before)}%"></i></div>
    <p class="note" id="sub">Lv.${before.level} ${esc(galName(before))}</p><button class="btn primary" id="ok">とじる</button><button class="btn small" id="undo">この記録を取り消す</button></div>`;
  d.showModal(); d.scrollTop = 0;
  const stop = () => timers.forEach(clearTimeout);
  const leave = () => { stop(); stampGet(stamps); };
  d.oncancel = e => { if (stamps.length) { e.preventDefault(); leave(); } else stop(); };
  $('#ok').onclick = leave;
  $('#undo').onclick = async () => { if (!confirm('いま保存した記録を取り消しますか？')) return; stop(); await undo(); d.close(); toast('取り消しました。'); };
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
      $('.yard').insertAdjacentHTML('beforeend', fx('fx_levelup'));
      dance(who, after.stage, 160); $('#say').textContent = 'やばやばやば！！進化したんだけど〜🥹✨';
      $('#gauge').style.width = pct(after) + '%';
      $('#sub').textContent = `Lv.${after.level} ${galName(after)}`;
    });
  }
}

/* ---------- バックアップ ---------- */
const lastExport = () => +localStorage.getItem('lastExport') || 0;
function backupStatus() {
  const t = lastExport(), pending = visits.filter(v => (v.updated || v.created) > t).length;
  return `${t ? `最後の書き出し: ${new Date(t).toLocaleDateString('ja-JP')}` : 'まだ書き出していません'}${pending ? `・その後の未保存 ${pending}件` : ''}`;
}
async function exportData() {
  const started = Date.now();
  // 写真が多くても一度に大きな文字列を作らないように、1件ずつ組み立てる
  const parts = ['{"app":"soba-quest","version":2,"visits":['];
  let count = 0;
  for (const [i, v] of visits.entries()) {
    const {label, place, photoCount, ...rest} = v, photos = await fullPhotos(v);
    count += photos.length;
    parts.push((i ? ',' : '') + JSON.stringify({...rest, photos}));
  }
  parts.push('],"wishes":' + JSON.stringify(wishes) + '}');
  download(new Blob(parts, {type:'application/json'}), `soba-backup-${today()}.json`);
  localStorage.setItem('lastExport', started);
  renderGal();
  toast(`記録${visits.length}件・写真${count}枚を書き出しました。`);
}
async function readBackup(file) {
  const data = JSON.parse(await file.text());
  const okLoc = l => l == null || (Number.isFinite(l.lat) && Number.isFinite(l.lng));
  const okImg = p => typeof p === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p);
  const okV = v => v && typeof v.id === 'string' && v.id !== 'draft' && typeof v.shop === 'string' && /^\d{4}-\d\d-\d\d$/.test(v.date)
    && (v.scores === null || AXES.every(([k]) => Number.isFinite(v.scores?.[k]))) && (!v.photo || okImg(v.photo)) && (v.tags == null || (Array.isArray(v.tags) && v.tags.every(t => typeof t === 'string'))) && (v.photos == null || (Array.isArray(v.photos) && v.photos.every(okImg))) && okLoc(v.loc);
  const okW = w => w && typeof w.id === 'string' && typeof w.name === 'string' && okLoc(w.loc);
  if (data.app !== 'soba-quest' || !data.visits.every(okV) || !data.wishes.every(okW)) throw new Error('format');
  return data;
}
async function verifyBackup(file) {
  if (!file) return;
  try {
    const data = await readBackup(file), dates = data.visits.map(v => v.date).sort();
    const count = data.visits.reduce((n,v) => n + (v.photos?.length || (v.photo ? 1 : 0)), 0);
    alert(`このファイルは読み込める形式です。\n記録 ${data.visits.length}件・写真 ${count}枚・行きたい店 ${data.wishes.length}件${dates.length ? `\n期間 ${dates[0]} 〜 ${dates.at(-1)}` : ''}\n(何も読み込んでいません)`);
  } catch { toast('このファイルは、そばっしょ！のバックアップとして読めません。'); }
}
// 読み込み: 端末のほうが新しい(または同じ)記録は残す。確認してから、まとめて書き込む
async function importData(file) {
  if (!file) return;
  let data;
  try { data = await readBackup(file); } catch { return toast('このファイルは読み込めませんでした。'); }
  const time = x => x.updated || x.created || 0, mine = new Map(visits.map(v => [v.id, v])), wished = new Map(wishes.map(w => [w.id, w]));
  const add = data.visits.filter(v => !mine.has(v.id)), newer = data.visits.filter(v => mine.has(v.id) && time(v) > time(mine.get(v.id)));
  const addW = data.wishes.filter(w => !wished.has(w.id)), newW = data.wishes.filter(w => wished.has(w.id) && time(w) > time(wished.get(w.id))), kept = data.visits.length - add.length - newer.length;
  if (!add.length && !newer.length && !addW.length && !newW.length) return toast('新しく読み込むものはありません。今の記録はそのままです。');
  if (!confirm(`バックアップを読み込みます。\n追加する記録 ${add.length}件\n新しい内容に置き換える記録 ${newer.length}件\n今の内容を残す記録 ${kept}件\n追加する行きたい店 ${addW.length}件\n新しい内容に置き換える行きたい店 ${newW.length}件\n\nよろしいですか？`)) return;
  try {
    const rows = [];
    for (const v of [...add, ...newer]) {
      const {photos, ...rest} = v, list = photos || (v.photo ? [v.photo] : []);
      rows.push({list, rec: {...rest, photo: list[0] ? await thumbnail(list[0]) : '', photoCount: list.length}});
    }
    await txAll(store => {
      rows.forEach(({list, rec}) => { store('visits').put(rec); store('photos').put({id:rec.id, list}); });
      [...addW, ...newW].forEach(w => store('wishes').put(w));
    });
    await refresh(); toast(`記録${rows.length}件・行きたい店${addW.length + newW.length}件を読み込みました。`);
  } catch { toast('読み込めませんでした。今の記録は変わっていません。'); }
}

/* ---------- 起動 ---------- */
function show(name) {
  view = name;
  document.querySelectorAll('.view').forEach(s => s.hidden = s.id !== 'v-' + name);
  document.querySelectorAll('nav [data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === name));
  $('#galbtn')?.classList.toggle('on', name === 'gal');
  ({book: renderBook, gal: renderGal, rank: renderRank, wish: renderWish, friends: renderFriends, map: () => {}})[name]();
}
async function refresh() { await reload(); renderHud(); me?.setHtml(meHtml()); pins(); noLocButton(); show(view); syncSoon(); locateShops(); }

(async () => {
  const intro = splash();
  try { db = await open(); }
  catch { document.body.textContent = 'このブラウザでは記録を保存できません。通常モードの Chrome で開いてください。'; return; }
  await migrate(); await reload(); renderHud(); noLocButton(); initMap().then(() => { locateShops(); refreshGoogleLocs(); });
  navigator.storage?.persist?.();
  document.querySelectorAll('nav [data-v]').forEach(b => b.onclick = () => show(b.dataset.v));
  $('#add').onclick = () => visitForm();
  $('#locate').onclick = () => locate(true);
  $('#ask').onclick = () => askGal(false);
  $('#list').onclick = scoreList;
  $('#noloc').onclick = noLocList;
  $('#friends').onclick = () => show('friends');
  // インスタなどから「共有」で受け取る
  const q = new URLSearchParams(location.search);
  const shared = [q.get('url'), q.get('text'), q.get('title')].filter(Boolean).join(' ');
  if (shared) {
    const url = shared.match(/https?:\/\/\S+/)?.[0] || '';
    history.replaceState(null, '', location.pathname);
    show('wish'); wishForm(null, {name: q.get('title') || '', url});
  }
  intro.then(startCloud);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
