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
