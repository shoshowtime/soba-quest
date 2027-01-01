// お店の場所・住所・エリア、行きたいお店
// 読み込む順番が大事なので、index.html の script の並びを変えないこと
/* ---------- ロケーション(お店の名前と住所) ---------- */
// 住所の部品を日本の順番(アメリカは英語の順番)に並べる
function formatAddress(a = {}) {
  if (a.country_code && a.country_code !== 'jp')
    return [[a.house_number, a.road].filter(Boolean).join(' '), a.city || a.town || a.village, a.state, a.postcode].filter(Boolean).join(', ');
  const parts = [a.province || a.state || (a['ISO3166-2-lvl4'] === 'JP-13' ? '東京都' : ''), a.county, a.city || a.town || a.village, a.city_district, a.suburb, a.quarter, a.neighbourhood,
    [a.block_number, a.house_number].filter(Boolean).join('-')];
  return parts.filter((p, i) => p && !parts.some((q, j) => q && (j > i ? q.startsWith(p) : j < i && q === p))).join('');
}
// エリアは「神田」くらいの大きさにそろえる(町名や丁目までは出さない)
const shortArea = s => s.replace(/[一二三四五六七八九十0-9]+丁目$/, '')
  .replace(/^(神田|日本橋).+$/, '$1').replace(/^(東|西|南|元)?麻布.*$/, '麻布').replace(/^芝(公園|大門)$/, '芝');
// 郡部は町村の名前にする(小さい字の名前より分かりやすい)
const areaOf = (a = {}) => a.country_code === 'jp'
  ? shortArea(a.town || a.village || a.quarter || a.suburb || a.city_district || a.city || '')
  : a.suburb || a.quarter || a.city_district || a.city || a.town || a.village || '';
const nominatim = async (path, params) => {
  const res = await fetch(`https://nominatim.openstreetmap.org/${path}?` + new URLSearchParams({format:'jsonv2', addressdetails:'1', 'accept-language':'ja', ...params}), {signal: AbortSignal.timeout(20000)});
  if (!res.ok) throw new Error(res.status);
  return res.json();
};
// エリアはお店の場所(緯度・経度)から自動で入れる。同じ場所は1回だけ調べる
const areaCache = new Map();
async function areaAt(loc) {
  const key = `${loc.lat.toFixed(4)},${loc.lng.toFixed(4)}`;
  if (!areaCache.has(key)) {
    const r = await nominatim('reverse', {lat:loc.lat, lon:loc.lng, zoom:'18'});
    areaCache.set(key, areaOf(r.address));
  }
  return areaCache.get(key);
}
// エリアが空の記録を、あとから少しずつ埋める(地図サービスの決まりで1秒に1回まで)
const areaTried = new Set();
let areaFilling = false;
async function fillAreas() {
  if (areaFilling) return;
  // 町名まで入っている記録は、大きいエリア名にそろえる
  const long = visits.filter(v => /^(神田|日本橋).+町$/.test(v.area || ''));
  if (long.length) {
    await txAll(s => long.forEach(v => s('visits').put({...stored(v), area: shortArea(v.area)})));
    return refresh();
  }
  if (!navigator.onLine) return;
  const rows = visits.filter(v => v.loc && !v.area && !areaTried.has(v.id)).slice(0, 20);
  if (!rows.length) return;
  areaFilling = true;
  const found = new Map();
  try {
    for (const v of rows) {
      areaTried.add(v.id);
      const area = await areaAt(v.loc);
      if (area) found.set(v.id, area);
      await new Promise(ok => setTimeout(ok, 1100));
    }
  } catch { /* 次に開いた時にやり直す */ }
  areaFilling = false;
  // 調べている間に直された記録は、今の内容を使う
  const done = visits.filter(v => found.has(v.id) && !v.area);
  if (!done.length) return;
  await txAll(s => done.forEach(v => s('visits').put({...stored(v), area: found.get(v.id)})));
  await refresh();
}
// お店を選んだ時。エリアはお店の場所から、住所はお店にいる時だけ自分の現在地から入れる
async function choosePlace(p, here, onPick) {
  // Google の住所は保存しない
  const picked = {...p, address:'', area:''};
  onPick(picked, here);
  areaAt(p).then(area => area && onPick({...picked, area}, here, true)).catch(() => {});
  if (!here || here.acc > STAMP_ACCURACY || meters(here, p) > STAMP_METERS) return;
  try { const r = await nominatim('reverse', {lat:here.lat, lon:here.lng, zoom:'18'}); onPick({...picked, address: formatAddress(r.address)}, here, true); }
  catch { toast('住所を取得できませんでした。手で入力してください。'); }
}

