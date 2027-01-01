// インスタなどへのシェア・記録の詳細
// 読み込む順番が大事なので、index.html の script の並びを変えないこと
/* ---------- Instagram などへのシェア ---------- */
// 住所や場所の情報は入れない。文章は貼り付けられるようにコピーしておく
const scoreLine = v => !v.scores ? '' : [...AXES.map(([k,n]) => `${axisName(v,k,n)} ${v.scores[k]}`), ...(v.side != null ? [`天ぷら・一品 ${v.side}`] : [])].join(' / ');
// 総合点に合わせた表情(8点以上は笑顔、5点未満はツン顔)
const galMood = v => !v.scores ? 'normal' : average(v) >= 8 ? 'high' : average(v) < 5 ? 'low' : 'normal';
// 幅に合わせて文字を折り返す(絵文字は途中で切らない)
function wrapText(g, text, width) {
  const lines = [];
  let line = '';
  for (const ch of text.replace(/\s+/g, ' ')) {
    if (line && g.measureText(line + ch).width > width) { lines.push(line); line = ''; }
    line += ch;
  }
  if (line) lines.push(line);
  return lines;
}
const caption = (v, withMemo = true) => [`${v.label}${v.scores ? ` ★${average(v).toFixed(1)}` : ''}`, v.menu, scoreLine(v), withMemo && v.memo, '#そばっしょ #蕎麦 #そば活'].filter(Boolean).join('\n');
const loadImage = src => new Promise((ok, ng) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ng; i.src = src; });
const toFile = async (url, name) => new File([await (await fetch(url)).blob()], name, {type:'image/jpeg'});

// 選んだ写真に、店名・点数の内訳と、ギャルが紹介する吹き出しを入れた 1080×1350 の画像
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
// 声の聞き取り。区切りごとに onText に渡し、ボタンをもう一度押すまで続ける
function voiceInput(button, note, onText) {
  let rec = null;
  const stop = () => { const r = rec; rec = null; r?.stop(); button.textContent = '🎤 話して評価する'; button.classList.remove('listening'); button.setAttribute('aria-pressed', 'false'); };
  const listen = () => {
    const r = new Speech();
    r.lang = 'ja-JP'; r.interimResults = true; r.continuous = false;
    r.onresult = e => {
      if (!button.isConnected) return stop();
      const last = e.results[e.results.length - 1], said = last[0].transcript;
      note.textContent = last.isFinal ? `✓ ${onText(said) || said}` : `…${said}`;
    };
    r.onerror = e => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      note.textContent = e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'マイクが使えません。ブラウザのマイクの許可を確認してね。' : '聞き取れませんでした。電波を確認して、もう一度押してね。';
      stop();
    };
    // 少し黙ると聞き取りが終わるので、止めるまで始め直す
    r.onend = () => { if (rec !== r) return; if (button.isConnected && $('#dlg').open && !document.hidden) listen(); else stop(); };
    rec = r; r.start();
  };
  button.onclick = () => {
    if (rec) return stop();
    button.textContent = '⏹ 話し終わったら押す'; button.classList.add('listening'); button.setAttribute('aria-pressed', 'true');
    note.textContent = '聞いてるよ！どうぞ👂';
    try { listen(); } catch { stop(); note.textContent = 'マイクを始められませんでした。'; }
  };
  $('#dlg').addEventListener('close', stop, {once:true});
  $('#save').addEventListener('click', stop);
}

