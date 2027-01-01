/* ---------- アカウントとクラウド保存(Supabase) ----------
   記録はまずこのスマホに保存し、ログインしている時だけクラウドと合わせる。
   下の鍵は公開用。だれの記録かはサーバー側の設定(本人だけ)で守る。 */
const CLOUD = {
  url: 'https://mfmzqysxgocfljmznpbk.supabase.co',
  key: 'sb_publishable_NwyqFLoH91MR25cdkeCnNA_qLK85cf6',
};
const KINDS = {visit:'visits', wish:'wishes'};
const session = () => { try { return JSON.parse(localStorage.getItem('soba-session')); } catch { return null; } };
const keepSession = s => s ? localStorage.setItem('soba-session', JSON.stringify(s)) : localStorage.removeItem('soba-session');
const userName = () => localStorage.getItem('soba-name') || '';
let syncState = '', syncing = null, again = false, syncTimer, syncedAt = 0;

async function api(path, {method='GET', body, token, headers={}, raw} = {}) {
  const res = await fetch(CLOUD.url + path, {method, body: raw || body === undefined ? raw : JSON.stringify(body),
    headers: {apikey: CLOUD.key, ...(token ? {Authorization: 'Bearer ' + token} : {}), ...(body !== undefined ? {'Content-Type':'application/json'} : {}), ...headers}});
  if (!res.ok) {
    const info = await res.json().catch(() => ({}));
    throw Object.assign(new Error(info.msg || info.message || info.error_description || res.status), {status: res.status, code: info.error_code});
  }
  return res;
}
const toSession = d => ({access: d.access_token, refresh: d.refresh_token, exp: Date.now() + d.expires_in*1000, uid: d.user.id, email: d.user.email});
async function token() {
  let s = session();
  if (!s) throw new Error('login');
  if (Date.now() < s.exp - 60000) return s.access;
  try {
    s = toSession(await (await api('/auth/v1/token?grant_type=refresh_token', {method:'POST', body:{refresh_token: s.refresh}})).json());
  } catch (e) {
    if (e.status === 400 || e.status === 401) { keepSession(null); throw new Error('login'); }
    throw e;
  }
  keepSession(s);
  return s.access;
}
async function login(email, password) {
  keepSession(toSession(await (await api('/auth/v1/token?grant_type=password', {method:'POST', body:{email, password}})).json()));
  const uid = session().uid;
  if (await otherOwner(uid)) {
    if (!confirm('このスマホには、別のアカウントで保存した記録があります。\n\nOK: この記録を、今ログインするアカウントにも保存する\nキャンセル: ログインをやめる')) { await logout(); throw Object.assign(new Error('other'), {code:'other_owner'}); }
    localStorage.setItem('soba-move', uid);
  }
  const t = await token();
  const row = (await (await api('/rest/v1/sobassho_profiles?select=username', {token: t})).json())[0];
  if (row) localStorage.setItem('soba-name', row.username);
  else if (userName()) await saveName(userName());
}
const sendReset = email => api('/auth/v1/recover?redirect_to=' + encodeURIComponent(location.origin + location.pathname), {method:'POST', body:{email}});
async function logout() {
  try { await api('/auth/v1/logout?scope=local', {method:'POST', token: await token()}); } catch {}
  keepSession(null); syncState = '';
}
async function saveName(name) {
  name ? localStorage.setItem('soba-name', name) : localStorage.removeItem('soba-name');
  const s = session();
  if (s && name) await api('/rest/v1/sobassho_profiles?on_conflict=owner_id', {method:'POST', token: await token(), body:{owner_id: s.uid, username: name}, headers:{Prefer:'resolution=merge-duplicates'}});
}

/* ---------- 同期 ---------- */
// このスマホの記録が、別のアカウントで保存されたものかどうか
async function otherOwner(uid) {
  const saved = await tx('photos','readonly', s => s.get('sync'));
  if (!saved?.user || saved.user === uid || localStorage.getItem('soba-move') === uid) return false;
  for (const store of ['visits','wishes']) if ((await tx(store,'readonly', s => s.getAll())).length) return true;
  return false;
}
// 2台で同じ記録を直した時は、古いほうも別の記録として残す(同じ内容なら何度作っても1件)
async function keepCopy(rec, list) {
  const {photoSig: _sig, photoDir: _dir, ...rest} = rec;
  const copy = {...rest, id: `${rest.id}-c${print(rest).split('.')[1]}`, updated: Date.now(), visibility: 'private', memo: `【別の端末で直した版】${rest.memo ? '\n' + rest.memo : ''}`};
  await txAll(st => { st('visits').put(copy); st('photos').put({id: copy.id, list}); });
}
// 中身の指紋。前回合わせた時から変わったかを調べる
const digest = text => { let a = 2166136261, b = 5381; for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = (Math.imul(b, 33) + c) | 0; } return `${text.length}.${a >>> 0}.${b >>> 0}`; };
const sorted = x => Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, sorted(x[k])])) : x;
const print = rec => digest(JSON.stringify(sorted(rec)));
const photoSig = list => digest(list.join('|'));
const folder = (uid, id) => `${uid}/sobassho/${encodeURIComponent(id)}`;