// 店名を打っている途中に、Google のお店の候補を出す(行ったことのある店名は、入力欄の候補に出るので探さない)
function nameSuggest(input, box, names, onPick, skip) {
  let timer, run = 0;
  const hide = () => { box.hidden = true; box.innerHTML = ''; };
  input.addEventListener('input', () => {
    clearTimeout(timer); run++;
    const q = input.value.trim();
    if (q.length < 2 || !navigator.onLine || skip(q) || names.some(n => norm(n) === norm(q))) return hide();
    timer = setTimeout(async () => {
      const id = ++run, here = myPos;
      try {
        const list = (await gSearch(q, here ? {center: here} : {})).slice(0, 4);
        if (id !== run || !box.isConnected) return;
        if (!list.length) return hide();
        box.hidden = false;
        box.innerHTML = `<small>お店の候補(タップで場所も入ります)</small>${list.map((p, i) => `<button type="button" class="place" data-i="${i}"><b>${esc(p.name)}</b><small>${here ? dist(meters(here, p)) + ' ' : ''}${esc(p.address || '')}</small></button>`).join('')}`;
        box.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { hide(); choosePlace(list[+b.dataset.i], here, onPick); });
      } catch { if (id === run) hide(); }
    }, 800);
  });
}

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
    el.querySelectorAll('.place').forEach(b => b.onclick = () => {
      box.hidden = true; box.innerHTML = '';
      choosePlace(list[+b.dataset.i], here, onPick);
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
  return `<div class="wish slim"><div class="wishhead"><span class="wishname"><b>${esc(w.name)}</b>${w.note === GAL_PICK ? `<img class="galmark" src="${galFile(progress(visits).stage, 'face.webp')}" alt="ギャルのおすすめ" title="ギャルのおすすめ">` : ''}${m < 1e9 ? `<small>${dist(m)}</small>` : ''}</span>${site ? `<a class="wicon" href="${esc(site)}" target="_blank" rel="noopener" aria-label="お店のリンク">${WISH_ICONS.link}</a>` : ''}<button class="wicon" data-ed="${esc(w.id)}" aria-label="編集">${WISH_ICONS.edit}</button></div>${w.note && w.note !== GAL_PICK ? `<p>${esc(w.note)}</p>` : ''}
    <div class="wishbtns"><a class="chip" href="${esc(placeLink(w))}" target="_blank" rel="noopener">${WISH_ICONS.pin}Maps</a><a class="chip" href="${tabelog(w.name)}" target="_blank" rel="noopener">${WISH_ICONS.bowl}食べログ</a><button class="chip" data-go="${esc(w.id)}">${WISH_ICONS.check}行った</button><button class="chip" data-info="${esc(w.id)}">★ 口コミ</button></div></div>`;
}

function renderWish() {
  const far = w => myPos && w.loc ? meters(myPos, w.loc) : 1e9;
  $('#v-wish').innerHTML = `<form id="wsearch" class="addfriend"><input name="q" type="search" enterkeyhint="search" placeholder="店名・駅名・町名で探す" value="${esc(found.q)}" required><button class="btn primary small">検索</button></form>
    <button class="btn small" id="wnear">📍 現在地の近くを探す</button>
    <div id="found"></div>
    <h3>行きたいリスト</h3>
    <button class="btn" id="neww">自分で入力して追加</button>
    ${[...wishes].sort((a,b) => (far(a) - far(b)) || b.created - a.created).map(w => wishCard(w, far(w))).join('') || emptyCard('行きたいお店、まだないの？', 'インスタなどで気になった店を、リンクと一緒に残せるよ。近くのそば屋も探せる！', [['near', '📍 近くのそば屋を探す', true]])}`;
  bindEmpty($('#v-wish'));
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