// Instagramストーリーの大きさ(9:16)
const STORY_W = 1080, STORY_H = 1920;
// 写真を枠いっぱいに広げる(はみ出す端は切り抜く)。crop は見せる中心(0〜1)と拡大率
const newCrop = () => ({cx:.5, cy:.5, zoom:1, perPx:1});
function drawPhoto(g, img, x, y, w, h, crop) {
  const k = Math.max(w / img.width, h / img.height) * crop.zoom, sw = w / k, sh = h / k;
  const sx = Math.min(img.width - sw, Math.max(0, crop.cx * img.width - sw/2)), sy = Math.min(img.height - sh, Math.max(0, crop.cy * img.height - sh/2));
  crop.cx = (sx + sw/2) / img.width; crop.cy = (sy + sh/2) / img.height; crop.perPx = 1 / k;  // 端で止まるようにする
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}
// 位置を直すたびに描き直すので、読み込んだ画像は覚えておく
const images = new Map();
const cachedImage = src => { if (!images.has(src)) { if (images.size > 12) images.clear(); images.set(src, loadImage(src).catch(e => { images.delete(src); throw e; })); } return images.get(src); };
// 今のレベルのギャルの丸いアイコン
const galIcon = mood => { const stage = progress(visits).stage; return cachedImage(galFile(stage, `${mood}.webp`)).catch(() => cachedImage(galFile(stage, 'ask.webp'))).catch(() => null); };
// 背景の青海波。下の段から順に重ねて、波の形にする
function seigaiha(g) {
  const r = 80;
  g.save(); g.lineWidth = 4;
  for (let row = 0, y = 0; y < STORY_H + r; y += r/2, row++) for (let x = (row % 2)*r; x < STORY_W + r*2; x += r*2) {
    g.fillStyle = '#710f0d'; g.beginPath(); g.arc(x, y, r, Math.PI, 0); g.fill();
    g.strokeStyle = 'rgba(247,190,60,.28)';
    for (let k = r - 6; k > 10; k -= 22) { g.beginPath(); g.arc(x, y, k, Math.PI, 0); g.stroke(); }
  }
  g.restore();
}
async function storyCanvas(photo, crop = newCrop(), shop = '') {
  const c = document.createElement('canvas'); c.width = STORY_W; c.height = STORY_H;
  const g = c.getContext('2d'), img = await cachedImage(photo);
  const x = 44, y = 44, w = STORY_W - x*2, h = STORY_H - y - 290;
  g.fillStyle = '#710f0d'; g.fillRect(0, 0, STORY_W, STORY_H);
  seigaiha(g);
  g.save(); g.beginPath(); g.roundRect(x, y, w, h, 28); g.clip();
  drawPhoto(g, img, x, y, w, h, crop);
  g.restore();
  g.strokeStyle = '#f7be3c'; g.lineWidth = 6; g.beginPath(); g.roundRect(x, y, w, h, 28); g.stroke();
  g.lineWidth = 3; g.strokeRect(16, 16, STORY_W - 32, STORY_H - 32);
  const logo = $('.logo');
  if (logo?.complete && logo.naturalWidth) {
    const lh = 140, lw = lh * logo.naturalWidth / logo.naturalHeight;
    g.drawImage(logo, (STORY_W - lw)/2, y + h + 112, lw, lh);
  }
  g.fillStyle = '#ffe3a0'; g.font = 'bold 56px sans-serif'; g.textAlign = 'center'; g.fillText(shop, STORY_W/2, y + h + 78, w - 20); g.textAlign = 'left';
  return c;
}

