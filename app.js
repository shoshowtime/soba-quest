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
  visits = await tx('visits','readonly', s => s.getAll());
  wishes = await tx('wishes','readonly', s => s.getAll());
}

/* ---------- ドット絵のそばギャル(オリジナル) 32×48ドット ---------- */
// 段階ごとの髪型・服。h=髪 d=髪の影 t=上着 u=上着の影 b=下の服 k=靴下・靴の色
const LOOKS = [
  {hair:'bob',   top:'hoodie', low:'skirt', h:'#8a5a44', d:'#5e3a2e', t:'#c94a45', u:'#962f33', b:'#3d3a4a'},
  {hair:'pony',  top:'jacket', low:'short', h:'#ffe9bd', d:'#cfae85', t:'#4a3438', u:'#f6dfae', b:'#2e2a33'},
  {hair:'buns',  top:'jersey', low:'wide',  h:'#f49a9a', d:'#c66a74', t:'#78366a', u:'#f4e6d8', b:'#5a535e'},
  {hair:'phone', top:'hoodie', low:'short', h:'#85587e', d:'#5b3a5c', t:'#3f8f7a', u:'#2a6456', b:'#2e2a33'},
  {hair:'long',  top:'crop',   low:'wide',  h:'#eee2d4', d:'#b9a99c', t:'#4b4650', u:'#f4f0ea', b:'#d8a24e'},
  {hair:'hime',  top:'kimono', low:'hakama',h:'#ffcf6b', d:'#d99a3c', t:'#e8577f', u:'#fff1d6', b:'#6b3f8f'},
];
const BRANCH_COLOR = {craft:'#3f6fc4', travel:'#35b58c', side:'#e0574a'};

