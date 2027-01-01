// 画面の切り替え・上の帯(HUD)・地図
// 読み込む順番が大事なので、index.html の script の並びを変えないこと
/* ---------- 画面 ---------- */
let view = 'map', period = 'all', year = +today().slice(0,4), map, layer, me, myPos;

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  // 入力画面(dialog)より上の層に出す。対応していない古いブラウザでは普通に表示する
  try { t.hidePopover(); t.showPopover(); } catch { t.style.display = 'block'; }
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.textContent = ''; try { t.hidePopover(); } catch { t.style.display = ''; } }, 3500);
}
// 記録がまだない画面の案内。ギャルがしゃべって、次にすることのボタンを出す
const EMPTY_ACTIONS = {add: () => visitForm(), wish: () => show('wish'), near: () => $('#wnear')?.click()};
function emptyCard(line, text, buttons = []) {
  const p = progress(visits);
  return `<div class="emptycard">${gal(p.stage, p.branch, 110)}<div><p class="say">${esc(line)}</p><p class="note">${esc(text)}</p>
    ${buttons.map(([act, label, primary]) => `<button type="button" class="btn ${primary ? 'primary' : ''}" data-empty="${act}">${esc(label)}</button>`).join('')}</div></div>`;
}
const bindEmpty = root => root.querySelectorAll('[data-empty]').forEach(b => b.onclick = () => EMPTY_ACTIONS[b.dataset.empty]());
const galName = p => STAGES[p.stage].name;
const bar = (p) => {
  if (!p.next) return '<div class="xp"><i style="width:100%"></i></div>';
  const from = STAGES[p.stage].xp;
  return `<div class="xp"><i style="width:${Math.round((p.xp-from)/(p.next.xp-from)*100)}%"></i></div>`;
};

function renderHud() {
  const p = progress(visits);
  // 今と次のレベルの絵を先に読んでおく(読んだ絵は電波がない時にも出せるよう保存される)
  for (const f of [...['slurp','rankup','happy','low','normal','high'].map(k => galFile(p.stage, k + '.webp')), galFile(Math.min(p.stage + 1, STAGES.length - 1), 'rankup.webp')]) new Image().src = f;
  const askPic = $('#ask img'), askSrc = galFile(p.stage, 'ask.webp');
  if (askPic.getAttribute('src') !== askSrc) askPic.src = askSrc;
  $('#hud').innerHTML = `<img class="logo" src="logo.webp" alt="そばっしょ！"><button id="galbtn" class="${view === 'gal' ? 'on' : ''}" aria-label="相棒を見る">${gal(p.stage, p.branch, 50, true)}</button>
    <div class="grow"><b>Lv.${p.level}</b> ${esc(galName(p))}<small class="hudxp">${p.xp} XP</small>${bar(p)}</div><button class="pill" id="danbtn" aria-label="そば道の段位を見る">${sobaRank(visits).name}</button>`;
  $('#galbtn').onclick = () => show('gal');
  $('#danbtn').onclick = () => { meTab = 'me'; show('gal'); };
}

const PIN_ICONS = ['soba','❤️','🍜','🍤','🍶','🚩']; // soba は利用者のざるそばアイコン(前の ⭐ もこれになる)
const iconHtml = i => i === 'soba' ? '<img class="sobaicon" src="soba-icon.webp" alt="そば">' : i;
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
    ${list.map((r,i) => { const m = dist(r); return `<button class="place scored${i < 3 ? ' top' + (i+1) : ''}" data-i="${i}"><i aria-label="${i+1}位">${i+1}</i><em>${r.score}</em><span><b>${esc(r.shop)}</b><small>${r.n}回${m != null ? `・現在地から${m < 1000 ? Math.round(m) + 'm' : (m/1000).toFixed(1) + 'km'}` : ''}${r.loc ? '' : '・場所の登録なし'}</small></span></button>`; }).join('') || '<p class="empty">まだ記録がありません。</p>'}</div>`;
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