async function reviewCanvas(v, photo, withComment = true, crop = newCrop()) {
  const c = document.createElement('canvas'); c.width = STORY_W; c.height = STORY_H;
  const g = c.getContext('2d'), img = await cachedImage(photo);
  const face = await galIcon(galMood(v));
  const rows = v.scores ? AXES.map(([key,n]) => [axisName(v,key,n), v.scores[key]]) : [];
  if (v.scores && v.side != null) rows.push(['天ぷら・一品', v.side]);
  const memo = withComment ? (v.memo || '').trim() : '', lineCount = Math.ceil(rows.length/2);
  // 吹き出しはレビューの長さに合わせ、残りの高さは全部写真に使う
  g.font = '40px sans-serif';
  const talk = !withComment ? 84 : memo ? Math.min(380, Math.max(230, wrapText(g, memo, 710).length * 52 + 50)) : 230;
  const panel = 170 + (lineCount ? lineCount * 58 + 14 : 0) + 24 + talk + 130;
  const photoH = STORY_H - panel;
  g.fillStyle = '#710f0d'; g.fillRect(0, 0, STORY_W, STORY_H);
  if (withComment) drawPhoto(g, img, 0, 0, STORY_W, photoH, crop);
  else {
    seigaiha(g);
    g.fillStyle = '#710f0d'; g.beginPath(); g.roundRect(32, photoH + 14, STORY_W - 64, panel - 46, 28); g.fill();
    g.save(); g.beginPath(); g.roundRect(32, 32, STORY_W - 64, photoH - 32, 28); g.clip();
    drawPhoto(g, img, 32, 32, STORY_W - 64, photoH - 32, crop);
    g.restore();
    g.strokeStyle = '#f7be3c'; g.lineWidth = 6; g.beginPath(); g.roundRect(32, 32, STORY_W - 64, photoH - 32, 28); g.stroke();
    g.lineWidth = 3; g.strokeRect(16, 16, STORY_W - 32, STORY_H - 32);
  }
  g.fillStyle = '#fff'; g.font = 'bold 60px sans-serif'; g.fillText(v.label, 60, photoH + 84, v.scores ? 720 : 960);
  if (v.scores) { g.fillStyle = '#f7be3c'; g.font = 'bold 84px sans-serif'; g.textAlign = 'right'; g.fillText(`★${average(v).toFixed(1)}`, 1020, photoH + 92); g.textAlign = 'left'; }
  g.fillStyle = '#ffe3a0'; g.font = '40px sans-serif'; g.fillText([jpDate(v.date), v.menu].filter(Boolean).join('・'), 60, photoH + 138, 960);
  rows.forEach(([name, val], i) => {
    const x = i % 2 ? 570 : 60, y = photoH + 208 + Math.floor(i/2) * 58;
    g.fillStyle = '#fff'; g.font = '40px sans-serif'; g.fillText(name, x, y, 195);
    g.fillStyle = '#ffffff33'; g.fillRect(x+210, y-21, 175, 18);
    g.fillStyle = '#f7be3c'; g.fillRect(x+210, y-21, 17.5*val, 18);
    g.font = 'bold 44px sans-serif'; g.textAlign = 'right'; g.fillText(val, x+450, y); g.textAlign = 'left';
  });
  const top = STORY_H - 130 - talk;  // 吹き出しの上端
  const height = talk;
  if (face && withComment) g.drawImage(face, memo ? 18 : 428, top + (height-224)/2, 224, 224);
  if (memo) {
    g.fillStyle = '#fffaf0';
    g.beginPath(); g.roundRect(268, top, 772, height, 34); g.fill();
    g.beginPath(); g.moveTo(270, top + height/2 - 24); g.lineTo(232, top + height/2); g.lineTo(270, top + height/2 + 24); g.fill();
    // 長いレビューは文字を小さくして、なるべく全部入れる
    let size, step, max, lines;
    for (size of [40, 34, 29, 25]) {
      g.font = `${size}px sans-serif`;
      step = Math.round(size * 1.3); max = Math.max(1, Math.floor((height - 24) / step));
      lines = wrapText(g, memo, 710);
      if (lines.length <= max) break;
    }
    if (lines.length > max) { lines.length = max; lines[max-1] = lines[max-1].slice(0,-1) + '…'; }
    const first = top + (height - lines.length * step) / 2 + size;
    g.fillStyle = '#2b1a14';
    lines.forEach((t, i) => g.fillText(t, 300, first + i * step));
  }
  if (userName()) { g.fillStyle = '#ffe3a0'; g.font = 'bold 36px sans-serif'; g.fillText(`by ${userName()}`, withComment ? 60 : 250, STORY_H - 62, 440); }
  if (face && !withComment) g.drawImage(face, 50, STORY_H - 216, 176, 176);
  const logo = $('.logo');
  if (logo?.complete && logo.naturalWidth) g.drawImage(logo, withComment ? 750 : 730, STORY_H - (withComment ? 122 : 150), 290, 290*logo.naturalHeight/logo.naturalWidth);
  // コメントなし版は、評価の部分を金の枠で囲む
  if (!withComment) {
    g.strokeStyle = '#f7be3c';
    g.lineWidth = 6; g.beginPath(); g.roundRect(32, photoH + 14, STORY_W - 64, panel - 46, 28); g.stroke();
    g.lineWidth = 2; g.beginPath(); g.roundRect(42, photoH + 24, STORY_W - 84, panel - 66, 20); g.stroke();
  }
  return c;
}
const cardFile = (canvas, name) => toFile(canvas.toDataURL('image/jpeg', 0.92), name);

