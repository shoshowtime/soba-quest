// 共通の道具・端末への保存・そばギャルの絵
// 読み込む順番が大事なので、index.html の script の並びを変えないこと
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
// 写真は「そば」の後ろに「メニュー」を並べて保存し、メニューの枚数を menuCount に持つ
const MAX_MENU = 4;
const splitPhotos = (v, list) => { const cut = list.length - Math.min(v?.menuCount || 0, list.length); return [list.slice(0, cut), list.slice(cut)]; };
// 写真は画像データ(Blob)のまま保存する(文字の data URL で保存すると約3割大きくなる)
// 読む時は、これまでどおり data URL にして返す。古い形({list})のままの記録もそのまま読める
const toBlob = url => {
  const m = typeof url === 'string' && url.match(/^data:([^;,]*);base64,/);
  if (!m) return url;
  const bin = atob(url.slice(m[0].length)), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], {type: m[1]});
};
const toDataUrl = b => typeof b === 'string' ? b : new Promise((ok, ng) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ng(r.error); r.readAsDataURL(b); });
// この端末が画像データをそのまま保存できるか、最初に小さなデータで確かめる(できない時は今までの形で保存)
let blobsOk = localStorage.getItem('soba-blob-ok') === '1';
async function checkBlobs() {
  try {
    await tx('photos','readwrite', s => s.put({id:'blobtest', blobs:[new Blob([new Uint8Array([1, 2, 3])], {type:'image/jpeg'})]}));
    const b = (await tx('photos','readonly', s => s.get('blobtest')))?.blobs?.[0];
    blobsOk = b instanceof Blob && b.size === 3 && (await b.arrayBuffer()).byteLength === 3;
    await tx('photos','readwrite', s => s.delete('blobtest'));
  } catch { blobsOk = false; }
  localStorage.setItem('soba-blob-ok', blobsOk ? '1' : '0');
  return blobsOk;
}
const photoRow = (id, list) => blobsOk ? {id, blobs: list.map(toBlob)} : {id, list};
const photoList = async row => row?.blobs ? Promise.all(row.blobs.map(toDataUrl)) : row?.list || null;
const readPhotos = async id => photoList(await tx('photos','readonly', s => s.get(id)));
// 古い形の写真を、1件ずつ画像データの形に保存し直す(起動の邪魔をしないよう、あとで少しずつ)
async function blobifyPhotos() {
  if (!blobsOk || localStorage.getItem('soba-blobs') === '1') return;
  const keys = await tx('photos','readonly', s => s.getAllKeys());
  for (const id of keys) {
    if (['draft', 'sync', 'blobtest'].includes(id)) continue;
    try {
      const row = await tx('photos','readonly', s => s.get(id));
      if (!row?.list) continue;
      const next = photoRow(id, row.list);
      if (!next.blobs || !(await photoList(next)).every((u, i) => u === row.list[i])) continue;  // 元に戻せない写真は古い形のまま
      await tx('photos','readwrite', s => s.put(next));
      // 保存したものを読み直して、元と同じでなければ元に戻して中止する
      const saved = await readPhotos(id).catch(() => null);
      if (!saved || saved.length !== row.list.length || !saved.every((u, i) => u === row.list[i])) {
        await tx('photos','readwrite', s => s.put(row)); blobsOk = false; localStorage.setItem('soba-blob-ok', '0'); return;
      }
    } catch (e) { console.warn('blobify', id, e); return; }
    await new Promise(ok => setTimeout(ok, 30));
  }
  localStorage.setItem('soba-blobs', '1');
}
async function fullPhotos(v) {
  return (await readPhotos(v.id)) || v.photos || (v.photo ? [v.photo] : []);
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
      await txAll(store => { store('photos').put(photoRow(v.id, list)); store('visits').put({...rest, photo, photoCount:list.length}); });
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
  if (faceOnly) return `<img class="gal face" src="${galFile(stage, 'face.webp')}" width="${size}" height="${size}" alt="そばギャル">`;
  return galSvg(stage, galFile(stage, 'idle.webp'), Math.round(size*1.5), 'bob');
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