function drawGal(stage) {
  const L = LOOKS[stage], W = 32, H = 48;
  const g = Array.from({length:H}, () => Array(W).fill(''));
  // 部品ごとに描いて、黒ふちを付けながら重ねる
  const layer = (draw, edge=true) => {
    const m = new Map();
    const r = (x, y, w, h, c) => { for (let j=y; j<y+h; j++) for (let i=x; i<x+w; i++) if (i>=0 && i<W && j>=0 && j<H) m.set(j*W+i, c); };
    const both = (x, y, w, h, c) => { r(x,y,w,h,c); r(W-x-w,y,w,h,c); };
    draw(r, both);
    if (edge) for (const k of m.keys()) for (const [a,b] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const x = k%W+a, y = (k/W|0)+b;
      if (x>=0 && x<W && y>=0 && y<H && !m.has(y*W+x)) g[y][x] = 'o';
    }
    for (const [k,c] of m) g[k/W|0][k%W] = c;
  };

  // 後ろ髪
  layer((r, both) => {
    if (L.hair==='bob' || L.hair==='phone') { r(6,10,20,15,'h'); both(7,25,3,1,'h'); both(8,15,1,9,'d'); }
    if (L.hair==='pony') { r(7,10,18,13,'h'); r(22,3,6,6,'h'); r(25,7,5,12,'h'); r(24,18,5,8,'h'); r(27,9,1,9,'d'); r(26,20,1,5,'d'); }
    if (L.hair==='buns') { r(7,10,18,16,'h'); both(3,4,7,7,'h'); both(5,6,3,1,'d'); both(5,7,1,2,'d'); }
    if (L.hair==='long' || L.hair==='hime') { r(6,10,20,18,'h'); both(4,18,4,14,'h'); both(3,30,4,3,'h'); both(6,19,1,11,'d'); }
  });
  // 脚と靴
  layer((r, both) => { both(11,36,4,7,'s'); });
  layer((r, both) => {
    if (L.low!=='hakama') both(11,40,4,3,'w'); if (L.low==='short') both(11,41,4,1,'t');
    both(10,43,5,3,'w'); both(10,45,5,1,'u'); both(11,43,2,1,'o');
  });
  // 下の服
  layer((r, both) => {
    if (L.low==='skirt') { r(11,34,10,2,'b'); r(10,36,12,2,'b'); for (let x=12;x<21;x+=3) r(x,35,1,3,'o'); }
    if (L.low==='short') { r(11,34,10,3,'b'); both(11,37,4,1,'b'); }
    if (L.low==='wide')  { r(11,34,10,3,'b'); both(9,36,6,8,'b'); both(10,39,2,3,'u'); r(13,34,6,1,'w'); }
    if (L.low==='hakama'){ r(11,33,10,3,'b'); r(10,36,12,3,'b'); r(9,39,14,5,'b'); for (let x=12;x<21;x+=3) r(x,36,1,8,'o'); }
  });
  // 上着と腕
  layer((r, both) => {
    r(11,26,10,9,'t');
    if (L.top==='hoodie') { r(12,25,8,2,'u'); r(12,31,8,1,'u'); r(14,27,1,3,'w'); r(17,27,1,3,'w'); }
    if (L.top==='jacket') { r(14,26,4,9,'w'); r(15,26,2,3,'s'); r(14,33,4,2,'o'); both(11,32,3,1,'w'); }
    if (L.top==='jersey') { r(15,26,1,9,'w'); r(12,25,8,2,'t'); r(16,28,1,2,'u'); }
    if (L.top==='crop')   { r(11,31,10,4,'s'); r(15,32,2,1,'o'); }
    if (L.top==='kimono') { for (let i=0;i<5;i++) { r(12+i,26+i,2,1,'u'); r(18-i,26+i,2,1,'u'); } r(11,32,10,2,'y'); }
  });
  layer((r, both) => {
    const sleeve = L.top==='crop' ? 2 : L.top==='kimono' ? 8 : 6, wide = L.top==='kimono' ? 4 : 3;
    both(11-wide,27,wide,sleeve, L.top==='jacket' ? 'u' : 't');
    if (L.top==='crop') both(8,29,3,4,'s');
    both(8,27+Math.max(sleeve,6),3,2,'s');
  });
  // 顔
  layer(r => { r(9,11,14,13,'s'); r(8,12,16,10,'s'); r(11,24,10,1,'s'); r(14,25,4,1,'s'); });
  // 大きなキラキラの目・ほっぺ・口
  layer(r => {
    for (const x of [9,18]) {
      r(x,16,5,1,'o'); r(x,17,1,3,'w'); r(x+4,17,1,3,'w');
      r(x+1,17,3,2,'e'); r(x+1,19,3,1,'i'); r(x+1,20,3,1,'i');
      r(x+1,17,1,2,'w'); r(x+2,20,1,1,'w');
    }
    r(8,15,1,2,'o'); r(23,15,1,2,'o');
    r(9,21,2,1,'p'); r(21,21,2,1,'p');
    r(15,22,2,1,'m');
  }, false);
  // 前髪
  layer((r, both) => {
    r(9,8,14,3,'h'); r(8,10,16,2,'h'); r(11,7,10,1,'h');
    if (L.hair==='long') { both(8,12,5,1,'h'); both(8,13,2,2,'h'); both(7,15,1,9,'h'); }
    else {
      [14,14,13,13,12,13,11,12,13,13,12,12,13,13,14,14].forEach((b,i) => r(8+i,11,1,b-10,'h'));
      both(7,11,1,L.hair==='phone'||L.hair==='bob' ? 14 : 11,'h');
      for (const x of [11,15,20]) r(x,11,1,2,'d');
    }
    r(11,9,4,1,'w'); r(18,9,2,1,'w');
    if (L.hair==='hime') both(7,22,3,3,'h');
  });
  // 飾り
  if (L.hair==='pony') layer(r => { r(20,11,3,2,'f'); });
  if (L.hair==='bob')  layer(r => { r(9,11,3,1,'f'); r(9,13,3,1,'f'); }, false);
  if (L.hair==='phone') layer((r, both) => { r(9,4,14,2,'w'); both(7,6,2,4,'w'); both(5,14,4,7,'w'); both(6,16,2,3,'f'); });
  if (L.hair==='buns') layer((r, both) => { both(8,8,2,2,'f'); }, false);
  if (L.hair==='hime') layer(r => { r(12,4,8,3,'y'); r(12,2,2,2,'y'); r(15,1,2,3,'y'); r(18,2,2,2,'y'); r(15,5,2,1,'f'); });

  // そば姫だけが、ざるそばと箸を持つ
  if (stage === 5) {
    layer(r => { r(1,34,12,2,'z'); r(2,36,10,1,'q'); });
    layer(r => { r(3,32,8,2,'n'); r(5,31,4,1,'n'); r(4,32,1,1,'N'); r(7,33,1,1,'N'); r(8,31,1,1,'N'); r(6,31,1,1,'a'); });
    layer(r => { r(27,27,1,9,'n'); r(29,27,1,8,'n'); r(28,28,1,4,'N'); });
    layer(r => { for (let i=0;i<8;i++) r(23+i,26-(i>>1),1,1,'q'); r(27,26,4,1,'q'); });
    layer(r => { r(23,30,3,3,'s'); });
  }
  // 最終形はきらきら
  if (stage === 5) layer(r => { for (const [x,y] of [[2,6],[29,8],[2,22],[29,42]]) { r(x,y-1,1,3,'y'); r(x-1,y,3,1,'y'); } }, false);
  return g;
}

