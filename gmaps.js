// Google マップ(地図・お店の検索・営業時間と口コミ)
// このキーは公開前提のもの。Google 側で、使えるサイトと API を制限してある
const GKEY = 'AIzaSyDf7C6Jk6SDCUwr59Wqi-3eCXpve_ieWTg';

/* ---------- 使いすぎ防止: この端末で1日に呼べる回数 ---------- */
const GLIMITS = {map:200, search:150, detail:30};
function spend(kind) {
  let q;
  try { q = JSON.parse(localStorage.getItem('soba-gq')) || {}; } catch { q = {}; }
  const d = new Date().toDateString();
  if (q.d !== d) q = {d};
  if ((q[kind] || 0) >= GLIMITS[kind]) throw new Error('limit');
  q[kind] = (q[kind] || 0) + 1;
  localStorage.setItem('soba-gq', JSON.stringify(q));
}
const gError = (e, other) => e?.message === 'limit' ? '今日の Google の利用上限に達しました。明日また使えます。' : other;

let gLoading;
function loadGoogle() {
  return gLoading ||= new Promise((ok, ng) => {
    const s = document.createElement('script');
    const fail = e => { gLoading = null; s.remove(); ng(e); };
    window.__gmready = () => Promise.all([google.maps.importLibrary('maps'), google.maps.importLibrary('places')]).then(() => ok(), fail);
    s.src = `https://maps.googleapis.com/maps/api/js?key=${GKEY}&loading=async&callback=__gmready&language=ja&region=JP&v=weekly`;
    s.onerror = () => fail(new Error('offline'));
    document.head.append(s);
  });
}
function newMap(el, center, zoom) {
  spend('map');
  return new google.maps.Map(el, {center:{lat:center.lat, lng:center.lng}, zoom, disableDefaultUI:true, gestureHandling:'greedy', clickableIcons:false});
}

// 自分で作った見た目のピンを地図に置く
function htmlMarker(map, pos, {html, cls='', size, anchor, z=1, onClick}) {
  const el = document.createElement('div');
  el.className = `gmk ${cls}`;
  el.style.cssText = `position:absolute;width:${size[0]}px;height:${size[1]}px;z-index:${z}`;
  el.innerHTML = html;
  if (onClick) { el.style.cursor = 'pointer'; el.addEventListener('click', e => { e.stopPropagation(); onClick(); }); }
  const o = new google.maps.OverlayView();
  o.onAdd = () => { o.getPanes().overlayMouseTarget.append(el); google.maps.OverlayView.preventMapHitsFrom(el); };
  o.draw = () => {
    const p = o.getProjection().fromLatLngToDivPixel(new google.maps.LatLng(pos.lat, pos.lng));
    el.style.left = `${p.x - anchor[0]}px`; el.style.top = `${p.y - anchor[1]}px`;
  };
  o.onRemove = () => el.remove();
  o.setMap(map);
  return {remove: () => o.setMap(null), setHtml: h => el.innerHTML = h};
}

/* ---------- お店の検索 ---------- */
// Google から取った座標には取った日(at)を付ける。30日を超えて持たないように取り直す
const asPlace = p => ({name: p.displayName || '', address: (p.formattedAddress || '').replace(/^日本、\s*/, '').replace(/^〒\d{3}-\d{4}\s*/, ''),
  lat: p.location.lat(), lng: p.location.lng(), gid: p.id, at: Date.now()});
const gLoc = p => ({lat: p.lat, lng: p.lng, ...(p.gid ? {gid: p.gid} : {}), ...(p.at ? {at: p.at} : {})});
async function gSearch(textQuery, {center, radius, restrict} = {}) {
  await loadGoogle();
  spend('search');
  const req = {textQuery, fields:['id','displayName','formattedAddress','location'], maxResultCount:20, language:'ja'};
  if (center && restrict) {
    const dLat = radius / 111000, dLng = dLat / Math.cos(center.lat * Math.PI/180);
    req.locationRestriction = {north: center.lat+dLat, south: center.lat-dLat, east: center.lng+dLng, west: center.lng-dLng};
  } else if (center) req.locationBias = {lat: center.lat, lng: center.lng};
  const {places} = await google.maps.places.Place.searchByText(req);
  return places.filter(p => p.location).map(asPlace);
}