const photoFile = (uid, id, i, dir) => `${folder(uid, id)}/${dir ? dir + '_' : ''}${i}.jpg`;
async function pushPhotos(uid, id, list, dir) {
  for (const [i, url] of list.entries()) {
    const blob = await (await fetch(url)).blob();
    await api(`/storage/v1/object/photos/${photoFile(uid, id, i, dir)}`, {method:'POST', token: await token(), raw: blob, headers:{'Content-Type': blob.type || 'image/jpeg', 'x-upsert':'true'}});
  }
}
async function dropPhotos(uid, id, count, dir) {
  for (let i = 0; i < count; i++) {
    try { await api(`/storage/v1/object/photos/${photoFile(uid, id, i, dir)}`, {method:'DELETE', token: await token()}); }
    catch (e) { if (![400, 404].includes(e.status)) throw e; }
  }
}
async function pullPhotos(uid, id, count, dir) {
  const list = [];
  for (let i = 0; i < count; i++) {
    const blob = await (await api(`/storage/v1/object/authenticated/photos/${photoFile(uid, id, i, dir)}?v=${Date.now()}`, {token: await token()})).blob();
    list.push(await new Promise((ok, ng) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ng(r.error); r.readAsDataURL(blob); }));
  }
  return list;
}

// 返り値: このスマホの記録が変わったら true
async function syncOnce() {
  const uid = session().uid;
  if (await otherOwner(uid)) throw new Error('other');
  const saved = await tx('photos','readonly', s => s.get('sync'));
  const done = saved?.user === uid ? saved.items : {};
  const keep = () => tx('photos','readwrite', s => s.put({id:'sync', user: uid, items: done}));

  const remote = new Map();
  for (let from = 0; ; from += 1000) {
    const rows = await (await api(`/rest/v1/sobassho_records?select=kind,id,deleted,updated_at&order=kind,id&limit=1000&offset=${from}`, {token: await token()})).json();
    rows.forEach(r => remote.set(`${r.kind}:${r.id}`, r));
    if (rows.length < 1000) break;
  }
  const local = new Map();
  for (const [kind, store] of Object.entries(KINDS))
    for (const rec of await tx(store,'readonly', s => s.getAll())) local.set(`${kind}:${rec.id}`, rec);

  // 新しい端末などで記録を取り戻す間は、ロード画面を出す
  if (!local.size && [...remote.values()].some(r => !r.deleted)) loading(true);

  let changed = false;
  for (const key of new Set([...remote.keys(), ...local.keys(), ...Object.keys(done)])) {
    const [kind, ...rest] = key.split(':'), id = rest.join(':'), store = KINDS[kind];
    const mine = local.get(key), theirs = remote.get(key), last = done[key];
    const myPrint = mine && print(mine);
    const mineChanged = last ? myPrint !== last.h : !!mine;
    const theirsChanged = theirs ? theirs.updated_at !== last?.t : false;
    const getData = async () => (await (await api(`/rest/v1/sobassho_records?select=data&kind=eq.${kind}&id=eq.${encodeURIComponent(id)}`, {token: await token()})).json())[0]?.data;

    let push = false, pull = false;
    if (mine && !theirs) push = true;
    else if (!mine && theirs) {
      if (theirs.deleted) { delete done[key]; continue; }
      if (last && !theirsChanged) push = true; else pull = true; // このスマホで消した / 向こうで増えた
    } else if (mine && theirs) {
      if (!last) {
        const time = x => x?.updated || x?.created || 0;
        if (theirs.deleted || time(await getData()) > time(mine)) pull = true; else push = true;
      } else if (mineChanged && theirsChanged && !theirs.deleted) {
        const data = await getData(), {photoSig: sig, photoDir: dir, ...other} = data;
        const list = kind === 'visit' ? (await tx('photos','readonly', s => s.get(id)))?.list || [] : [];
        const samePhotos = kind !== 'visit' || photoSig(list) === sig;
        if (print(other) === myPrint && samePhotos) push = true;
        else {
          const time = x => x.updated || x.created || 0, theirsNewer = time(data) > time(mine);
          const body = ({loc: _l, address: _a, updated: _u, ...x}) => print(x);
          if (kind === 'visit' && !(samePhotos && body(other) === body(mine))) {
            await keepCopy(theirsNewer ? mine : data, theirsNewer || samePhotos ? list : await pullPhotos(uid, id, data.photoCount || 0, dir));
            again = changed = true;
          }
          if (theirsNewer) pull = true; else push = true;
        }
      } else if (mineChanged) push = true;
      else if (theirsChanged) pull = true;
    } else { delete done[key]; continue; }

    if (push) {
      const t = Date.now();
      let p = last?.p, n = last?.n || 0, dir = last?.d || '', old = null;
      if (kind === 'visit' && mine) {
        const list = (await tx('photos','readonly', s => s.get(id)))?.list || [];
        if (photoSig(list) !== p) {
          old = {n, dir}; p = photoSig(list); dir = p.split('.').join('-'); n = list.length;
          await pushPhotos(uid, id, list, dir);
        }
      }
      await api('/rest/v1/sobassho_records?on_conflict=owner_id,kind,id', {method:'POST', token: await token(), headers:{Prefer:'resolution=merge-duplicates'},
        body:{owner_id: uid, kind, id, data: mine ? {...mine, ...(p ? {photoSig: p, photoDir: dir} : {})} : {}, deleted: !mine, updated_at: t}});
      if (mine) done[key] = {h: myPrint, t, p, n, d: dir};
      else { await dropPhotos(uid, id, n, dir); delete done[key]; }
      if (old?.n && old.dir !== dir) await dropPhotos(uid, id, old.n, old.dir).catch(e => console.warn('old photos', e));
    } else if (pull) {
      const data = theirs.deleted ? null : await getData();
      let list = null, sig, dir;
      if (data && kind === 'visit') {
        sig = data.photoSig; dir = data.photoDir || ''; delete data.photoSig; delete data.photoDir;
        const have = (await tx('photos','readonly', s => s.get(id)))?.list;
        if (!have || photoSig(have) !== sig) list = await pullPhotos(uid, id, data.photoCount || 0, dir);
      }
      // 通信している間にこのスマホで書き換えた記録は、次の回に回す
      const now = await tx(store,'readonly', s => s.get(id));
      if ((now && print(now)) !== myPrint) { again = true; continue; }
      await txAll(st => {
        if (!data) { st(store).delete(id); if (kind === 'visit') st('photos').delete(id); return; }
        st(store).put(data); if (list) st('photos').put({id, list});
      });
      if (data) done[key] = {h: print(data), t: theirs.updated_at, p: sig, n: data.photoCount || 0, d: dir};
      else delete done[key];
      changed = true;
    } else continue;
    await keep(); // 途中で切れても、済んだ分はやり直さない
  }
  await keep();
  localStorage.removeItem('soba-move');
  return changed;
}

