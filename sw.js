// 電波がなくても起動できるように、アプリ本体を保存する(地図の画像は保存しない)
// 最初に保存するのは本体と Lv.1 の絵だけ。ほかのレベルの絵は、画面に出た時に保存する
const CACHE = 'soba-v53';
const IMAGES = 'soba-img';  // 画面に出た絵。版を上げても消さない(中身は裏で新しくする)
const FILES = ['./','index.html','style.css','logic.js','gmaps.js','cloud.js','friends.js','intro.js','splash.mp4','loading.mp4',
  'core.js','map.js','book.js','ask.js','wish.js','record.js','share.js','app.js','profile.js',
  'fx_burst.webp','fx_tempura.webp','manifest.webmanifest','icon-192.png','logo.webp','soba-icon.webp','locate.webp',
  ...['idle','face','ask','low','normal','high','happy'].map(k => `lv01_${k}.webp`)];
const isImage = url => /\.(webp|png|jpe?g|gif)$/i.test(url.pathname);
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, {cache:'reload'})))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('soba-') && k !== CACHE && k !== IMAGES).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const net = fetch(e.request, {cache:'no-cache'}).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(isImage(url) ? IMAGES : CACHE).then(c => c.put(e.request, copy)).catch(() => {}); }
    return res;
  });
  e.waitUntil(net.catch(() => {}));
  // 絵: 保存版があればすぐ出し、裏で新しい版に取り替えておく(次に開いた時に反映)
  if (isImage(url)) {
    e.respondWith(caches.match(e.request, {ignoreSearch: true}).then(saved => saved || net));
    return;
  }
  // 画面の部品: 新しい版を優先する。つながらない時や4秒待っても返らない時は保存版を使う
  // 画面とデザインの版がずれないように、毎回サーバーに更新を確かめる
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, {ignoreSearch: true})).then(saved => !saved ? net
    : Promise.race([net.catch(() => saved), new Promise(ok => setTimeout(() => ok(saved), 4000))])));
});
