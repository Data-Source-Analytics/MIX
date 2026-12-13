/* ============================================================
   MIX — brushes.js
   Библиотека кистей и фабрика отпечатков (dab-спрайтов)
   ============================================================ */
'use strict';

(function () {
  const U = MIX.util;
  window.MIX = window.MIX || {};

  /* ---------- реестр настраиваемых параметров ---------- */
  const PARAMS = {
    size:             { label: 'Размер',              min: 1,    max: 320, log: true, fmt: (v) => Math.round(v) + ' px' },
    opacity:          { label: 'Непрозрачность',      min: 0.02, max: 1,             fmt: (v) => Math.round(v * 100) + '%' },
    flow:             { label: 'Поток',               min: 0.01, max: 1,             fmt: (v) => Math.round(v * 100) + '%' },
    spacing:          { label: 'Интервал',            min: 0.02, max: 1,             fmt: (v) => Math.round(v * 100) + '%' },
    jitter:           { label: 'Дрожание',            min: 0,    max: 1,             fmt: (v) => Math.round(v * 100) + '%' },
    stabilization:    { label: 'Стабилизация',        min: 0,    max: 0.95,          fmt: (v) => Math.round(v * 100) + '%' },
    pressureSize:     { label: 'Давление → размер',   min: 0,    max: 1,             fmt: (v) => Math.round(v * 100) + '%' },
    pressureOpacity:  { label: 'Давление → поток',    min: 0,    max: 1,             fmt: (v) => Math.round(v * 100) + '%' },
    tolerance:        { label: 'Допуск заливки',      min: 0.005,max: 0.6,           fmt: (v) => Math.round(v * 100) + '%' },
    strength:         { label: 'Сила растушёвки',     min: 0.05, max: 1,             fmt: (v) => Math.round(v * 100) + '%' },
    angle:            { label: 'Угол',                min: -90,  max: 90,            fmt: (v) => Math.round(v) + '°' }
  };

  /* ---------- определения кистей ----------
     sprite: hard | soft | grain | bristle | spray | flat
     tool:   draw | erase | smudge | fill
  ---------- */
  const BRUSHES = [
    {
      id: 'pencil', name: 'Карандаш HB', group: 'Эскиз', tool: 'draw', sprite: 'grain',
      desc: 'Зерно, наклон для растушёвки',
      p: { size: 6, opacity: 0.9, flow: 0.85, spacing: 0.07, jitter: 0.05, stabilization: 0.35, pressureSize: 0.55, pressureOpacity: 0.4 },
      grain: { dots: 260, dotMin: 1, dotMax: 2.6, edge: 0.92 },
      usesTilt: true
    },
    {
      id: 'mech-pencil', name: 'Цанговый карандаш', group: 'Эскиз', tool: 'draw', sprite: 'hard',
      desc: 'Тонкая чёткая линия',
      p: { size: 2.5, opacity: 1, flow: 1, spacing: 0.05, jitter: 0.01, stabilization: 0.2, pressureSize: 0.25, pressureOpacity: 0.1 }
    },
    {
      id: 'charcoal', name: 'Уголь', group: 'Эскиз', tool: 'draw', sprite: 'grain',
      desc: 'Мягкий жирный грифель',
      p: { size: 22, opacity: 0.92, flow: 0.65, spacing: 0.1, jitter: 0.12, stabilization: 0.3, pressureSize: 0.6, pressureOpacity: 0.5 },
      grain: { dots: 420, dotMin: 2, dotMax: 4.5, edge: 0.85 }
    },
    {
      id: 'chalk', name: 'Мел', group: 'Эскиз', tool: 'draw', sprite: 'grain',
      desc: 'Сухая пастельная штриховка',
      p: { size: 26, opacity: 0.95, flow: 0.6, spacing: 0.1, jitter: 0.1, stabilization: 0.3, pressureSize: 0.55, pressureOpacity: 0.45 },
      grain: { dots: 330, dotMin: 2.4, dotMax: 5, edge: 0.9 }
    },
    {
      id: 'liner', name: 'Лайнер', group: 'Чернила', tool: 'draw', sprite: 'hard',
      desc: 'Ровные чернильные линии',
      p: { size: 5, opacity: 1, flow: 1, spacing: 0.04, jitter: 0.005, stabilization: 0.62, pressureSize: 0.8, pressureOpacity: 0.05 }
    },
    {
      id: 'brushpen', name: 'Кисть-перо', group: 'Чернила', tool: 'draw', sprite: 'soft',
      desc: 'Мягкий конус, живой нажим',
      hardness: 0.55,
      p: { size: 14, opacity: 0.95, flow: 0.9, spacing: 0.045, jitter: 0.02, stabilization: 0.45, pressureSize: 0.9, pressureOpacity: 0.3 }
    },
    {
      id: 'calligraphy', name: 'Каллиграфия', group: 'Чернила', tool: 'draw', sprite: 'flat',
      desc: 'Плоское перо под углом',
      flat: { w: 0.96, h: 0.3 },
      fixedAngle: -42,
      p: { size: 16, opacity: 1, flow: 1, spacing: 0.04, jitter: 0.005, stabilization: 0.5, pressureSize: 0.35, pressureOpacity: 0, angle: -42 }
    },
    {
      id: 'marker', name: 'Маркер', group: 'Чернила', tool: 'draw', sprite: 'flat',
      desc: 'Маркер, наслаивается',
      flat: { w: 0.96, h: 0.42 },
      blend: 'multiply',
      fixedAngle: 45,
      p: { size: 22, opacity: 0.7, flow: 0.95, spacing: 0.05, jitter: 0.01, stabilization: 0.4, pressureSize: 0.15, pressureOpacity: 0.1, angle: 45 }
    },
    {
      id: 'watercolor', name: 'Акварель', group: 'Живопись', tool: 'draw', sprite: 'soft',
      desc: 'Влажная заливка с растеканием',
      hardness: 0.15,
      blend: 'multiply',
      blur: 2.2,
      p: { size: 34, opacity: 0.8, flow: 0.14, spacing: 0.12, jitter: 0.1, stabilization: 0.5, pressureSize: 0.6, pressureOpacity: 0.55 }
    },
    {
      id: 'oil', name: 'Масло', group: 'Живопись', tool: 'draw', sprite: 'bristle',
      desc: 'Плотные мазки по направлению',
      directional: true,
      p: { size: 28, opacity: 0.95, flow: 0.8, spacing: 0.09, jitter: 0.03, stabilization: 0.25, pressureSize: 0.7, pressureOpacity: 0.3 },
      bristle: { lines: 12, len: 0.8 }
    },
    {
      id: 'flat-oil', name: 'Плоская щетина', group: 'Живопись', tool: 'draw', sprite: 'bristle',
      desc: 'Широкий мазок щетиной',
      directional: true,
      p: { size: 40, opacity: 0.95, flow: 0.85, spacing: 0.12, jitter: 0.02, stabilization: 0.2, pressureSize: 0.4, pressureOpacity: 0.25 },
      bristle: { lines: 9, len: 0.6 }
    },
    {
      id: 'airbrush', name: 'Аэрограф', group: 'Живопись', tool: 'draw', sprite: 'soft',
      desc: 'Мягкое напыление',
      hardness: 0,
      p: { size: 70, opacity: 0.55, flow: 0.07, spacing: 0.05, jitter: 0.04, stabilization: 0.3, pressureSize: 0.25, pressureOpacity: 0.65 }
    },
    {
      id: 'spray', name: 'Баллончик', group: 'Живопись', tool: 'draw', sprite: 'spray',
      desc: 'Крупицы краски с распылением',
      scatter: 1,
      p: { size: 60, opacity: 0.85, flow: 0.5, spacing: 0.06, jitter: 0.35, stabilization: 0.25, pressureSize: 0.2, pressureOpacity: 0.4 }
    },
    { id: 'smudge', name: 'Растушёвка', group: 'Инструменты', tool: 'smudge', sprite: 'hard',
      desc: 'Втирает и смешивает pigment',
      hidden: false,
      p: { size: 46, strength: 0.55 }
    },
    { id: 'fill', name: 'Заливка', group: 'Инструменты', tool: 'fill', sprite: 'hard',
      desc: 'Заполняет область цветом',
      p: { tolerance: 0.14 }
    },
    { id: 'eraser-soft', name: 'Мягкий ластик', group: 'Ластики', tool: 'eraser', sprite: 'soft',
      desc: 'Плавно стирает',
      hardness: 0.25,
      erase: true,
      p: { size: 44, opacity: 1, flow: 0.45, spacing: 0.05, jitter: 0.02, stabilization: 0.3, pressureSize: 0.5, pressureOpacity: 0.5 }
    },
    { id: 'eraser-hard', name: 'Жёсткий ластик', group: 'Ластики', tool: 'eraser', sprite: 'hard',
      desc: 'Точно стирает',
      erase: true,
      p: { size: 26, opacity: 1, flow: 1, spacing: 0.04, jitter: 0, stabilization: 0.35, pressureSize: 0.3, pressureOpacity: 0 }
    }
  ];

  /* какие слайдеры показывать для кисти */
  function adjustList(b) {
    if (b.tool === 'smudge') return ['size', 'strength'];
    if (b.tool === 'fill') return ['tolerance'];
    const base = ['size', 'opacity', 'flow', 'spacing', 'jitter', 'stabilization', 'pressureSize', 'pressureOpacity'];
    if (b.sprite === 'flat' && !b.directional) base.push('angle');
    return base;
  }
  BRUSHES.forEach((b) => { b.adjust = adjustList(b); });

  /* ---------- спрайты отпечатков ---------- */
  const SPRITE_SIZE = 96;
  const HALF = SPRITE_SIZE / 2;
  const spriteCache = new Map();

  function rnd(a, b) { return a + Math.random() * (b - a); }

  function buildSprite(brush) {
    const c = U.makeCanvas(SPRITE_SIZE, SPRITE_SIZE);
    const ctx = c.getContext('2d');
    const R = HALF - 3;
    const kind = brush.sprite;

    if (kind === 'hard') {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(HALF, HALF, R, 0, Math.PI * 2);
      ctx.fill();
      // лёгкое сглаживание края
      ctx.globalCompositeOperation = 'destination-in';
      const g = ctx.createRadialGradient(HALF, HALF, R - 2.5, HALF, HALF, R);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    } else if (kind === 'soft') {
      const hard = brush.hardness !== undefined ? brush.hardness : 0.5;
      const g = ctx.createRadialGradient(HALF, HALF, R * hard * 0.85, HALF, HALF, R);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.55)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    } else if (kind === 'grain') {
      const cfg = brush.grain || { dots: 260, dotMin: 1, dotMax: 2.6, edge: 0.9 };
      for (let i = 0; i < cfg.dots; i++) {
        const a = rnd(0, Math.PI * 2);
        const rr = Math.sqrt(Math.random()) * R;
        const x = HALF + Math.cos(a) * rr;
        const y = HALF + Math.sin(a) * rr;
        const dr = rnd(cfg.dotMin, cfg.dotMax) * (1 - (rr / R) * 0.4);
        const fade = rr / R > cfg.edge ? 0.12 : 1;
        ctx.fillStyle = 'rgba(255,255,255,' + (rnd(0.25, 0.95) * fade).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(x, y, dr, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'bristle') {
      const cfg = brush.bristle || { lines: 12, len: 0.8 };
      const n = cfg.lines;
      for (let i = 0; i < n; i++) {
        const x = HALF + rnd(-R * 0.7, R * 0.7);
        const w = rnd(1.5, 4.5);
        const len = R * rnd(cfg.len * 0.7, cfg.len + 0.25);
        ctx.strokeStyle = 'rgba(255,255,255,' + rnd(0.25, 0.9).toFixed(3) + ')';
        ctx.lineWidth = w;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, HALF - len / 2);
        ctx.lineTo(x + rnd(-2, 2), HALF + len / 2);
        ctx.stroke();
      }
    } else if (kind === 'spray') {
      for (let i = 0; i < 240; i++) {
        const a = rnd(0, Math.PI * 2);
        const rr = Math.sqrt(Math.random()) * R;
        const x = HALF + Math.cos(a) * rr;
        const y = HALF + Math.sin(a) * rr;
        const alpha = (1 - rr / R) * 0.5 + 0.08;
        ctx.fillStyle = 'rgba(255,255,255,' + alpha.toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(x, y, rnd(0.6, 1.8), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'flat') {
      const cfg = brush.flat || { w: 0.95, h: 0.35 };
      const w = R * 2 * cfg.w;
      const h = R * 2 * cfg.h;
      ctx.fillStyle = 'rgba(255,255,255,0.96)';
      const r = Math.min(h / 2, 7);
      roundRect(ctx, HALF - w / 2, HALF - h / 2, w, h, r);
      ctx.fill();
    }
    return c;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function tintSprite(sprite, colorHex) {
    const c = U.makeCanvas(SPRITE_SIZE, SPRITE_SIZE);
    const ctx = c.getContext('2d');
    ctx.drawImage(sprite, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = colorHex;
    ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    return c;
  }

  const DAB = {
    SPRITE_SIZE,
    /* получить тинтованный спрайт (с кэшем) */
    sprite(brush, colorHex) {
      const color = brush.erase ? '#ffffff' : colorHex;
      const key = brush.id + '|' + color;
      if (spriteCache.has(key)) return spriteCache.get(key);
      if (spriteCache.size > 60) {
        const first = spriteCache.keys().next().value;
        spriteCache.delete(first);
      }
      const tinted = tintSprite(buildSprite(brush), color);
      spriteCache.set(key, tinted);
      return tinted;
    },
    clearCache() { spriteCache.clear(); },
    /* поставить отпечаток */
    stamp(ctx, brush, colorHex, x, y, size, alpha, angle, symmetryFn) {
      if (alpha <= 0.002 || size <= 0.3) return;
      const spr = DAB.sprite(brush, colorHex);
      const stamps = [[x, y, angle]];
      if (symmetryFn) symmetryFn(x, y, angle, stamps);
      for (const [sx, sy, sa] of stamps) {
        ctx.save();
        ctx.globalAlpha = U.clamp(alpha, 0, 1);
        ctx.translate(sx, sy);
        if (sa) ctx.rotate(sa);
        if (brush.sprite === 'grain' || brush.sprite === 'spray') ctx.rotate(Math.random() * Math.PI * 2);
        ctx.drawImage(spr, -size / 2, -size / 2, size, size);
        ctx.restore();
      }
    }
  };

  /* ---------- текущее состояние кистей ---------- */
  const STORE_KEY = 'mix:brushOverrides';

  const B = {
    list: BRUSHES,
    params: PARAMS,
    currentBrushId: 'pencil',
    currentEraserId: 'eraser-soft',

    byId(id) { return BRUSHES.find((b) => b.id === id) || BRUSHES[0]; },

    /* текущая кисть для активного инструмента */
    current(tool) {
      const t = tool || (window.MIX.app && MIX.app.tool) || 'brush';
      if (t === 'eraser') return B.byId(B.currentEraserId);
      if (t === 'smudge') return B.byId('smudge');
      if (t === 'fill') return B.byId('fill');
      return B.byId(B.currentBrushId);
    },

    setBrush(id) {
      const b = B.byId(id);
      if (b.tool === 'eraser') {
        B.currentEraserId = id;
        if (MIX.app) MIX.app.setTool('eraser');
      } else if (b.tool === 'draw') {
        B.currentBrushId = id;
        if (MIX.app) MIX.app.setTool('brush');
      }
      B.save();
      U.bus.emit('brush', b);
    },

    /* настройки-переопределения сохраняются локально */
    load() {
      try {
        const raw = localStorage.getItem(STORE_KEY);
        if (!raw) return;
        const o = JSON.parse(raw);
        BRUSHES.forEach((b) => { if (o[b.id]) Object.assign(b.p, o[b.id]); });
        if (o.__current) B.currentBrushId = o.__current;
        if (o.__eraser) B.currentEraserId = o.__eraser;
      } catch (e) { /* ignore */ }
    },
    save() {
      try {
        const o = { __current: B.currentBrushId, __eraser: B.currentEraserId };
        BRUSHES.forEach((b) => { o[b.id] = Object.assign({}, b.p); });
        localStorage.setItem(STORE_KEY, JSON.stringify(o));
      } catch (e) { /* ignore */ }
    },
    resetBrush(id) {
      const b = B.byId(id);
      const fresh = BRUSH_DEFAULTS[id];
      if (fresh) Object.assign(b.p, fresh);
      DAB.clearCache();
      B.save();
      U.bus.emit('brush', b);
    }
  };

  /* снимки заводских значений для сброса */
  const BRUSH_DEFAULTS = {};
  BRUSHES.forEach((b) => { BRUSH_DEFAULTS[b.id] = Object.assign({}, b.p); });

  B.load();
  window.MIX.brushes = B;
  window.MIX.dab = DAB;
})();
