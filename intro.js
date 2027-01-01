/* ---------- 起動画面とロード画面(利用者の動画) ---------- */
const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// 一度まとめて読み込んでから再生する(保存版からでも再生できるように)
const videoUrl = async name => URL.createObjectURL(await (await fetch(name)).blob());

function videoLayer(id, loop) {
  const box = document.createElement('div');
  box.id = id; box.className = 'videolayer';
  box.innerHTML = `<video playsinline muted ${loop ? 'loop' : ''}></video>`;
  document.body.append(box);
  return box;
}

// 起動画面。共有やメールのリンクから開いた時は出さない
function splash() {
  if (calmMotion() || location.hash || /[?&](url|text|title)=/.test(location.search)) return Promise.resolve();
  return new Promise(ok => {
    const box = videoLayer('intro'), v = box.firstChild;
    box.insertAdjacentHTML('beforeend', '<button type="button" id="introsound" hidden>🔊 タップで声をきく</button><button type="button" id="introskip">スキップ</button>');
    let src = '', done = false, timer;
    const end = () => {
      if (done) return;
      done = true; clearTimeout(timer); box.classList.add('out');
      setTimeout(() => { box.remove(); if (src) URL.revokeObjectURL(src); ok(); }, 300);
    };
    const wait = () => { clearTimeout(timer); timer = setTimeout(end, 7000); };
    wait();
    v.onended = v.onerror = end;
    v.onplaying = () => box.classList.add('ready');
    box.querySelector('#introskip').onclick = e => { e.stopPropagation(); end(); };
    // 音は、止められた時だけ消して流し、画面を押したら最初から声つきで流し直す
    box.onclick = () => {
      if (!v.muted || !src) return;
      v.muted = false; v.currentTime = 0; v.play().catch(end);
      box.querySelector('#introsound').hidden = true; wait();
    };
    videoUrl('splash.mp4').then(async url => {
      if (done) return URL.revokeObjectURL(url);
      v.src = src = url; v.muted = false;
      try { await v.play(); }
      catch { v.muted = true; box.querySelector('#introsound').hidden = false; v.play().catch(end); }
    }).catch(end);
  });
}

// ロード画面。画面を押すと隠せる(裏の処理は続く)
let loadingBox, loadingSrc;
function loading(on) {
  if (!on) { loadingBox?.remove(); loadingBox = null; return; }
  if (loadingBox) return;
  const box = loadingBox = videoLayer('loading', true), v = box.firstChild;
  box.onclick = () => loading(false);
  if (calmMotion()) { box.insertAdjacentHTML('beforeend', '<p>おそばを茹でています…</p>'); return; }
  (loadingSrc ||= videoUrl('loading.mp4')).then(url => { v.src = url; v.muted = true; v.play().catch(() => {}); }).catch(() => { loadingSrc = null; });
}
