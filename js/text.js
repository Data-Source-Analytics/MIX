/* ============================================================
   MIX — text.js
   Текстовый инструмент: шрифты, размер, выравнивание,
   живой предпросмотр на холсте, растеризация на новый слой
   ============================================================ */
'use strict';

(function () {
  const U = MIX.util;
  const bus = U.bus;
  const engine = MIX.engine;

  /* ---------- шрифты (встроены в iPadOS, без внешних запросов) ---------- */
  const FONTS = [
    { id: 'sans', label: 'Гельветика', stack: '"Helvetica Neue", "SF Pro Text", system-ui, sans-serif' },
    { id: 'serif', label: 'Джорджия', stack: 'Georgia, "Times New Roman", serif' },
    { id: 'mono', label: 'Курьер', stack: '"Courier New", ui-monospace, Menlo, monospace' },
    { id: 'avenir', label: 'Авенир', stack: '"Avenir Next", Avenir, system-ui, sans-serif' },
    { id: 'typewriter', label: 'Машинка', stack: '"American Typewriter", Georgia, serif' },
    { id: 'chalk', label: 'Доска', stack: '"Chalkboard SE", "Comic Sans MS", system-ui, sans-serif' },
    { id: 'marker', label: 'Маркер', stack: '"Marker Felt", "Bradley Hand", system-ui, sans-serif' },
    { id: 'script', label: 'Рукопись', stack: '"Snell Roundhand", "Brush Script MT", cursive' }
  ];
  const fontById = (id) => FONTS.find((f) => f.id === id) || FONTS[0];

  /* ---------- состояние ---------- */
  let spec = null;      // { text, fontId, sizeT, align, x, y }
  let built = false;

  function sizePx() {
    const docMin = Math.min(engine.doc.w, engine.doc.h);
    return Math.max(8, docMin * (0.015 + 0.205 * spec.sizeT));
  }

  function previewSpec() {
    return {
      text: spec.text,
      stack: fontById(spec.fontId).stack,
      sizePx: sizePx(),
      align: spec.align,
      color: MIX.color.current,
      x: spec.x,
      y: spec.y
    };
  }

  function sync() {
    if (!spec) return;
    engine.textPreview = previewSpec();
    engine.requestRender();
  }

  /* ---------- API ---------- */
  function begin(x, y) {
    if (engine.placement && MIX.photo) MIX.photo.cancel();
    const keep = spec;
    spec = {
      text: keep ? keep.text : '',
      fontId: keep ? keep.fontId : 'sans',
      sizeT: keep ? keep.sizeT : 0.085,
      align: keep ? keep.align : 'center',
      x, y
    };
    showPanel();
    sync();
    setTimeout(() => {
      const ta = document.querySelector('#textPanel textarea');
      if (ta) ta.focus();
    }, 120);
  }

  function moveTo(x, y) {
    if (!spec) return;
    spec.x = x; spec.y = y;
    sync();
  }

  function moveBy(dx, dy) {
    if (!spec) return;
    spec.x += dx; spec.y += dy;
    sync();
  }

  function end(switchTool) {
    spec = null;
    engine.textPreview = null;
    engine.requestRender();
    hidePanel();
    if (switchTool !== false && MIX.app && MIX.app.tool === 'text') MIX.app.setTool('brush');
  }

  function commit() {
    if (!spec || !String(spec.text).trim()) { end(); U.toast('Текст пуст'); return; }
    engine.addTextLayer(previewSpec());
    U.toast('Текст растрирован на новый слой');
    end();
  }

  function cancel() { end(); }

  function editing() { return !!spec; }

  /* ---------- панель ---------- */
  function showPanel() {
    const el = document.getElementById('textPanel');
    if (!el) return;
    if (!built) { buildPanel(); built = true; }
    el.hidden = false;
    syncPanel();
  }

  function hidePanel() {
    const el = document.getElementById('textPanel');
    if (el) el.hidden = true;
  }

  function syncPanel() {
    if (!spec) return;
    const root = document.getElementById('textPanel');
    const ta = root.querySelector('textarea');
    if (ta && document.activeElement !== ta) ta.value = spec.text;
    const sizeVal = root.querySelector('#txSizeVal');
    const sizeInput = root.querySelector('#txSize');
    if (sizeVal) sizeVal.textContent = Math.round(sizePx()) + ' px';
    if (sizeInput) sizeInput.value = Math.round(spec.sizeT * 1000);
    root.querySelectorAll('.font-chip').forEach((c) => {
      c.classList.toggle('active', c.dataset.fontId === spec.fontId);
    });
    root.querySelectorAll('.tx-align .seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.align === spec.align);
    });
    const chip = root.querySelector('#txColorChip');
    if (chip) chip.style.background = MIX.color.current;
    const near = root.querySelector('#txNear');
    if (near) {
      near.innerHTML = '';
      const w = MIX.wada;
      const m = w ? w.matchHex(MIX.color.current) : null;
      if (m && m.near && m.near.length) {
        m.near.slice(0, 5).forEach((id) => {
          const c = w.byId(id);
          if (!c) return;
          const b = U.el('button', 'color-mini');
          b.style.background = c.hex;
          b.title = c.ru + ' · ' + c.hex;
          b.addEventListener('click', () => { MIX.color.set(c.hex); });
          near.appendChild(b);
        });
        near.hidden = false;
      } else {
        near.hidden = true;
      }
    }
  }

  function buildPanel() {
    const root = document.getElementById('textPanel');
    if (!root) return;
    root.innerHTML = '';

    const head = U.el('div', 'p-head');
    head.innerHTML = '<div class="p-title">Текст</div>';
    const closeBtn = U.el('button', 'p-close', U.icon('close', 20));
    closeBtn.title = 'Отменить';
    closeBtn.addEventListener('click', cancel);
    head.appendChild(closeBtn);
    root.appendChild(head);

    const body = U.el('div', 'tp-body');

    const ta = U.el('textarea', 'tp-textarea');
    ta.rows = 2;
    ta.placeholder = 'Введите текст…';
    ta.spellcheck = false;
    ta.addEventListener('input', () => { if (spec) { spec.text = ta.value; sync(); } });
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) commit();
      if (e.key === 'Escape') cancel();
    });
    body.appendChild(ta);

    body.appendChild(U.el('div', 'form-label', 'Шрифт'));
    const chips = U.el('div', 'font-chips');
    FONTS.forEach((f) => {
      const c = U.el('button', 'font-chip' + (spec && spec.fontId === f.id ? ' active' : ''), f.label);
      c.dataset.fontId = f.id;
      c.style.fontFamily = f.stack;
      c.addEventListener('click', () => {
        if (!spec) return;
        spec.fontId = f.id;
        sync(); syncPanel();
      });
      chips.appendChild(c);
    });
    body.appendChild(chips);

    body.appendChild(U.el('div', 'form-label', 'Размер'));
    const sizeRow = U.el('div', 'param-row');
    sizeRow.innerHTML = '<div class="param-label" style="width:auto">Кегль</div>';
    const sizeInput = U.el('input');
    sizeInput.id = 'txSize';
    sizeInput.type = 'range';
    sizeInput.min = 0; sizeInput.max = 1000; sizeInput.step = 1;
    const sizeVal = U.el('div', 'param-val', '—');
    sizeVal.id = 'txSizeVal';
    sizeRow.appendChild(sizeInput);
    sizeRow.appendChild(sizeVal);
    body.appendChild(sizeRow);
    sizeInput.addEventListener('input', () => {
      if (!spec) return;
      spec.sizeT = sizeInput.value / 1000;
      sync(); syncPanel();
    });

    body.appendChild(U.el('div', 'form-label', 'Выравнивание'));
    const alignSeg = U.el('div', 'seg tx-align');
    [['left', 'alignLeft', 'По левому краю'], ['center', 'alignCenter', 'По центру'], ['right', 'alignRight', 'По правому краю']].forEach(([a, icon, title]) => {
      const b = U.el('button', 'seg-btn' + (spec && spec.align === a ? ' active' : ''), U.icon(icon, 18));
      b.dataset.align = a;
      b.title = title;
      b.addEventListener('click', () => {
        if (!spec) return;
        spec.align = a;
        sync(); syncPanel();
      });
      alignSeg.appendChild(b);
    });
    body.appendChild(alignSeg);

    body.appendChild(U.el('div', 'form-label', 'Цвет — текущий'));
    const colorRow = U.el('div', 'tx-color-row');
    const chipBtn = U.el('button', 'color-chip tx-color-chip');
    chipBtn.id = 'txColorChip';
    chipBtn.title = 'Открыть палитру';
    chipBtn.innerHTML = '<span></span>';
    chipBtn.addEventListener('click', () => MIX.color.open());
    colorRow.appendChild(chipBtn);
    const near = U.el('div', 'tx-near');
    near.id = 'txNear';
    colorRow.appendChild(near);
    body.appendChild(colorRow);

    body.appendChild(U.el('div', 'hint',
      'Перетаскивайте текст по холсту пальцем или карандашом. ' +
      'Текст растрируется на отдельный слой — дальше работайте с ним как с обычной графикой.'));

    root.appendChild(body);

    const actions = U.el('div', 'sh-actions tp-actions');
    const cancelBtn = U.el('button', 'btn btn-secondary', 'Отмена');
    cancelBtn.addEventListener('click', cancel);
    const okBtn = U.el('button', 'btn btn-primary', U.icon('check', 18) + ' Добавить');
    okBtn.addEventListener('click', commit);
    actions.appendChild(cancelBtn);
    actions.appendChild(okBtn);
    root.appendChild(actions);

    bus.on('color', () => { if (spec) { sync(); syncPanel(); } });
  }

  bus.on('doc', () => { if (spec) end(false); });

  window.MIX.text = {
    begin,
    moveTo,
    moveBy,
    commit,
    cancel,
    editing,
    showPanel,
    ensurePanel() { if (spec) showPanel(); }
  };
})();
