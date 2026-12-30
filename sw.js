// 電波がなくても起動できるように、アプリ本体を保存する(地図の画像は保存しない)
const CACHE = 'soba-v33';
const FILES = ['./','index.html','style.css','logic.js','gmaps.js','cloud.js','friends.js','intro.js','splash.mp4','loading.mp4','app.js','manifest.webmanifest','icon-192.png','logo.png','soba-icon.png','locate.png','fx_stamp.webp','fx_levelup.webp','fx_steam.webp','plate_hot.webp','plate_cold.webp','mark_hashi.webp','choko.webp','shiori.webp','corner_gold.webp',
  ...Array.from({length:12}, (_, i) => `stamp_${String(i+1).padStart(2,'0')}.webp`),
  ...Array.from({length:10}, (_, i) => `lv${String(i+1).padStart(2,'0')}`).flatMap(n => [n + '_idle.png', n + '_happy.webp', n + '_face.png', n + '_ask.png', n + '_low.png', n + '_normal.png', n + '_high.png'])];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, {cache:'reload'})))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('soba-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // 新しい版を優先する。つながらない時や4秒待っても返らない時は保存版を使う
  // 画面とデザインの版がずれないように、毎回サーバーに更新を確かめる
  const net = fetch(e.request, {cache:'no-cache'}).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {}); }
    return res;
  });
  e.waitUntil(net.catch(() => {}));
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, {ignoreSearch: true})).then(saved => !saved ? net
    : Promise.race([net.catch(() => saved), new Promise(ok => setTimeout(() => ok(saved), 4000))])));
});