function gal(stage, branch, size=96, faceOnly=false) {
  const L = LOOKS[stage];
  const c = {s:'#ffc7a8', o:'#2a161c', e:'#4a2038', i:['#c4607e','#4f86d8','#d8508a','#2f9f86','#8a62c8','#e0527f'][stage], w:'#fffaf2', p:'#f58a8a', m:'#8a2f3c', y:'#ffd447', z:'#c98a3c', q:'#8a5a2a', n:'#b7a58c', N:'#7f6c55', a:'#4f9a46',
    f: stage >= 2 ? BRANCH_COLOR[branch] : '#ff6f9c', h:L.h, d:L.d, t:L.t, u:L.u, b:L.b};
  let out = '';
  drawGal(stage).forEach((row, y) => {
    for (let x=0, n; x<32; x+=n) {
      for (n=1; row[x+n] === row[x]; n++);
      if (row[x]) out += `<rect x="${x}" y="${y}" width="${n}" height="1.03" fill="${c[row[x]]}"/>`;
    }
  });
  return `<svg width="${size}" height="${faceOnly ? size : size*1.5}" viewBox="${faceOnly ? '5 4 22 22' : '0 0 32 48'}" shape-rendering="crispEdges" role="img" aria-label="そばギャル">${out}</svg>`;
}

/* ---------- 画面 ---------- */
let view = 'map', period = 'all', year = +today().slice(0,4), bookRegion = 'jp', map, layer, me, myPos;

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 3500);
}
const galName = p => p.stage >= 2 ? `${STAGES[p.stage].name}(${BRANCHES[p.branch]})` : STAGES[p.stage].name;
const bar = (p) => {
  if (!p.next) return '<div class="xp"><i style="width:100%"></i></div>';
  const from = STAGES[p.stage].xp;
  return `<div class="xp"><i style="width:${Math.round((p.xp-from)/(p.next.xp-from)*100)}%"></i></div>`;
};

function renderHud() {
  const p = progress(visits);
  $('#hud').innerHTML = `<button id="galbtn" aria-label="相棒を見る">${gal(p.stage, p.branch, 46, true)}</button>
    <div class="grow"><b>Lv.${p.level}</b> ${esc(galName(p))}${bar(p)}</div><div class="pill">${p.xp} XP</div>`;
  $('#galbtn').onclick = () => show('gal');
}