// シェアの前に画像を見せて、写真の位置と大きさを指や拡大バーで直せる
function cropShare(render, name, text) {
  const crop = newCrop(), el = document.createElement('div');
  el.className = 'cropper';
  el.innerHTML = `<p>写真は指で動かせます。2本指かバーで拡大</p><canvas width="${STORY_W}" height="${STORY_H}" aria-label="シェアする画像のプレビュー"></canvas>
    <label>拡大<input type="range" min="1" max="3" step="0.01" value="1"></label>
    <div><button type="button" class="btn" data-x="close">やめる</button><button type="button" class="btn" data-x="reset">元に戻す</button><button type="button" class="btn primary" data-x="share">📤 シェアする</button></div>`;
  $('#dlg').append(el);
  const view = $('canvas', el), slider = $('input', el);
  let drawing = false, again = false, last = null;
  const paint = async () => {
    if (drawing) { again = true; return; }
    drawing = true;
    try { do { again = false; last = await render(crop); view.getContext('2d').drawImage(last, 0, 0); } while (again); }
    catch { toast('画像を作れませんでした。'); el.remove(); }
    drawing = false;
  };
  const zoom = z => { crop.zoom = Math.min(3, Math.max(1, z)); slider.value = crop.zoom; paint(); };
  const points = new Map();
  view.onpointerdown = e => { view.setPointerCapture(e.pointerId); points.set(e.pointerId, {x:e.clientX, y:e.clientY}); };
  view.onpointerup = view.onpointercancel = e => points.delete(e.pointerId);
  view.onpointermove = e => {
    const from = points.get(e.pointerId);
    if (!from) return;
    const to = {x:e.clientX, y:e.clientY}, other = [...points].find(([id]) => id !== e.pointerId)?.[1];
    points.set(e.pointerId, to);
    if (other) {
      const before = Math.hypot(from.x - other.x, from.y - other.y), after = Math.hypot(to.x - other.x, to.y - other.y);
      return before > 20 && zoom(crop.zoom * after / before);
    }
    const box = view.getBoundingClientRect(), scale = STORY_H / box.height;  // 画面の1pxが画像の何pxか
    const img = images.get(el.photo);
    Promise.resolve(img).then(i => { if (!i) return; crop.cx -= (to.x - from.x) * scale * crop.perPx / i.width; crop.cy -= (to.y - from.y) * scale * crop.perPx / i.height; paint(); });
  };
  slider.oninput = () => zoom(+slider.value);
  $('[data-x="close"]', el).onclick = () => el.remove();
  $('[data-x="reset"]', el).onclick = () => { Object.assign(crop, newCrop()); zoom(1); };
  $('[data-x="share"]', el).onclick = async () => { if (!last) return; const file = await cardFile(last, name); el.remove(); share([file], text); };
  paint();
  return el;
}

async function share(files, text) {
  navigator.clipboard?.writeText(text).catch(() => {});
  if (!navigator.canShare?.({files})) {
    files.forEach(f => download(f, f.name));
    return toast('画像を保存しました。Instagramから投稿してね(文章はコピー済み)。');
  }
  toast('文章はコピーしたよ📋 投稿画面で貼り付けてね！');
  try { await navigator.share({files}); }
  catch (e) { if (e.name !== 'AbortError') toast('シェアできませんでした。もう一度押してください。'); }
}

