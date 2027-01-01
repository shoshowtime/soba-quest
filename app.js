// そばをあげる演出・バックアップ・起動
// 読み込む順番が大事なので、index.html の script の並びを変えないこと
/* ---------- そばをあげる演出 ---------- */
function feed(before, after, note, undo, intro) {
  const d = $('#dlg'), gain = after.xp - before.xp, evolves = after.stage > before.stage, timers = [];
  const pct = p => p.next ? Math.round((p.xp - STAGES[p.stage].xp) / (p.next.xp - STAGES[p.stage].xp) * 100) : 100;
  d.innerHTML = `<div class="feed"><div class="yard"><div id="who">${gal(before.stage, before.branch, 160)}</div><div id="fx"></div></div>
    <h2 id="say" aria-live="polite">え、そばくれんの！？神〜🍜✨</h2><div class="xp"><i id="gauge" style="width:${pct(before)}%"></i></div>
    <p class="note" id="sub">Lv.${before.level} ${esc(galName(before))}</p><button class="btn primary" id="ok">とじる</button><button class="btn small" id="undo">この記録を取り消す</button></div>`;
  d.showModal(); d.scrollTop = 0;
  const stop = () => timers.forEach(clearTimeout);
  d.oncancel = stop;
  $('#ok').onclick = () => { stop(); d.close(); offerAccount(); };
  $('#undo').onclick = async () => { if (!confirm('いま保存した記録を取り消しますか？')) return; stop(); await undo(); d.close(); toast('取り消しました。'); };
  const quick = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const at = (ms, fn) => quick ? fn() : timers.push(setTimeout(fn, ms));
  const who = $('#who');
  // 技のカットインが終わってから、そばを食べる
  const eat = () => {
  if (!who.isConnected || !d.open) return;
  at(1000, () => { who.innerHTML = sprite(galFile(before.stage, 'slurp.webp'), 'eating'); $('#say').textContent = 'ずずっ…ずずずっ！！🤤'; });
  at(2600, () => {
    who.innerHTML = gal(before.stage, before.branch, 160); dance(who, before.stage, 160);
    $('#say').textContent = 'んんん〜っ！！うますぎて滅🥹 まじ優勝💕';
    $('#fx').innerHTML = gain > 0 ? `<b class="gain">+${gain} XP</b>` : '';
    $('#gauge').style.width = (evolves ? 100 : pct(after)) + '%';
    $('#sub').textContent = gain > 0 ? `経験値もらえて超あげぽよ📈✨ +${gain} XP` : note || '経験値は、写真つきの記録で入ります(同じ店は1日1回)。';
    if (gain > 0 && note) $('#sub').textContent += ' ' + note;
  });
  if (evolves) {
    at(4200, () => { $('.yard').classList.add('flash'); $('#say').textContent = 'え、待って待って！？うち光ってね！？😳💫'; });
    at(5400, () => {
      $('.yard').classList.remove('flash'); who.dataset.play = '0'; who.innerHTML = sprite(galFile(after.stage, 'rankup.webp'), 'eating');
      $('#say').textContent = 'やばやばやば！！進化したんだけど〜🥹✨';
      $('#gauge').style.width = pct(after) + '%';
      $('#sub').textContent = `Lv.${after.level} ${galName(after)}`;
    });
  }
  };
  Promise.resolve(intro?.()).then(eat);
}

