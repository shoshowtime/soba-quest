/* ---------- フレンズ ----------
   友達に見えるのは「フレンドに見せる」にした記録だけ。何を渡すかはサーバー側の関数で決まる。 */
let friendData = {code:'', friends:[], feed:[], recs:[]}, friendOpen = '';

const rest = async (path, opts = {}) => {
  const res = await api('/rest/v1/' + path, {...opts, token: await token()});
  const text = await res.text();
  return text ? JSON.parse(text) : null;
};
const rpc = (name, body = {}) => rest('rpc/' + name, {method:'POST', body});
const shareDefault = () => localStorage.getItem('soba-share') === '1';
const friendName = id => friendData.friends.find(f => f.id === id)?.username || '友達';

async function loadFriends() {
  const uid = session().uid;
  const [profile, friends, feed, recs] = await Promise.all([
    rest(`sobassho_profiles?select=friend_code&owner_id=eq.${uid}`), rpc('sobassho_friends_list'), rpc('sobassho_feed'),
    rest(`sobassho_recs?select=id,from_id,shop,data,created&to_id=eq.${uid}&order=created.desc&limit=50`),
  ]);
  friendData = {code: profile[0]?.friend_code || '', friends, feed, recs};
}

const friendScore = d => d.scores ? (AXES.reduce((n,[k]) => n + (+d.scores[k] || 0), 0) / AXES.length).toFixed(1) : '';
const spot = d => d && Number.isFinite(d.loc?.lat) && Number.isFinite(d.loc?.lng) ? {lat: d.loc.lat, lng: d.loc.lng} : null;
// 友達から届いた内容は、決まった項目だけを文字として表示する
function friendCard(row, i, withName) {
  const d = row.data, score = friendScore(d), photo = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(d.photo || '') ? d.photo : '';
  return `<div class="friendcard">${photo ? `<img src="${photo}" alt="">` : ''}<div class="grow">
    ${withName ? `<small>👤 ${esc(row.username)}</small>` : ''}<b>${esc(d.shop)}${d.branch ? ' ' + esc(d.branch) : ''}</b>
    <small>${esc(d.date)}${d.menu ? '・' + esc(d.menu) : ''}${score ? `・★${score}` : ''}</small>
    ${d.memo ? `<p>${esc(d.memo)}</p>` : ''}
    <button class="btn small" data-wish="${i}">行きたいに追加</button>
    <a class="btn small" href="${tabelog(`${d.shop || ''} ${d.branch || ''}`.trim())}" target="_blank" rel="noopener">食べログ</a></div></div>`;
}

async function addWish(name, loc, note) {
  if (wishes.some(w => norm(w.name) === norm(name))) return toast('もう「行きたい」に入ってるよ📍');
  await tx('wishes','readwrite', s => s.put({id:uid(), created:Date.now(), name, url:'', note, loc}));
  await refresh();
  toast('「行きたい」に追加したよ📍');
}

const listHtml = () => {
  const accepted = friendData.friends.filter(f => f.accepted), waiting = friendData.friends.filter(f => !f.accepted);
  const shown = friendData.feed.map((r,i) => [r,i]).filter(([r]) => !friendOpen || r.owner_id === friendOpen);
  return `${waiting.map(f => `<div class="row"><span>${esc(f.username)}${f.incoming ? ' さんから申請' : ' さんに申請中'}</span><span>${f.incoming ? `<button class="btn small primary" data-accept="${esc(f.id)}">承認</button>` : ''}<button class="btn small" data-remove="${esc(f.id)}">${f.incoming ? '断る' : '取消'}</button></span></div>`).join('')}
    ${friendData.recs.length ? `<h3>💌 届いたおすすめ</h3>${friendData.recs.map((r,i) => `<div class="friendcard"><div class="grow"><small>👤 ${esc(friendName(r.from_id))}</small><b>${esc(r.shop)}</b>
      ${r.data.score ? `<small>★${esc(r.data.score)}</small>` : ''}${r.data.comment ? `<p>${esc(r.data.comment)}</p>` : ''}
      <button class="btn small" data-recwish="${i}">行きたいに追加</button><button class="btn small" data-recdel="${esc(r.id)}">消す</button></div></div>`).join('')}` : ''}
    <h3>フレンド ${accepted.length}人</h3>
    ${accepted.length ? `<div class="friendchips"><button data-who="" class="${friendOpen ? '' : 'on'}">みんな</button>${accepted.map(f => `<button data-who="${esc(f.id)}" class="${friendOpen === f.id ? 'on' : ''}">${esc(f.username)}</button>`).join('')}</div>` : '<p class="empty">友達のコードを入れて、申請してみてね。</p>'}
    ${friendOpen ? `<p class="note">${new Set(shown.map(([r]) => r.data.shop)).size}店 / ${shown.length}件 <button class="btn small" data-remove="${esc(friendOpen)}">フレンドをやめる</button></p>` : ''}
    ${shown.map(([r,i]) => friendCard(r, i, !friendOpen)).join('') || (accepted.length ? '<p class="empty">まだ公開された記録がありません。</p>' : '')}`;
};

