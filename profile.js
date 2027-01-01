/* ---------- わたしのページ・そば技のカットイン ---------- */
let meTab = 'me';
const TITLE_KEY = 'soba-title';
const TASTE = {aroma:['香り追求派','挽きたての香りで昇天するタイプ🌾'], taste:['味わい重視派','噛んでうまい、が正義なタイプ😋'], tsuyu:['つゆ命派','そば湯まで飲み干すタイプ🫗'],
  mood:['雰囲気ひたり派','店の空気もごちそうなタイプ🏮'], cospa:['コスパ番長派','うまくて安いが最強なタイプ💰'], even:['バランス派','全部ちゃんと見てる優等生タイプ⚖️']};
const tasteKeys = () => AXES.filter(([k]) => k !== 'special');
const averages = list => tasteKeys().map(([k]) => list.reduce((a,v) => a + (+v.scores[k] || 0), 0) / list.length);
const tasteType = avg => Math.max(...avg) - Math.min(...avg) < 0.4 ? 'even' : tasteKeys()[avg.indexOf(Math.max(...avg))][0];
// 読み込み済みの友達の公開記録から、友達の好みタイプも出す
function friendTastes() {
  const by = new Map();
  for (const r of friendData.feed) if (r.data?.scores) by.set(r.username, [...(by.get(r.username) || []), r.data]);
  return [...by].map(([name, list]) => `<div class="row"><span>👤 ${esc(name)}</span><b>${TASTE[tasteType(averages(list))][0]}</b></div>`).join('');
}

// 5項目の平均をレーダーで表す(特別枠は人によって中身が違うので入れない)
function radar(rated) {
  const keys = tasteKeys(), avg = averages(rated);
  const pt = (i, r) => { const a = Math.PI * 2 * i / keys.length - Math.PI / 2; return `${(110 + Math.cos(a) * r).toFixed(1)},${(98 + Math.sin(a) * r).toFixed(1)}`; };
  const [type, line] = TASTE[tasteType(avg)];
  return `<div class="card taste"><p>あなたは <b>${type}</b></p><p class="note">${line}</p><svg viewBox="0 0 220 190" role="img" aria-label="${keys.map(([,n],i) => `${n}${avg[i].toFixed(1)}`).join('、')}">
    ${[1, .66, .33].map(f => `<polygon class="web" points="${keys.map((_,i) => pt(i, 70*f)).join(' ')}"/>`).join('')}
    <polygon class="area" points="${avg.map((n,i) => pt(i, 70 * n / 10)).join(' ')}"/>
    ${keys.map(([,n],i) => { const [x,y] = pt(i, 86).split(','); return `<text x="${x}" y="${+y+3}">${n} ${avg[i].toFixed(1)}</text>`; }).join('')}</svg></div>`;
}

function oshi() {
  return shopList().filter(r => r.score != null).map(r => ({...r, photo: visitsOf(r.key).reverse().find(v => v.photo)?.photo}))
    .sort((a,b) => b.score - a.score || b.n - a.n).slice(0, 3);
}

function mePanel() {
  const p = progress(visits), r = sobaRank(visits), got = techniques(visits), list = titles(visits);
  const worn = list.find(t => t.ok && t.name === localStorage.getItem(TITLE_KEY)) || list.find(t => t.ok);
  const learned = TECHS.filter(t => got[t.id].length).length, rated = visits.filter(v => v.scores), top = oshi();
  return `<div class="stage profile">${gal(p.stage, p.branch, 130)}
      <h2>${userName() ? esc(userName()) : 'わたし'}</h2><p class="dan">そば道 <b>${r.name}</b></p>
      ${worn ? `<p class="worn">《${worn.name}》</p>` : ''}
      <div class="xp"><i style="width:${r.pct}%"></i></div>
      <p>${r.next ? `${r.next.name}まで あと ${r.next.left} ポイント` : '最高段位！ガチ尊敬🙇‍♀️'}</p></div>
    <div class="trio"><div><b>${new Set(visits.map(shopKey)).size}</b>店</div><div><b>${new Set(visits.map(v => v.type)).size}</b>種類</div><div><b>${new Set(visits.map(v => norm(v.area)).filter(Boolean)).size}</b>エリア</div></div>
    <details class="card"><summary>段位ポイントの内訳 ${r.pt} / 100</summary>${r.parts.map(x => `<div class="row"><span>${x.name}</span><span>${x.pt} / ${x.max}</span></div>`).join('')}<p class="note">同じ店に何回通っても、毎日続けなくても大丈夫。いろんなそばに出会うと上がります。</p></details>
    <h3>推しそば BEST 3</h3>${top.length ? `<div class="oshi">${top.map((s,i) => `<button data-shop="${esc(s.key)}">${s.photo ? `<img src="${esc(s.photo)}" alt="">` : '<div class="nophoto">写真なし</div>'}<em>${i+1}</em><b>${esc(s.shop)}</b><small>★${s.score}</small></button>`).join('')}</div>` : '<p class="empty">点数をつけると、ここに推しのお店が出ます。</p>'}
    <h3>味の好み</h3>${rated.length ? radar(rated) : '<p class="empty">点数をつけると、好みのタイプが分かります。</p>'}${friendTastes()}
    <h3>老舗の巡礼スタンプ帳</h3><div class="pilgrim">${pilgrimage(visits).map(x => `<div><h4>${x.name}</h4>${x.shops.map(s => `<button class="hanko" data-shop="${esc(s.key)}">${esc(s.shop)}</button>`).join('')}${'<span class="hanko empty">未踏</span>'.repeat(Math.max(0, 3 - x.shops.length))}</div>`).join('')}</div>
    <p class="note">店名に「藪(やぶ)」「更科」「砂場」が入るお店を記録すると、ハンコが押されます。</p>
    <h3>そば技 ${learned} / ${TECHS.length}</h3><div class="techs">${TECHS.map(t => got[t.id].length
      ? `<button class="on" data-tech="${t.id}"><b>${t.name}</b><small>${got[t.id].length}回</small></button>`
      : `<button data-how="${t.id}"><b>？？？</b><small>${t.how}</small></button>`).join('')}</div>
    <h3>称号</h3><p class="note">手に入れた称号は、タップで名乗れます。</p><div class="badges">${list.map(t => `<button data-title="${t.name}" class="${t.ok ? 'on' : ''} ${worn === t || worn?.name === t.name ? 'worn' : ''}" ${t.ok ? '' : 'disabled'}>${t.ok ? t.name : t.how}</button>`).join('')}</div>`;
}