function pins() {
  if (!map) return;
  layer.clearLayers();
  const seen = new Map();
  visits.filter(v => v.loc).forEach(v => seen.set(shopKey(v), v));
  const pin = (loc, cls, html) => L.marker([loc.lat, loc.lng], {icon: L.divIcon({className:'', html:`<div class="pin ${cls}"></div>`, iconSize:[26,34], iconAnchor:[13,32]})}).bindPopup(html).addTo(layer);
  seen.forEach(v => pin(v.loc, 'done', `<b>${esc(v.shop)}</b><br>最新 ${average(v)} 点`));
  wishes.filter(w => w.loc).forEach(w => pin(w.loc, 'want', `<b>${esc(w.name)}</b><br>行きたい店${safeUrl(w.url) ? `<br><a href="${esc(w.url)}" target="_blank" rel="noopener">リンクを開く</a>` : ''}`));
}

function initMap() {
  if (!window.L) { $('#mapmsg').hidden = false; $('#mapmsg').textContent = '地図を読み込めません。電波のある場所で開き直してください。記録はそのまま使えます。'; return; }
  map = L.map('map', {zoomControl:false}).setView([35.681, 139.767], 13);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:19, attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(map);
  layer = L.layerGroup().addTo(map);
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
    me = L.marker([myPos.lat, myPos.lng], {icon: L.divIcon({className:'me', html: gal(p.stage, p.branch, 44), iconSize:[44,66], iconAnchor:[22,63]})}).addTo(map);
    map.setView([myPos.lat, myPos.lng], 15);
  } catch { if (loud) toast('現在地を取得できません。位置情報の許可を確認してください。'); }
}

function renderBook() {
  const list = visits.filter(v => v.region === bookRegion).sort((a,b) => b.date.localeCompare(a.date) || b.created - a.created);
  const shops = new Set(list.map(shopKey)).size, areas = new Set(list.map(v => norm(v.area)).filter(Boolean)).size;
  $('#v-book').innerHTML = `<div class="seg">${Object.entries(REGIONS).map(([k,n]) => `<button data-r="${k}" class="${k===bookRegion?'on':''}">${n}</button>`).join('')}</div>
    <div class="stats"><div><b>${shops}</b>店</div><div><b>${list.length}</b>杯</div><div><b>${areas}</b>エリア</div></div>
    <div class="grid">${list.map(v => `<button class="card" data-id="${esc(v.id)}">${v.photo ? `<img src="${esc(v.photo)}" alt="">` : '<div class="nophoto">写真なし</div>'}
      <span class="score">${average(v)}</span><b>${esc(v.shop)}</b><small>${esc(v.date)} ${v.stamp ? '・現地' : ''}</small></button>`).join('')}</div>
    ${list.length ? '' : '<p class="empty">まだ記録がありません。下の「記録」から最初の一杯を残しましょう。</p>'}`;
  document.querySelectorAll('#v-book [data-r]').forEach(b => b.onclick = () => { bookRegion = b.dataset.r; renderBook(); });
  document.querySelectorAll('#v-book .card').forEach(b => b.onclick = () => detail(visits.find(v => v.id === b.dataset.id)));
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
  visits.filter(v => v.region==='jp' && v.area).forEach(v => (areas[v.area.trim()] ||= new Set()).add(shopKey(v)));
  $('#v-gal').innerHTML = `<div class="stage">${gal(p.stage, p.branch, 150)}<h2>Lv.${p.level} ${esc(galName(p))}</h2>${bar(p)}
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
  const best = [...list].sort((a,b) => average(b) - average(a))[0];
  $('#v-rank').innerHTML = `<div class="seg">${Object.entries(PERIODS).map(([k,n]) => `<button data-p="${k}" class="${k===period?'on':''}">${n}</button>`).join('')}</div>
    ${period === 'all' ? '' : `<div class="year"><button data-y="-1">‹</button><b>${year}年</b><button data-y="1">›</button></div>`}
    <div class="wrapped"><h2>${period === 'all' ? '総合記録' : `${year}年 ${PERIODS[period]}`}</h2>
      <div class="stats"><div><b>${list.length}</b>杯</div><div><b>${new Set(list.map(shopKey)).size}</b>店</div></div>
      ${top.map((r,i) => `<div class="row"><span><em>${i+1}</em>${esc(r.shop)}</span><span>${r.count}回・${r.avg}点</span></div>`).join('') || '<p>この期間の記録はまだありません。</p>'}
      ${best ? `<p>最高の一杯<br><b>${esc(best.shop)} ${average(best)}点</b></p>` : ''}</div>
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
    cuisine: e.tags?.cuisine || '', hours: e.tags?.opening_hours || '',
  })).filter(s => s.name && Number.isFinite(s.lat) && !/中華そば|支那そば|油そば|焼きそば|焼そば|まぜそば|ラーメン/.test(s.name) && !/ramen|chinese/.test(s.cuisine));
}