function paintFriends() {
  const el = $('#friendlist');
  if (!el) return;
  el.innerHTML = listHtml();
  $('#mycode').textContent = friendData.code || '—';
  el.querySelectorAll('[data-who]').forEach(b => b.onclick = () => { friendOpen = b.dataset.who; paintFriends(); });
  el.querySelectorAll('[data-wish]').forEach(b => b.onclick = () => { const r = friendData.feed[+b.dataset.wish]; addWish(r.data.shop, spot(r.data), `${r.username}のおすすめ`); });
  el.querySelectorAll('[data-recwish]').forEach(b => b.onclick = () => { const r = friendData.recs[+b.dataset.recwish]; addWish(r.shop, spot(r.data), `${friendName(r.from_id)}のおすすめ`); });
  el.querySelectorAll('[data-recdel]').forEach(b => b.onclick = () => friendAction(() => rest(`sobassho_recs?id=eq.${encodeURIComponent(b.dataset.recdel)}`, {method:'DELETE'})));
  el.querySelectorAll('[data-accept]').forEach(b => b.onclick = () => friendAction(() => rpc('sobassho_accept', {other: b.dataset.accept})));
  el.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => { if (confirm('このフレンドとのつながりを消しますか？')) friendAction(async () => { await rpc('sobassho_remove', {other: b.dataset.remove}); friendOpen = ''; }); });
}
async function friendAction(fn) {
  try { await fn(); await loadFriends(); paintFriends(); }
  catch (e) { console.warn('friends', e); toast('うまくいきませんでした。電波を確認して、もう一度お願いします。'); }
}