function buddyPanel() {
  const p = progress(visits);
  const shops = new Set(visits.map(shopKey)).size, types = new Set(visits.map(v => v.type)).size;
  const inMonths = (...m) => visits.filter(v => m.includes(+v.date.slice(5,7))).length;
  const hime = p.next ? 0 : 1 + Math.floor((p.xp - STAGES[p.stage].xp) / 1000);
  const badges = [
    ['初めての一杯', visits.length >= 1], ['10店制覇', shops >= 10], ['50店制覇', shops >= 50],
    ['現地スタンプ10', visits.filter(v => v.stamp).length >= 10], ['種類コンプ5', types >= 5],
    ['十割好き', visits.filter(v => v.type === '十割').length >= 5],
    ['常連さん', shopList().some(r => r.n >= 5)], ['春そば3杯', inMonths(3,4,5) >= 3], ['夏そば5杯', inMonths(6,7,8) >= 5],
    ['新そばハンター', inMonths(9,10,11) >= 3], ['冬そば3杯', inMonths(12,1,2) >= 3], ['年越しそば', visits.some(v => v.date.endsWith('-12-31'))],
  ];
  const areas = {};
  visits.filter(v => v.area).forEach(v => (areas[v.area.trim()] ||= new Set()).add(shopKey(v)));
  return `<div class="stage">${gal(p.stage, p.branch, 160)}${userName() ? `<p class="hello">${esc(userName())}っち、おつ〜💖</p>` : ''}<h2>Lv.${p.level} ${esc(galName(p))}</h2>${bar(p)}
      <p>${p.next ? `次の進化まで あと ${p.next.xp - p.xp} XP` : `姫ランク ★${hime}(次の★まで ${1000 - (p.xp - STAGES[p.stage].xp) % 1000} XP)`}</p></div>
    <h3>進化の道</h3><div class="evo">${STAGES.map((s,i) => `<div class="${i>p.stage?'locked':''}">${gal(i, p.branch, 60)}<small>${i>p.stage ? '???' : s.name}</small></div>`).join('')}</div>
    <h3>バッジ</h3><div class="badges">${badges.map(([n,ok]) => `<span class="${ok?'on':''}">${n}</span>`).join('')}</div>
    <h3>エリア制覇</h3>${Object.entries(areas).sort((a,b) => b[1].size-a[1].size).map(([a,s]) => `<div class="row"><span>${esc(a)}</span><b>${s.size}店</b></div>`).join('') || '<p class="empty">記録にエリアを入れると、ここに並びます。</p>'}
    <h3>経験値の入り方</h3><p class="note">レベルが上がるほど、次のレベルまでに必要な XP は増えます。写真つき記録 +10、初めての店 +20、初めての種類 +15、現地スタンプ +10。写真のない記録と、同じ日の同じ店の2回目は 0 です。</p>`;
}

