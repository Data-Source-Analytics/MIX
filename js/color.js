/* ============================================================
   MIX — color.js
   Цвет: HSV-пикер, палитры, недавние цвета
   ============================================================ */
'use strict';

(function () {
  const U = MIX.util;
  const bus = U.bus;

  /* ---------- палитры ---------- */
  const PALETTES = {
    'MIX Essential': {
      label: 'MIX Essential',
      colors: [
        '#ffffff', '#fff7e0', '#d9c3a9', '#b28147', '#8a5a2b', '#5c3a1e',
        '#1b1b1b', '#3d3d3d', '#7f7f7f', '#c9cdd4', '#e8e8ee',
        '#ffd324', '#e8a33d', '#c98a2c', '#ff7a1a', '#e63b2e',
        '#d42a20', '#b01e28', '#ffb3c6', '#f26d7d', '#e0218a',
        '#f107a3', '#b23ff7', '#8b5cf6', '#7b2ff7', '#5f2a8c',
        '#3b4cca', '#2557d6', '#2f9bd6', '#74c0e5', '#21d0d6',
        '#12946e', '#17a398', '#3e9b4f', '#7cb342', '#6c7a2f'
      ]
    },
    'Кожа и тона': {
      label: 'Кожа и тона',
      colors: [
        '#ffe8d6', '#f7dcc0', '#f1c9a5', '#e8b48c', '#dda37a',
        '#d9a06b', '#c68b52', '#b0763f', '#9a6233', '#7d4d27',
        '#5c3a1e', '#3a2614', '#ffe3e0', '#f5c2bd', '#e8a09a'
      ]
    },
    'Пейзаж': {
      label: 'Пейзаж',
      colors: [
        '#0b2e4f', '#155e8a', '#2f9bd6', '#74c0e5', '#b8e3f5',
        '#f4e9c8', '#e8d5a0', '#c9b470', '#8fae4f', '#5a8a3c',
        '#3e6b2c', '#274d1e', '#6b4f2a', '#8a6a3c', '#4a4a3a',
        '#2b2b23', '#f28c5a', '#e06344', '#c94b32', '#8c2f1e'
      ]
    },
    'Неон': {
      label: 'Неон',
      colors: [
        '#ff00ff', '#ff2fbf', '#ff0066', '#ff4747', '#ff7a1a',
        '#ffd324', '#b8ff24', '#3cff4f', '#00ff9c', '#21d0d6',
        '#00d0ff', '#2f9cff', '#5c7cff', '#8b5cf6', '#b23ff7',
        '#e0218a', '#ffffff', '#0b0b12'
      ]
    },
    'Пастель': {
      label: 'Пастель',
      colors: [
        '#ffd6e0', '#ffefcf', '#fbffc8', '#d4f5c2', '#c6f0e4',
        '#c2e7ff', '#cdd3ff', '#e5d4ff', '#ffd6f2', '#ffc8d9',
        '#e8c8c2', '#d9c8c2', '#b8c8d9', '#a3b8c9', '#8f9fb0'
      ]
    },
    'Градации серого': {
      label: 'Градации серого',
      colors: [
        '#ffffff', '#ebebeb', '#d6d6d6', '#c2c2c2', '#adadad',
        '#999999', '#857f7f', '#707070', '#5c5c5c', '#474747',
        '#333333', '#1b1b1b', '#000000'
      ]
    }
  };

  const RECENT_KEY = 'mix:recentColors';
  const SLOTS_KEY = 'mix:slots';
  let recent = [];
  let slots = [];
  try { recent = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch (e) { recent = []; }
  try { slots = JSON.parse(localStorage.getItem(SLOTS_KEY) || '[]'); } catch (e) { slots = []; }

  function saveSlots() {
    try { localStorage.setItem(SLOTS_KEY, JSON.stringify(slots)); } catch (e) { /* ignore */ }
  }

  const C = {
    current: '#1c1828',
    previous: '#ffffff',
    hsv: { h: 250, s: 0.85, v: 0.15 },
    palettes: PALETTES,
    currentPalette: 'MIX Essential',
    recent,

    set(hex, opts) {
      hex = hex.toLowerCase();
      if (hex === C.current) return;
      C.previous = C.current;
      C.current = hex;
      const rgb = U.hexToRgb(hex);
      C.hsv = U.rgbToHsv(rgb.r, rgb.g, rgb.b);
      if (!opts || !opts.silentRecent) pushRecent(hex);
      bus.emit('color', hex);
    },

    setHsv(h, s, v, opts) {
      C.hsv = { h: U.clamp(h, 0, 360), s: U.clamp(s, 0, 1), v: U.clamp(v, 0, 1) };
      const rgb = U.hsvToRgb(C.hsv.h, C.hsv.s, C.hsv.v);
      const hex = U.rgbToHex(rgb.r, rgb.g, rgb.b);
      C.previous = C.current;
      C.current = hex;
      if (!opts || !opts.silentRecent) pushRecent(hex);
      bus.emit('color', hex);
    }
  };

  function pushRecent(hex) {
    const i = recent.indexOf(hex);
    if (i >= 0) recent.splice(i, 1);
    recent.unshift(hex);
    if (recent.length > 12) recent.length = 12;
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch (e) { /* ignore */ }
  }

  /* ---------- DOM панели цвета ---------- */
  let svCanvas = null, hueCanvas = null, svCursor = null;
  let panel = null;

  function drawSV() {
    if (!svCanvas) return;
    const ctx = svCanvas.getContext('2d');
    const w = svCanvas.width, h = svCanvas.height;
    const rgb = U.hsvToRgb(C.hsv.h, 1, 1);
    // верх: чистый оттенок; градиент к белому слева и к чёрному снизу
    const base = 'rgb(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ')';
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, base);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const v = ctx.createLinearGradient(0, 0, 0, h);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,1)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);
    // курсор
    const x = C.hsv.s * w, y = (1 - C.hsv.v) * h;
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 10.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawHue() {
    if (!hueCanvas) return;
    const ctx = hueCanvas.getContext('2d');
    const w = hueCanvas.width, h = hueCanvas.height;
    const g = ctx.createLinearGradient(0, 0, w, 0);
    for (let i = 0; i <= 6; i++) {
      const rgb = U.hsvToRgb(i * 60, 1, 1);
      g.addColorStop(i / 6, 'rgb(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ')');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const x = (C.hsv.h / 360) * w;
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(x, 3); ctx.lineTo(x, h - 3);
    ctx.stroke();
  }

  function buildPanel() {
    const inner = document.getElementById('colorPanelInner');
    if (!inner) return;
    inner.innerHTML = '';

    const head = U.el('div', 'p-head');
    head.innerHTML = '<div class="p-title">Цвет</div>';
    const closeBtn = U.el('button', 'p-close', U.icon('close', 20));
    closeBtn.addEventListener('click', () => C.close());
    head.appendChild(closeBtn);
    inner.appendChild(head);

    const body = U.el('div', 'p-body');

    // текущий цвет + hex
    const cur = U.el('div', 'cp-current-row');
    cur.innerHTML =
      '<div class="cp-swatch-big" id="cpBig"></div>' +
      '<div class="cp-hex-wrap">' +
      '<input class="cp-hex" id="cpHex" spellcheck="false" autocapitalize="off" autocomplete="off">' +
      '<div class="cp-rgb" id="cpRgb"></div></div>';
    body.appendChild(cur);

    // пикеры
    const pick = U.el('div', 'cp-pickers');
    svCanvas = U.el('canvas');
    svCanvas.id = 'cpSV';
    hueCanvas = U.el('canvas');
    hueCanvas.id = 'cpHue';
    pick.appendChild(svCanvas);
    pick.appendChild(hueCanvas);
    body.appendChild(pick);

    // вкладки
    const tabs = U.el('div', 'cp-tabs');
    const tabPal = U.el('button', 'cp-tab active', 'Палитра');
    const tabWada = U.el('button', 'cp-tab', 'Вада');
    const tabRec = U.el('button', 'cp-tab', 'Недавние');
    tabs.appendChild(tabPal); tabs.appendChild(tabWada); tabs.appendChild(tabRec);
    body.appendChild(tabs);

    // селектор палитры + сетка
    const sel = U.el('select', 'cp-palette-select');
    sel.id = 'cpPaletteSel';
    Object.keys(PALETTES).forEach((k) => {
      const o = document.createElement('option');
      o.value = k; o.textContent = PALETTES[k].label;
      sel.appendChild(o);
    });
    body.appendChild(sel);

    const swatches = U.el('div', 'cp-swatches');
    swatches.id = 'cpSwatches';
    body.appendChild(swatches);

    // браузер словаря Вады
    const wadaBox = U.el('div', 'cp-wada');
    wadaBox.id = 'cpWada';
    wadaBox.hidden = true;
    body.appendChild(wadaBox);

    inner.appendChild(body);

    /* события */
    const hexInput = cur.querySelector('#cpHex');
    hexInput.addEventListener('change', () => {
      let v = hexInput.value.trim().replace('#', '');
      if (v.length === 3) v = v.split('').map((c) => c + c).join('');
      if (/^[0-9a-f]{6}$/i.test(v)) C.set('#' + v);
      syncUI();
    });

    tabPal.addEventListener('click', () => {
      tabPal.classList.add('active'); tabRec.classList.remove('active'); tabWada.classList.remove('active');
      sel.hidden = false;
      swatches.hidden = false;
      wadaBox.hidden = true;
      renderSwatches('palette');
    });
    tabWada.addEventListener('click', () => {
      tabWada.classList.add('active'); tabPal.classList.remove('active'); tabRec.classList.remove('active');
      sel.hidden = true;
      swatches.hidden = true;
      wadaBox.hidden = false;
      renderWada();
    });
    tabRec.addEventListener('click', () => {
      tabRec.classList.add('active'); tabPal.classList.remove('active'); tabWada.classList.remove('active');
      sel.hidden = true;
      swatches.hidden = false;
      wadaBox.hidden = true;
      renderSwatches('recent');
    });
    sel.addEventListener('change', () => {
      C.currentPalette = sel.value;
      renderSwatches('palette');
    });

    // SV
    let svDrag = false;
    const svPick = (e) => {
      const r = svCanvas.getBoundingClientRect();
      const x = U.clamp((e.clientX - r.left) / r.width, 0, 1);
      const y = U.clamp((e.clientY - r.top) / r.height, 0, 1);
      C.setHsv(C.hsv.h, x, 1 - y);
      syncUI();
    };
    svCanvas.addEventListener('pointerdown', (e) => {
      svDrag = true;
      try { svCanvas.setPointerCapture(e.pointerId); } catch (err) { /* синтетические события */ }
      svPick(e);
    });
    svCanvas.addEventListener('pointermove', (e) => { if (svDrag) svPick(e); });
    svCanvas.addEventListener('pointerup', () => { svDrag = false; });

    // Hue
    let hueDrag = false;
    const huePick = (e) => {
      const r = hueCanvas.getBoundingClientRect();
      const x = U.clamp((e.clientX - r.left) / r.width, 0, 1);
      C.setHsv(x * 360, C.hsv.s || 0.9, C.hsv.v || 0.8);
      syncUI();
    };
    hueCanvas.addEventListener('pointerdown', (e) => {
      hueDrag = true;
      try { hueCanvas.setPointerCapture(e.pointerId); } catch (err) { /* синтетические события */ }
      huePick(e);
    });
    hueCanvas.addEventListener('pointermove', (e) => { if (hueDrag) huePick(e); });
    hueCanvas.addEventListener('pointerup', () => { hueDrag = false; });

    renderSwatches('palette');
    drawSV();
    drawHue();
    syncUI();
    requestAnimationFrame(sizePickers);
  }

  function sizePickers() {
    if (!svCanvas || !svCanvas.clientWidth) { requestAnimationFrame(sizePickers); return; }
    svCanvas.width = Math.round(svCanvas.clientWidth * 2);
    svCanvas.height = Math.round(svCanvas.clientHeight * 2);
    hueCanvas.width = Math.round(hueCanvas.clientWidth * 2);
    hueCanvas.height = Math.round(hueCanvas.clientHeight * 2);
    drawSV();
    drawHue();
  }

  function renderSwatches(mode) {
    const box = document.getElementById('cpSwatches');
    if (!box) return;
    box.innerHTML = '';
    let colors;
    if (mode === 'recent') colors = C.recent.length ? C.recent : ['#ffffff'];
    else colors = PALETTES[C.currentPalette].colors;
    colors.forEach((hex) => {
      const s = U.el('button', 'swatch' + (hex === C.current ? ' active' : ''));
      s.style.background = hex;
      s.title = hex;
      s.addEventListener('click', () => {
        C.set(hex);
        renderSwatches(mode);
      });
      box.appendChild(s);
    });
  }

  /* ---------- словарь Вады ---------- */
  const W = () => MIX.wada || null;
  let wadaBook = 'all';
  let wadaTag = 'all';
  let wadaQuery = '';

  function renderWada() {
    const w = W();
    const box = document.getElementById('cpWada');
    if (!w || !box) return;
    box.innerHTML = '';

    /* имя текущего цвета */
    const cur = U.el('div', 'cp-wada-current');
    const m = w.matchHex(C.current);
    const nameHtml = m
      ? '<div class="cw-name">' + escapeHtml(m.ru) + '</div><div class="cw-sub">' + escapeHtml(m.en) + ' · ' + escapeHtml(w.GROUPS[m.sw] ? w.GROUPS[m.sw].title : '') + '</div>'
      : '<div class="cw-name">Свой цвет</div><div class="cw-sub">' + C.current + '</div>';
    cur.innerHTML = '<div class="cw-cur-chip" style="background:' + C.current + '"></div><div class="cw-txt">' + nameHtml + '</div>';
    box.appendChild(cur);

    /* похожие тона */
    if (m && m.near && m.near.length) {
      const near = U.el('div', 'cw-near');
      m.near.slice(0, 5).forEach((id) => {
        const c = w.byId(id);
        if (!c) return;
        const b = U.el('button', 'cw-near-swatch');
        b.style.background = c.hex;
        b.title = c.ru + ' · ' + c.hex;
        b.addEventListener('click', () => { C.set(c.hex); renderWada(); });
        near.appendChild(b);
      });
      box.appendChild(near);
    }

    /* поиск */
    const search = U.el('input', 'cw-search');
    search.placeholder = 'охра, blue, #e2b540…';
    search.spellcheck = false;
    search.value = wadaQuery;
    box.appendChild(search);
    search.addEventListener('input', U.debounce(() => {
      wadaQuery = search.value;
      renderWadaArea();
    }, 200));

    /* сегмент Цвета / Сочетания / Слоты */
    const seg = U.el('div', 'seg cw-seg');
    const segColors = U.el('button', 'seg-btn active', 'Цвета');
    const segCombos = U.el('button', 'seg-btn', 'Сочетания');
    const segSlots = U.el('button', 'seg-btn', 'Слоты');
    seg.appendChild(segColors); seg.appendChild(segCombos); seg.appendChild(segSlots);
    box.appendChild(seg);

    const area = U.el('div', 'cw-area');
    area.id = 'cpWadaArea';
    box.appendChild(area);

    function pickSub(which) {
      [segColors, segCombos, segSlots].forEach((b) => b.classList.remove('active'));
      which.classList.add('active');
      if (which === segColors) renderWadaColors(area);
      else if (which === segCombos) renderWadaCombos(area);
      else renderWadaSlots(area);
    }
    segColors.addEventListener('click', () => pickSub(segColors));
    segCombos.addEventListener('click', () => pickSub(segCombos));
    segSlots.addEventListener('click', () => pickSub(segSlots));

    renderWadaColors(area);
  }

  /* перерисовать активную вкладку области Вады (если открыта) */
  function renderWadaArea() {
    const area = document.getElementById('cpWadaArea');
    if (!area) return;
    const active = document.querySelector('.cw-seg .seg-btn.active');
    const label = active ? active.textContent : 'Цвета';
    if (label === 'Сочетания') renderWadaCombos(area);
    else if (label === 'Слоты') renderWadaSlots(area);
    else renderWadaColors(area);
  }

  function renderWadaColors(area) {
    const w = W();
    if (!w) return;
    area.innerHTML = '';

    const books = U.el('div', 'cw-chips');
    const mkChip = (label, val, title) => {
      const c = U.el('button', 'cw-chip' + (wadaBook === val ? ' active' : ''), label);
      if (title) c.title = title;
      c.addEventListener('click', () => { wadaBook = val; renderWadaColors(area); });
      books.appendChild(c);
    };
    mkChip('Все · 159', 'all');
    w.GROUPS.forEach((g) => mkChip(g.title, g.id, g.sub || g.title));
    area.appendChild(books);

    const grid = U.el('div', 'cw-grid');
    let list = w.searchColors(wadaQuery);
    if (wadaBook !== 'all') list = list.filter((c) => c.sw === wadaBook);
    list.forEach((c) => {
      const b = U.el('button', 'cw-color' + (c.hex.toLowerCase() === C.current ? ' active' : ''));
      b.innerHTML = '<span class="cw-color-fill" style="background:' + c.hex + '"></span>' +
        '<span class="cw-color-name">' + escapeHtml(c.ru) + '</span>';
      b.title = c.ru + ' · ' + c.en + ' · ' + c.hex;
      b.addEventListener('click', () => { C.set(c.hex); renderWada(); });
      grid.appendChild(b);
    });
    area.appendChild(grid);
    if (!list.length) area.appendChild(U.el('div', 'cw-empty', 'Ничего не найдено'));
  }

  function renderWadaCombos(area) {
    const w = W();
    if (!w) return;
    area.innerHTML = '';

    const tags = U.el('div', 'cw-chips');
    const mkChip = (label, val, title) => {
      const c = U.el('button', 'cw-chip' + (wadaTag === val ? ' active' : ''), label);
      if (title) c.title = title;
      c.addEventListener('click', () => { wadaTag = val; renderWadaCombos(area); });
      tags.appendChild(c);
    };
    mkChip('Все · 348', 'all');
    w.TAGS.forEach((t) => mkChip(w.tagLabel(t.key), t.key, t.hint || ''));
    area.appendChild(tags);

    const rnd = U.el('button', 'cw-random', U.icon('dice', 18) + ' Случайное сочетание');
    rnd.addEventListener('click', () => {
      const p = w.PALETTES[Math.floor(Math.random() * w.PALETTES.length)];
      applyCombo(p);
    });
    area.appendChild(rnd);

    const list = U.el('div', 'cw-combos');
    let combos = w.searchPalettes(wadaQuery);
    if (wadaTag !== 'all') combos = combos.filter((p) => p.tags.indexOf(wadaTag) >= 0);
    combos.slice(0, 150).forEach((p) => {
      const row = U.el('button', 'cw-combo');
      const strip = U.el('div', 'cw-combo-strip');
      p.ids.forEach((id) => {
        const c = w.byId(id);
        const sw = U.el('span');
        sw.style.background = c ? c.hex : '#ccc';
        if (c) sw.title = c.ru;
        strip.appendChild(sw);
      });
      row.appendChild(strip);
      const foot = U.el('div', 'cw-combo-foot');
      foot.innerHTML = '<span class="cw-combo-n">№ ' + p.n + '</span><span class="cw-combo-tags">' +
        p.tags.slice(0, 3).map((t) => escapeHtml(w.tagLabel(t))).join(' · ') + '</span>';
      row.appendChild(foot);
      row.title = 'Положить краски в слоты';
      row.addEventListener('click', () => applyCombo(p));
      list.appendChild(row);
    });
    area.appendChild(list);
    if (combos.length > 150) area.appendChild(U.el('div', 'cw-empty', 'Показаны первые 150 — уточните поиск'));
    if (!combos.length) area.appendChild(U.el('div', 'cw-empty', 'Ничего не найдено'));
  }

  function applyCombo(p) {
    const w = W();
    if (!w) return;
    slots = p.ids.map((id) => { const c = w.byId(id); return c ? c.hex : null; }).filter(Boolean);
    saveSlots();
    if (slots.length) C.set(slots[0]);
    U.toast('Сочетание № ' + p.n + ' — в слоты палитры');
  }

  function renderWadaSlots(area) {
    area.innerHTML = '';
    if (!slots.length) {
      area.appendChild(U.el('div', 'cw-empty', 'Пусто. Загрузите сочетание из словаря или добавьте текущий цвет.'));
    } else {
      const grid = U.el('div', 'cw-slots');
      slots.forEach((hex) => {
        const b = U.el('button', 'cw-slot' + (hex.toLowerCase() === C.current ? ' active' : ''));
        b.style.background = hex;
        b.title = hex;
        b.addEventListener('click', () => { C.set(hex); renderWadaSlots(area); });
        grid.appendChild(b);
      });
      area.appendChild(grid);
    }
    const actions = U.el('div', 'cw-slot-actions');
    const add = U.el('button', 'btn btn-secondary', '+ Текущий цвет');
    add.addEventListener('click', () => {
      if (slots.indexOf(C.current) < 0) slots.unshift(C.current);
      if (slots.length > 12) slots.length = 12;
      saveSlots();
      renderWadaSlots(area);
    });
    const clear = U.el('button', 'btn btn-secondary', 'Очистить');
    clear.addEventListener('click', () => { slots = []; saveSlots(); renderWadaSlots(area); });
    actions.appendChild(add);
    actions.appendChild(clear);
    area.appendChild(actions);
    const note = U.el('div', 'hint',
      'Нажмите на сочетание во вкладке «Сочетания» — его краски лягут в слоты, как краски на подносе художника.');
    area.appendChild(note);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function syncUI() {
    const big = document.getElementById('cpBig');
    const hex = document.getElementById('cpHex');
    const rgb = document.getElementById('cpRgb');
    if (big) big.style.background = C.current;
    if (hex && document.activeElement !== hex) hex.value = C.current;
    if (rgb) {
      const c = U.hexToRgb(C.current);
      rgb.textContent = 'RGB ' + c.r + ' · ' + c.g + ' · ' + c.b;
    }
    drawSV();
    drawHue();
  }

  /* строит содержимое панели, если оно ещё не построено */
  C.ensureBuilt = function () {
    if (!panel) panel = document.getElementById('colorPanel');
    if (!panel) return;
    const inner = panel.querySelector('.panel-inner');
    if (!inner || !inner.childElementCount) buildPanel();
    else { sizePickers(); syncUI(); }
  };

  C.open = function () {
    // через app.openPanel — единая логика (скрим, закрытие других панелей)
    if (window.MIX.app && typeof MIX.app.openPanel === 'function') {
      MIX.app.openPanel('colorPanel');
      return;
    }
    C.ensureBuilt();
    if (panel) panel.classList.add('open');
  };
  C.close = function () {
    if (panel) panel.classList.remove('open');
  };
  C.toggle = function () {
    if (panel && panel.classList.contains('open')) C.close();
    else C.open();
  };
  C.rebuild = buildPanel;

  // подписка на смену цвета — один раз на модуль,
  // а не в каждой пересборке панели (иначе копятся дубликаты)
  bus.on('color', () => syncUI());

  window.MIX.color = C;
})();