// 折りたたみの中のチェックボックス
const picks = (key, title, list, chosen = [], extra = '', open = false) => `<details class="picks" ${chosen?.length || open ? 'open' : ''}><summary>${title}</summary><div>${list.map((n,i) => `<label><input type="checkbox" name="${key}${i}" ${chosen?.includes(n) ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div>${extra}</details>`;

const WAITS = ['待ちなし','10分くらい','20分くらい','30分くらい','1時間くらい','1時間以上'];
const EXTRA_IDEAS = ['大盛り','薬味追加','天ぷら追加','温泉玉子','おかわり','そば湯割り'];
// 「1,200円」「¥1200」などから金額を読む。読めない書き方なら null
const yenOf = t => { const n = String(t ?? '').normalize('NFKC').replace(/[,，円¥￥\s]/g, ''); return /^\d+$/.test(n) ? +n : null; };
const yenText = t => yenOf(t) == null ? String(t ?? '') : `¥${yenOf(t).toLocaleString('ja-JP')}`;
const moneyRows = v => [[v.menu || 'そば', v.price], ...(v.extras || []).map(x => [x.name || '追加', x.price]), ['そば前', v.maePrice]].filter(([, price]) => price);
const total = v => moneyRows(v).reduce((a, [, price]) => a + (yenOf(price) || 0), 0);
const moneyBox = v => moneyRows(v).length ? `<div class="money">${moneyRows(v).map(([n, price]) => `<div><span>${esc(n)}</span><span>${esc(yenText(price))}</span></div>`).join('')}${total(v) ? `<div class="sum"><span>合計</span><b>¥${total(v).toLocaleString('ja-JP')}</b></div>` : ''}</div>` : '';

// メニューの写真は小さく並べ、タップで大きくする
const menuStrip = list => list.length ? `<div class="menupics"><small>📋 メニュー(タップで拡大)</small><div>${list.map((p,i) => `<img src="${esc(p)}" alt="メニュー${i+1}">`).join('')}</div></div>` : '';
document.addEventListener('click', e => { if (e.target.matches?.('.menupics img')) e.target.classList.toggle('big-menu'); });

async function detail(v) {
  const d = $('#dlg'), [photos, menuPics] = splitPhotos(v, await fullPhotos(v));
  d.innerHTML = `<div>${xClose('xdetail')}${photos.length ? `<div class="gallery">${photos.map(p => `<img class="big" src="${esc(p)}" alt="">`).join('')}</div>` : ''}
    ${photos.length > 1 ? '<button class="btn small" id="reorder">⇄ 写真の順番を入れ換える</button>' : ''}
    <div class="review-head"><div><h2>${esc(v.label)}</h2><p class="note">${jpDate(v.date)} · ${nth(v)}回目</p>${addressLink(v.shop, v.address, v.loc)}</div>
      <div class="bigscore">${v.scores ? stars(v) : ''}</div></div>
    <div class="tags">${[v.type, v.menu, v.area, v.wait && `⏳ ${v.wait}`, v.stamp && '現地スタンプ', v.mata && '🔁 また食べたい'].filter(Boolean).map(t => `<span>${esc(t)}</span>`).join('')}</div>
    <button class="btn small likebtn ${v.liked ? 'on' : ''}" id="like" aria-pressed="${!!v.liked}">${v.liked ? '♥ お気に入り' : '♡ お気に入りにする'}</button>
    ${moneyBox(v)}
    ${menuStrip(menuPics)}
    ${v.mae?.length || v.maeNote ? `<div class="tags">🍶 ${[...(v.mae || []), v.maeNote].filter(Boolean).map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
    ${v.tips?.length ? `<div class="tags">📝 ${v.tips.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
    ${v.memo ? `<p class="memo">${esc(v.memo)}</p>` : ''}
    ${v.tags?.length ? `<div class="tags">${v.tags.map(t => `<span>#${esc(t)}</span>`).join('')}</div>` : ''}
    ${!v.scores ? '<p class="note">この日は記録のみです。「編集」で点数とレビューを足せます。</p>' : AXES.map(([k,n]) => `<div class="meter"><span>${esc(axisName(v,k,n))}</span><i><u style="width:${v.scores[k]*10}%"></u></i><b>${esc(v.scores[k])}</b></div>`).join('')}
    ${v.side != null ? `<div class="meter"><span>天ぷら・一品</span><i><u style="width:${v.side*10}%"></u></i><b>${esc(v.side)}</b></div>` : ''}
    ${photos.length ? `<div class="sharebox"><b>📤 Instagramなどにシェア</b>${photos.length > 1 ? `<p class="note">シェアする写真を1枚選んでね</p><div class="pickpic">${photos.map((p,i) => `<button type="button" data-pic="${i}" class="${i ? '' : 'on'}" aria-pressed="${!i}" aria-label="写真${i+1}"><img src="${esc(p)}" alt=""></button>`).join('')}</div>` : '<br>'}<div class="shares"><button class="btn small" id="sharecard">評価＋コメント</button><button class="btn small" id="shareplain">評価だけ(コメントなし)</button><button class="btn small" id="sharephoto">写真＋フレーム</button></div></div>` : ''}
    <div class="actions"><button class="btn danger" id="del">削除</button><button class="btn" id="close">お店に戻る</button><button class="btn primary" id="edit">編集</button></div></div>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0; d.oncancel = null;
  $('#like').onclick = async e => {
    const b = e.target;
    v.liked = !v.liked;
    await tx('visits','readwrite', s => s.put(stored(v))); await refresh();
    b.classList.toggle('on', v.liked); b.setAttribute('aria-pressed', v.liked);
    b.textContent = v.liked ? '♥ お気に入り' : '♡ お気に入りにする';
  };
  if (photos.length) {
    let chosen = 0;
    const pics = d.querySelectorAll('[data-pic]');
    pics.forEach(b => b.onclick = () => { chosen = +b.dataset.pic; pics.forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); });
    const open = (render, name, text) => { const photo = photos[chosen]; cropShare(c => render(photo, c), name, text).photo = photo; };
    $('#sharecard').onclick = () => open((p, c) => reviewCanvas(v, p, true, c), 'soba-review.jpg', caption(v));
    $('#shareplain').onclick = () => open((p, c) => reviewCanvas(v, p, false, c), 'soba-review.jpg', caption(v, false));
    $('#sharephoto').onclick = () => open((p, c) => storyCanvas(p, c, v.label), 'soba-story.jpg', caption(v, false));
  }
  $('#xdetail').onclick = () => d.close();
  if ($('#reorder')) $('#reorder').onclick = () => visitForm(v);
  $('#close').onclick = () => shopPage(shopKey(v));
  $('#edit').onclick = () => visitForm(v);
  $('#del').onclick = async () => { if (!confirm('この記録を削除しますか？元に戻せません。')) return; await txAll(store => { store('visits').delete(v.id); store('photos').delete(v.id); }); d.close(); await refresh(); };
}