function sync() {
  if (!session()) return Promise.resolve();
  if (syncing) { again = true; return syncing; }
  syncing = (async () => {
    let changed = false;
    try {
      setSync('保存中…');
      do { again = false; changed = await syncOnce() || changed; } while (again);
      syncedAt = Date.now();
      setSync(`クラウドに保存済み(${new Date().toLocaleTimeString('ja-JP', {hour:'2-digit', minute:'2-digit'})})`);
    } catch (e) {
      console.warn('sync', e);
      setSync(e.message === 'login' ? 'ログインし直してください。' : e.message === 'other' ? '別のアカウントの記録があるため、保存を止めています。ログアウトして、ログインし直してください。' : 'クラウドに保存できませんでした。記録はこのスマホに残っています。');
    } finally { syncing = null; loading(false); }
    if (changed) await refresh();
  })();
  return syncing;
}
const syncSoon = () => { if (!session()) return; clearTimeout(syncTimer); syncTimer = setTimeout(sync, 1500); };
function setSync(text) { syncState = text; const el = $('#syncstate'); if (el) el.textContent = text; }

/* ---------- 画面 ---------- */
const accountCard = () => {
  const s = session();
  return `<div class="account"><div class="grow"><b>${userName() ? esc(userName()) : 'ユーザーネーム未設定'}</b>
    <small>${s ? esc(s.email) : 'ログインしていません(記録はこのスマホだけ)'}</small><small id="syncstate">${s ? esc(syncState) : ''}</small></div>
    <button class="btn small" id="account">${s ? '設定' : 'ログイン'}</button></div>`;
};

const loginError = e => e.code === 'other_owner' ? 'ログインをやめました。このスマホの記録は、元のアカウントのままです。'
  : e.code === 'invalid_credentials' || /invalid login/i.test(e.message) ? 'メールアドレスかパスワードが違います。'
  : e.code === 'email_not_confirmed' ? 'メールの確認がまだです。届いたメールのリンクを押してください。'
  : e.status === 429 ? '短い時間に何度も試したため、少し待ってからもう一度お願いします。'
  : 'つながりませんでした。電波を確認して、もう一度お願いします。';

