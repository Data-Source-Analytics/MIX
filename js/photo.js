/* ============================================================
   MIX — photo.js
   Импорт фото из «Фото»/«Файлов» как слой:
   перетаскивание, щипок (масштаб + поворот), отражение
   ============================================================ */
'use strict';

(function () {
  const U = MIX.util;
  const bus = U.bus;
  const engine = MIX.engine;

  /* ---------- выбор файла ---------- */
  function pick() {
    const input = document.getElementById('fileInput');
    if (!input) return;
    input.value = '';
    input.click();
  }

  function loadViaImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => { URL.revokeObjectURL(url); resolve(im); };
      im.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
      im.src = url;
    });
  }

  async function onFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (file.type && !/^image\//.test(file.type)) { U.toast('Это не изображение'); return; }
    if (file.size > 60 * 1024 * 1024) { U.toast('Файл слишком большой (>60 МБ)'); return; }

    let img = null;
    try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (err1) {
      try { img = await createImageBitmap(file); }
      catch (err2) {
        try { img = await loadViaImage(file); }
        catch (err3) { U.toast('Не удалось открыть фото'); return; }
      }
    }
    begin(img);
  }

  /* ---------- режим размещения ---------- */
  function initialPlacement(img) {
    const dw = engine.doc.w, dh = engine.doc.h;
    const iw = img.width || img.naturalWidth || 1;
    const ih = img.height || img.naturalHeight || 1;
    const s = Math.min((dw * 0.72) / iw, (dh * 0.72) / ih);
    return { img, iw, ih, x: dw / 2, y: dh / 2, scale: s, rot: 0, flip: false };
  }

  function begin(img) {
    if (!img) return;
    if (MIX.text && MIX.text.editing()) MIX.text.cancel();
    engine.placement = initialPlacement(img);
    const bar = document.getElementById('placeBar');
    if (bar) bar.hidden = false;
    engine.requestRender();
    U.toast('Перетащите фото · щипок — масштаб и поворот', 3200);
  }

  function reset() {
    const p = engine.placement;
    if (!p) return;
    const fresh = initialPlacement(p.img);
    p.x = fresh.x; p.y = fresh.y; p.scale = fresh.scale; p.rot = 0; p.flip = false;
    engine.requestRender();
  }

  function flipH() {
    const p = engine.placement;
    if (!p) return;
    p.flip = !p.flip;
    engine.requestRender();
  }

  function cancel() {
    engine.placement = null;
    const bar = document.getElementById('placeBar');
    if (bar) bar.hidden = true;
    engine.requestRender();
  }

  function commit() {
    const p = engine.placement;
    if (!p) return;
    engine.addImageLayer(p);
    cancel();
    U.toast('Фото добавлено как слой');
  }

  function active() { return !!engine.placement; }

  /* ---------- панель управления размещением ---------- */
  function buildBar() {
    const bar = document.getElementById('placeBar');
    if (!bar) return;
    bar.innerHTML = '';

    const mk = (icon, label, cls, fn) => {
      const b = U.el('button', 'fb-btn' + (cls ? ' ' + cls : ''), U.icon(icon, 20) + '<span>' + label + '</span>');
      b.addEventListener('click', fn);
      return b;
    };

    bar.appendChild(mk('flip', 'Отразить', '', flipH));
    bar.appendChild(mk('reset', 'Сброс', '', reset));
    const info = U.el('div', 'fb-info', 'Фото');
    info.id = 'placeScale';
    bar.appendChild(info);
    bar.appendChild(mk('close', 'Отмена', 'danger', cancel));
    bar.appendChild(mk('check', 'Вставить', 'primary', commit));
  }

  bus.on('doc', cancel);

  window.MIX.photo = { pick, begin, reset, flipH, cancel, commit, active, buildBar, onFile };
})();
