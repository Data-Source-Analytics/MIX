/* ============================================================
   MIX — export.js
   Экспорт PNG/JPEG/WebP и отправка в мессенджеры (Web Share API)
   ============================================================ */
'use strict';

(function () {
  const U = MIX.util;

  const FORMATS = {
    png: { mime: 'image/png', ext: 'png', label: 'PNG (без потерь)' },
    jpeg: { mime: 'image/jpeg', ext: 'jpg', label: 'JPEG (маленький файл)' },
    webp: { mime: 'image/webp', ext: 'webp', label: 'WebP (эффективный)' }
  };

  async function buildBlob(opts) {
    opts = opts || {};
    const format = FORMATS[opts.format] || FORMATS.png;
    const scale = opts.scale || 1;
    const background = opts.background || 'doc';

    const flat = MIX.engine.flattenCanvas({ scale, background: format.mime === 'image/jpeg' && background === 'transparent' ? 'white' : background });
    return U.canvasToBlob(flat, format.mime, opts.quality !== undefined ? opts.quality : 0.92);
  }

  function canShareFiles(blob) {
    try {
      if (!navigator.canShare || !navigator.share) return false;
      const file = new File([blob], 'test.' + (blob.type.split('/')[1] || 'png'), { type: blob.type });
      return navigator.canShare({ files: [file] });
    } catch (e) { return false; }
  }

  /* расширение по MIME-типу (включая видео таймлапса) */
  function extOf(type) {
    if (type === 'image/png') return 'png';
    if (type === 'image/webp') return 'webp';
    if (type === 'image/jpeg') return 'jpg';
    if (type === 'video/mp4') return 'mp4';
    if (type === 'video/webm') return 'webm';
    return 'bin';
  }

  async function share(blob, name) {
    const ext = extOf(blob.type);
    try {
      const file = new File([blob], (name || 'mix-artwork') + '.' + ext, { type: blob.type });
      if (canShareFiles(blob)) {
        await navigator.share({
          files: [file],
          title: name || 'MIX',
          text: 'Создано в MIX — студии рисования'
        });
        return { ok: true, method: 'share' };
      }
      if (navigator.share) {
        // делимся хотя бы текстом — «шторка» откроется
        await navigator.share({ title: name || 'MIX', text: 'Создано в MIX — студии рисования' });
        return { ok: true, method: 'share-text' };
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return { ok: false, cancelled: true };
      // fallthrough
    }
    // запасной путь: открыть в новой вкладке (долгое нажатие → «Поделиться»/«Сохранить»)
    openInTab(blob);
    return { ok: true, method: 'tab' };
  }

  function openInTab(blob) {
    try {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 60000);
      U.toast('Открыто в новой вкладке: долгое нажатие → «Поделиться» или «Сохранить в Фото»', 4200);
    } catch (e) {
      download(blob);
    }
  }

  function download(blob, name) {
    try {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = (name || 'mix-artwork') + '.' + extOf(blob.type);
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 30000);
    } catch (e) {
      U.toast('Не удалось сохранить файл');
    }
  }

  async function copy(blob, opts) {
    try {
      if (navigator.clipboard && window.ClipboardItem) {
        let b = blob;
        if (blob.type !== 'image/png') {
          // буфер обмена iOS понимает только PNG;
          // пересобираем с теми же масштабом и фоном, что выбрал пользователь
          const o = opts || {};
          const flat = MIX.engine.flattenCanvas({ scale: o.scale || 1, background: o.background || 'doc' });
          b = await U.canvasToBlob(flat, 'image/png');
        }
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]);
        U.toast('Изображение скопировано');
        return true;
      }
    } catch (e) { /* noop */ }
    U.toast('Копирование не поддерживается этим браузером');
    return false;
  }

  window.MIX.share = {
    FORMATS,
    extOf,
    buildBlob,
    share,
    download,
    copy,
    canShareFiles
  };
})();