function accountForm(lead = '') {
  const d = $('#dlg'), s = session();
  d.oncancel = null;
  d.innerHTML = `<form id="acc">${xClose('accclose')}<h2>アカウント</h2>${lead ? `<p class="lead">${esc(lead)}</p>` : ''}
    <label>ユーザーネーム<input name="username" maxlength="20" value="${esc(userName())}" placeholder="ギャルに呼んでほしい名前" autocomplete="nickname"></label>
    ${s ? `<p class="note">${esc(s.email)} でログイン中</p><button type="button" class="btn" id="now">今すぐ保存する</button><button type="button" class="btn" id="out">ログアウト</button>`
      : `<p class="note">ログインすると、記録と写真がクラウドにも保存されます。見られるのは自分だけです。</p>
    <label>メールアドレス<input name="email" type="email" autocomplete="username"></label>
    <label>パスワード<input name="password" type="password" autocomplete="current-password"></label>
    <button type="button" class="btn" id="reset">パスワードを忘れた・決め直す</button>`}
    <p class="note" id="accmsg" role="alert"></p>
    <div class="actions"><button class="btn primary">${s ? '名前を保存' : '保存・ログイン'}</button></div></form>`;
  const f = $('#acc'), msg = t => { $('#accmsg').textContent = t; };
  const done = async () => { d.close(); $('#v-friends').innerHTML = ''; await refresh(); };
  $('#accclose').onclick = done;
  if (s) {
    $('#now').onclick = () => { done(); sync(); };
    $('#out').onclick = async () => { await logout(); await done(); toast('ログアウトしました。記録はこのスマホに残っています。'); };
  } else {
    $('#reset').onclick = async () => {
      const email = f.email.value.trim();
      if (!email) return msg('先にメールアドレスを入れてください。');
      try { await sendReset(email); msg('登録があるアドレスなら、決め直すためのメールが届きます。メールのリンクを押してください。'); }
      catch (e) { msg(loginError(e)); }
    };
  }
  f.onsubmit = async e => {
    e.preventDefault();
    const name = f.username.value.trim(), email = f.email?.value.trim(), password = f.password?.value;
    const button = f.querySelector('.primary');
    if (email && !password) return msg('パスワードを入れてください。');
    button.disabled = true;
    try {
      if (email) {
        if (name) localStorage.setItem('soba-name', name);
        await login(email, password);
        if (name) await saveName(name);
      } else await saveName(name);
    } catch (err) { button.disabled = false; return msg(email ? loginError(err) : '名前はこのスマホに保存しました。クラウドには保存できませんでした。'); }
    await done();
    toast(email ? 'ログインしました。記録を保存します。' : '保存しました。');
    sync();
  };
  d.showModal();
}

// メールのリンクから戻ってきた時: 新しいパスワードを決める
function passwordForm(access) {
  const d = $('#dlg');
  d.oncancel = null;
  d.innerHTML = `<form id="pw"><h2>新しいパスワード</h2>
    <label>新しいパスワード(8文字以上)<input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
    <p class="note" id="accmsg" role="alert"></p><div class="actions"><button class="btn primary">決定</button></div></form>`;
  $('#pw').onsubmit = async e => {
    e.preventDefault();
    try { await api('/auth/v1/user', {method:'PUT', token: access, body:{password: e.target.password.value}}); }
    catch (err) { $('#accmsg').textContent = err.status === 401 || err.status === 403 ? 'リンクの期限が切れました。もう一度メールを送ってください。' : '変更できませんでした。別のパスワードで試してください。'; return; }
    d.close();
    toast('パスワードを変えました。アプリでログインしてね。');
    accountForm();
  };
  d.showModal();
}

// 最初はアカウントを聞かずに使ってもらい、1件目を記録したあとで一度だけ聞く
function offerAccount() {
  if (!visits.length || userName() || session() || localStorage.getItem('soba-asked') || $('#dlg').open) return;
  localStorage.setItem('soba-asked', '1');
  accountForm('最初の一杯、おつかれさま！ログインしておくと、スマホを替えても記録と写真が残ります。あとで、左上のギャル →「設定」からでもできます。');
}

function startCloud() {
  const hash = new URLSearchParams(location.hash.slice(1));
  if (hash.get('access_token') || hash.get('error_description')) {
    history.replaceState(null, '', location.pathname + location.search);
    if (hash.get('type') === 'recovery') passwordForm(hash.get('access_token'));
    else if (hash.get('error_description')) toast('メールのリンクの期限が切れています。');
  } else offerAccount();
  window.addEventListener('online', syncSoon);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - syncedAt > 60000) syncSoon(); });
  sync();
}
