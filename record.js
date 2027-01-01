// そばの記録フォーム・お店のページ
// 読み込む順番が大事なので、index.html の script の並びを変えないこと
/* ---------- 記録 ---------- */
// 縮小して描き直すので、写真の位置情報(EXIF)は残らない
async function shrink(file) {
  const img = await createImageBitmap(file, {imageOrientation:'from-image'});
  const k = Math.min(1, 1280 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width*k); c.height = Math.round(img.height*k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}

// 写真を右に90度回す
async function rotate(url) {
  const img = await loadImage(url), c = document.createElement('canvas'); c.width = img.height; c.height = img.width;
  const g = c.getContext('2d'); g.translate(c.width, 0); g.rotate(Math.PI/2); g.drawImage(img, 0, 0);
  return c.toDataURL('image/jpeg', 0.9);
}

// 写真の撮影日(EXIF)。読めない時は空
async function takenDate(file) {
  const head = new TextDecoder('latin1').decode(await file.slice(0, 262144).arrayBuffer());
  if (!head.includes('Exif')) return '';
  const found = [...head.matchAll(/((?:19|20)\d\d):(0[1-9]|1[0-2]):(0[1-9]|[12]\d|3[01]) \d\d:\d\d:\d\d/g)].map(m => `${m[1]}-${m[2]}-${m[3]}`).sort()[0];
  return found && found <= today() ? found : '';
}

const getDraft = () => tx('photos','readonly', s => s.get('draft'));
const dropDraft = () => tx('photos','readwrite', s => s.delete('draft'));

async function visitForm(v, wish, again, draft) {
  const d = $('#dlg');
  const base = again ? {shop:again.shop, branch:again.branch || '', area:again.area, address:again.address || '', type:again.type, date: today(), scores:null, special:again.special || '', side:null, price:'', memo:'', menu:'', photo:'', visibility: shareDefault() ? 'public' : 'private', loc:again.loc, stamp:false} : null;
  const cur = v || base || {shop: wish?.name || '', area:'', type: TYPES[0], date: today(), scores:{}, special:'', side:null, price:'', memo:'', menu:'', photo:'', visibility: shareDefault() ? 'public' : 'private', loc: null, stamp:false};
  const MAX_PHOTOS = 8;
  let [photos, menuPics] = v ? splitPhotos(v, await fullPhotos(v)) : [[], []], gps = null, busy = false, saving = false, picked = null, dirty = false, draftTimer, holdDraft = !v && !draft;
  const names = [...new Set(visits.map(x => x.shop))];
  const menus = [...new Set(visits.map(x => x.menu).filter(Boolean))];
  // 点数はタップで選ぶ(なぞって動かす方式は、画面を送る時に値が変わってしまう)
  // ふだんは1行(−・点数・＋)。点数を押すと0〜10の表が開き、選ぶと閉じる
  const slider = (k, n, val) => `<div class="rating" data-k="${k}" role="group" aria-label="${n}の点数"><div class="rhead"><span>${n}</span><button type="button" data-step="-1" aria-label="1点下げる">−</button><button type="button" class="val" aria-expanded="false" aria-label="${n}の点数を0〜10から選ぶ"><output>${val}</output></button><button type="button" data-step="1" aria-label="1点上げる">＋</button></div>
    <div class="cells">${Array.from({length:11}, (_, i) => `<button type="button" data-n="${i}" aria-label="${i}点">${i}</button>`).join('')}</div><input type="hidden" name="${k}" value="${val}"></div>`;
  // 先に写真・店名・種類と点数。細かい項目はたたんでおく
  const nameField = `<label>店名<input name="shop" required list="shops" value="${esc(cur.shop)}" autocomplete="off"><datalist id="shops">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist></label><div id="namesug" class="chips namesug" hidden></div>`;
  const placeFields = `<label>支店名(チェーン店のとき)<input name="branch" value="${esc(cur.branch || '')}" placeholder="例: 神田店"></label>
    <label>住所<input name="address" value="${esc(cur.address || '')}" placeholder="ロケーションで自動入力"></label>
    <label>エリア<input name="area" value="${esc(cur.area)}" placeholder="お店の場所から自動で入ります"></label>`;
  const fold = (title, body, open = false, id = '') => `<details class="more" ${id ? `id="${id}"` : ''} ${open ? 'open' : ''}><summary>${title}</summary>${body}</details>`;
  d.innerHTML = `<form class="record">${xClose('cancel')}<h2>${v ? '記録を編集' : again ? `また来た！ ${visitsOf(shopKey(again)).length + 1}回目` : 'そばを記録'}</h2>
    ${again ? `<p class="note"><b>${esc(again.label)}</b></p>` : ''}
    <div id="draftbar" class="chips" hidden></div><div id="nearby" class="chips" hidden></div>
    <p class="note" id="revisit" hidden></p>
    <div id="thumbs" class="thumbs"></div>
    <label class="photo"><span>写真を追加(${MAX_PHOTOS}枚まで)<small>経験値には写真が必要です</small></span><input type="file" id="file" accept="image/*" multiple hidden></label>
    <div id="menuthumbs" class="thumbs"></div>
    <label class="btn small menuadd">📋 メニューの写真を追加(任意・${MAX_MENU}枚まで)<input type="file" id="menufile" accept="image/*" multiple hidden></label>
    ${again ? '' : '<button type="button" class="btn stampbtn" id="locbtn">📍 ロケーション(お店を選ぶ)</button><div id="picker" class="picker" hidden></div>'}
    ${again ? '' : nameField}
    <label id="whichbox" hidden>どのお店？<select id="which"></select></label>
    <div class="pair"><label>そばの種類<select name="type">${TYPES.map(t => `<option ${t===cur.type?'selected':''}>${t}</option>`).join('')}</select></label>
    <label>日付<input name="date" type="date" required max="${today()}" value="${esc(cur.date)}"></label></div>
    <div class="pair menu"><label>注文したメニュー<input name="menu" list="menus" value="${esc(cur.menu || '')}" placeholder="例: 鴨せいろ"><datalist id="menus">${menus.map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
    <label>そばの金額(円)<input name="price" inputmode="numeric" value="${esc(cur.price)}" placeholder="1200"></label></div>
    <div id="extras"></div><datalist id="extraideas">${EXTRA_IDEAS.map(n => `<option value="${n}">`).join('')}</datalist>
    <button type="button" class="btn small addextra" id="addextra">＋ 大盛り・薬味などを追加</button>
    <p class="sumline" id="sum" hidden></p>
    ${v ? '' : '<button type="button" class="btn stampbtn" id="gps">お店にいる今、現地スタンプを押す</button>'}
    ${again ? fold('🏠 お店の情報を直す', nameField + placeFields) : fold(`🏠 支店・住所・エリア<span id="areashow">${cur.area ? `: ${esc(cur.area)}` : ''}</span>`, placeFields, !!v)}
    <label class="check rate"><input type="checkbox" id="rate" name="rate" ${(v ? cur.scores : !again) ? 'checked' : ''}>点数とレビューも書く</label><div id="ratebox">
    ${Speech ? '<button type="button" class="btn stampbtn" id="voice" aria-pressed="false">🎤 話して評価する</button><p class="note" id="heard">例:「香り8点、つゆは7点。のどごしが最高だった」</p>' : '<p class="note">キーボードのマイクを使うと、レビューを声で書けます。</p>'}
    <p class="note">香り・味わいは、そばの評価です。</p>
    ${AXES.slice(0,-1).map(([k,n]) => slider(k, n, cur.scores?.[k] ?? 7)).join('')}
    <label>特別枠の名前(自由に入力)<input name="specialName" maxlength="12" list="ideas" value="${esc(cur.special)}" placeholder="例: オリジナリティ"><datalist id="ideas">${SPECIAL_IDEAS.map(n => `<option value="${n}">`).join('')}</datalist></label>
    ${slider('special','特別枠', cur.scores?.special ?? 7)}
    <label>⏳ 待ち時間<select name="wait"><option value="">書かない</option>${WAITS.map(n => `<option ${n === cur.wait ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <div class="total">総合 <b id="avg"></b> / 10</div>
    <label>レビュー<textarea name="memo" rows="3" placeholder="ひとことでもOK。香り高くて最高だった、など">${esc(cur.memo)}</textarea></label>
    <div class="toggles"><label><input type="checkbox" name="liked" ${cur.liked ? 'checked' : ''}><span>♥ お気に入り</span></label>
    <label><input type="checkbox" name="mata" ${cur.mata ? 'checked' : ''}><span>🔁 また食べたい</span></label></div>
    ${fold('➕ 天ぷら・タグ', `<label class="check"><input type="checkbox" id="hasside" name="hasside" ${cur.side != null ? 'checked' : ''}>天ぷら・一品も評価する(平均には入りません)</label>
    <div id="sidebox" ${cur.side != null ? '' : 'hidden'}>${slider('side','天ぷら・一品', cur.side ?? 7)}</div>
    <label>タグ(空白で区切る)<input name="tags" value="${esc((cur.tags || []).join(' '))}" placeholder="例: ひとり飲み 出張"></label>`, cur.side != null || !!cur.tags?.length, 'extra')}</div>
    ${picks('mae', '🍶 そば前', SOBAMAE, cur.mae, `<label>ほかのそば前<input name="maeNote" maxlength="60" value="${esc(cur.maeNote || '')}" placeholder="例: 純米酒と穴子の煮こごり"></label><label>そば前の金額(円)<input name="maePrice" inputmode="numeric" value="${esc(cur.maePrice || '')}" placeholder="800"></label>`, cur.maeNote || cur.maePrice)}
    ${picks('tip', '📝 お店のひとことメモ', TIPS, cur.tips)}
    <label>公開設定<select name="visibility"><option value="private" ${cur.visibility==='private'?'selected':''}>自分だけ</option><option value="public" ${cur.visibility==='public'?'selected':''}>フレンドに見せる</option></select></label>
    <div class="actions savebar"><button class="btn primary" id="save">保存</button></div></form>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  const form = $('form', d);
  const fields = () => Object.fromEntries([...form.elements].filter(e => e.name && e.type !== 'file').map(e => [e.name, e.type === 'checkbox' ? e.checked : e.value]));
  // 下書き: 新しい記録は、入力するたびに端末に残す(戻るボタンで閉じても消えない)
  const writeDraft = () => {
    clearTimeout(draftTimer); draftTimer = null;
    if (v || saving || holdDraft || !form.isConnected || !dirty) return;
    return tx('photos','readwrite', s => s.put({id:'draft', fields:fields(), photos, menuPics, againId:again?.id || '', wishId:wish?.id || '', loc:picked ? {...gLoc(picked), name:picked.name} : null}))
      .then(() => true, () => { toast('下書きを保存できませんでした。スマホの空き容量を確認してね。'); return false; });
  };
  const touch = () => { dirty = true; clearTimeout(draftTimer); if (!v) draftTimer = setTimeout(writeDraft, 400); };
  const leave = () => {
    if (v && dirty && !confirm('直した内容を保存せずに閉じますか？')) return false;
    if (!v && dirty && holdDraft) return confirm('前の書きかけを残して、今の入力は捨てて閉じますか？');
    if (!v && dirty) writeDraft()?.then(ok => ok && toast('下書きに残しました。'));
    return true;
  };
  d.oncancel = e => { if (!leave()) e.preventDefault(); };
  let dateTouched = false;
  // エリアの自動入力。自分で書いたエリアは上書きしない
  let autoArea = '', areaFrom = '', areaPos = null;
  const showArea = () => { const el = $('#areashow'); if (el) el.textContent = form.elements.area.value ? `: ${form.elements.area.value}` : ''; };
  const setArea = (area, from) => {
    const el = form.elements.area;
    if (!area || (el.value && el.value !== autoArea)) return;
    el.value = autoArea = area; areaFrom = from; showArea();
  };
  const dropArea = from => {
    const el = form.elements.area;
    if (areaFrom === from && el.value === autoArea) { el.value = autoArea = areaFrom = ''; showArea(); }
  };
  form.elements.date.oninput = () => { dateTouched = true; if (form.elements.date.value !== today()) dropArea('gps'); };
  let extraCount = 0;
  const extraRows = () => [...form.querySelectorAll('.extrarow')].map(r => ({name: r.children[0].value.trim(), price: r.children[1].value.trim()})).filter(x => x.name || x.price);
  const addExtra = (name = '', price = '', i = extraCount) => {
    extraCount = Math.max(extraCount, i + 1);
    const row = document.createElement('div');
    row.className = 'extrarow';
    row.innerHTML = `<input name="exn${i}" list="extraideas" maxlength="20" placeholder="例: 大盛り" aria-label="追加の内容"><input name="exp${i}" inputmode="numeric" placeholder="円" aria-label="追加の金額"><button type="button" aria-label="この行を消す">✕</button>`;
    row.children[0].value = name; row.children[1].value = price;
    row.children[2].onclick = () => { row.remove(); sum(); touch(); };
    $('#extras').append(row);
    return row;
  };
  const sum = () => {
    const n = total({price: form.elements.price.value, extras: extraRows(), maePrice: form.elements.maePrice.value});
    $('#sum').hidden = !n;
    $('#sum').textContent = `合計 ¥${n.toLocaleString('ja-JP')}`;
  };
  $('#addextra').onclick = () => { addExtra().children[0].focus(); touch(); };
  (cur.extras || []).forEach(x => addExtra(x.name, x.price));
  const update = () => {
    sum();
    form.querySelectorAll('.rating').forEach(box => {
      const val = +form.elements[box.dataset.k].value;
      box.querySelector('output').textContent = val;
      box.querySelectorAll('[data-n]').forEach(b => { const n = +b.dataset.n; b.classList.toggle('fill', n < val); b.classList.toggle('now', n === val); b.setAttribute('aria-pressed', n === val); });
    });
    $('#avg').textContent = average({scores: Object.fromEntries(AXES.map(([k]) => [k, +form.elements[k].value]))}).toFixed(1);
  };
  // 特別枠の名前: スライダーの表示に反映し、同じ店なら前回の名前を入れる
  const nameBox = form.elements.specialName;
  let typed = !!cur.special, rateTouched = false;
  const label = () => $('.rating[data-k="special"] .rhead span', form).textContent = nameBox.value.trim() || '特別枠';
  const openPicker = box => form.querySelectorAll('.rating').forEach(x => { const on = x === box && !x.classList.contains('open'); x.classList.toggle('open', on); x.querySelector('.val').setAttribute('aria-expanded', on); });
  form.querySelectorAll('.rating .val').forEach(b => b.onclick = () => openPicker(b.closest('.rating')));
  form.querySelectorAll('.rating [data-n], .rating [data-step]').forEach(b => b.onclick = () => {
    const input = b.closest('.rating').querySelector('input');
    input.value = b.dataset.n ?? Math.min(10, Math.max(0, +input.value + +b.dataset.step));
    if (b.dataset.n != null) openPicker(null);
    update(); touch();
  });
  nameBox.oninput = () => { typed = true; label(); };
  const rateBox = () => $('#ratebox').hidden = !$('#rate').checked;
  $('#rate').onchange = () => { rateTouched = true; rateBox(); };
  form.elements.shop.onchange = () => {
    const name = norm(form.elements.shop.value), br = norm(form.elements.branch.value);
    if (!typed) {
      const last = visits.filter(x => x.special && norm(x.shop) === name).sort((a,b) => b.created - a.created)[0];
      nameBox.value = last?.special || ''; label();
    }
    if (v || again) return;
    // 前に記録した同じ店があれば、そのエリアを使う
    const before = visits.filter(x => x.area && norm(x.shop) === name && norm(x.branch) === br).sort((a,b) => b.created - a.created)[0];
    if (areaFrom !== 'picker') { if (before) { if (areaFrom === 'gps') dropArea('gps'); setArea(before.area, 'shop'); } else dropArea('shop'); }
    // 同じ名前の店が2か所以上あるときは、どれかを選んでもらう
    const spots = shopList().filter(r => r.loc && norm(r.latest.shop) === name && norm(r.latest.branch) === br);
    $('#whichbox').hidden = spots.length < 2;
    $('#which').innerHTML = spots.length < 2 ? '' : `<option value="">別の場所・わからない</option>${spots.map(r => `<option value="${esc(r.latest.id)}">${esc(r.shop)}${r.address ? ' ' + esc(r.address) : ''}</option>`).join('')}`;
    // 前に行った店なら、何回目かを知らせて、点数は任意にする
    const n = visits.filter(x => norm(x.shop) === name && norm(x.branch) === br && (!picked || !x.loc || meters(x.loc, picked) <= STAMP_METERS)).length;
    $('#revisit').hidden = !n;
    $('#revisit').textContent = n ? `${n+1}回目の訪問！写真だけでもOKです。` : '';
    if (!rateTouched) { $('#rate').checked = !n; rateBox(); }
  };
  form.elements.branch.onchange = () => form.elements.shop.onchange();
  if (wish && !v) form.elements.shop.onchange();
  label();
  form.oninput = e => { update(); if (e.target.type !== 'file') touch(); }; update();
  rateBox();
  // 「また来た！」は、お店にいれば自動で現地スタンプの対象にする
  if (again) getPos().then(p => { if (p.acc <= STAMP_ACCURACY) gps = p; }).catch(() => {});
  $('#hasside').onchange = e => $('#sidebox').hidden = !e.target.checked;
  if ($('#voice')) voiceInput($('#voice'), $('#heard'), said => {
    const {scores, memo} = parseSpeech(said, form.elements.specialName.value);
    for (const [k, n] of Object.entries(scores)) {
      if (k === 'side') { $('#hasside').checked = true; $('#sidebox').hidden = false; $('#extra').open = true; }
      form.elements[k].value = n;
    }
    if (memo) form.elements.memo.value = [form.elements.memo.value.trim(), memo].filter(Boolean).join('');
    update(); touch();
    const got = Object.entries(scores).map(([k, n]) => `${k === 'side' ? '天ぷら・一品' : k === 'special' ? form.elements.specialName.value || '特別枠' : AXES.find(x => x[0] === k)[1]} ${n}点`);
    return [got.join('・'), memo && 'レビューに追加'].filter(Boolean).join(' / ');
  });
  $('#cancel').onclick = () => { if (leave()) d.close(); };
  // 回している間は保存や次の操作を待ってもらう
  const turn = async (list, i, redraw) => {
    if (busy) return;
    busy = true;
    const from = list[i];
    try { const to = await rotate(from), at = list.indexOf(from); if (at >= 0) { list[at] = to; redraw(); touch(); } }
    catch { toast('写真を回せませんでした。'); }
    busy = false;
  };
  const thumbs = () => {
    const el = $('#thumbs');
    el.innerHTML = photos.map((p,i) => `<div><img src="${esc(p)}" alt="写真${i+1}"><button type="button" data-i="${i}" aria-label="写真を外す">×</button><button type="button" class="rot" data-rot="${i}" aria-label="写真${i+1}を回転">⟳</button>${photos.length > 1 ? `<span class="order"><button type="button" data-move="${i}" data-to="${i-1}" aria-label="写真${i+1}を前へ" ${i ? '' : 'disabled'}>◀</button><small>${i ? i+1 : '表紙'}</small><button type="button" data-move="${i}" data-to="${i+1}" aria-label="写真${i+1}を後ろへ" ${i < photos.length-1 ? '' : 'disabled'}>▶</button></span>` : ''}</div>`).join('');
    el.querySelectorAll('[data-i]').forEach(x => x.onclick = () => { photos.splice(+x.dataset.i, 1); thumbs(); touch(); });
    el.querySelectorAll('[data-rot]').forEach(x => x.onclick = () => turn(photos, +x.dataset.rot, thumbs));
    el.querySelectorAll('[data-move]').forEach(x => x.onclick = () => { const [p] = photos.splice(+x.dataset.move, 1); photos.splice(+x.dataset.to, 0, p); thumbs(); touch(); });
  };
  thumbs();
  const menuThumbs = () => {
    const el = $('#menuthumbs');
    el.innerHTML = menuPics.map((p,i) => `<div><img src="${esc(p)}" alt="メニュー${i+1}"><button type="button" data-m="${i}" aria-label="メニューの写真を外す">×</button><button type="button" class="rot" data-rotm="${i}" aria-label="メニュー${i+1}を回転">⟳</button></div>`).join('');
    el.querySelectorAll('[data-rotm]').forEach(x => x.onclick = () => turn(menuPics, +x.dataset.rotm, menuThumbs));
    el.querySelectorAll('[data-m]').forEach(x => x.onclick = () => { menuPics.splice(+x.dataset.m, 1); menuThumbs(); touch(); });
  };
  menuThumbs();
  $('#menufile').onchange = async e => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    if (menuPics.length + files.length > MAX_MENU) toast(`メニューの写真は${MAX_MENU}枚までです。`);
    busy = true;
    let failed = 0;
    for (const file of files.slice(0, MAX_MENU - menuPics.length)) {
      try { menuPics.push(await shrink(file)); menuThumbs(); touch(); } catch { failed++; }
    }
    if (failed) toast(`${failed}枚の写真は読み込めませんでした。`);
    busy = false;
  };
  $('#file').onchange = async e => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    if (photos.length + files.length > MAX_PHOTOS) toast(`写真は${MAX_PHOTOS}枚までです。`);
    busy = true;
    let failed = 0;
    for (const file of files.slice(0, MAX_PHOTOS - photos.length)) {
      try {
        const first = !v && !photos.length;
        const taken = v || dateTouched || photos.length ? '' : await takenDate(file);
        if (taken && !dateTouched) { form.elements.date.value = taken; if (taken !== today()) { dropArea('gps'); toast('写真の撮影日を入れました。'); } }
        if (first && !again && !picked) photoPlace(file);
        photos.push(await shrink(file)); thumbs(); touch();
      } catch { failed++; }
    }
    if (failed) toast(`${failed}枚の写真は読み込めませんでした。`);
    busy = false;
  };
  const applyPick = (p, here, addressOnly) => {
    if (addressOnly && (!picked || picked.name !== p.name || form.elements.shop.value !== p.name)) return;
    picked = p;
    if (!addressOnly) { areaFrom = ''; form.elements.shop.value = p.name; form.elements.branch.value = p.branch || ''; form.elements.shop.onchange(); }
    if (!addressOnly || p.address) form.elements.address.value = p.address || '';
    if (!addressOnly) { form.elements.area.value = autoArea = areaFrom = ''; showArea(); }
    else if (p.area) { dropArea('shop'); dropArea('gps'); setArea(p.area, 'picker'); }
    touch();
    // お店の近くにいれば、そのまま現地スタンプの対象にする
    if (here && here.acc <= STAMP_ACCURACY && !v) { gps = here; if (meters(here, p) <= STAMP_METERS) $('#gps').textContent = 'お店の近くにいます(現地スタンプ対象)'; }
  };
  if ($('#locbtn')) $('#locbtn').onclick = () => { $('#namesug').hidden = true; locationPicker($('#picker'), applyPick); };
  // 1枚目の写真に撮った場所が入っていれば、その近くのそば屋を候補に出す(なければエリアだけ入れる)
  const photoPlace = async file => {
    let pt = null;
    try { pt = exifGps(await file.slice(0, 262144).arrayBuffer()); } catch {}
    if (!pt) return;
    let list = [];
    try { list = (await findSoba(pt, 200)).sort((a,b) => meters(pt, a) - meters(pt, b)).slice(0, 4); } catch {}
    if (!form.isConnected || picked) return;
    if (!list.length) return areaAt(pt).then(a => { if (!picked) { dropArea('gps'); setArea(a, 'photo'); } }).catch(() => {});
    const box = $('#namesug');
    box.hidden = false;
    box.innerHTML = `<small>📷 写真を撮った場所の近くのお店(タップで場所も入ります)</small>${list.map((p, i) => `<button type="button" class="place" data-i="${i}"><b>${esc(p.name)}</b><small>${dist(meters(pt, p))} ${esc(p.address || '')}</small></button>`).join('')}`;
    box.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { box.hidden = true; box.innerHTML = ''; choosePlace(list[+b.dataset.i], null, applyPick); });
  };
  // 店名を打つと、お店の候補を出す(選んだお店と同じ名前の時は出さない)
  if (!v && !again) nameSuggest(form.elements.shop, $('#namesug'), names, applyPick, q => picked && norm(picked.name) === norm(q));
  if (!v) $('#gps').onclick = async e => {
    const b = e.target; b.textContent = '現在地を確認中…';
    try {
      gps = await getPos();
      b.textContent = gps.acc <= STAMP_ACCURACY ? '現在地を取得しました' : '位置があいまいです。もう一度押してください';
    } catch { gps = null; b.textContent = '取得できません。もう一度押す'; }
  };

  // 書き始めたら、行きたい店の場所か現在地からエリアを入れる
  form.elements.area.oninput = () => { areaFrom = ''; showArea(); };
  if (!v && !again && !draft) {
    if (wish?.loc) areaAt(wish.loc).then(a => setArea(a, 'picker')).catch(() => {});
    else getPos().then(async p => {
      if (p.acc > 500) return;
      const a = await areaAt(p);
      if (form.isConnected && !areaFrom && form.elements.date.value === today()) { areaPos = p; setArea(a, 'gps'); }
    }).catch(() => {});
  }

  // 下書きの続き、または近くの行ったお店を出す
  const applyDraft = () => {
    $('#extras').innerHTML = '';
    for (const k of Object.keys(draft.fields)) if (/^exn\d+$/.test(k)) addExtra('', '', +k.slice(3));
    for (const [k, val] of Object.entries(draft.fields)) {
      const e = form.elements[k];
      if (!e) continue;
      if (e.type === 'checkbox') e.checked = val; else e.value = val;
    }
    photos = [...draft.photos]; menuPics = [...(draft.menuPics || [])]; menuThumbs(); picked = draft.loc; dirty = true; typed = true; rateTouched = true; dateTouched = true;
    thumbs(); update(); label(); rateBox(); $('#sidebox').hidden = !$('#hasside').checked;
    form.querySelectorAll('details').forEach(x => { if (x.querySelector('input[type=checkbox]:checked') || [...x.querySelectorAll('input:not([type=checkbox]):not([type=hidden])')].some(e => e.value)) x.open = true; });
  };
  if (draft) applyDraft();
  else if (!v) {
    getDraft().then(x => {
      if (!x) { holdDraft = false; if (dirty) touch(); return; }
      if (!form.isConnected) return;
      const bar = $('#draftbar');
      bar.hidden = false;
      bar.innerHTML = `書きかけの記録があります(${esc(x.fields.shop || '店名なし')}・写真${x.photos.length}枚)<br><button type="button" class="btn small primary" id="resume">続きから</button><button type="button" class="btn small" id="discard">消して新しく記録</button>`;
      $('#resume').onclick = () => visitForm(null, wishes.find(w => w.id === x.wishId), visits.find(y => y.id === x.againId), x);
      $('#discard').onclick = async () => { await dropDraft(); bar.hidden = true; holdDraft = false; if (dirty) touch(); };
    }).catch(() => { holdDraft = false; });
    if (!wish && !again) getPos().then(p => {
      myPos = p;
      const near = shopList().filter(r => r.loc && meters(p, r.loc) <= 300).sort((a,b) => meters(p, a.loc) - meters(p, b.loc)).slice(0, 4);
      if (!near.length || !form.isConnected || dirty) return;
      const el = $('#nearby');
      el.hidden = false;
      el.innerHTML = `近くの行ったお店(タップで「また来た！」)${near.map(r => `<button type="button" class="place" data-k="${esc(r.key)}"><b>${esc(r.shop)}</b><small>${r.n}回・${dist(meters(p, r.loc))}</small></button>`).join('')}`;
      el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => visitForm(null, null, near.find(r => r.key === b.dataset.k).latest));
    }).catch(() => {});
  }

  form.onsubmit = async e => {
    e.preventDefault();
    if (saving) return;  // 連打しても1回だけ保存する
    if (busy) return toast('写真の読み込み中です。少し待ってください。');
    const f = new FormData(form), shop = f.get('shop').trim();
    if (!shop) return toast('店名を入れてください。');
    if (v?.scores && !$('#rate').checked && !confirm('点数を消して「記録のみ」にします。よいですか？')) return;
    saving = true; $('#save').disabled = true; clearTimeout(draftTimer);
    const fail = () => { saving = false; $('#save').disabled = false; toast('保存できませんでした。スマホの空き容量を確認してください。'); };
    let thumbUrl = '';
    try { thumbUrl = photos[0] ? await thumbnail(photos[0]) : ''; } catch { return fail(); }
    const rec = {
      id: v?.id || uid(), created: v?.created || Date.now(), updated: Date.now(), shop, photo: thumbUrl, photoCount: photos.length + menuPics.length, menuCount: menuPics.length,
      address: f.get('address').trim(), branch: f.get('branch').trim(), menu: f.get('menu').trim(),
      region: 'jp', area: f.get('area').trim(), type: f.get('type'), date: f.get('date'),
      scores: $('#rate').checked ? Object.fromEntries(AXES.map(([k]) => [k, +f.get(k)])) : null,
      special: f.get('specialName').trim(),
      side: $('#hasside').checked ? +f.get('side') : null,
      price: f.get('price'), memo: f.get('memo'), visibility: f.get('visibility'),
      liked: f.has('liked'), mata: f.has('mata'), tags: [...new Set(f.get('tags').split(/[\s、,#＃]+/).filter(Boolean))].slice(0, 10),
      loc: cur.loc, stamp: cur.stamp,
      mae: SOBAMAE.filter((_,i) => f.has('mae' + i)), maeNote: f.get('maeNote').trim(),
      extras: extraRows(), maePrice: f.get('maePrice').trim(), wait: f.get('wait'),
    };
    // メモを全部外した時は空にする。最初から無い記録は、前のメモを引きつぐ
    const tips = TIPS.filter((_,i) => f.has('tip' + i));
    if (tips.length || cur.tips?.length) rec.tips = tips;
    // 店の場所。同じ名前の別の支店の場所は引き継がない
    const same = visits.filter(x => x.id !== rec.id && x.loc && baseKey(x) === baseKey(rec));
    const near = ref => same.find(x => meters(x.loc, ref) <= STAMP_METERS)?.loc;
    const which = visits.find(x => x.id === $('#which')?.value)?.loc;
    const gid = picked && norm(picked.name) === norm(shop) ? picked.gid : '';
    const chosen = picked && norm(picked.name) === norm(shop) ? gLoc(picked) : which || null;
    const kept = (v || again) && baseKey(v || again) === baseKey(rec) ? cur.loc : null;
    const fix = gps && gps.acc <= STAMP_ACCURACY && rec.date === today() ? {lat: gps.lat, lng: gps.lng} : null;
    const only = same.length && same.every(x => meters(x.loc, same[0].loc) <= STAMP_METERS) ? same[0].loc : null;
    // 「行きたい」から記録したときは、その店の場所を使う
    const byName = wishes.filter(w => w.loc && norm(w.name) === norm(shop));
    const wished = wish && norm(wish.name) === norm(shop) ? wish : byName.length === 1 ? byName[0] : null;
    const known = chosen ? near(chosen) || chosen : kept || (wish && wished?.loc) || (fix && near(fix)) || only || wished?.loc || null;
    let note = '';
    rec.loc = known;
    if (v) {
      if (baseKey(v) !== baseKey(rec) || v.date !== rec.date) rec.stamp = false;
    } else if (fix) {
      // Google の座標しかない時は、自分の現在地を使う(期限なしで残せる)
      if (!known || meters(known, fix) <= STAMP_METERS) { rec.stamp = true; rec.loc = !known || known.at ? fix : known; }
      else if (!chosen && !again && !wish) { rec.stamp = true; rec.loc = fix; } // 同じ名前の別の支店
      else note = '登録された店の場所から離れているので、スタンプは付きません。';
    }
    if (gid && rec.loc) rec.loc = {...rec.loc, gid};
    // 現在地から入れたエリアが、お店の場所と離れていたら、お店の場所から入れ直す
    if (areaFrom === 'gps' && rec.area === autoArea && rec.loc && meters(rec.loc, areaPos) > 500) rec.area = '';
    const before = progress(visits), rankBefore = sobaRank(visits).i;
    const done = !v && (wish ? wished : wishes.find(w => norm(w.name) === norm(shop) && (!w.loc || !rec.loc || meters(w.loc, rec.loc) <= STAMP_METERS)));
    try {
      await txAll(store => {
        store('visits').put(rec); store('photos').put({id:rec.id, list:[...photos, ...menuPics]});
        if (done) store('wishes').delete(done.id);
        if (!v && !holdDraft) store('photos').delete('draft');
      });
    } catch { return fail(); }
    d.oncancel = null; d.close(); await refresh();
    const after = progress(visits);
    const undo = async () => { await txAll(store => { store('visits').delete(rec.id); store('photos').delete(rec.id); if (done) store('wishes').put(done); }); await refresh(); };
    if (!v) { feed(before, after, note, undo, () => celebrate(rec.id, rankBefore)); }
    else if (after.stage > before.stage) evolved(after);
    else toast(note || (after.xp > before.xp ? `+${after.xp - before.xp} XP！` : '保存しました。'));
    navigator.storage?.persist?.();
  };
}

function evolved(p) {
  const d = $('#dlg');
  d.innerHTML = `<div class="evolved">${gal(p.stage, p.branch, 160)}<h2>進化しちゃったんだけど！？🥹✨</h2><p>${esc(galName(p))}</p><button class="btn primary" id="ok">あげ〜🎉</button></div>`;
  d.showModal(); $('#ok').onclick = () => d.close();
}

// お店の名前・支店をまとめて直す(記録と点数はそのまま)
function renameShop(key) {
  const d = $('#dlg'), list = visitsOf(key), last = list.at(-1);
  d.innerHTML = `<form><h2>お店の名前を直す</h2><p class="note">この店の記録 ${list.length}件をまとめて直します。</p>
    <label>店名<input name="shop" required value="${esc(last.shop)}"></label>
    <label>支店名<input name="branch" value="${esc(last.branch || '')}"></label>
    <div class="actions"><button type="button" class="btn" id="cancel">やめる</button><button class="btn primary">保存</button></div></form>`;
  d.oncancel = null;
  $('#cancel').onclick = () => shopPage(key);
  $('form', d).onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target), shop = f.get('shop').trim(), branch = f.get('branch').trim();
    if (!shop) return toast('店名を入れてください。');
    try { await txAll(store => list.forEach(v => store('visits').put(stored({...v, shop, branch})))); }
    catch { return toast('保存できませんでした。'); }
    await refresh();
    const now = visits.find(v => v.id === last.id);
    shopPage(shopKey(now));
  };
}

async function shopPage(key) {
  const d = $('#dlg'), r = shopList().find(x => x.key === key);
  if (!r) return d.close();
  const list = visitsOf(key);
  const both = new Map(await Promise.all(list.map(async v => [v.id, splitPhotos(v, await fullPhotos(v))])));
  const pics = new Map([...both].map(([id, [soba]]) => [id, soba]));
  const last = list.at(-1), rated = list.filter(v => v.scores);
  const menus = new Map();
  list.filter(v => v.menu).forEach(v => { const m = menus.get(v.menu) || {n:0, sum:0, rated:0}; m.n++; if (v.scores) { m.sum += average(v); m.rated++; } menus.set(v.menu, m); });
  d.innerHTML = `<div>${xClose('close')}<div class="review-head"><div><h2>${esc(r.shop)}</h2><p class="note">訪問 ${list.length}回</p></div><div class="bigscore">★${r.score}</div></div>
    ${addressLink(r.shop, r.address, r.loc)}
    ${shopTips(list).length ? `<div class="tags tips">📝 ${shopTips(list).map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
    ${r.loc ? '' : '<button class="btn small" id="toMap">📍 地図に載せる</button>'}
    <button class="btn primary again" id="again">📸 また来た！(写真で記録)</button>
    <button class="btn small" id="ginfo">🕒 営業時間・口コミ(Google)</button><div id="ginfobox"></div>
    <a class="btn small" href="${tabelog(`${r.latest.shop} ${r.latest.branch || ''}`.trim())}" target="_blank" rel="noopener">食べログで見る</a>
    <button class="btn small" id="recommend">💌 おすすめを送る</button>
    ${list.some(v => pics.get(v.id).length) ? '<button class="btn small" id="shopshare">📤 SNSでシェア</button>' : ''}
    <button class="btn small" id="rename">お店の名前を直す</button>
    <div class="last"><b>前回(${jpDate(last.date)})</b><br>${esc(last.menu || last.type)}・${stars(last)}${last.memo ? `<br>「${esc(last.memo)}」` : ''}</div>
    ${rated.length > 1 ? `<h3>点数の移り変わり</h3><div class="trend">${rated.slice(-12).map(v => `<i style="height:${average(v)*10}%" title="${esc(v.date)}">${average(v)}</i>`).join('')}</div>` : ''}
    ${menus.size ? `<h3>メニュー別</h3>${[...menus].map(([n,m]) => `<div class="row"><span>${esc(n)}</span><span>${m.n}回${m.rated ? `・★${(m.sum/m.rated).toFixed(1)}` : ''}</span></div>`).join('')}` : ''}
    ${list.map((v,i) => `<div class="visit"><div class="visit-head"><b>${i+1}回目</b><span>${jpDate(v.date)}</span><strong>${stars(v)}</strong></div>
      ${pics.get(v.id).length ? `<div class="thumbs">${pics.get(v.id).map(p => `<img src="${esc(p)}" alt="">`).join('')}</div>` : ''}
      ${menuStrip(both.get(v.id)[1])}
      ${v.menu || total(v) || v.wait ? `<p class="note">${[v.menu && esc(v.menu), total(v) && `¥${total(v).toLocaleString('ja-JP')}`, v.wait && `⏳ ${esc(v.wait)}`].filter(Boolean).join('・')}</p>` : ''}${v.memo ? `<p class="memo">${esc(v.memo)}</p>` : ''}
      <button class="btn small" data-id="${esc(v.id)}">${v.scores ? 'くわしく見る' : '見る・レビューを書く'}</button></div>`).join('')}</div>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0; d.oncancel = null;
  $('#close').onclick = () => d.close();
  $('#again').onclick = () => visitForm(null, null, r.latest);
  $('#rename').onclick = () => renameShop(key);
  if ($('#toMap')) $('#toMap').onclick = () => placeShop(key);
  $('#recommend').onclick = () => recommend(key);
  $('#ginfo').onclick = () => gInfo($('#ginfobox'), {name: `${r.latest.shop} ${r.latest.branch || ''}`.trim(), loc: r.loc, gid: list.map(v => v.loc?.gid).filter(Boolean).at(-1)}, async s => { await setShopGid(key, s); $('#toMap')?.remove(); });
  if ($('#shopshare')) $('#shopshare').onclick = async () => {
    const withPics = list.filter(v => pics.get(v.id).length);
    await detail(withPics.filter(v => v.scores).at(-1) || withPics.at(-1));
    d.querySelector('.sharebox').scrollIntoView({block:'center'});
  };
  d.querySelectorAll('[data-id]').forEach(b => b.onclick = () => detail(visits.find(v => v.id === b.dataset.id)));
}

// 選んだ Google のお店の ID を覚える。自分で取った場所はそのまま残す
async function setShopGid(key, s) {
  const list = visitsOf(key);
  await txAll(st => list.forEach(v => st('visits').put({...stored(v), loc: v.loc && !v.loc.at ? {...v.loc, gid: s.gid} : gLoc(s)})));
  await reload(); pins(); noLocButton(); syncSoon();
}