const visited = s => visits.some(v => norm(v.shop) === norm(s.name) || (v.loc && meters(v.loc, s) < 30));

async function askGal() {
  if (!map) return toast('地図を読み込めていないので、探せません。');
  const b = $('#ask'), c = map.getCenter(), center = {lat:c.lat, lng:c.lng};
  b.disabled = true; b.textContent = '探してる…';
  try {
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
    suggest(found, 0, center);
  } catch { toast('お店を探せませんでした。電波を確認して、少し待ってからもう一度どうぞ。'); }
  finally { b.disabled = false; b.textContent = 'ギャルに聞く'; }
}

function suggest(list, i, center) {
  const s = list[i], p = progress(visits), d = $('#dlg');
  const m = Math.round(meters(center, s)/10)*10, walk = Math.max(1, Math.ceil(m/80));
  const pick = a => a[Math.floor(Math.random()*a.length)];
  const line = s.wish
    ? `これ、前に「行きたい」って言ってたお店じゃん！今行くしかなくない？`
    : pick([`ねぇねぇ、「${s.name}」はどう？まだ行ってないっしょ！`, `今日の気分は「${s.name}」で決まりっしょ！`, `「${s.name}」、うちと開拓しに行こ！`]);
  d.innerHTML = `<div class="talk">${gal(p.stage, p.branch, 110)}<div class="bubble">${esc(line)}</div></div>
    <h2>${esc(s.name)}</h2><p>地図の中心から約${m}m・歩いて${walk}分くらい(直線距離)</p>${s.hours ? `<p class="note">営業時間の登録: ${esc(s.hours)}</p>` : ''}
    <a class="btn primary" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${s.name} ${s.lat},${s.lng}`)}" target="_blank" rel="noopener">クチコミ・道順を見る</a>
    ${s.wish ? '' : '<button class="btn" id="keep">行きたいに追加</button>'}
    <p class="note">お店の情報は © OpenStreetMap の協力者によるものです。閉店や登録もれがあるので、行く前に確認してください。</p>
    <div class="actions"><button class="btn" id="close">閉じる</button>${list.length > 1 ? '<button class="btn primary" id="next">別の店は？</button>' : ''}</div>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0; d.oncancel = null;
  $('#close').onclick = () => d.close();
  if (list.length > 1) $('#next').onclick = () => suggest(list, (i+1) % list.length, center);
  if (!s.wish) $('#keep').onclick = async e => {
    await tx('wishes','readwrite', st => st.put({id:uid(), created:Date.now(), name:s.name, url:'', note:'ギャルのおすすめ', loc:{lat:s.lat, lng:s.lng}}));
    s.wish = true; await reload(); pins(); e.target.remove(); toast('行きたいに追加しました。');
  };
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
    await tx('wishes','readwrite', s => s.put({id: w?.id || uid(), created: w?.created || Date.now(), name, url: safeUrl(f.get('url').trim()), note: f.get('note'), loc}));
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