/* ---------- バックアップ ---------- */
const lastExport = () => +localStorage.getItem('lastExport') || 0;
function backupStatus() {
  const t = lastExport(), pending = visits.filter(v => (v.updated || v.created) > t).length;
  return `${t ? `最後の書き出し: ${new Date(t).toLocaleDateString('ja-JP')}` : 'まだ書き出していません'}${pending ? `・その後の未保存 ${pending}件` : ''}`;
}
async function exportData() {
  const started = Date.now();
  // 写真が多くても一度に大きな文字列を作らないように、1件ずつ組み立てる
  const parts = ['{"app":"soba-quest","version":2,"visits":['];
  let count = 0;
  for (const [i, v] of visits.entries()) {
    const {label, place, photoCount, ...rest} = v, photos = await fullPhotos(v);
    count += photos.length;
    parts.push((i ? ',' : '') + JSON.stringify({...rest, photos}));
  }
  parts.push('],"wishes":' + JSON.stringify(wishes) + '}');
  download(new Blob(parts, {type:'application/json'}), `soba-backup-${today()}.json`);
  localStorage.setItem('lastExport', started);
  renderGal();
  toast(`記録${visits.length}件・写真${count}枚を書き出しました。`);
}
async function readBackup(file) {
  const data = JSON.parse(await file.text());
  const okLoc = l => l == null || (Number.isFinite(l.lat) && Number.isFinite(l.lng));
  const okImg = p => typeof p === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p);
  const okV = v => v && typeof v.id === 'string' && v.id !== 'draft' && typeof v.shop === 'string' && /^\d{4}-\d\d-\d\d$/.test(v.date)
    && (v.scores === null || AXES.every(([k]) => Number.isFinite(v.scores?.[k]))) && (!v.photo || okImg(v.photo)) && (v.tags == null || (Array.isArray(v.tags) && v.tags.every(t => typeof t === 'string'))) && (v.photos == null || (Array.isArray(v.photos) && v.photos.every(okImg))) && okLoc(v.loc);
  const okW = w => w && typeof w.id === 'string' && typeof w.name === 'string' && okLoc(w.loc);
  if (data.app !== 'soba-quest' || !data.visits.every(okV) || !data.wishes.every(okW)) throw new Error('format');
  return data;
}
async function verifyBackup(file) {
  if (!file) return;
  try {
    const data = await readBackup(file), dates = data.visits.map(v => v.date).sort();
    const count = data.visits.reduce((n,v) => n + (v.photos?.length || (v.photo ? 1 : 0)), 0);
    alert(`このファイルは読み込める形式です。\n記録 ${data.visits.length}件・写真 ${count}枚・行きたい店 ${data.wishes.length}件${dates.length ? `\n期間 ${dates[0]} 〜 ${dates.at(-1)}` : ''}\n(何も読み込んでいません)`);
  } catch { toast('このファイルは、そばっしょ！のバックアップとして読めません。'); }
}
// 読み込み: 端末のほうが新しい(または同じ)記録は残す。確認してから、まとめて書き込む
async function importData(file) {
  if (!file) return;
  let data;
  try { data = await readBackup(file); } catch { return toast('このファイルは読み込めませんでした。'); }
  const time = x => x.updated || x.created || 0, mine = new Map(visits.map(v => [v.id, v])), wished = new Map(wishes.map(w => [w.id, w]));
  const add = data.visits.filter(v => !mine.has(v.id)), newer = data.visits.filter(v => mine.has(v.id) && time(v) > time(mine.get(v.id)));
  const addW = data.wishes.filter(w => !wished.has(w.id)), newW = data.wishes.filter(w => wished.has(w.id) && time(w) > time(wished.get(w.id))), kept = data.visits.length - add.length - newer.length;
  if (!add.length && !newer.length && !addW.length && !newW.length) return toast('新しく読み込むものはありません。今の記録はそのままです。');
  if (!confirm(`バックアップを読み込みます。\n追加する記録 ${add.length}件\n新しい内容に置き換える記録 ${newer.length}件\n今の内容を残す記録 ${kept}件\n追加する行きたい店 ${addW.length}件\n新しい内容に置き換える行きたい店 ${newW.length}件\n\nよろしいですか？`)) return;
  try {
    const rows = [];
    for (const v of [...add, ...newer]) {
      const {photos, ...rest} = v, list = photos || (v.photo ? [v.photo] : []);
      rows.push({list, rec: {...rest, photo: list[0] ? await thumbnail(list[0]) : '', photoCount: list.length}});
    }
    await txAll(store => {
      rows.forEach(({list, rec}) => { store('visits').put(rec); store('photos').put(photoRow(rec.id, list)); });
      [...addW, ...newW].forEach(w => store('wishes').put(w));
    });
    await refresh(); toast(`記録${rows.length}件・行きたい店${addW.length + newW.length}件を読み込みました。`);
  } catch { toast('読み込めませんでした。今の記録は変わっていません。'); }
}

/* ---------- 起動 ---------- */
function show(name) {
  view = name;
  document.querySelectorAll('.view').forEach(s => s.hidden = s.id !== 'v-' + name);
  document.querySelectorAll('nav [data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === name));
  $('#galbtn')?.classList.toggle('on', name === 'gal');
  ({book: renderBook, gal: renderGal, rank: renderRank, wish: renderWish, friends: renderFriends, map: () => {}})[name]();
}
async function refresh() { await reload(); renderHud(); me?.setHtml(meHtml()); pins(); noLocButton(); show(view); syncSoon(); locateShops(); fillAreas(); }

(async () => {
  const intro = splash();
  try { db = await open(); }
  catch { document.body.textContent = 'このブラウザでは記録を保存できません。通常モードの Chrome で開いてください。'; return; }
  await checkBlobs(); await migrate(); await reload(); renderHud(); noLocButton(); initMap().then(() => { locateShops(); refreshGoogleLocs(); fillAreas(); });
  navigator.storage?.persist?.();
  setTimeout(() => blobifyPhotos().catch(() => {}), 5000);
  document.querySelectorAll('nav [data-v]').forEach(b => b.onclick = () => show(b.dataset.v));
  $('#add').onclick = () => visitForm();
  $('#locate').onclick = () => locate(true);
  $('#ask').onclick = () => askGal(false);
  $('#list').onclick = scoreList;
  $('#noloc').onclick = noLocList;
  $('#friends').onclick = () => show('friends');
  // インスタなどから「共有」で受け取る
  const q = new URLSearchParams(location.search);
  const shared = [q.get('url'), q.get('text'), q.get('title')].filter(Boolean).join(' ');
  if (shared) {
    const url = shared.match(/https?:\/\/\S+/)?.[0] || '';
    history.replaceState(null, '', location.pathname);
    show('wish'); wishForm(null, {name: q.get('title') || '', url});
  }
  intro.then(startCloud).finally(seasonNews);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