function setPanel() {
  return `${accountCard()}<button class="btn" id="tofriends">👥 フレンズ</button>
    <h3>データのバックアップ</h3><p class="note">ログインしていない時、記録はこのスマホの中だけに保存されます。クラウドに保存していても、ときどき書き出して保管してください。</p>
    <p class="note">${backupStatus()}<br><span id="persist"></span></p>
    <button class="btn" id="export">バックアップを書き出す</button><label class="btn">バックアップを読み込む<input type="file" id="import" accept="application/json,.json" hidden></label><label class="btn">ファイルの中身を確認<input type="file" id="verify" accept="application/json,.json" hidden></label>
    <h3>クレジット</h3><p class="note">起動時の声: VOICEVOX:春日部つむぎ</p><p class="note">エリア名・住所: © OpenStreetMap contributors</p>`;
}

function renderGal() {
  const el = $('#v-gal');
  el.innerHTML = `<div class="seg">${[['me','わたし'],['buddy','相棒'],['set','設定']].map(([k,n]) => `<button data-tab="${k}" class="${k === meTab ? 'on' : ''}">${n}</button>`).join('')}</div>
    ${({me: mePanel, buddy: buddyPanel, set: setPanel})[meTab]()}`;
  el.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { meTab = b.dataset.tab; renderGal(); el.scrollTop = 0; });
  el.querySelectorAll('[data-shop]').forEach(b => b.onclick = () => shopPage(b.dataset.shop));
  el.querySelectorAll('[data-tech]').forEach(b => b.onclick = () => cutin(TECHS.find(t => t.id === b.dataset.tech)));
  el.querySelectorAll('[data-how]').forEach(b => b.onclick = () => toast(`この技は「${TECHS.find(t => t.id === b.dataset.how).how}」で出るよ✨`));
  el.querySelectorAll('[data-title]').forEach(b => b.onclick = () => { localStorage.setItem(TITLE_KEY, b.dataset.title); renderGal(); });
  if (meTab !== 'set') return;
  navigator.storage?.persisted?.().then(ok => { const s = $('#persist'); if (s) s.textContent = ok ? '自動削除からの保護: オン' : '自動削除からの保護: オフ(ホーム画面に追加して使うと、オンになりやすいです)'; });
  $('#verify').onchange = e => { verifyBackup(e.target.files[0]); e.target.value = ''; };
  $('#export').onclick = exportData;
  $('#account').onclick = () => accountForm();
  $('#tofriends').onclick = () => show('friends');
  $('#import').onchange = e => importData(e.target.files[0]);
}

// 画面いっぱいの演出。タップで飛ばせる。入力画面が開いている時はその中に出す
// コマを横に並べた画像を順に表示する
const sprite = (file, cls='') => `<i class="sprite ${cls}" style="background-image:url(${file})"></i>`;
function cutin({id, name, line, head = 'そば技', kind = ''}) {
  return new Promise(done => {
    const host = $('#dlg').open ? $('#dlg') : document.body, p = progress(visits);
    const el = document.createElement('button');
    el.type = 'button'; el.className = `cutin ${kind}`;
    el.innerHTML = `<i class="rays"></i>${kind === 'rankup' ? '' : sprite(id === 'tempura' ? 'fx_tempura.webp' : 'fx_burst.webp', 'fx')}<small>${head}</small><b>${esc(name)}</b>${kind === 'rankup' ? sprite(galFile(p.stage, 'rankup.webp'), 'dancer') : `<img src="${galFile(p.stage, 'high.webp')}" alt="">`}<span>${esc(line)}</span>`;
    const end = () => { if (!el.isConnected) return; clearTimeout(timer); el.remove(); done(); };
    host.append(el);
    const timer = setTimeout(end, 2200);
    el.onclick = end;
  });
}

// 記録した直後に出す技と昇段。技は1つだけ(初めての技を優先)
async function celebrate(id, rankBefore) {
  const got = techniques(visits), used = TECHS.filter(t => got[t.id].includes(id));
  const tech = used.find(t => got[t.id].length === 1) || used[0];
  if (tech) await cutin({...tech, head: got[tech.id].length === 1 ? '新しいそば技！' : 'そば技'});
  const r = sobaRank(visits);
  if (r.i > rankBefore) await cutin({name: r.name, head: '昇段', kind: 'rankup', line: '待って、ガチで天才じゃん😭✨'});
}

// 秋(9〜11月)に一度だけ、ギャルが新そばを知らせる
function seasonNews() {
  const month = +today().slice(5,7), y = today().slice(0,4), d = $('#dlg');
  if (month < 9 || month > 11 || d.open || localStorage.getItem('soba-shinsoba') === y) return;
  localStorage.setItem('soba-shinsoba', y);
  const p = progress(visits);
  d.oncancel = null;
  d.innerHTML = `<div class="evolved">${gal(p.stage, p.branch, 140)}<h2>新そばの季節きたよ〜！🌾✨</h2><p>秋の新そばは香りがヤバいの。今のうちに食べ行こ？</p>
    <button class="btn primary" id="gowish">行きたいを見る</button><button class="btn" id="ok">りょ〜</button></div>`;
  d.showModal();
  $('#ok').onclick = () => d.close();
  $('#gowish').onclick = () => { d.close(); show('wish'); };
}