function visitForm(v, wish) {
  const d = $('#dlg');
  const cur = v || {shop: wish?.name || '', region:'jp', area:'', type: TYPES[0], date: today(), scores:{}, special:'', side:null, price:'', memo:'', photo:'', visibility:'private', loc: null, stamp:false};
  let photo = cur.photo, gps = null, busy = false;
  const names = [...new Set(visits.map(x => x.shop))];
  const slider = (k, n, val) => `<label class="sl"><span>${n}</span><input type="range" name="${k}" min="1" max="10" value="${val}"><output>${val}</output></label>`;
  d.innerHTML = `<form><h2>${v ? '記録を編集' : 'そばを記録'}</h2>
    <label class="photo" id="ph">${photo ? `<img src="${esc(photo)}" alt="">` : '<span>写真を撮る・選ぶ<small>経験値には写真が必要です</small></span>'}<input type="file" id="file" accept="image/*" hidden></label>
    <label>店名<input name="shop" required list="shops" value="${esc(cur.shop)}"><datalist id="shops">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
    <div class="two"><label>場所<select name="region">${Object.entries(REGIONS).map(([k,n]) => `<option value="${k}" ${k===cur.region?'selected':''}>${n}</option>`).join('')}</select></label>
      <label>エリア<input name="area" value="${esc(cur.area)}" placeholder="例: 神田"></label></div>
    <div class="two"><label>そばの種類<select name="type">${TYPES.map(t => `<option ${t===cur.type?'selected':''}>${t}</option>`).join('')}</select></label>
      <label>日付<input name="date" type="date" required max="${today()}" value="${esc(cur.date)}"></label></div>
    ${v ? '' : '<button type="button" class="btn stampbtn" id="gps">お店にいる今、現地スタンプを押す</button>'}
    <p class="note">香り・味わいは、そばの評価です。</p>
    ${AXES.slice(0,-1).map(([k,n]) => slider(k, n, cur.scores[k] ?? 7)).join('')}
    <label>特別枠の名前(自由に入力)<input name="specialName" maxlength="12" list="ideas" value="${esc(cur.special)}" placeholder="例: オリジナリティ"><datalist id="ideas">${SPECIAL_IDEAS.map(n => `<option value="${n}">`).join('')}</datalist></label>
    ${slider('special','特別枠', cur.scores.special ?? 7)}
    <label class="check"><input type="checkbox" id="hasside" ${cur.side != null ? 'checked' : ''}>天ぷら・一品も評価する(平均には入りません)</label>
    <div id="sidebox" ${cur.side != null ? '' : 'hidden'}>${slider('side','天ぷら・一品', cur.side ?? 7)}</div>
    <div class="total">総合 <b id="avg"></b> / 10</div>
    <label>値段<input name="price" inputmode="decimal" value="${esc(cur.price)}" placeholder="例: 1200円"></label>
    <label>メモ<textarea name="memo">${esc(cur.memo)}</textarea></label>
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
  $('#hasside').onchange = e => $('#sidebox').hidden = !e.target.checked;
  $('#cancel').onclick = () => d.close();
  $('#file').onchange = async e => {
    if (!e.target.files[0]) return;
    busy = true;
    try {
      const taken = v || dateTouched ? '' : await takenDate(e.target.files[0]);
      if (taken && !dateTouched) { form.elements.date.value = taken; if (taken !== today()) toast('写真の撮影日を入れました。'); }
      photo = await shrink(e.target.files[0]); $('#ph span')?.remove(); $('#ph img')?.remove(); $('#ph').insertAdjacentHTML('afterbegin', `<img src="${photo}" alt="">`); }
    catch { toast('この写真は読み込めませんでした。別の写真を選んでください。'); }
    busy = false;
  };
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
      id: v?.id || uid(), created: v?.created || Date.now(), shop, photo,
      region: f.get('region'), area: f.get('area').trim(), type: f.get('type'), date: f.get('date'),
      scores: Object.fromEntries(AXES.map(([k]) => [k, +f.get(k)])),
      special: f.get('specialName').trim(),
      side: $('#hasside').checked ? +f.get('side') : null,
      price: f.get('price'), memo: f.get('memo'), visibility: f.get('visibility'),
      loc: cur.loc, stamp: cur.stamp,
    };
    // 店の場所: 以前の現地記録か、行きたい店のピン
    const known = visits.find(x => x.id !== rec.id && x.loc && shopKey(x) === shopKey(rec))?.loc
      || wishes.find(w => w.loc && norm(w.name) === norm(shop))?.loc;
    let note = '';
    if (v) {
      if (shopKey(v) !== shopKey(rec) || v.date !== rec.date) { rec.stamp = false; rec.loc = known || null; }
    } else {
      rec.loc = known || null;
      if (gps && gps.acc <= STAMP_ACCURACY && rec.date === today()) {
        if (!known || meters(known, gps) <= STAMP_METERS) { rec.stamp = true; rec.loc = known || {lat: gps.lat, lng: gps.lng}; }
        else note = '登録された店の場所から離れているので、スタンプは付きません。';
      }
    }
    const before = progress(visits);
    try { await tx('visits','readwrite', s => s.put(rec)); }
    catch { return toast('保存できませんでした。スマホの空き容量を確認してください。'); }
    const done = wishes.find(w => norm(w.name) === norm(shop));
    if (done && !v) await tx('wishes','readwrite', s => s.delete(done.id));
    d.close(); await refresh();
    const after = progress(visits);
    if (after.stage > before.stage) evolved(after);
    else toast(note || (after.xp > before.xp ? `+${after.xp - before.xp} XP！` : '保存しました。'));
    navigator.storage?.persist?.();
  };
}

function evolved(p) {
  const d = $('#dlg');
  d.innerHTML = `<div class="evolved">${gal(p.stage, p.branch, 160)}<h2>進化した！</h2><p>${esc(galName(p))}</p><button class="btn primary" id="ok">やったね</button></div>`;
  d.showModal(); $('#ok').onclick = () => d.close();
}

function detail(v) {
  const d = $('#dlg');
  d.innerHTML = `<div>${v.photo ? `<img class="big" src="${esc(v.photo)}" alt="">` : ''}<h2>${esc(v.shop)}</h2>
    <p>${esc(v.date)}・${esc(v.type)}${v.area ? '・' + esc(v.area) : ''}${v.price ? '・' + esc(v.price) : ''}${v.stamp ? '・現地スタンプ' : ''}</p>
    <div class="total">総合 <b>${average(v).toFixed(1)}</b> / 10</div>
    ${AXES.map(([k,n]) => `<div class="row"><span>${esc(axisName(v,k,n))}</span><b>${esc(v.scores[k])}</b></div>`).join('')}
    ${v.side != null ? `<div class="row"><span>天ぷら・一品</span><b>${esc(v.side)}</b></div>` : ''}
    ${v.memo ? `<p class="memo">${esc(v.memo)}</p>` : ''}
    <div class="actions"><button class="btn danger" id="del">削除</button><button class="btn" id="close">閉じる</button><button class="btn primary" id="edit">編集</button></div></div>`;
  d.showModal(); d.scrollTop = 0; d.oncancel = null;
  $('#close').onclick = () => d.close();
  $('#edit').onclick = () => { d.close(); visitForm(v); };
  $('#del').onclick = async () => { if (!confirm('この記録を削除しますか？元に戻せません。')) return; await tx('visits','readwrite', s => s.delete(v.id)); d.close(); await refresh(); };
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
    const okV = v => v && typeof v.id === 'string' && typeof v.shop === 'string' && REGIONS[v.region] && /^\d{4}-\d\d-\d\d$/.test(v.date)
      && AXES.every(([k]) => Number.isFinite(v.scores?.[k])) && (!v.photo || /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v.photo)) && okLoc(v.loc);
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
  $('#ask').onclick = askGal;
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
