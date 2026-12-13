/* ============================================================
   MIX — timelapse.js
   Запись таймлапса в стиле Procreate:
   кадры снимаются после каждого изменения (штрих, слой, undo),
   при переполнении буфера запись ускоряется (каждый 2-й кадр),
   экспорт — видео MP4/WebM через MediaRecorder + captureStream.
   ============================================================ */
'use strict';

(function () {
  const U = MIX.util;
  const bus = U.bus;
  const engine = MIX.engine;

  const MAX_SIDE = 1280;        // разрешение кадров (длинная сторона)
  const MAX_FRAMES = 1600;      // мягкий лимит буфера
  const MIN_INTERVAL = 1000 / 24;
  const JPEG_Q = 0.72;

  const T = {
    active: false,
    frames: [],       // JPEG-блобы кадров
    skip: 1,          // берём каждый N-й кадр изменения
    changes: 0,
    busy: false,
    pending: false,
    recSec: 20
  };

  const hasMR = typeof window.MediaRecorder === 'function';

  /* ---------- размеры записи ---------- */
  function recSize() {
    const w = engine.doc.w, h = engine.doc.h;
    const s = Math.min(1, MAX_SIDE / Math.max(w, h));
    return { w: Math.max(2, Math.round(w * s)), h: Math.max(2, Math.round(h * s)) };
  }

  /* ---------- съёмка кадра ---------- */
  async function capture(final) {
    if (!T.active && !final) return;
    if (T.busy) { T.pending = true; return; }
    T.busy = true;
    try {
      const { w } = recSize();
      const scale = w / engine.doc.w;
      const flat = engine.flattenCanvas({ scale, background: 'doc' });
      const blob = await U.canvasToBlob(flat, 'image/jpeg', JPEG_Q);
      T.frames.push(blob);
      if (T.frames.length > MAX_FRAMES) {
        // таймлапс ускоряется: прореживаем буфер
        T.frames = T.frames.filter((_, i) => i % 2 === 0);
        T.skip = Math.min(64, T.skip * 2);
        U.toast('Таймлапс: ускоряю запись');
      }
    } catch (err) {
      console.warn('timelapse frame failed', err);
    }
    T.busy = false;
    if (T.pending) { T.pending = false; capture(); }
  }

  function onPixels() {
    if (!T.active) return;
    T.changes++;
    if (T.changes % T.skip !== 0) return;
    capture();
  }

  /* ---------- управление ---------- */
  function start() {
    if (!hasMR) { U.toast('Запись видео не поддерживается этим браузером'); return; }
    if (engine.placement) { U.toast('Завершите размещение фото'); return; }
    T.active = true;
    T.frames = [];
    T.skip = 1;
    T.changes = 0;
    updateBtn();
    capture();
    U.toast('Запись таймлапса включена — каждый штрих попадёт в видео');
  }

  function stop(openSheet) {
    if (!T.active) return;
    T.active = false;
    updateBtn();
    capture(true).then(() => {
      if (openSheet !== false) {
        if (T.frames.length < 2) {
          U.toast('Слишком мало изменений для таймлапса');
        } else {
          openSheetUI();
        }
      }
    });
  }

  function toggle() { if (T.active) stop(); else start(); }

  function resume() {
    if (!hasMR) return;
    T.active = true;
    T.changes = 0;
    updateBtn();
    closeSheet();
    U.toast('Запись продолжается');
  }

  function count() { return T.frames.length; }
  function isActive() { return T.active; }

  function updateBtn() {
    const b = document.getElementById('btnRec');
    if (b) b.classList.toggle('on', T.active);
  }

  /* ---------- выбор кодека ---------- */
  function pickMime() {
    if (!hasMR) return '';
    const list = [
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm'
    ];
    for (const m of list) {
      try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (e) { /* noop */ }
    }
    return '';
  }

  /* ---------- сборка видео ---------- */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function exportVideo(durationSec, onProgress) {
    const n = T.frames.length;
    if (!hasMR || n < 2) throw new Error('Кадров недостаточно');

    const mime = pickMime();
    if (!mime) throw new Error('Браузер не умеет кодировать видео');

    const { w, h } = recSize();
    const canvas = U.makeCanvas(w, h);
    const ctx = canvas.getContext('2d');

    // ручная подача кадров; если requestFrame нет — авто-поток 24 fps
    let stream = null, requestFrame = null;
    try {
      const probe = canvas.captureStream(0);
      const track = probe.getVideoTracks()[0];
      if (track && typeof track.requestFrame === 'function') {
        stream = probe;
        requestFrame = () => track.requestFrame();
      } else if (typeof probe.requestFrame === 'function') {
        stream = probe;
        requestFrame = () => probe.requestFrame();
      } else {
        stream = canvas.captureStream(24);
      }
    } catch (err) {
      stream = canvas.captureStream(24);
    }

    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 10e6 });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const stopped = new Promise((resolve) => { rec.onstop = resolve; });

    const interval = Math.max(MIN_INTERVAL, (durationSec * 1000) / n);

    // первый кадр
    let bmp = await createImageBitmap(T.frames[0]);
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();

    rec.start();
    if (requestFrame) requestFrame();

    for (let i = 1; i < n; i++) {
      await sleep(interval);
      bmp = await createImageBitmap(T.frames[i]);
      ctx.drawImage(bmp, 0, 0, w, h);
      bmp.close();
      if (requestFrame) requestFrame();
      if (onProgress && i % 24 === 0) onProgress(i / n);
    }

    await sleep(Math.max(interval, 150) + 80);
    rec.stop();
    await stopped;

    const type = mime.split(';')[0];
    if (onProgress) onProgress(1);
    return new Blob(chunks, { type });
  }

  /* ---------- окно таймлапса ---------- */
  const SHEET_ID = 'timelapseSheet';
  const player = { timer: null, i: 0, playing: false, busy: false, interval: 90 };

  function closeSheet() {
    stopPlayer();
    const sheet = document.getElementById(SHEET_ID);
    if (sheet) sheet.hidden = true;
  }

  function stopPlayer() {
    player.playing = false;
    if (player.timer) { clearInterval(player.timer); player.timer = null; }
  }

  function frameInterval(sec) {
    const n = T.frames.length;
    if (!n) return MIN_INTERVAL;
    return Math.max(MIN_INTERVAL, (sec * 1000) / n);
  }

  function drawFrame(ctx, w, h, blob) {
    return createImageBitmap(blob).then((bmp) => {
      ctx.drawImage(bmp, 0, 0, w, h);
      bmp.close();
    });
  }

  async function openSheetUI() {
    const sheet = document.getElementById(SHEET_ID);
    const inner = document.getElementById('timelapseSheetInner');
    if (!sheet || !inner) return;
    if (T.frames.length < 2) { U.toast('Слишком мало изменений для таймлапса'); return; }
    inner.innerHTML = '';

    const head = U.el('div', 'sh-head', '<div class="sh-title">Таймлапс</div>');
    const closeBtn = U.el('button', 'sh-close', U.icon('close', 20));
    closeBtn.addEventListener('click', closeSheet);
    head.appendChild(closeBtn);
    inner.appendChild(head);

    const body = U.el('div', 'sh-body');

    const wrap = U.el('div', 'tl-wrap');
    const { w, h } = recSize();
    const cv = U.makeCanvas(w, h);
    cv.className = 'tl-canvas';
    wrap.appendChild(cv);
    const playBtn = U.el('button', 'tl-play', U.icon('play', 30));
    playBtn.title = 'Воспроизвести';
    wrap.appendChild(playBtn);
    body.appendChild(wrap);

    const info = U.el('div', 'hint', '');
    body.appendChild(info);
    function updateInfo() {
      const n = T.frames.length;
      const dur = (frameInterval(T.recSec) * n) / 1000;
      const mime = pickMime();
      const fmt = mime.indexOf('mp4') >= 0 ? 'MP4' : 'WebM';
      info.textContent = n + ' кадров · итог ≈ ' + Math.round(dur) + ' с · формат ' + fmt;
    }
    updateInfo();

    body.appendChild(U.el('div', 'form-label', 'Длительность'));
    const seg = U.el('div', 'seg');
    [[10, '10 с'], [20, '20 с'], [30, '30 с'], [60, '60 с']].forEach(([v, label]) => {
      const b = U.el('button', 'seg-btn' + (v === T.recSec ? ' active' : ''), label);
      b.addEventListener('click', () => {
        T.recSec = v;
        seg.querySelectorAll('.seg-btn').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        updateInfo();
        if (player.playing) startPlayer(true);
      });
      seg.appendChild(b);
    });
    body.appendChild(seg);

    const hint = U.el('div', 'hint',
      'Таймлапс записывает только рисунок — без панелей и зума. ' +
      'MP4 понимают все мессенджеры; WebM легче, но поддерживают не все приложения.');
    body.appendChild(hint);

    inner.appendChild(body);

    const actions = U.el('div', 'sh-actions');
    const resumeBtn = U.el('button', 'btn btn-secondary', U.icon('rec', 18) + ' Дорисовать ещё');
    resumeBtn.addEventListener('click', resume);
    const saveBtn = U.el('button', 'btn btn-secondary', U.icon('download', 18) + ' Скачать');
    saveBtn.addEventListener('click', () => doExport(false, saveBtn));
    const shareBtn = U.el('button', 'btn btn-primary btn-big', U.icon('share', 18) + ' Поделиться');
    shareBtn.addEventListener('click', () => doExport(true, shareBtn));
    actions.appendChild(resumeBtn);
    actions.appendChild(saveBtn);
    actions.appendChild(shareBtn);
    inner.appendChild(actions);

    sheet.hidden = false;

    /* плеер */
    const ctx = cv.getContext('2d');
    let bmp0 = await createImageBitmap(T.frames[0]);
    ctx.drawImage(bmp0, 0, 0, w, h);
    bmp0.close();

    function startPlayer(keepPlaying) {
      stopPlayer();
      player.i = 0;
      player.playing = true;
      playBtn.innerHTML = U.icon('pause', 26);
      const iv = frameInterval(T.recSec);
      player.timer = setInterval(async () => {
        if (player.busy || !player.playing) return;
        player.busy = true;
        try {
          await drawFrame(ctx, w, h, T.frames[player.i]);
          player.i = (player.i + 1) % T.frames.length;
        } catch (e) { /* пропускаем битый кадр */ }
        player.busy = false;
      }, Math.max(MIN_INTERVAL, iv));
      if (keepPlaying !== true) player.i = 0;
    }

    playBtn.addEventListener('click', () => {
      if (player.playing) { stopPlayer(); playBtn.innerHTML = U.icon('play', 30); }
      else startPlayer();
    });
    startPlayer();
  }

  async function doExport(share, btn) {
    const old = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = U.icon('rec', 18) + ' Кодирую…';
    try {
      const blob = await exportVideo(T.recSec, (p) => {
        btn.innerHTML = 'Кодирую… ' + Math.round(p * 100) + '%';
      });
      const ext = blob.type === 'video/mp4' ? 'mp4' : 'webm';
      const name = (window.MIX.app ? sanitizeName(window.MIX.app.artworkName) : 'mix') + '-timelapse.' + ext;
      if (share) await MIX.share.share(blob, name);
      else MIX.share.download(blob, name);
    } catch (err) {
      console.warn(err);
      U.toast('Не удалось собрать видео: ' + (err && err.message ? err.message : 'ошибка'));
    }
    btn.disabled = false;
    btn.innerHTML = old;
  }

  function sanitizeName(s) {
    return (s || 'mix').trim().replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '_').slice(0, 60) || 'mix';
  }

  bus.on('pixels', onPixels);

  window.MIX.timelapse = {
    start, stop, toggle, resume,
    count, isActive,
    openSheet: openSheetUI,
    closeSheet,
    exportVideo,
    supported: () => hasMR && !!pickMime()
  };
})();