/* ---------- 営業時間・評価・口コミ(表示するだけで、保存しない) ---------- */
async function gDetails(gid, fields = ['displayName','formattedAddress','regularOpeningHours','rating','userRatingCount','reviews','googleMapsURI','businessStatus']) {
  await loadGoogle();
  spend('detail');
  const p = new google.maps.places.Place({id: gid, requestedLanguage:'ja'});
  await p.fetchFields({fields});
  return p;
}
const gStars = n => '★'.repeat(Math.round(n)) + '☆'.repeat(5 - Math.round(n));
function gInfoHtml(p) {
  const hours = p.regularOpeningHours?.weekdayDescriptions || [], today = (new Date().getDay() + 6) % 7;
  const closed = p.businessStatus === 'CLOSED_PERMANENTLY' ? '閉業しています' : p.businessStatus === 'CLOSED_TEMPORARILY' ? '一時休業中です' : '';
  const link = safeUrl(p.googleMapsURI);
  return `<div class="ginfo"><b>${esc(p.displayName)}</b><small>${esc((p.formattedAddress || '').replace(/^日本、\s*/, ''))}</small>
    ${closed ? `<p class="gclosed">${closed}</p>` : ''}
    <p>${p.rating ? `<span class="gstar">${gStars(p.rating)}</span> ${esc(p.rating.toFixed(1))}(${esc(p.userRatingCount || 0)}件)` : '評価はまだありません'}</p>
    ${hours.length ? `<ul class="ghours">${hours.map((h,i) => `<li class="${i === today ? 'now' : ''}">${esc(h)}</li>`).join('')}</ul>` : '<p class="note">営業時間の登録はありません。</p>'}
    ${(p.reviews || []).length ? `<p class="note">口コミ(関連度の高い順)</p>${p.reviews.map(r => { const a = r.authorAttribution || {}; return `<div class="greview"><div>${safeUrl(a.photoURI) ? `<img src="${esc(a.photoURI)}" alt="" referrerpolicy="no-referrer">` : ''}<a href="${esc(safeUrl(a.uri) || link)}" target="_blank" rel="noopener">${esc(a.displayName || 'Google ユーザー')}</a><span class="gstar">${gStars(r.rating || 0)}</span></div><small>${esc(r.relativePublishTimeDescription || '')}</small><p>${esc(r.text || '')}</p></div>`; }).join('')}` : ''}
    ${link ? `<a class="btn small" href="${esc(link)}" target="_blank" rel="noopener">Google マップで開く</a>` : ''}
    <p class="gattr"><span translate="no">Google Maps</span></p></div>`;
}
// 名前と場所から Google のお店を探して表示する。一つに決められない時は選んでもらう
async function gInfo(box, {name, loc, gid}, onPick, reselect) {
  // 長い口コミはタップで全部読める
  box.onclick = e => e.target.closest('.greview p')?.classList.toggle('open');
  const say = t => box.innerHTML = `<p class="note">${esc(t)}</p>`;
  say('Google で調べています…');
  try {
    if (!gid || reselect) {
      const list = await gSearch(name, loc ? {center: loc} : {});
      const hits = list.filter(s => sameName(s.name, name) && (!loc || meters(loc, s) <= 300));
      if (hits.length === 1 && !reselect) { gid = hits[0].gid; await onPick?.(hits[0]); }
      else {
        if (!list.length) return say('Google でお店が見つかりませんでした。');
        box.innerHTML = `<p class="note">どのお店ですか？</p>${list.slice(0, 6).map((s,i) => `<button type="button" class="place" data-i="${i}"><b>${esc(s.name)}</b><small>${loc ? dist(meters(loc, s)) + ' ' : ''}${esc(s.address)}</small></button>`).join('')}<p class="gattr"><span translate="no">Google Maps</span></p>`;
        box.querySelectorAll('[data-i]').forEach(b => b.onclick = async () => { const s = list[+b.dataset.i]; await onPick?.(s); gInfo(box, {name, loc, gid: s.gid}, onPick); });
        return;
      }
    }
    const p = await gDetails(gid);
    box.innerHTML = gInfoHtml(p) + '<button type="button" class="btn small" data-again>違うお店を選び直す</button>';
    box.querySelector('[data-again]').onclick = () => gInfo(box, {name, loc}, onPick, true);
  } catch (e) { say(gError(e, 'Google の情報を取得できませんでした。少し待ってからもう一度どうぞ。')); }
}

// 30日近くたった Google の座標を、お店の ID から取り直す
async function refreshGoogleLocs() {
  if (!navigator.onLine) return;
  const old = x => x.loc?.gid && x.loc.at && Date.now() - x.loc.at > 25 * 864e5;
  const rows = [...visits.filter(old).map(x => ['visits', x]), ...wishes.filter(old).map(x => ['wishes', x])];
  if (!rows.length) return;
  const seen = new Map();
  try {
    for (const [, x] of rows) if (!seen.has(x.loc.gid)) {
      const p = await gDetails(x.loc.gid, ['location']);
      if (p.location) seen.set(x.loc.gid, {lat: p.location.lat(), lng: p.location.lng(), gid: x.loc.gid, at: Date.now()});
    }
  } catch { /* 次に開いた時にやり直す */ }
  const done = rows.filter(([, x]) => seen.has(x.loc.gid));
  if (!done.length) return;
  await txAll(s => done.forEach(([store, x]) => s(store).put({...(store === 'visits' ? stored(x) : x), loc: seen.get(x.loc.gid), updated: Date.now()})));
  await refresh();
}
