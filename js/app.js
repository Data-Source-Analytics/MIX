/* ============================================================
   MIX — app.js
   Сборка интерфейса, панели, галерея, экспорт, настройки
   ============================================================ */
'use strict';

(function () {
  const U = MIX.util;
  const bus = U.bus;
  const engine = MIX.engine;
  const brushes = MIX.brushes;
  const color = MIX.color;
  const gallery = MIX.gallery;
  const shareAPI = MIX.share;

  const VERSION = '1.2.0';
  const SETTINGS_KEY = 'mix:settings';
  const LAST_KEY = 'mix:lastArt';
  const COUNTER_KEY = 'mix:counter';

  /* ---------- состояние приложения ---------- */
  const app = {
    tool: 'brush',
    artworkId: null,
    artworkName: 'Без названия',
    artworkCreatedAt: Date.now(),
    settings: {
      theme: 'dark',
      fingerDraw: true,
      palmRejection: true,
      pressureCurve: 'linear',
      autosave: true,
      symmetry: 'off'
    }
  };

  /* ---------- настройки ---------- */
  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) Object.assign(app.settings, JSON.parse(raw));
    } catch (e) { /* ignore */ }
  }
  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(app.settings)); } catch (e) { /* ignore */ }
  }

  function applyTheme() {
    const el = document.getElementById('app');
    let theme = app.settings.theme;
    if (theme === 'system') {
      theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    el.setAttribute('data-theme', theme);
    // дублируем тему на <html>: фон резиновой прокрутки за пределами #app
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f2f0fa' : '#0d0b16');
    const cs = getComputedStyle(el);
    engine.setStageBackdrop(cs.getPropertyValue('--stage-bg').trim() || '#171426');
  }

  /* ---------- инструменты ---------- */
  app.setTool = function (t) {
    app.tool = t;
    document.querySelectorAll('#railLeft [data-tool]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tool === t);
    });
    if (t !== 'text' && MIX.text && MIX.text.editing()) MIX.text.cancel(false);
    if (t === 'brush' || t === 'eraser') bus.emit('brush', brushes.current());
    bus.emit('tool', t);
  };

  /* панель цвета открывается и из текстового инструмента */
  app.openPanel = openPanel;

  /* ---------- панели ---------- */
  function closePanels() {
    ['brushPanel', 'layersPanel', 'colorPanel'].forEach((id) => {
      const p = document.getElementById(id);
      if (p) p.classList.remove('open');
    });
    const scrim = document.getElementById('panelScrim');
    if (scrim) scrim.hidden = true;
  }

  function openPanel(id) {
    ['brushPanel', 'layersPanel', 'colorPanel'].forEach((pid) => {
      const p = document.getElementById(pid);
      if (!p) return;
      if (pid === id) p.classList.add('open');
      else p.classList.remove('open');
    });
    // панель цвета строится лениво — при первом открытии
    if (id === 'colorPanel' && window.MIX.color && MIX.color.ensureBuilt) MIX.color.ensureBuilt();
    // превью кистей могли устареть, пока панель была закрыта
    if (id === 'brushPanel' && typeof rebuildPreviews !== 'undefined' && rebuildPreviews.flush) rebuildPreviews.flush();
    const scrim = document.getElementById('panelScrim');
    if (scrim) scrim.hidden = false;
  }

  function togglePanel(id) {
    const p = document.getElementById(id);
    if (p && p.classList.contains('open')) closePanels();
    else openPanel(id);
  }

  /* ---------- имя работы ---------- */
  function updateNameUI() {
    const b = document.getElementById('artworkName');
    if (b) b.textContent = app.artworkName || 'Без названия';
    document.title = (app.artworkName || 'Без названия') + ' — MIX';
  }

  function inputModal(title, value) {
    return new Promise((resolve) => {
      const sheet = document.getElementById('modal');
      const inner = document.getElementById('modalInner');
      inner.innerHTML = '';
      const mTitle = U.el('div', 'modal-title', title);
      const input = U.el('input', 'modal-input');
      input.value = value || '';
      input.spellcheck = false;
      const actions = U.el('div', 'modal-actions');
      const cancel = U.el('button', 'btn btn-secondary', 'Отмена');
      const ok = U.el('button', 'btn btn-primary', 'ОК');
      actions.appendChild(cancel); actions.appendChild(ok);
      inner.appendChild(mTitle); inner.appendChild(input); inner.appendChild(actions);
      sheet.hidden = false;
      setTimeout(() => { input.focus(); input.select(); }, 60);

      const done = (val) => { sheet.hidden = true; resolve(val); };
      ok.addEventListener('click', () => done(input.value.trim()));
      cancel.addEventListener('click', () => done(null));
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') done(input.value.trim());
        if (e.key === 'Escape') done(null);
      });
    });
  }

  /* Замена нативного confirm(): в standalone-PWA на iPad
     alert/confirm/prompt не работают — страница молча получает false. */
  function confirmModal(title, message, okLabel) {
    return new Promise((resolve) => {
      const sheet = document.getElementById('modal');
      const inner = document.getElementById('modalInner');
      inner.innerHTML = '';
      const mTitle = U.el('div', 'modal-title', title);
      const msg = U.el('div', 'modal-text', message || '');
      const actions = U.el('div', 'modal-actions');
      const cancel = U.el('button', 'btn btn-secondary', 'Отмена');
      const ok = U.el('button', 'btn btn-danger', okLabel || 'Удалить');
      actions.appendChild(cancel); actions.appendChild(ok);
      inner.appendChild(mTitle); inner.appendChild(msg); inner.appendChild(actions);
      sheet.hidden = false;

      const done = (v) => { sheet.hidden = true; resolve(v); };
      ok.addEventListener('click', () => done(true));
      cancel.addEventListener('click', () => done(false));
    });
  }

  /* ============================================================
     ПАНЕЛЬ КИСТЕЙ
     ============================================================ */
  const GROUPS = ['Эскиз', 'Чернила', 'Живопись', 'Инструменты', 'Ластики'];

  function drawBrushPreview(cnv, brush) {
    const W = cnv.width, H = cnv.height;
    const ctx = cnv.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = brush.erase ? '#a9adbd' : '#f4f2ee';
    ctx.fillRect(0, 0, W, H);

    if (brush.tool === 'smudge') {
      const g = ctx.createLinearGradient(0, 0, W, 0);
      g.addColorStop(0, 'rgba(60,60,90,0.05)');
      g.addColorStop(0.45, 'rgba(60,60,90,0.45)');
      g.addColorStop(1, 'rgba(60,60,90,0.15)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(8, H / 2);
      ctx.quadraticCurveTo(W / 2, H / 2 - 6, W - 8, H / 2 + 4);
      ctx.lineTo(W - 8, H / 2 + 14);
      ctx.quadraticCurveTo(W / 2, H / 2 + 4, 8, H / 2 + 14);
      ctx.closePath();
      ctx.fill();
      return;
    }
    if (brush.tool === 'fill') {
      ctx.fillStyle = color.current;
      ctx.beginPath();
      ctx.moveTo(10, H - 8);
      ctx.quadraticCurveTo(W * 0.4, H * 0.15, W - 10, H / 2);
      ctx.quadraticCurveTo(W * 0.55, H - 16, 10, H - 8);
      ctx.closePath();
      ctx.fill();
      return;
    }

    const p = brush.p;
    const k = U.clamp((H * 0.55) / Math.max(2, p.size), 0.14, 9);
    const size = Math.max(1.4, p.size * k);
    const useTemp = !brush.erase;
    let target = cnv, tctx = ctx, tmp = null;
    if (useTemp) {
      tmp = U.makeCanvas(W, H);
      tctx = tmp.getContext('2d');
    } else {
      tctx.globalCompositeOperation = 'destination-out';
    }

    const N = 48;
    let prev = null, acc = 0;
    const step = Math.max(1, size * (p.spacing || 0.05));
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const x = 8 + t * (W - 16);
      const y = H / 2 + Math.sin(t * Math.PI * 2) * H * 0.2;
      const pr = 0.3 + 0.7 * Math.sin(t * Math.PI);
      if (!prev) {
        DABstamp(tctx, brush, x, y, size, pr, 0);
        prev = { x, y, pr };
        continue;
      }
      const dx = x - prev.x, dy = y - prev.y;
      const d = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const n = Math.floor((acc + d) / step);
      if (n > 0) {
        const ux = dx / d, uy = dy / d;
        for (let j = 1; j <= n; j++) {
          const along = j * step - acc;
          const ipr = U.lerp(prev.pr, pr, U.clamp(along / d, 0, 1));
          DABstamp(tctx, brush, prev.x + ux * along, prev.y + uy * along, size, ipr, ang);
        }
        acc = acc + d - n * step;
      } else acc += d;
      prev = { x, y, pr };
    }

    if (useTemp) {
      ctx.save();
      ctx.globalAlpha = p.opacity !== undefined ? p.opacity : 1;
      ctx.globalCompositeOperation = brush.blend === 'multiply' ? 'multiply' : 'source-over';
      ctx.drawImage(tmp, 0, 0);
      ctx.restore();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    } else {
      tctx.globalCompositeOperation = 'source-over';
    }
  }

  function DABstamp(ctx, brush, x, y, size, pr, ang) {
    const p = brush.p;
    const s = Math.max(0.6, size * (1 + (p.pressureSize || 0) * (pr - 1)));
    const alpha = U.clamp((p.flow || 0.8) * (1 - (p.pressureOpacity || 0) * (1 - pr)), 0.02, 1);
    let angle = 0;
    if (brush.sprite === 'flat') angle = ((brush.fixedAngle !== undefined ? brush.fixedAngle : -42) * Math.PI) / 180;
    else if (brush.directional) angle = ang + Math.PI / 2;
    MIX.dab.stamp(ctx, brush, color.current, x, y, s, alpha, angle, null);
  }

  const rebuildPreviews = U.debounce(() => {
    // панель кистей закрыта — превью перерисуются при следующем открытии
    const p = document.getElementById('brushPanel');
    if (p && !p.classList.contains('open')) return;
    document.querySelectorAll('#brushPanel .bp-row').forEach((row) => {
      const b = brushes.byId(row.dataset.brushId);
      const cnv = row.querySelector('canvas');
      if (b && cnv) drawBrushPreview(cnv, b);
    });
  }, 220);

  function buildBrushPanel() {
    const inner = document.getElementById('brushPanelInner');
    inner.innerHTML = '';
    const head = U.el('div', 'p-head');
    head.innerHTML = '<div class="p-title">Кисти</div>';
    const closeBtn = U.el('button', 'p-close', U.icon('close', 20));
    closeBtn.addEventListener('click', closePanels);
    head.appendChild(closeBtn);
    inner.appendChild(head);

    const body = U.el('div', 'p-body');
    GROUPS.forEach((g) => {
      const items = brushes.list.filter((b) => b.group === g);
      if (!items.length) return;
      body.appendChild(U.el('div', 'bp-group-title', g));
      items.forEach((b) => {
        const row = U.el('button', 'bp-row');
        row.dataset.brushId = b.id;
        const prev = U.el('div', 'bp-preview');
        const cnv = U.makeCanvas(216, 68);
        cnv.style.width = '100%';
        prev.appendChild(cnv);
        const info = U.el('div', '');
        info.innerHTML = '<div class="bp-name">' + b.name + '</div><div class="bp-sub">' + (b.desc || '') + '</div>';
        row.appendChild(prev);
        row.appendChild(info);
        row.addEventListener('click', () => {
          brushes.setBrush(b.id);
          if (b.tool === 'draw' || b.tool === 'eraser') app.setTool(b.tool === 'draw' ? 'brush' : 'eraser');
          else app.setTool(b.tool === 'smudge' ? 'smudge' : 'fill');
          highlightBrushRows();
        });
        body.appendChild(row);
      });
    });
    inner.appendChild(body);

    const params = U.el('div', 'bp-params');
    params.id = 'brushParams';
    inner.appendChild(params);

    buildBrushParams();
    highlightBrushRows();
    rebuildPreviews();
  }

  function highlightBrushRows() {
    const cur = brushes.current();
    document.querySelectorAll('#brushPanel .bp-row').forEach((row) => {
      row.classList.toggle('active', row.dataset.brushId === cur.id);
    });
    buildBrushParams();
  }

  function buildBrushParams() {
    const box = document.getElementById('brushParams');
    if (!box) return;
    const b = brushes.current();
    box.innerHTML = '';
    if (!b) return;
    const title = U.el('h4', '', b.name);
    box.appendChild(title);

    b.adjust.forEach((key) => {
      const def = brushes.params[key];
      if (!def) return;
      const row = U.el('div', 'param-row');
      const label = U.el('div', 'param-label', def.label);
      const input = U.el('input');
      input.type = 'range';
      input.min = 0; input.max = 1000; input.step = 1;
      input.value = Math.round(tToSlider(key, b.p[key], def) * 1000);
      const val = U.el('div', 'param-val', def.fmt(b.p[key]));
      row.appendChild(label); row.appendChild(input); row.appendChild(val);
      box.appendChild(row);

      input.addEventListener('input', () => {
        const t = input.value / 1000;
        b.p[key] = sliderToT(t, def);
        val.textContent = def.fmt(b.p[key]);
        brushes.save();
        rebuildPreviews();
        bus.emit('brush', b);
      });
    });

    const reset = U.el('button', 'bp-reset', 'Сбросить параметры');
    reset.addEventListener('click', () => {
      brushes.resetBrush(b.id);
      buildBrushParams();
      rebuildPreviews();
      U.toast('Параметры сброшены');
    });
    box.appendChild(reset);
  }

  function tToSlider(key, value, def) {
    if (def.log) {
      const min = Math.max(1, def.min);
      return U.clamp(Math.log(Math.max(1, value)) / Math.log(def.max / min), 0, 1);
    }
    return U.clamp((value - def.min) / (def.max - def.min), 0, 1);
  }
  function sliderToT(t, def) {
    if (def.log) {
      const min = Math.max(1, def.min);
      return min * Math.pow(def.max / min, t);
    }
    return def.min + (def.max - def.min) * t;
  }

  /* ============================================================
     ПАНЕЛЬ СЛОЁВ
     ============================================================ */
  const BLEND_LABELS = {
    'source-over': 'Обычный', 'multiply': 'Умножение', 'screen': 'Экран',
    'overlay': 'Перекрытие', 'darken': 'Замена тёмным', 'lighten': 'Замена светлым',
    'color-dodge': 'Осветление основы', 'color-burn': 'Затемнение основы',
    'hard-light': 'Жёсткий свет', 'soft-light': 'Мягкий свет',
    'difference': 'Разница', 'exclusion': 'Исключение',
    'hue': 'Цветовой тон', 'saturation': 'Насыщенность', 'color': 'Цвет',
    'luminosity': 'Яркость'
  };

  function buildLayersPanel() {
    const inner = document.getElementById('layersPanelInner');
    inner.innerHTML = '';
    const head = U.el('div', 'p-head');
    head.innerHTML = '<div class="p-title">Слои</div>';
    const addBtn = U.el('button', 'p-close', U.icon('plus', 20));
    addBtn.title = 'Новый слой';
    addBtn.addEventListener('click', () => engine.addLayer());
    const closeBtn = U.el('button', 'p-close', U.icon('close', 20));
    closeBtn.style.marginLeft = '6px';
    closeBtn.addEventListener('click', closePanels);
    head.appendChild(addBtn); head.appendChild(closeBtn);
    inner.appendChild(head);

    const controls = U.el('div', 'lp-controls');
    controls.innerHTML =
      '<select id="lpBlend"></select>' +
      '<div class="param-row"><div class="param-label">Непрозрачность</div>' +
      '<input type="range" id="lpOpacity" min="0" max="1000" value="1000">' +
      '<div class="param-val" id="lpOpacityVal">100%</div></div>';
    inner.appendChild(controls);

    const list = U.el('div', 'p-body');
    list.id = 'layerList';
    inner.appendChild(list);

    const actions = U.el('div', 'lp-actions');
    const mk = (icon, title, fn) => {
      const btn = U.el('button', 'l-btn', U.icon(icon, 20));
      btn.title = title;
      btn.addEventListener('click', fn);
      return btn;
    };
    actions.appendChild(mk('up', 'Поднять слой', () => engine.moveLayer(engine.activeIndex, +1)));
    actions.appendChild(mk('down', 'Опустить слой', () => engine.moveLayer(engine.activeIndex, -1)));
    actions.appendChild(mk('duplicate', 'Дублировать', () => engine.duplicateLayer()));
    actions.appendChild(mk('merge', 'Объединить с нижним', () => engine.mergeDown()));
    actions.appendChild(mk('image', 'Импорт фото', () => MIX.photo.pick()));
    actions.appendChild(mk('trash', 'Очистить слой', () => engine.clearLayer()));
    actions.appendChild(mk('lock', 'Блокировка', () => {
      const L = engine.activeLayer();
      if (L) engine.setLayerProps({ locked: !L.locked });
    }));
    actions.appendChild(mk('close', 'Удалить слой', () => engine.deleteLayer()));
    inner.appendChild(actions);

    const sel = controls.querySelector('#lpBlend');
    Object.keys(BLEND_LABELS).forEach((k) => {
      const o = document.createElement('option');
      o.value = k; o.textContent = BLEND_LABELS[k];
      sel.appendChild(o);
    });
    sel.addEventListener('change', () => engine.setLayerProps({ blend: sel.value }));

    const op = controls.querySelector('#lpOpacity');
    let opBefore = null;
    op.addEventListener('pointerdown', () => {
      const L = engine.activeLayer();
      opBefore = L ? L.opacity : null;
    });
    op.addEventListener('input', () => {
      engine.setLayerProps({ opacity: op.value / 1000 }, undefined, false);
      controls.querySelector('#lpOpacityVal').textContent = Math.round(op.value / 10) + '%';
    });
    op.addEventListener('change', () => {
      // один undo-шаг на жест: сравниваем стартовое и конечное значение
      const L = engine.activeLayer();
      if (L && opBefore !== null && Math.abs(opBefore - L.opacity) > 0.0005) {
        engine.pushMetaUndo(L.id, { opacity: opBefore }, { opacity: L.opacity });
      }
      opBefore = null;
    });

    renderLayerList();
  }

  function renderLayerList() {
    const list = document.getElementById('layerList');
    if (!list) return;
    list.innerHTML = '';
    const n = engine.layers.length;
    for (let i = n - 1; i >= 0; i--) {
      const L = engine.layers[i];
      const row = U.el('div', 'layer-row' + (i === engine.activeIndex ? ' active' : '') + (L.visible ? '' : ' l-hidden'));
      row.dataset.layerIndex = i;

      const eye = U.el('button', 'l-btn', U.icon(L.visible ? 'eye' : 'eyeOff', 18));
      eye.addEventListener('click', (e) => {
        e.stopPropagation();
        engine.setLayerProps({ visible: !L.visible }, i);
      });
      row.appendChild(eye);

      const thumb = U.el('div', 'l-thumb');
      const tc = engine.layerThumb(i, 116, 88);
      if (tc) thumb.appendChild(tc);
      row.appendChild(thumb);

      const info = U.el('div', 'l-info');
      info.innerHTML = '<div class="l-name">' + escapeHtml(L.name) + '</div>' +
        '<div class="l-blend">' + (BLEND_LABELS[L.blend] || L.blend) + ' · ' + Math.round(L.opacity * 100) + '%' +
        (L.locked ? ' · 🔒' : '') + '</div>';
      row.appendChild(info);

      row.addEventListener('click', () => engine.selectLayer(i));
      list.appendChild(row);
    }
    syncLayerControls();
  }

  function syncLayerControls() {
    const L = engine.activeLayer();
    if (!L) return;
    const sel = document.getElementById('lpBlend');
    const op = document.getElementById('lpOpacity');
    if (sel) sel.value = L.blend;
    if (op) {
      op.value = Math.round(L.opacity * 1000);
      const v = document.getElementById('lpOpacityVal');
      if (v) v.textContent = Math.round(L.opacity * 100) + '%';
    }
  }

  const refreshLayerThumbs = U.debounce(() => {
    document.querySelectorAll('#layerList .layer-row').forEach((row) => {
      const i = parseInt(row.dataset.layerIndex, 10);
      const box = row.querySelector('.l-thumb');
      if (!box) return;
      box.innerHTML = '';
      const tc = engine.layerThumb(i, 116, 88);
      if (tc) box.appendChild(tc);
    });
  }, 400);

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* ============================================================
     ШИБ: ГАЛЕРЕЯ
     ============================================================ */
  let galleryItemURLs = [];

  function openGallerySheet() {
    const sheet = document.getElementById('gallerySheet');
    const inner = document.getElementById('gallerySheetInner');
    inner.innerHTML = '<div class="sh-head"><div class="sh-title">Галерея</div><button class="sh-close">' + U.icon('close', 20) + '</button></div>' +
      '<div class="sh-body"><div class="g-empty">' + U.icon('gallery', 42) + '<div>Загрузка…</div></div></div>';
    sheet.hidden = false;
    sheet.querySelector('.sh-close').addEventListener('click', () => { sheet.hidden = true; });

    gallery.list().then((items) => {
      galleryItemURLs.forEach((u) => URL.revokeObjectURL(u));
      galleryItemURLs = [];
      const body = inner.querySelector('.sh-body');
      body.innerHTML = '';
      if (!items.length) {
        body.innerHTML = '<div class="g-empty">' + U.icon('gallery', 42) +
          '<div>Галерея пуста.<br>Создайте первую работу — она сохранится автоматически.</div></div>';
      } else {
        const grid = U.el('div', 'g-grid');
        items.forEach((it) => {
          const url = URL.createObjectURL(it.thumb);
          galleryItemURLs.push(url);
          const item = U.el('div', 'g-item');
          const img = U.el('img', 'g-thumb');
          img.src = url;
          img.alt = it.name;
          item.appendChild(img);
          const date = new Date(it.updatedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
          const info = U.el('div', 'g-info');
          info.innerHTML = '<div class="g-name">' + escapeHtml(it.name) + '</div><div class="g-meta">' + date + ' · ' + it.w + '×' + it.h + '</div>';
          item.appendChild(info);

          const actions = U.el('div', 'g-actions');
          const mk = (icon, label, fn, danger) => {
            const b = U.el('button', danger ? 'danger' : '', U.icon(icon, 17) + '<span>' + label + '</span>');
            b.addEventListener('click', fn);
            return b;
          };
          actions.appendChild(mk('gallery', 'Открыть', () => loadArtwork(it.id)));
          actions.appendChild(mk('duplicate', 'Копия', async () => {
            U.toast('Создаю копию…');
            await gallery.duplicate(it.id);
            openGallerySheet();
          }));
          actions.appendChild(mk('share', 'Отправить', () => shareArtworkFromGallery(it.id)));
          actions.appendChild(mk('rename', 'Имя', async () => {
            const name = await inputModal('Название работы', it.name);
            if (name) {
              const art = await gallery.load(it.id);
              if (art) { art.name = name; await gallery.saveArtwork(art); openGallerySheet(); }
            }
          }));
          actions.appendChild(mk('trash', 'Удалить', async () => {
            const ok = await confirmModal('Удалить работу?', '«' + escapeHtml(it.name) + '» будет удалена безвозвратно.');
            if (!ok) return;
            await gallery.remove(it.id);
            if (it.id === app.artworkId) {
              // открытая работа удалена: не даём автосохранению её «воскресить» —
              // создаём чистый холст с новым id и ждём сохранения перед перерисовкой
              localStorage.removeItem(LAST_KEY);
              app.artworkId = null;
              await createArtwork(2048, 1536, { color: '#ffffff', texture: 'fine' });
            }
            openGallerySheet();
          }, true));
          item.appendChild(actions);
          grid.appendChild(item);
        });
        body.appendChild(grid);
      }

      const act = U.el('div', 'sh-actions');
      const newBtn = U.el('button', 'btn btn-primary btn-big', U.icon('plus', 20) + ' Новая работа');
      newBtn.addEventListener('click', () => { sheet.hidden = true; openNewSheet(); });
      act.appendChild(newBtn);
      const closeB = U.el('button', 'btn btn-secondary', 'Закрыть');
      closeB.addEventListener('click', () => { sheet.hidden = true; });
      act.appendChild(closeB);
      inner.appendChild(act);
    }).catch((err) => {
      console.error(err);
      U.toast('Ошибка чтения галереи');
    });
  }

  function shareArtworkFromGallery(id) {
    U.toast('Готовлю изображение…');
    gallery.load(id).then((art) => {
      if (!art) return;
      const flat = flattenArtwork(art, { background: 'doc' });
      U.canvasToBlob(flat, 'image/png').then((blob) => shareAPI.share(blob, sanitizeName(art.name)));
    });
  }

  function flattenArtwork(art, opts) {
    const c = U.makeCanvas(art.w, art.h);
    const ctx = c.getContext('2d');
    if (opts.background !== 'transparent') {
      ctx.fillStyle = opts.background === 'white' ? '#ffffff' : (art.bg ? art.bg.color : '#ffffff');
      ctx.fillRect(0, 0, art.w, art.h);
    }
    (art.layers || []).forEach((L) => {
      if (!L.visible) return;
      ctx.globalAlpha = L.opacity;
      ctx.globalCompositeOperation = L.blend;
      ctx.drawImage(L.canvas, 0, 0);
    });
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    return c;
  }

  /* ---------- загрузка/создание работ ---------- */
  function toEngineLayer(l) {
    const L = engine.makeLayer(l.name, l.canvas.width, l.canvas.height);
    L.opacity = l.opacity !== undefined ? l.opacity : 1;
    L.blend = l.blend || 'source-over';
    L.visible = l.visible !== false;
    L.locked = !!l.locked;
    L.ctx.drawImage(l.canvas, 0, 0);
    return L;
  }

  function loadArtwork(id) {
    gallery.load(id).then((art) => {
      if (!art) { U.toast('Работа не найдена'); return; }
      engine.newDocument(art.w, art.h, art.bg, { silent: true });
      engine.setLayers(art.layers.map(toEngineLayer), art.activeIndex || 0);
      app.artworkId = art.id;
      app.artworkName = art.name;
      app.artworkCreatedAt = art.createdAt;
      updateNameUI();
      try { localStorage.setItem(LAST_KEY, art.id); } catch (e) { /* ignore */ }
      document.getElementById('gallerySheet').hidden = true;
      engine.fitView();
      closePanels();
      U.toast('Открыто: ' + art.name);
    }).catch(() => U.toast('Не удалось открыть работу'));
  }

  function nextArtworkName() {
    let n = 1;
    try {
      n = parseInt(localStorage.getItem(COUNTER_KEY) || '0', 10) + 1;
      localStorage.setItem(COUNTER_KEY, String(n));
    } catch (e) { /* ignore */ }
    return 'Без названия ' + n;
  }

  function createArtwork(w, h, bg) {
    app.artworkId = U.uid();
    app.artworkName = nextArtworkName();
    app.artworkCreatedAt = Date.now();
    engine.newDocument(w, h, bg);
    updateNameUI();
    try { localStorage.setItem(LAST_KEY, app.artworkId); } catch (e) { /* ignore */ }
    renderLayerList();
    return saveCurrent();
  }

  /* ---------- автосохранение ---------- */
  function saveCurrent() {
    if (!app.artworkId) return Promise.resolve();
    try {
      const art = engine.captureArtwork();
      return gallery.save(art, { id: app.artworkId, name: app.artworkName, createdAt: app.artworkCreatedAt })
        .then(() => { try { localStorage.setItem(LAST_KEY, app.artworkId); } catch (e) { /* ignore */ } })
        .catch((err) => {
          console.warn(err);
          U.toast('Не удалось сохранить: возможно, нет места');
        });
    } catch (e) { console.warn(e); return Promise.resolve(); }
  }

  const scheduleSave = U.debounce(() => { if (app.settings.autosave) saveCurrent(); }, 3200);

  /* ============================================================
     ШИБ: НОВАЯ РАБОТА
     ============================================================ */
  const PRESETS = [
    { name: 'iPad 4:3', w: 2048, h: 1536 },
    { name: 'iPad Pro', w: 2732, h: 2048 },
    { name: 'Квадрат', w: 2048, h: 2048 },
    { name: 'A4 150 dpi', w: 1754, h: 2480 },
    { name: 'A4 300 dpi', w: 2480, h: 3508 },
    { name: 'Instagram', w: 1080, h: 1350 },
    { name: 'Widescreen', w: 1920, h: 1080 }
  ];
  const BG_COLORS = [
    { name: 'Белый', color: '#ffffff' },
    { name: 'Кремовый', color: '#f7f1e3' },
    { name: 'Крафт', color: '#c8a96e' },
    { name: 'Серый', color: '#8a8a92' },
    { name: 'Тёмный', color: '#2b2b30' },
    { name: 'Чёрный', color: '#141418' }
  ];
  const TEXTURES = [
    { id: 'none', name: 'Без текстуры' },
    { id: 'fine', name: 'Тонкое зерно' },
    { id: 'rough', name: 'Грубая бумага' },
    { id: 'canvas', name: 'Холст' }
  ];

  function openNewSheet() {
    const sheet = document.getElementById('newSheet');
    const inner = document.getElementById('newSheetInner');
    let preset = PRESETS[0], bg = BG_COLORS[0].color, texture = 'fine';

    inner.innerHTML = '';
    const head = U.el('div', 'sh-head', '<div class="sh-title">Новая работа</div>');
    const closeBtn = U.el('button', 'sh-close', U.icon('close', 20));
    head.appendChild(closeBtn);
    inner.appendChild(head);

    const body = U.el('div', 'sh-body');

    body.appendChild(U.el('div', 'form-label', 'Размер холста'));
    const presetsBox = U.el('div', 'ns-presets');
    PRESETS.forEach((p) => {
      const b = U.el('button', 'ns-preset' + (p === preset ? ' active' : ''));
      b.innerHTML = '<div class="np-name">' + p.name + '</div><div class="np-size">' + p.w + ' × ' + p.h + ' px</div>';
      b.addEventListener('click', () => {
        preset = p;
        presetsBox.querySelectorAll('.ns-preset').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        wInput.value = p.w; hInput.value = p.h;
      });
      presetsBox.appendChild(b);
    });
    body.appendChild(presetsBox);

    const custom = U.el('div', 'ns-custom');
    custom.innerHTML = '<span class="param-label" style="width:auto">Свой:</span>';
    const wInput = U.el('input', 'text-input');
    wInput.type = 'number'; wInput.value = preset.w; wInput.min = 64; wInput.max = 4096;
    const hInput = U.el('input', 'text-input');
    hInput.type = 'number'; hInput.value = preset.h; hInput.min = 64; hInput.max = 4096;
    custom.appendChild(wInput);
    custom.appendChild(hInput);
    body.appendChild(custom);

    body.appendChild(U.el('div', 'form-label', 'Цвет фона'));
    const bgBox = U.el('div', 'ns-bg-swatches');
    BG_COLORS.forEach((c) => {
      const b = U.el('button', 'ns-bg' + (c.color === bg ? ' active' : ''));
      b.style.background = c.color;
      b.title = c.name;
      b.addEventListener('click', () => {
        bg = c.color;
        bgBox.querySelectorAll('.ns-bg').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
      });
      bgBox.appendChild(b);
    });
    body.appendChild(bgBox);

    body.appendChild(U.el('div', 'form-label', 'Текстура'));
    const texSeg = U.el('div', 'seg');
    TEXTURES.forEach((t) => {
      const b = U.el('button', 'seg-btn' + (t.id === texture ? ' active' : ''), t.name);
      b.addEventListener('click', () => {
        texture = t.id;
        texSeg.querySelectorAll('.seg-btn').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
      });
      texSeg.appendChild(b);
    });
    body.appendChild(texSeg);
    body.appendChild(U.el('div', 'hint', 'Текущая работа останется в галерее.'));

    inner.appendChild(body);

    const actions = U.el('div', 'sh-actions');
    const cancel = U.el('button', 'btn btn-secondary', 'Отмена');
    cancel.addEventListener('click', () => { sheet.hidden = true; });
    const create = U.el('button', 'btn btn-primary btn-big', U.icon('plus', 20) + ' Создать');
    create.addEventListener('click', () => {
      const w = U.clamp(parseInt(wInput.value, 10) || 2048, 64, 4096);
      const h = U.clamp(parseInt(hInput.value, 10) || 1536, 64, 4096);
      if (w * h > 4096 * 4096) { U.toast('Слишком большой холст'); return; }
      sheet.hidden = true;
      createArtwork(w, h, { color: bg, texture });
    });
    actions.appendChild(cancel);
    actions.appendChild(create);
    inner.appendChild(actions);

    closeBtn.addEventListener('click', () => { sheet.hidden = true; });
    sheet.hidden = false;
  }

  /* ============================================================
     ШИБ: ЭКСПОРТ
     ============================================================ */
  function openExportSheet() {
    const sheet = document.getElementById('exportSheet');
    const inner = document.getElementById('exportSheetInner');
    let format = 'png', scale = 1, background = 'doc', quality = 0.92;

    inner.innerHTML = '';
    const head = U.el('div', 'sh-head', '<div class="sh-title">Экспорт и отправка</div>');
    const closeBtn = U.el('button', 'sh-close', U.icon('close', 20));
    head.appendChild(closeBtn);
    inner.appendChild(head);

    const body = U.el('div', 'sh-body');

    const nameRow = U.el('div', 'form-row');
    nameRow.innerHTML = '<div class="form-label">Имя файла</div>';
    const nameInput = U.el('input', 'text-input');
    nameInput.value = sanitizeName(app.artworkName);
    nameInput.spellcheck = false;
    nameRow.appendChild(nameInput);
    body.appendChild(nameRow);

    const fmtRow = U.el('div', 'form-row');
    fmtRow.innerHTML = '<div class="form-label">Формат</div>';
    const fmtSeg = U.el('div', 'seg');
    Object.keys(shareAPI.FORMATS).forEach((k) => {
      const f = shareAPI.FORMATS[k];
      const b = U.el('button', 'seg-btn' + (k === format ? ' active' : ''), f.label);
      b.addEventListener('click', () => {
        format = k;
        fmtSeg.querySelectorAll('.seg-btn').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        qualityRow.hidden = (k === 'png');
        bgSeg.querySelectorAll('.seg-btn').forEach((x, i) => { if (i === 2 && k === 'jpeg') x.style.opacity = .4; else x.style.opacity = 1; });
        updateInfo();
      });
      fmtSeg.appendChild(b);
    });
    fmtRow.appendChild(fmtSeg);
    body.appendChild(fmtRow);

    const scaleRow = U.el('div', 'form-row');
    scaleRow.innerHTML = '<div class="form-label">Масштаб</div>';
    const scaleSeg = U.el('div', 'seg');
    [[1, '100%'], [0.75, '75%'], [0.5, '50%'], [0.25, '25%']].forEach(([v, label]) => {
      const b = U.el('button', 'seg-btn' + (v === scale ? ' active' : ''), label);
      b.addEventListener('click', () => {
        scale = v;
        scaleSeg.querySelectorAll('.seg-btn').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        updateInfo();
      });
      scaleSeg.appendChild(b);
    });
    scaleRow.appendChild(scaleSeg);
    body.appendChild(scaleRow);

    const bgRow = U.el('div', 'form-row');
    bgRow.innerHTML = '<div class="form-label">Фон</div>';
    const bgSeg = U.el('div', 'seg');
    [['doc', 'Как в работе'], ['white', 'Белый'], ['transparent', 'Прозрачный']].forEach(([v, label]) => {
      const b = U.el('button', 'seg-btn' + (v === background ? ' active' : ''), label);
      b.addEventListener('click', () => {
        background = v;
        bgSeg.querySelectorAll('.seg-btn').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        updateInfo();
      });
      bgSeg.appendChild(b);
    });
    bgRow.appendChild(bgSeg);
    body.appendChild(bgRow);

    const qualityRow = U.el('div', 'form-row');
    qualityRow.hidden = true;
    qualityRow.innerHTML = '<div class="form-label">Качество</div><div class="param-row"><input type="range" id="exQuality" min="300" max="1000" value="920" style="max-width:220px"><div class="param-val" id="exQualityVal">92%</div></div>';
    body.appendChild(qualityRow);
    const qInput = qualityRow.querySelector('#exQuality');
    const qVal = qualityRow.querySelector('#exQualityVal');
    qInput.addEventListener('input', () => {
      quality = qInput.value / 1000;
      qVal.textContent = Math.round(quality * 100) + '%';
    });

    const info = U.el('div', 'hint', '');
    body.appendChild(info);
    function updateInfo() {
      const w = Math.round(engine.doc.w * scale);
      const h = Math.round(engine.doc.h * scale);
      info.textContent = 'Итоговый размер: ' + w + ' × ' + h + ' px · ' + (background === 'transparent' && format === 'png' ? 'прозрачный фон' : 'фон включён');
    }
    updateInfo();

    inner.appendChild(body);

    const actions = U.el('div', 'sh-actions');
    const shareBtn = U.el('button', 'btn btn-primary btn-big', U.icon('share', 20) + ' Поделиться');
    shareBtn.addEventListener('click', async () => {
      try {
        const blob = await shareAPI.buildBlob({ format, scale, background, quality });
        const res = await shareAPI.share(blob, sanitizeName(nameInput.value));
        if (res && res.method === 'tab') sheet.hidden = true;
      } catch (e) { U.toast('Ошибка экспорта'); }
    });
    const saveBtn = U.el('button', 'btn btn-secondary', U.icon('download', 20) + ' Сохранить файл');
    saveBtn.addEventListener('click', async () => {
      try {
        const blob = await shareAPI.buildBlob({ format, scale, background, quality });
        shareAPI.download(blob, sanitizeName(nameInput.value));
        U.toast('Файл сохраняется…');
      } catch (e) { console.warn(e); U.toast('Не удалось собрать изображение'); }
    });
    const copyBtn = U.el('button', 'btn btn-secondary', U.icon('copy', 20) + ' Копировать');
    copyBtn.addEventListener('click', async () => {
      try {
        const blob = await shareAPI.buildBlob({ format, scale, background, quality });
        await shareAPI.copy(blob, { scale, background });
      } catch (e) { console.warn(e); U.toast('Копирование не удалось'); }
    });
    actions.appendChild(shareBtn);
    actions.appendChild(saveBtn);
    actions.appendChild(copyBtn);
    inner.appendChild(actions);

    closeBtn.addEventListener('click', () => { sheet.hidden = true; });
    sheet.hidden = false;
  }

  function sanitizeName(s) {
    return (s || 'mix-artwork').trim().replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '_').slice(0, 60) || 'mix-artwork';
  }

  /* ============================================================
     ШИБ: НАСТРОЙКИ
     ============================================================ */
  function openSettingsSheet() {
    const sheet = document.getElementById('settingsSheet');
    const inner = document.getElementById('settingsSheetInner');
    const s = app.settings;

    inner.innerHTML = '';
    const head = U.el('div', 'sh-head', '<div class="sh-title">Настройки</div>');
    const closeBtn = U.el('button', 'sh-close', U.icon('close', 20));
    head.appendChild(closeBtn);
    inner.appendChild(head);

    const body = U.el('div', 'sh-body');

    /* внешний вид */
    const g1 = U.el('div', 'set-group');
    g1.innerHTML = '<div class="set-group-title">Внешний вид</div>';
    g1.appendChild(rowWithSeg('Тема', [['dark', 'Тёмная'], ['light', 'Светлая'], ['system', 'Системная']], s.theme, (v) => {
      s.theme = v; saveSettings(); applyTheme();
    }));
    body.appendChild(g1);

    /* рисование */
    const g2 = U.el('div', 'set-group');
    g2.innerHTML = '<div class="set-group-title">Рисование</div>';
    g2.appendChild(rowWithSwitch('Рисование пальцем', 'Отключите, если рисуете только карандашом Apple Pencil (пальцы будут управлять жестами)', s.fingerDraw, (v) => {
      s.fingerDraw = v; saveSettings();
    }));
    g2.appendChild(rowWithSwitch('Игнорировать ладонь', 'Касания ладони не мешают, когда карандаш в работе', s.palmRejection, (v) => {
      s.palmRejection = v; saveSettings();
    }));
    g2.appendChild(rowWithSeg('Отклик на давление', [['linear', 'Линейный'], ['soft', 'Мягкий'], ['hard', 'Резкий']], s.pressureCurve, (v) => {
      s.pressureCurve = v; saveSettings(); engine.setPressureCurve(v);
    }));
    g2.appendChild(rowWithSwitch('Автосохранение', 'Работа сохраняется в галерею автоматически', s.autosave, (v) => {
      s.autosave = v; saveSettings();
    }));
    body.appendChild(g2);

    /* хранилище */
    const g3 = U.el('div', 'set-group');
    g3.innerHTML = '<div class="set-group-title">Данные</div>';
    const storageRow = U.el('div', 'set-row');
    storageRow.innerHTML = '<div><div class="set-label">Занято в галерее</div><div class="set-sub" id="storageInfo">…</div><div class="storage-bar"><div id="storageBar" style="width:0%"></div></div></div>';
    const clearBtn = U.el('button', 'btn btn-danger', 'Очистить');
    clearBtn.addEventListener('click', async () => {
      const ok = await confirmModal('Очистить галерею?', 'Все работы будут удалены безвозвратно. Действие нельзя отменить.', 'Удалить всё');
      if (!ok) return;
      await gallery.clearAll();
      localStorage.removeItem(LAST_KEY);
      app.artworkId = null;
      await createArtwork(2048, 1536, { color: '#ffffff', texture: 'fine' });
      U.toast('Галерея очищена');
      openSettingsSheet();
    });
    storageRow.appendChild(clearBtn);
    g3.appendChild(storageRow);
    body.appendChild(g3);

    /* о приложении */
    const g4 = U.el('div', 'set-group');
    g4.innerHTML = '<div class="set-group-title">О приложении</div>' +
      '<div class="set-sub" style="line-height:1.6">MIX v' + VERSION + ' — PWA-студия рисования для iPad.<br>' +
      'Вдохновлено: Procreate, Adobe Fresco, Sketchbook, Concepts, Tayasui Sketches, Art Set, Adobe Photoshop Sketch, ibisPaint X.<br>' +
      'Кисти · слои · текст · импорт фото · таймлапс · Apple Pencil · офлайн · экспорт</div>';
    body.appendChild(g4);

    inner.appendChild(body);

    const actions = U.el('div', 'sh-actions');
    const close = U.el('button', 'btn btn-secondary btn-big', 'Закрыть');
    close.addEventListener('click', () => { sheet.hidden = true; });
    actions.appendChild(close);
    inner.appendChild(actions);

    closeBtn.addEventListener('click', () => { sheet.hidden = true; });
    sheet.hidden = false;

    gallery.estimate().then((e) => {
      const info = document.getElementById('storageInfo');
      const bar = document.getElementById('storageBar');
      if (e && info) {
        info.textContent = U.formatBytes(e.usage) + ' из ~' + U.formatBytes(e.quota);
        if (bar && e.quota) bar.style.width = Math.min(100, e.usage / e.quota * 100).toFixed(1) + '%';
      } else if (info) info.textContent = 'недоступно';
    });
  }

  function rowWithSwitch(label, sub, value, onChange) {
    const row = U.el('div', 'set-row');
    const left = U.el('div', '');
    left.innerHTML = '<div class="set-label">' + label + '</div>' + (sub ? '<div class="set-sub">' + sub + '</div>' : '');
    const sw = U.el('button', 'switch' + (value ? ' on' : ''));
    sw.addEventListener('click', () => {
      const on = !sw.classList.contains('on');
      sw.classList.toggle('on', on);
      onChange(on);
    });
    row.appendChild(left);
    row.appendChild(sw);
    return row;
  }

  function rowWithSeg(label, options, value, onChange) {
    const row = U.el('div', 'set-row');
    row.innerHTML = '<div class="set-label">' + label + '</div>';
    const seg = U.el('div', 'seg');
    seg.style.minWidth = '230px';
    options.forEach(([v, l]) => {
      const b = U.el('button', 'seg-btn' + (v === value ? ' active' : ''), l);
      b.addEventListener('click', () => {
        seg.querySelectorAll('.seg-btn').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        onChange(v);
      });
      seg.appendChild(b);
    });
    row.appendChild(seg);
    return row;
  }

  /* ============================================================
     Симметрия
     ============================================================ */
  const SYM_LABELS = { off: 'Симметрия выключена', x: 'Вертикальная ось', y: 'Горизонтальная ось', xy: 'Квадрантная симметрия' };
  function cycleSymmetry() {
    const order = ['off', 'x', 'y', 'xy'];
    const next = order[(order.indexOf(engine.symmetry) + 1) % order.length];
    engine.symmetry = next;
    app.settings.symmetry = next;
    saveSettings();
    const btn = document.getElementById('btnSymmetry');
    if (btn) btn.classList.toggle('on', next !== 'off');
    engine.requestRender();
    U.toast(SYM_LABELS[next]);
  }

  /* ============================================================
     Инициализация
     ============================================================ */
  function buildUI() {
    /* верхняя панель */
    document.getElementById('btnUndo').innerHTML = U.icon('undo', 20);
    document.getElementById('btnRedo').innerHTML = U.icon('redo', 20);
    document.getElementById('btnRec').innerHTML = U.icon('rec', 20);
    document.getElementById('btnGallery').innerHTML = U.icon('gallery', 20);
    document.getElementById('btnExport').innerHTML = U.icon('share', 20);
    document.getElementById('btnSettings').innerHTML = U.icon('settings', 20);
    document.getElementById('btnUndo').addEventListener('click', () => engine.undo());
    document.getElementById('btnRedo').addEventListener('click', () => engine.redo());
    document.getElementById('btnRec').addEventListener('click', () => MIX.timelapse.toggle());
    document.getElementById('btnGallery').addEventListener('click', openGallerySheet);
    document.getElementById('btnExport').addEventListener('click', openExportSheet);
    document.getElementById('btnSettings').addEventListener('click', openSettingsSheet);
    document.getElementById('artworkName').addEventListener('click', async () => {
      const name = await inputModal('Название работы', app.artworkName);
      if (name) { app.artworkName = name; updateNameUI(); scheduleSave(); }
    });

    /* левый рейл */
    const toolIcons = { brush: 'brush', eraser: 'eraser', smudge: 'smudge', fill: 'fill', text: 'text', picker: 'picker' };
    document.querySelectorAll('#railLeft [data-tool]').forEach((b) => {
      b.innerHTML = U.icon(toolIcons[b.dataset.tool], 22);
      b.addEventListener('click', () => {
        const t = b.dataset.tool;
        if (app.tool === t && (t === 'brush' || t === 'eraser')) togglePanel('brushPanel');
        else if (app.tool === t && t === 'text') { if (MIX.text) MIX.text.ensurePanel(); }
        else app.setTool(t);
      });
    });
    document.getElementById('btnSymmetry').innerHTML = U.icon('symmetry', 22);
    document.getElementById('btnSymmetry').addEventListener('click', cycleSymmetry);
    document.getElementById('btnFitView').innerHTML = U.icon('fit', 22);
    document.getElementById('btnFitView').addEventListener('click', () => engine.fitView());
    document.getElementById('btnImport').innerHTML = U.icon('image', 22);
    document.getElementById('btnImport').addEventListener('click', () => MIX.photo.pick());
    document.getElementById('colorChip').addEventListener('click', () => togglePanel('colorPanel'));
    updateColorChip(color.current);

    /* панель размещения фото + ввод файла */
    if (MIX.photo) MIX.photo.buildBar();
    const fileInput = document.getElementById('fileInput');
    if (fileInput) fileInput.addEventListener('change', (e) => { if (MIX.photo) MIX.photo.onFile(e); });

    /* правый рейл */
    document.getElementById('btnLayers').innerHTML = U.icon('layers', 22);
    document.getElementById('btnLayers').addEventListener('click', () => togglePanel('layersPanel'));
    document.getElementById('btnBrushes').innerHTML = U.icon('palette', 22);
    document.getElementById('btnBrushes').addEventListener('click', () => togglePanel('brushPanel'));

    /* скрим панелей */
    const scrim = document.getElementById('panelScrim');
    scrim.addEventListener('click', closePanels);

    /* закрытие шибов по фону */
    ['gallerySheet', 'newSheet', 'exportSheet', 'settingsSheet', 'timelapseSheet', 'modal'].forEach((id) => {
      const sh = document.getElementById(id);
      sh.addEventListener('click', (e) => {
        if (e.target === sh && id !== 'modal') {
          sh.hidden = true;
          if (id === 'timelapseSheet' && MIX.timelapse) MIX.timelapse.closeSheet();
        }
      });
    });

    /* подсказка iOS */
    const hint = document.getElementById('iosHint');
    document.getElementById('iosHintClose').addEventListener('click', () => {
      hint.hidden = true;
      try { sessionStorage.setItem('mix:hintClosed', '1'); } catch (e) { /* ignore */ }
    });
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const standalone = navigator.standalone === true ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    let hintClosed = false;
    try { hintClosed = !!sessionStorage.getItem('mix:hintClosed'); } catch (e) { /* ignore */ }
    if (isIOS && !standalone && !hintClosed) hint.hidden = false;

    buildBrushPanel();
    buildLayersPanel();
  }

  function updateColorChip(hex) {
    const chip = document.getElementById('colorChipInner');
    if (chip) chip.style.background = hex;
  }

  function updateUndoButtons() {
    const u = document.getElementById('btnUndo');
    const r = document.getElementById('btnRedo');
    if (u) u.disabled = !engine.canUndo();
    if (r) r.disabled = !engine.canRedo();
  }

  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    const okProto = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!okProto) return;
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (nw) nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            U.toast('Доступно обновление — перезапустите MIX');
          }
        });
      });
    }).catch((e) => console.warn('SW register failed', e));
  }

  function init() {
    loadSettings();
    applyTheme();
    engine.setPressureCurve(app.settings.pressureCurve);

    const stage = document.getElementById('stage');
    engine.init(stage);
    MIX.input.init(stage);

    buildUI();
    app.setTool('brush');

    if (app.settings.symmetry && app.settings.symmetry !== 'off') {
      engine.symmetry = app.settings.symmetry;
      const btn = document.getElementById('btnSymmetry');
      if (btn) btn.classList.add('on');
    }

    /* события */
    bus.on('color', (hex) => {
      updateColorChip(hex);
      rebuildPreviews();
    });
    bus.on('undo', updateUndoButtons);
    bus.on('brush', () => highlightBrushRows());
    bus.on('layers', () => { renderLayerList(); scheduleSave(); });
    bus.on('layers-meta', () => {
      document.querySelectorAll('#layerList .layer-row').forEach((row) => {
        const i = parseInt(row.dataset.layerIndex, 10);
        const L = engine.layers[i];
        if (!L) return;
        row.classList.toggle('l-hidden', !L.visible);
        const blend = row.querySelector('.l-blend');
        if (blend) blend.innerHTML = (BLEND_LABELS[L.blend] || L.blend) + ' · ' + Math.round(L.opacity * 100) + '%' + (L.locked ? ' · 🔒' : '');
      });
      syncLayerControls();
      scheduleSave();
    });
    bus.on('strokeend', () => { refreshLayerThumbs(); scheduleSave(); });
    bus.on('doc', () => { renderLayerList(); updateUndoButtons(); });
    bus.on('save-now', saveCurrent);

    /* размеры */
    window.addEventListener('resize', () => { engine.resize(); });
    window.addEventListener('orientationchange', () => setTimeout(() => engine.resize(), 300));

    /* сохранение при уходе */
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) saveCurrent();
    });
    window.addEventListener('pagehide', saveCurrent);

    /* открытие последней работы или новой */
    let lastId = null;
    try { lastId = localStorage.getItem(LAST_KEY); } catch (e) { /* ignore */ }
    if (lastId) {
      gallery.load(lastId).then((art) => {
        if (art) {
          engine.newDocument(art.w, art.h, art.bg, { silent: true });
          engine.setLayers(art.layers.map(toEngineLayer), art.activeIndex || 0);
          app.artworkId = art.id;
          app.artworkName = art.name;
          app.artworkCreatedAt = art.createdAt;
        } else {
          createArtwork(2048, 1536, { color: '#ffffff', texture: 'fine' });
        }
        updateNameUI();
        engine.fitView();
      }).catch(() => createArtwork(2048, 1536, { color: '#ffffff', texture: 'fine' }));
    } else {
      createArtwork(2048, 1536, { color: '#ffffff', texture: 'fine' });
    }

    registerSW();

    /* ярлык PWA «Новая работа» открывает окно создания холста */
    try {
      if (new URLSearchParams(location.search).get('action') === 'new') {
        history.replaceState(null, '', location.pathname);
        setTimeout(openNewSheet, 500);
      }
    } catch (e) { /* ignore */ }
  }

  app.init = init;
  app.version = VERSION;
  window.MIX.app = app;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
