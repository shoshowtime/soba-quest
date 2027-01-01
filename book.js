// 図鑑・まとめ
// 読み込む順番が大事なので、index.html の script の並びを変えないこと
let bookMode = 'shops', bookQuery = '', bookArea = '', bookTag = '', bookFav = false, calMonth = today().slice(0,7);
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
      <span><b>${esc(v.label)}</b><small><strong>${stars(v)}</strong> ${liked(v)} ${v.menu ? esc(v.menu) : ''} ${nth(v) > 1 ? `↻${nth(v)}回目` : ''} ${v.memo ? '✎' : ''}</small></span></button>`;
  }).join('');
}

function filtered() {
  const q = norm(bookQuery);
  return visits.filter(v => (!q || norm([v.label, v.area, v.menu, v.memo, (v.tags || []).join(' '), v.address].join(' ')).includes(q))
    && (!bookArea || v.area === bookArea) && (!bookTag || v.tags?.includes(bookTag)) && (!bookFav || v.liked))
    .sort((a,b) => b.date.localeCompare(a.date) || b.created - a.created);
}

function calendar(list) {
  const [y, m] = calMonth.split('-').map(Number), first = new Date(y, m-1, 1).getDay(), days = new Date(y, m, 0).getDate();
  const cells = Array(first).fill('<span></span>');
  for (let d = 1; d <= days; d++) {
    const day = `${calMonth}-${String(d).padStart(2,'0')}`, on = list.filter(v => v.date === day), v = on.find(x => x.photo) || on[0];
    cells.push(v ? `<button data-day="${day}">${v.photo ? `<img src="${esc(v.photo)}" alt="${esc(v.label)}">` : '🍜'}<em>${d}</em>${on.length > 1 ? `<b>${on.length}</b>` : ''}</button>` : `<span><em>${d}</em></span>`);
  }
  return `<div class="year"><button data-cal="-1" aria-label="前の月">‹</button><b>${y}年${m}月</b><button data-cal="1" aria-label="次の月">›</button></div>
    <div class="cal">${[...'日月火水木金土'].map(x => `<i>${x}</i>`).join('')}${cells.join('')}</div><div id="daylist"></div>`;
}

function renderBook() {
  if (!visits.length) {
    $('#v-book').innerHTML = emptyCard('図鑑、まだからっぽ〜！', '食べたそばを記録すると、お店がここに並んでいくよ。写真つきだと経験値ももらえる！', [['add', '最初の一杯を記録する', true], ['wish', '行きたいお店を探す']]);
    return bindEmpty($('#v-book'));
  }
  const shops = new Set(visits.map(shopKey)).size, areas = [...new Set(visits.map(v => v.area).filter(Boolean))].sort();
  const tags = [...new Set(visits.flatMap(v => v.tags || []))].sort();
  const favs = favorites(visits);
  const options = (list, cur, all) => `<option value="">${all}</option>${list.map(x => `<option ${x === cur ? 'selected' : ''}>${esc(x)}</option>`).join('')}`;
  $('#v-book').innerHTML = `<div class="stats"><div><b>${shops}</b>店</div><div><b>${visits.length}</b>杯</div><div><b>${areas.length}</b>エリア</div></div>
    ${favs.length ? `<h3>わたしの推しそば</h3><div class="favs">${favs.map(r => `<button class="card" data-shop="${esc(r.key)}">${thumb(r)}<b>${esc(r.shop)}</b><small>★${r.score}</small></button>`).join('')}</div>` : ''}
    <input id="bq" type="search" placeholder="店名・エリア・メニュー・タグで検索" value="${esc(bookQuery)}">
    <div class="filters"><select id="barea" aria-label="エリアで絞る">${options(areas, bookArea, '全エリア')}</select><select id="btag" aria-label="タグで絞る">${options(tags, bookTag, '全タグ')}</select>
      <button class="btn small likebtn ${bookFav ? 'on' : ''}" id="bfav" aria-pressed="${bookFav}">♥だけ</button></div>
    <div class="seg tabs">${[['shops','お店'],['diary','日記'],['cal','カレンダー']].map(([k,n]) => `<button data-m="${k}" class="${bookMode===k?'on':''}">${n}</button>`).join('')}</div>
    <div id="blist"></div>`;
  $('#v-book').querySelectorAll('.favs [data-shop]').forEach(b => b.onclick = () => shopPage(b.dataset.shop));
  $('#bq').oninput = e => { bookQuery = e.target.value; renderBookList(); };
  $('#barea').onchange = e => { bookArea = e.target.value; renderBookList(); };
  $('#btag').onchange = e => { bookTag = e.target.value; renderBookList(); };
  $('#bfav').onclick = () => { bookFav = !bookFav; renderBook(); };
  document.querySelectorAll('#v-book [data-m]').forEach(b => b.onclick = () => { bookMode = b.dataset.m; renderBook(); });
  renderBookList();
}

function renderBookList() {
  const list = filtered(), keys = new Set(list.map(shopKey)), el = $('#blist');
  el.innerHTML = (bookMode === 'cal' ? calendar(list) : bookMode === 'diary' ? diary(list) :
    `<div class="grid">${shopList().filter(r => keys.has(r.key)).sort((a,b) => b.latest.date.localeCompare(a.latest.date)).map(r => `<button class="card" data-shop="${esc(r.key)}">${r.photo ? `<img src="${esc(r.photo)}" alt="">` : '<div class="nophoto">写真なし</div>'}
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
function renderRank() {
  if (!visits.length) {
    $('#v-rank').innerHTML = emptyCard('まとめは記録がたまってからのお楽しみ✨', '行った回数や平均点のランキング、年間のまとめ画像がここにできるよ。', [['add', 'そばを記録する', true]]);
    return bindEmpty($('#v-rank'));
  }
  const list = inPeriod(visits, period, year), top = ranking(list, rankBy);
  const mata = shopList().filter(r => r.mata).sort((a,b) => b.n - a.n);
  const best = list.filter(v => v.scores).sort((a,b) => average(b) - average(a))[0];
  $('#v-rank').innerHTML = `<div class="seg">${Object.entries(PERIODS).map(([k,n]) => `<button data-p="${k}" class="${k===period?'on':''}">${n}</button>`).join('')}</div>
    ${period === 'all' ? '' : `<div class="year"><button data-y="-1">‹</button><b>${year}年</b><button data-y="1">›</button></div>`}
    <div class="seg"><button data-s="count" class="${rankBy==='count'?'on':''}">行った回数順</button><button data-s="avg" class="${rankBy==='avg'?'on':''}">平均点順</button></div>
    <div class="wrapped"><h2>${period === 'all' ? '総合記録' : `${year}年 ${PERIODS[period]}`}</h2>
      <div class="stats"><div><b>${list.length}</b>杯</div><div><b>${new Set(list.map(shopKey)).size}</b>店</div></div>
      ${top.map((r,i) => `<div class="row"><span class="name"><em>${i+1}</em>${esc(r.shop)}</span><span class="num">${r.count}回${r.avg != null ? `・${r.avg}点` : ''}</span></div>`).join('') || '<p>この期間の記録はまだありません。</p>'}
      ${best ? `<p>最高の一杯<br><b>${esc(best.label)} ${average(best)}点</b></p>` : ''}</div>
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
  if (top.length) $('#share').onclick = () => shareImage($('#v-rank h2').textContent, list, top);
}

function shareImage(title, list, top) {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1350;
  const g = c.getContext('2d');
  g.fillStyle = '#710f0d'; g.fillRect(0,0,1080,1350);
  g.fillStyle = '#f7be3c'; g.font = 'bold 72px sans-serif'; g.fillText(title, 70, 140);
  g.fillStyle = '#fff'; g.font = '44px sans-serif'; g.fillText(`${userName() ? userName() + 'の ' : ''}${list.length}杯 / ${new Set(list.map(shopKey)).size}店`, 70, 220, 940);
  top.forEach((r,i) => {
    const y = 340 + i*92;
    g.fillStyle = '#ffe3a0'; g.font = 'bold 48px sans-serif'; g.fillText(i+1, 70, y);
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