function renderFriends() {
  const box = $('#v-friends');
  if (!session() || !userName()) {
    box.innerHTML = `<h2>フレンズ</h2><p class="note">フレンズ機能は、ユーザーネームを決めてログインすると使えます。</p><button class="btn primary" id="flogin">ログイン・名前の設定</button>`;
    $('#flogin').onclick = () => accountForm();
    return;
  }
  // 画面を作り直すと入力中の文字が消えるので、外枠がある時は一覧だけ描き直す
  if (!$('#friendlist')) {
    box.innerHTML = `<h2>フレンズ</h2>
      <div class="account"><div class="grow"><small>あなたのフレンドコード</small><b id="mycode">—</b></div><button class="btn small" id="sendcode">コードを送る</button></div>
      <form id="addfriend" class="addfriend"><input name="code" placeholder="友達のコード" maxlength="12" autocapitalize="off" autocomplete="off" required><button class="btn primary small">申請する</button></form>
      <label class="check"><input type="checkbox" id="sharedef"> 新しい記録は、はじめからフレンドに見せる</label>
      <button class="btn small" id="shareall">今までの記録もまとめて見せる</button>
      <div id="friendlist"><p class="empty">読み込み中…</p></div>`;
    $('#sendcode').onclick = () => friendData.code && shareText(`そばっしょ！でフレンドになろう🍜 コード: ${friendData.code}`);
    $('#addfriend').onsubmit = e => {
      e.preventDefault();
      const code = e.target.code.value.trim().toLowerCase();
      friendAction(async () => {
        const result = await rpc('sobassho_add_friend', {code});
        toast({sent:'申請を送ったよ！', accepted:'フレンドになったよ🎉', already:'もう申請してるか、フレンドだよ。', self:'それは自分のコードだよ。', notfound:'そのコードは見つかりませんでした。'}[result] || '送りました。');
        if (result === 'sent' || result === 'accepted') e.target.reset();
      });
    };
    $('#sharedef').checked = shareDefault();
    $('#sharedef').onchange = e => localStorage.setItem('soba-share', e.target.checked ? '1' : '0');
    $('#shareall').onclick = async () => {
      const list = (await tx('visits','readonly', s => s.getAll())).filter(v => v.visibility !== 'public');
      if (!list.length) return toast('すべての記録がフレンドに見える状態です。');
      if (!confirm(`${list.length}件の記録を、フレンドに見えるようにします。\n写真1枚、店名、点数、感想、店の場所が見えます。よろしいですか？`)) return;
      await txAll(store => list.forEach(v => store('visits').put({...v, visibility:'public', updated: Date.now()})));
      await reload(); await sync(); friendAction(async () => {});
      toast(`${list.length}件をフレンドに見えるようにしました。`);
    };
  }
  paintFriends();
  friendAction(async () => { await saveName(userName()); });
}

async function shareText(text) {
  if (navigator.share) { try { await navigator.share({text}); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text); toast('コピーしたよ📋 LINEなどに貼ってね。'); }
  catch { prompt('コピーして送ってね', text); }
}

// お店のページから: フレンドに送るか、ほかのアプリで送る
async function recommend(key) {
  const d = $('#dlg'), r = shopList().find(x => x.key === key);
  if (!r) return;
  let friends = [];
  if (session()) try { await loadFriends(); friends = friendData.friends.filter(f => f.accepted); } catch {}
  const score = r.score === '—' ? '' : r.score;
  d.innerHTML = `<form id="rec"><h2>おすすめを送る</h2><p><b>${esc(r.shop)}</b>${score ? ` ★${score}` : ''}</p>
    <label>ひとこと<textarea name="comment" maxlength="200" placeholder="ここのつゆ、ガチでヤバい"></textarea></label>
    ${friends.length ? `<p class="note">送るフレンド</p>${friends.map(f => `<label class="check"><input type="checkbox" name="to" value="${esc(f.id)}"> ${esc(f.username)}</label>`).join('')}` : '<p class="note">アプリ内で送れるフレンドは、まだいません。</p>'}
    <div class="actions"><button type="button" class="btn" id="back">戻る</button><button type="button" class="btn" id="outside">LINEなどで送る</button>${friends.length ? '<button class="btn primary">フレンドに送る</button>' : ''}</div></form>`;
  if (!d.open) d.showModal();
  d.oncancel = null;
  const f = $('#rec');
  $('#back').onclick = () => shopPage(key);
  $('#outside').onclick = () => shareText([`${r.shop}${score ? ` ★${score}` : ''}`, f.comment.value.trim(), tabelog(`${r.latest.shop} ${r.latest.branch || ''}`.trim()), '#そばっしょ'].filter(Boolean).join('\n'));
  f.onsubmit = async e => {
    e.preventDefault();
    const to = new FormData(f).getAll('to');
    if (!to.length) return toast('送るフレンドを選んでね。');
    const data = {comment: f.comment.value.trim(), score, loc: r.loc ? {lat: r.loc.lat, lng: r.loc.lng} : null};
    try { await rest('sobassho_recs', {method:'POST', body: to.map(id => ({from_id: session().uid, to_id: id, shop: r.shop.slice(0, 100), data}))}); }
    catch { return toast('送れませんでした。もう一度お願いします。'); }
    toast('おすすめを送ったよ💌');
    shopPage(key);
  };
}
