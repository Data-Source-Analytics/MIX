/* ============================================================
   MIX — engine.js
   Движок: документ, слои, штрихи, undo/redo, заливка, вид
   ============================================================ */
'use strict';

(function () {
  const U = MIX.util;
  const DAB = MIX.dab;

  const MAX_UNDO = 30;

  /* ---------- состояние ---------- */
  const E = {
    stage: null,
    ctx: null,
    dpr: 1,
    cssW: 0,
    cssH: 0,

    doc: { w: 2048, h: 1536 },
    bg: { color: '#ffffff', texture: 'fine' },
    bgCanvas: null,

    layers: [],
    activeIndex: 0,

    view: { x: 0, y: 0, scale: 1, rot: 0 },

    buffer: null,        // буфер активного штриха
    bufferCtx: null,
    preview: null,       // предпросмотр «слой + буфер»
    previewCtx: null,
    snap: null,          // снимок слоя до штриха (для undo/отмены)

    stroke: null,
    symmetry: 'off',
    pressureCurve: 'linear',
    stageBackdrop: '#171426',

    textPreview: null,  // предпросмотр текстового инструмента
    placement: null,    // режим размещения импортированного фото

    undoStack: [],
    redoStack: [],

    _raf: false
  };

  /* ---------- утилиты слоёв ---------- */
  function makeLayer(name, w, h) {
    const canvas = U.makeCanvas(w, h);
    return {
      id: U.uid(),
      name: name || 'Слой',
      canvas,
      ctx: canvas.getContext('2d', { willReadFrequently: false }),
      opacity: 1,
      blend: 'source-over',
      visible: true,
      locked: false
    };
  }

  function activeLayer() { return E.layers[E.activeIndex]; }

  function cloneCanvas(src) {
    const c = U.makeCanvas(src.width, src.height);
    c.getContext('2d').drawImage(src, 0, 0);
    return c;
  }

  /* ---------- фон/текстура холста ---------- */
  function textureTile(kind) {
    const T = 256;
    const c = U.makeCanvas(T, T);
    const ctx = c.getContext('2d');
    if (kind === 'fine') {
      for (let i = 0; i < 1500; i++) {
        const x = Math.random() * T, y = Math.random() * T;
        const dark = Math.random() > 0.5;
        ctx.fillStyle = dark ? 'rgba(60,50,40,0.05)' : 'rgba(255,255,255,0.05)';
        ctx.fillRect(x, y, Math.random() * 1.6 + 0.5, Math.random() * 1.6 + 0.5);
      }
    } else if (kind === 'rough') {
      for (let i = 0; i < 240; i++) {
        const x = Math.random() * T, y = Math.random() * T;
        const r = Math.random() * 9 + 3;
        ctx.fillStyle = 'rgba(80,65,50,' + (Math.random() * 0.05 + 0.02).toFixed(3) + ')';
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * (0.5 + Math.random() * 0.5), Math.random() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 500; i++) {
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.fillRect(Math.random() * T, Math.random() * T, 1.4, 1.4);
      }
    } else if (kind === 'canvas') {
      ctx.strokeStyle = 'rgba(70,60,45,0.07)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= T; x += 4) {
        ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, T); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, x + 0.5); ctx.lineTo(T, x + 0.5); ctx.stroke();
      }
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = 'rgba(255,255,255,0.06)';
        ctx.fillRect(Math.random() * T, Math.random() * T, 1.3, 1.3);
      }
    }
    return c;
  }

  function buildBackground() {
    const c = U.makeCanvas(E.doc.w, E.doc.h);
    const ctx = c.getContext('2d');
    ctx.fillStyle = E.bg.color;
    ctx.fillRect(0, 0, E.doc.w, E.doc.h);
    if (E.bg.texture && E.bg.texture !== 'none') {
      const pat = ctx.createPattern(textureTile(E.bg.texture), 'repeat');
      if (pat) {
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, E.doc.w, E.doc.h);
      }
    }
    E.bgCanvas = c;
  }

  /* ---------- документ ---------- */
  E.newDocument = function (w, h, bg, opts) {
    opts = opts || {};
    E.doc = { w: Math.round(w), h: Math.round(h) };
    E.bg = Object.assign({ color: '#ffffff', texture: 'fine' }, bg || {});
    buildBackground();

    E.layers = [makeLayer('Слой 1', E.doc.w, E.doc.h)];
    E.activeIndex = 0;
    E.textPreview = null;
    E.placement = null;

    E.buffer = U.makeCanvas(E.doc.w, E.doc.h);
    E.bufferCtx = E.buffer.getContext('2d');
    E.preview = U.makeCanvas(E.doc.w, E.doc.h);
    E.previewCtx = E.preview.getContext('2d');
    E.snap = null;

    E.undoStack = [];
    E.redoStack = [];
    E.invalidateFlat();

    if (!opts.silent) E.fitView();
    E.requestRender();
    U.bus.emit('doc');
    U.bus.emit('layers');
    U.bus.emit('undo');
    U.bus.emit('pixels');
    return true;
  };

  E.setLayers = function (list, activeIndex) {
    E.layers = list;
    E.activeIndex = Math.min(activeIndex || 0, list.length - 1);
    U.bus.emit('layers');
    E.requestRender();
  };

  E.setArtwork = function (art) {
    E.newDocument(art.w, art.h, art.bg, { silent: true });
    E.setLayers(art.layers, art.activeIndex || 0);
    E.fitView();
  };

  /* ---------- операции со слоями ---------- */
  function structSnapshot() {
    return {
      layers: E.layers.map((L) => ({
        id: L.id, name: L.name, opacity: L.opacity, blend: L.blend,
        visible: L.visible, locked: L.locked, canvas: cloneCanvas(L.canvas)
      })),
      activeIndex: E.activeIndex
    };
  }
  function restoreStruct(state) {
    E.layers = state.layers.map((s) => {
      const L = makeLayer(s.name, s.canvas.width, s.canvas.height);
      L.id = s.id;
      L.opacity = s.opacity; L.blend = s.blend;
      L.visible = s.visible; L.locked = s.locked;
      L.ctx.drawImage(s.canvas, 0, 0);
      return L;
    });
    E.activeIndex = Math.min(state.activeIndex, E.layers.length - 1);
  }

  function pushStructUndo() {
    E.undoStack.push({ type: 'struct', state: structSnapshot() });
    if (E.undoStack.length > MAX_UNDO) E.undoStack.shift();
    E.redoStack = [];
    U.bus.emit('undo');
  }

  E.addLayer = function () {
    pushStructUndo();
    const L = makeLayer('Слой ' + (E.layers.length + 1), E.doc.w, E.doc.h);
    E.layers.splice(E.activeIndex + 1, 0, L);
    E.activeIndex += 1;
    U.bus.emit('layers');
    U.bus.emit('pixels');
    E.requestRender();
  };

  E.duplicateLayer = function (index) {
    const i = index === undefined ? E.activeIndex : index;
    const src = E.layers[i];
    if (!src) return;
    pushStructUndo();
    const L = makeLayer(src.name + ' копия', E.doc.w, E.doc.h);
    L.opacity = src.opacity; L.blend = src.blend; L.visible = src.visible;
    L.ctx.drawImage(src.canvas, 0, 0);
    E.layers.splice(i + 1, 0, L);
    E.activeIndex = i + 1;
    U.bus.emit('layers');
    U.bus.emit('pixels');
    E.requestRender();
  };

  E.deleteLayer = function (index) {
    const i = index === undefined ? E.activeIndex : index;
    if (E.layers.length <= 1) { U.toast('Нельзя удалить единственный слой'); return; }
    pushStructUndo();
    E.layers.splice(i, 1);
    E.activeIndex = Math.min(i, E.layers.length - 1);
    U.bus.emit('layers');
    U.bus.emit('pixels');
    E.requestRender();
  };

  E.mergeDown = function (index) {
    const i = index === undefined ? E.activeIndex : index;
    if (i <= 0) { U.toast('Ниже нет слоя'); return; }
    pushStructUndo();
    const top = E.layers[i], below = E.layers[i - 1];
    const bctx = below.ctx;
    bctx.save();
    bctx.globalAlpha = top.opacity;
    bctx.globalCompositeOperation = top.blend;
    bctx.drawImage(top.canvas, 0, 0);
    bctx.restore();
    E.layers.splice(i, 1);
    E.activeIndex = i - 1;
    U.toast('Слои объединены');
    U.bus.emit('layers');
    U.bus.emit('pixels');
    E.requestRender();
  };

  E.moveLayer = function (index, dir) {
    const i = index === undefined ? E.activeIndex : index;
    const j = i + dir;
    if (j < 0 || j >= E.layers.length) return;
    pushStructUndo();
    const t = E.layers[i];
    E.layers[i] = E.layers[j];
    E.layers[j] = t;
    E.activeIndex = j;
    U.bus.emit('layers');
    U.bus.emit('pixels');
    E.requestRender();
  };

  E.selectLayer = function (index) {
    E.activeIndex = U.clamp(index, 0, E.layers.length - 1);
    U.bus.emit('layers');
    E.requestRender();
  };

  /* отдельная запись meta-undo (для слайдера прозрачности: один вход на жест) */
  E.pushMetaUndo = function (layerId, before, after) {
    E.undoStack.push({ type: 'meta', layerId, before, after });
    if (E.undoStack.length > MAX_UNDO) E.undoStack.shift();
    E.redoStack = [];
    U.bus.emit('undo');
  };

  E.setLayerProps = function (props, index, undoable) {
    const i = index === undefined ? E.activeIndex : index;
    const L = E.layers[i];
    if (!L) return;
    if (undoable !== false) {
      const before = { opacity: L.opacity, blend: L.blend, visible: L.visible, locked: L.locked };
      Object.assign(L, props);
      const after = { opacity: L.opacity, blend: L.blend, visible: L.visible, locked: L.locked };
      E.pushMetaUndo(L.id, before, after);
      U.bus.emit('layers');
      U.bus.emit('pixels');
    } else {
      Object.assign(L, props);
      U.bus.emit('layers-meta');
    }
    E.requestRender();
  };

  /* композит видимых слоёв + фон (кэш для пипетки) */
  let flatCache = null;
  E.getFlat = function () {
    if (flatCache) return flatCache;
    flatCache = E.flattenCanvas({ background: 'doc' });
    return flatCache;
  };
  E.invalidateFlat = function () { flatCache = null; };

  E.clearLayer = function (index) {
    const i = index === undefined ? E.activeIndex : index;
    const L = E.layers[i];
    if (!L) return;
    if (L.locked) { U.toast('Слой заблокирован'); return; }
    const before = L.ctx.getImageData(0, 0, E.doc.w, E.doc.h);
    L.ctx.save();
    L.ctx.setTransform(1, 0, 0, 1, 0, 0);
    L.ctx.clearRect(0, 0, E.doc.w, E.doc.h);
    L.ctx.restore();
    const after = L.ctx.getImageData(0, 0, E.doc.w, E.doc.h);
    E.undoStack.push({ type: 'pixels', layerId: L.id, x: 0, y: 0, before, after });
    if (E.undoStack.length > MAX_UNDO) E.undoStack.shift();
    E.redoStack = [];
    E.invalidateFlat();
    E.requestRender();
    U.bus.emit('undo');
    U.bus.emit('strokeend');
    U.bus.emit('pixels');
  };

  E.layerThumb = function (index, w, h) {
    const L = E.layers[index === undefined ? E.activeIndex : index];
    if (!L) return null;
    const c = U.makeCanvas(w, h);
    const ctx = c.getContext('2d');
    const s = Math.max(w / L.canvas.width, h / L.canvas.height);
    const dw = L.canvas.width * s, dh = L.canvas.height * s;
    ctx.drawImage(L.canvas, (w - dw) / 2, (h - dh) / 2, dw, dh);
    return c;
  };

  /* ---------- вид (зум/панорама/поворот) ---------- */
  E.init = function (stageCanvas) {
    E.stage = stageCanvas;
    E.ctx = stageCanvas.getContext('2d');
    E.resize();
  };

  E.resize = function () {
    if (!E.stage) return;
    E.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    E.cssW = E.stage.clientWidth;
    E.cssH = E.stage.clientHeight;
    E.stage.width = Math.max(1, Math.round(E.cssW * E.dpr));
    E.stage.height = Math.max(1, Math.round(E.cssH * E.dpr));
    E.requestRender();
  };

  E.viewMatrix = function () {
    return new DOMMatrix().translate(E.view.x, E.view.y).rotate(E.view.rot).scale(E.view.scale);
  };

  E.applyView = function (ctx) {
    const m = E.viewMatrix();
    ctx.setTransform(E.dpr * m.a, E.dpr * m.b, E.dpr * m.c, E.dpr * m.d, E.dpr * m.e, E.dpr * m.f);
  };

  E.screenToDoc = function (sx, sy) {
    const inv = E.viewMatrix().inverse();
    const p = inv.transformPoint(new DOMPoint(sx, sy));
    return { x: p.x, y: p.y };
  };

  E.composeView = function (anchorDoc, screenPoint, scale, rotDeg) {
    const r = rotDeg * Math.PI / 180;
    const px = anchorDoc.x * scale;
    const py = anchorDoc.y * scale;
    E.view.scale = scale;
    E.view.rot = rotDeg;
    E.view.x = screenPoint.x - (px * Math.cos(r) - py * Math.sin(r));
    E.view.y = screenPoint.y - (px * Math.sin(r) + py * Math.cos(r));
  };

  E.zoomAt = function (screenPoint, factor) {
    const anchor = E.screenToDoc(screenPoint.x, screenPoint.y);
    const scale = U.clamp(E.view.scale * factor, 0.04, 20);
    E.composeView(anchor, screenPoint, scale, E.view.rot);
    E.requestRender();
  };

  E.fitView = function () {
    if (!E.cssW) E.resize();
    const pad = 26;
    const s = Math.min((E.cssW - pad * 2) / E.doc.w, (E.cssH - pad * 2) / E.doc.h);
    E.view = { x: 0, y: 0, scale: s, rot: 0 };
    E.view.x = (E.cssW - E.doc.w * s) / 2;
    E.view.y = (E.cssH - E.doc.h * s) / 2;
    E.requestRender();
    U.bus.emit('view');
  };

  E.setStageBackdrop = function (color) { E.stageBackdrop = color; E.requestRender(); };

  /* ---------- рендер ---------- */
  E.requestRender = function () {
    if (E._raf) return;
    E._raf = true;
    requestAnimationFrame(() => { E._raf = false; E.render(); });
  };

  E.render = function () {
    const ctx = E.ctx;
    if (!ctx || !E.bgCanvas) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.filter = 'none';
    ctx.fillStyle = E.stageBackdrop;
    ctx.fillRect(0, 0, E.stage.width, E.stage.height);

    const s = E.activeIndex;
    const stroke = E.stroke;
    const useBuffer = stroke && stroke.kind === 'dab';

    E.applyView(ctx);

    // лист с тенью
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 8;
    ctx.drawImage(E.bgCanvas, 0, 0);
    ctx.restore();

    for (let i = 0; i < E.layers.length; i++) {
      const L = E.layers[i];
      const isPreview = useBuffer && i === s;
      if (!L.visible && !isPreview) continue;

      let source = L.canvas;
      if (isPreview) {
        const pctx = E.previewCtx;
        pctx.setTransform(1, 0, 0, 1, 0, 0);
        pctx.globalAlpha = 1;
        pctx.globalCompositeOperation = 'source-over';
        pctx.filter = 'none';
        pctx.clearRect(0, 0, E.preview.width, E.preview.height);
        pctx.drawImage(L.canvas, 0, 0);
        pctx.save();
        if (U.supportsCanvasFilter && stroke.blur) pctx.filter = 'blur(' + stroke.blur + 'px)';
        pctx.globalCompositeOperation = stroke.erase ? 'destination-out' : stroke.blend;
        pctx.globalAlpha = stroke.opacity;
        pctx.drawImage(E.buffer, 0, 0);
        pctx.restore();
        pctx.filter = 'none';
        source = E.preview;
      }

      ctx.globalAlpha = L.opacity;
      ctx.globalCompositeOperation = L.blend;
      ctx.drawImage(source, 0, 0);
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // предпросмотр текстового инструмента
    if (E.textPreview) E.renderTextPreview(ctx);

    // режим размещения импортированного фото
    if (E.placement) E.renderPlacement(ctx);

    // рамка холста
    ctx.lineWidth = 1 / E.view.scale;
    ctx.strokeStyle = 'rgba(128,120,160,0.45)';
    ctx.strokeRect(0, 0, E.doc.w, E.doc.h);

    // направляющие симметрии
    if (E.symmetry !== 'off') {
      ctx.save();
      ctx.strokeStyle = 'rgba(139,92,246,0.75)';
      ctx.lineWidth = 1.2 / E.view.scale;
      ctx.setLineDash([10 / E.view.scale, 8 / E.view.scale]);
      const cx = E.doc.w / 2, cy = E.doc.h / 2, len = Math.max(E.doc.w, E.doc.h);
      if (E.symmetry === 'x' || E.symmetry === 'xy') {
        ctx.beginPath(); ctx.moveTo(cx, cy - len); ctx.lineTo(cx, cy + len); ctx.stroke();
      }
      if (E.symmetry === 'y' || E.symmetry === 'xy') {
        ctx.beginPath(); ctx.moveTo(cx - len, cy); ctx.lineTo(cx + len, cy); ctx.stroke();
      }
      ctx.restore();
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
  };

  /* ---------- симметрия ---------- */
  function mirrorFn(x, y, angle, stamps) {
    const cx = E.doc.w / 2, cy = E.doc.h / 2;
    if (E.symmetry === 'x' || E.symmetry === 'xy') {
      stamps.push([2 * cx - x, y, angle ? Math.PI - angle : 0]);
    }
    if (E.symmetry === 'y' || E.symmetry === 'xy') {
      stamps.push([x, 2 * cy - y, angle ? -angle : 0]);
    }
    if (E.symmetry === 'xy') {
      stamps.push([2 * cx - x, 2 * cy - y, angle ? Math.PI + angle : 0]);
    }
  }

  /* ---------- кривая давления ---------- */
  function curve(p) {
    p = U.clamp(p, 0, 1);
    if (E.pressureCurve === 'soft') return p * p;
    if (E.pressureCurve === 'hard') return Math.sqrt(p);
    return p;
  }
  E.setPressureCurve = function (c) { E.pressureCurve = c; };

  /* ---------- штрихи ---------- */
  E.beginStroke = function (pt, tool) {
    const L = activeLayer();
    if (!L) return false;
    if (L.locked) { U.toast('Слой заблокирован'); return false; }
    if (!L.visible) { U.toast('Слой скрыт — включите его видимость'); return false; }

    const brush = MIX.brushes.current(tool);
    if (!brush) return false;

    E.snap = cloneCanvas(L.canvas);
    E.bufferCtx.setTransform(1, 0, 0, 1, 0, 0);
    E.bufferCtx.clearRect(0, 0, E.buffer.width, E.buffer.height);

    E.stroke = {
      active: true,
      kind: brush.tool === 'smudge' ? 'smudge' : 'dab',
      brush,
      erase: !!brush.erase,
      blend: brush.blend || 'source-over',
      opacity: brush.tool === 'smudge' ? 1 : brush.p.opacity,
      blur: brush.blur || 0,
      color: MIX.color ? MIX.color.current : '#1c1828',
      sx: pt.x, sy: pt.y, sp: curve(pt.pressure),
      acc: 0,
      bbox: null,
      maxR: brush.p.size * 1.6 + (brush.blur || 0) * 3 + 6,
      smLast: { x: pt.x, y: pt.y },
      tiltX: pt.tiltX || 0,
      tiltY: pt.tiltY || 0,
      dirX: 1, dirY: 0
    };

    if (E.stroke.kind === 'dab') stampDab(pt.x, pt.y, curve(pt.pressure), 0, 0, pt);
    E.requestRender();
    return true;
  };

  function stampDab(x, y, pr, dirX, dirY, pt) {
    const S = E.stroke;
    const brush = S.brush;
    const p = brush.p;

    let size = p.size * (1 + (p.pressureSize || 0) * (pr - 1));
    size = Math.max(0.5, size);

    // наклон Apple Pencil: плоская грань
    let angle = 0;
    if (brush.sprite === 'flat') {
      angle = ((brush.fixedAngle !== undefined ? brush.fixedAngle : (p.angle || -42)) * Math.PI) / 180;
    } else if (brush.directional) {
      angle = Math.atan2(dirY, dirX) + Math.PI / 2;
    }
    if (brush.usesTilt && pt && Math.abs(pt.tiltX || 0) > 25) {
      size *= 1 + Math.min(0.9, Math.abs(pt.tiltX) / 90);
    }

    let alpha = p.flow * (1 - (p.pressureOpacity || 0) * (1 - pr));
    alpha = U.clamp(alpha, 0.001, 1);

    const jitter = (p.jitter || 0) * size;
    const jx = jitter ? U.rand(-jitter, jitter) : 0;
    const jy = jitter ? U.rand(-jitter, jitter) : 0;

    const strength = brush.tool === 'smudge' ? 1 : alpha;
    DAB.stamp(E.bufferCtx, brush, S.color, x + jx, y + jy, size, strength, angle, mirrorFn);

    if (S.bbox) {
      S.bbox.minX = Math.min(S.bbox.minX, x - S.maxR);
      S.bbox.minY = Math.min(S.bbox.minY, y - S.maxR);
      S.bbox.maxX = Math.max(S.bbox.maxX, x + S.maxR);
      S.bbox.maxY = Math.max(S.bbox.maxY, y + S.maxR);
    } else {
      S.bbox = { minX: x - S.maxR, minY: y - S.maxR, maxX: x + S.maxR, maxY: y + S.maxR };
    }
  }

  E.extendStroke = function (pt) {
    const S = E.stroke;
    if (!S || !S.active) return;
    const p = S.brush.p;
    const pr = curve(pt.pressure);
    S.tiltX = pt.tiltX || 0;
    S.tiltY = pt.tiltY || 0;

    if (S.kind === 'smudge') { smudgeStep(pt.x, pt.y, pr); E.requestRender(); return; }

    // стабилизация: экспоненциальное сглаживание
    const stab = p.stabilization || 0;
    const tx = S.sx + (pt.x - S.sx) * (1 - stab);
    const ty = S.sy + (pt.y - S.sy) * (1 - stab);

    const dx = tx - S.sx, dy = ty - S.sy;
    const d = Math.hypot(dx, dy);
    if (d > 0.01) {
      const dirX = dx / d, dirY = dy / d;
      S.dirX = dirX; S.dirY = dirY;
      const step = Math.max(0.6, p.size * (p.spacing || 0.05));
      const n = Math.floor((S.acc + d) / step);
      if (n > 0) {
        const ux = dx / d, uy = dy / d;
        for (let i = 1; i <= n; i++) {
          const along = i * step - S.acc;
          const fx = S.sx + ux * along;
          const fy = S.sy + uy * along;
          const tt = U.clamp(along / d, 0, 1);
          const ipr = U.lerp(S.sp, pr, tt);
          stampDab(fx, fy, ipr, dirX, dirY, pt);
        }
        S.acc = S.acc + d - n * step;
      } else {
        S.acc += d;
      }
      S.sp = pr;
    }
    S.sx = tx; S.sy = ty;
    E.requestRender();
  };

  /* ---------- растушёвка ---------- */
  let smudgeTmp = null;
  function smudgeStep(x, y, pr) {
    const S = E.stroke;
    const L = activeLayer();
    const brush = S.brush;
    const r = Math.max(3, (brush.p.size / 2) * (1 + (brush.p.strength || 0.5) * (pr - 1)));
    const px = S.smLast.x, py = S.smLast.y;
    const dx = x - px, dy = y - py;
    const d = Math.hypot(dx, dy);
    if (d < 0.8) return;

    const size = Math.ceil(r * 2) + 4;
    if (!smudgeTmp || smudgeTmp.width < size) smudgeTmp = U.makeCanvas(Math.max(64, size), Math.max(64, size));
    const tctx = smudgeTmp.getContext('2d');

    const steps = Math.min(14, Math.ceil(d / Math.max(2, r * 0.45)));
    const lctx = L.ctx;
    lctx.save();
    lctx.globalAlpha = U.clamp(brush.p.strength * 0.85, 0.05, 0.95);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const ix = U.lerp(px, x, t), iy = U.lerp(py, y, t);
      tctx.setTransform(1, 0, 0, 1, 0, 0);
      tctx.clearRect(0, 0, smudgeTmp.width, smudgeTmp.height);
      const sx = ix - r - 2, sy = iy - r - 2;
      tctx.drawImage(L.canvas, sx, sy, r * 2 + 4, r * 2 + 4, 0, 0, r * 2 + 4, r * 2 + 4);
      // круглая маска
      tctx.globalCompositeOperation = 'destination-in';
      tctx.beginPath();
      tctx.arc(r + 2, r + 2, r, 0, Math.PI * 2);
      tctx.fill();
      tctx.globalCompositeOperation = 'source-over';
      // сдвиг вдоль движения
      const off = Math.max(2, r * 0.28);
      lctx.drawImage(smudgeTmp, 0, 0, r * 2 + 4, r * 2 + 4,
        ix - r - 2 + dx / d * off, iy - r - 2 + dy / d * off, r * 2 + 4, r * 2 + 4);
    }
    lctx.restore();
    S.smLast = { x, y };

    const pad = r + 6;
    if (S.bbox) {
      S.bbox.minX = Math.min(S.bbox.minX, x - pad); S.bbox.minY = Math.min(S.bbox.minY, y - pad);
      S.bbox.maxX = Math.max(S.bbox.maxX, x + pad); S.bbox.maxY = Math.max(S.bbox.maxY, y + pad);
    } else {
      S.bbox = { minX: x - pad, minY: y - pad, maxX: x + pad, maxY: y + pad };
    }
  }

  /* ---------- завершение штриха ---------- */
  E.endStroke = function () {
    const S = E.stroke;
    if (!S || !S.active) return;
    S.active = false;

    const L = activeLayer();

    if (S.kind === 'dab') {
      const lctx = L.ctx;
      lctx.save();
      try { if (U.supportsCanvasFilter && S.blur) lctx.filter = 'blur(' + S.blur + 'px)'; } catch (err) { /* noop */ }
      lctx.globalCompositeOperation = S.erase ? 'destination-out' : S.blend;
      lctx.globalAlpha = S.opacity;
      lctx.drawImage(E.buffer, 0, 0);
      lctx.restore();
      lctx.filter = 'none';
      lctx.globalCompositeOperation = 'source-over';
      lctx.globalAlpha = 1;
    }

    // undo-запись по факту изменённой области
    let b = S.bbox;
    if (!b) b = { minX: S.sx - 4, minY: S.sy - 4, maxX: S.sx + 4, maxY: S.sy + 4 };
    const x = U.clamp(Math.floor(b.minX), 0, E.doc.w - 1);
    const y = U.clamp(Math.floor(b.minY), 0, E.doc.h - 1);
    const w = U.clamp(Math.ceil(b.maxX) - x, 1, E.doc.w - x);
    const h = U.clamp(Math.ceil(b.maxY) - y, 1, E.doc.h - y);

    try {
      const before = E.snap.getContext('2d').getImageData(x, y, w, h);
      const after = L.ctx.getImageData(x, y, w, h);
      E.undoStack.push({ type: 'pixels', layerId: L.id, x, y, before, after });
      if (E.undoStack.length > MAX_UNDO) E.undoStack.shift();
      E.redoStack = [];
    } catch (err) {
      console.warn('undo snapshot failed', err);
    }

    E.snap = null;
    E.stroke = null;
    E.invalidateFlat();
    E.requestRender();
    U.bus.emit('undo');
    U.bus.emit('strokeend');
    U.bus.emit('pixels');
  };

  E.cancelStroke = function () {
    const S = E.stroke;
    if (!S || !S.active) return;
    S.active = false;
    if (E.snap) {
      const L = activeLayer();
      L.ctx.setTransform(1, 0, 0, 1, 0, 0);
      L.ctx.globalAlpha = 1;
      L.ctx.globalCompositeOperation = 'copy';
      L.ctx.drawImage(E.snap, 0, 0);
      L.ctx.globalCompositeOperation = 'source-over';
    }
    E.snap = null;
    E.stroke = null;
    E.requestRender();
  };

  /* ---------- undo / redo ---------- */
  function applyEntry(entry, dir) {
    if (entry.type === 'pixels') {
      const L = E.layers.find((l) => l.id === entry.layerId);
      if (!L) return; // слой удалён — запись неактуальна, не портим чужой холст
      L.ctx.putImageData(dir === 'undo' ? entry.before : entry.after, entry.x, entry.y);
    } else if (entry.type === 'meta') {
      const L = E.layers.find((l) => l.id === entry.layerId);
      if (!L) return; // слой удалён — восстанавливать нечего
      Object.assign(L, dir === 'undo' ? entry.before : entry.after);
      U.bus.emit('layers');
    } else if (entry.type === 'struct') {
      if (dir === 'undo') {
        const current = structSnapshot();
        restoreStruct(entry.state);
        entry.state = current;
      } else {
        const current = structSnapshot();
        restoreStruct(entry.state);
        entry.state = current;
      }
      U.bus.emit('layers');
    }
    E.invalidateFlat();
    E.requestRender();
    U.bus.emit('undo');
    U.bus.emit('pixels');
  }

  E.undo = function () {
    if (E.stroke && E.stroke.active) E.endStroke();
    const entry = E.undoStack.pop();
    if (!entry) return;
    E.redoStack.push(entry);
    applyEntry(entry, 'undo');
    E.requestRender();
  };

  E.redo = function () {
    const entry = E.redoStack.pop();
    if (!entry) return;
    E.undoStack.push(entry);
    applyEntry(entry, 'redo');
    E.requestRender();
  };

  E.canUndo = () => E.undoStack.length > 0;
  E.canRedo = () => E.redoStack.length > 0;

  /* ---------- заливка ---------- */
  E.applyFill = function (docX, docY, colorHex) {
    const L = activeLayer();
    if (!L || L.locked) { U.toast('Слой заблокирован'); return; }

    const brush = MIX.brushes.current('fill');
    const tol = (brush.p.tolerance || 0.14) * 255 * 1.35;

    // образец: композит видимых слоёв + фон
    const flat = E.flattenCanvas({ background: 'doc' });
    const fctx = flat.getContext('2d', { willReadFrequently: true });

    const x = Math.floor(docX), y = Math.floor(docY);
    if (x < 0 || y < 0 || x >= E.doc.w || y >= E.doc.h) return;

    const flatData = fctx.getImageData(0, 0, E.doc.w, E.doc.h);
    const fd = flatData.data;

    const target = [fd[(y * E.doc.w + x) * 4], fd[(y * E.doc.w + x) * 4 + 1], fd[(y * E.doc.w + x) * 4 + 2], fd[(y * E.doc.w + x) * 4 + 3]];

    const layerData = L.ctx.getImageData(0, 0, E.doc.w, E.doc.h);
    const ld = layerData.data;

    const rgb = U.hexToRgb(colorHex);
    const visited = new Uint8Array(E.doc.w * E.doc.h);
    const match = new Uint8Array(E.doc.w * E.doc.h);

    // scanline flood fill
    const stack = [[x, y]];
    let minX = x, maxX = x, minY = y, maxY = y, count = 0;
    while (stack.length) {
      const [cx, cy0] = stack.pop();
      let cy = cy0;
      // вверх
      while (cy >= 0 && !visited[cy * E.doc.w + cx] && pixelMatch(fd, cy * E.doc.w + cx, target, tol)) cy--;
      cy++;
      let spanLeft = false, spanRight = false;
      while (cy < E.doc.h && !visited[cy * E.doc.w + cx] && pixelMatch(fd, cy * E.doc.w + cx, target, tol)) {
        const idx = cy * E.doc.w + cx;
        visited[idx] = 1;
        match[idx] = 1;
        count++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        if (cx > 0) {
          const left = cy * E.doc.w + cx - 1;
          const ok = !visited[left] && pixelMatch(fd, left, target, tol);
          if (ok && !spanLeft) { stack.push([cx - 1, cy]); spanLeft = true; }
          else if (!ok) spanLeft = false;
        }
        if (cx < E.doc.w - 1) {
          const right = cy * E.doc.w + cx + 1;
          const ok = !visited[right] && pixelMatch(fd, right, target, tol);
          if (ok && !spanRight) { stack.push([cx + 1, cy]); spanRight = true; }
          else if (!ok) spanRight = false;
        }
        cy++;
      }
    }

    if (!count) { U.toast('Область не найдена — попробуйте увеличить допуск'); return; }

    // пиксели заливки
    for (let i = 0; i < match.length; i++) {
      if (match[i]) {
        ld[i * 4] = rgb.r; ld[i * 4 + 1] = rgb.g; ld[i * 4 + 2] = rgb.b; ld[i * 4 + 3] = 255;
      }
    }

    // undo — только область заливки (полный кадр весил бы ~12 МБ на запись)
    const bx = U.clamp(minX - 1, 0, E.doc.w - 1);
    const by = U.clamp(minY - 1, 0, E.doc.h - 1);
    const bw = U.clamp(maxX - bx + 2, 1, E.doc.w - bx);
    const bh = U.clamp(maxY - by + 2, 1, E.doc.h - by);
    const before = L.ctx.getImageData(bx, by, bw, bh);
    L.ctx.putImageData(layerData, 0, 0);
    const after = L.ctx.getImageData(bx, by, bw, bh);
    E.undoStack.push({ type: 'pixels', layerId: L.id, x: bx, y: by, before, after });
    if (E.undoStack.length > MAX_UNDO) E.undoStack.shift();
    E.redoStack = [];

    E.requestRender();
    E.invalidateFlat();
    U.bus.emit('undo');
    U.bus.emit('strokeend');
    U.bus.emit('pixels');
  };

  function pixelMatch(data, idx, target, tol) {
    const i = idx * 4;
    return (
      Math.abs(data[i] - target[0]) <= tol &&
      Math.abs(data[i + 1] - target[1]) <= tol &&
      Math.abs(data[i + 2] - target[2]) <= tol &&
      Math.abs(data[i + 3] - target[3]) <= tol
    );
  }

  /* ---------- текстовый инструмент ---------- */

  // Рисует блок текста (учитывает переносы строк и выравнивание).
  // spec: { text, stack, sizePx, align, color, x, y }
  function drawTextBlock(ctx, spec) {
    const lines = String(spec.text === undefined ? '' : spec.text).split('\n');
    const lh = spec.sizePx * 1.18;
    ctx.save();
    ctx.font = '400 ' + spec.sizePx + 'px ' + spec.stack;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = spec.color;
    const widths = lines.map((l) => (l ? ctx.measureText(l).width : 0));
    const blockW = Math.max(1, ...widths);
    const totalH = lh * lines.length;
    const top = spec.y - totalH / 2;
    lines.forEach((line, i) => {
      if (!line) return;
      let lx;
      if (spec.align === 'left') lx = spec.x - blockW / 2;
      else if (spec.align === 'right') lx = spec.x + blockW / 2 - widths[i];
      else lx = spec.x - widths[i] / 2;
      ctx.fillText(line, lx, top + lh * i + spec.sizePx * 0.8);
    });
    ctx.restore();
    return { w: blockW, h: totalH, lines };
  }

  E.renderTextPreview = function (ctx) {
    const t = E.textPreview;
    if (!t || !t.text || !String(t.text).trim()) return;
    const bb = drawTextBlock(ctx, t);
    const pad = t.sizePx * 0.3 + 4;
    ctx.save();
    ctx.lineWidth = 1.5 / E.view.scale;
    ctx.strokeStyle = 'rgba(139,92,246,0.95)';
    ctx.setLineDash([9 / E.view.scale, 7 / E.view.scale]);
    ctx.strokeRect(t.x - bb.w / 2 - pad, t.y - bb.h / 2 - pad * 0.4, bb.w + pad * 2, bb.h + pad * 0.8);
    ctx.restore();
  };

  // Растрирует текст на новый слой над активным.
  E.addTextLayer = function (spec) {
    pushStructUndo();
    const first = String(spec.text).split('\n').join(' ').trim().slice(0, 18);
    const L = makeLayer(first ? 'Текст: ' + first : 'Текст', E.doc.w, E.doc.h);
    drawTextBlock(L.ctx, spec);
    E.layers.splice(E.activeIndex + 1, 0, L);
    E.activeIndex += 1;
    U.bus.emit('layers');
    U.bus.emit('pixels');
    E.requestRender();
    return L;
  };

  /* ---------- импорт фото (режим размещения) ---------- */

  E.renderPlacement = function (ctx) {
    const p = E.placement;
    if (!p) return;
    const k = Math.max(0.0001, p.scale * E.view.scale);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot * Math.PI / 180);
    ctx.scale(p.scale * (p.flip ? -1 : 1), p.scale);
    ctx.drawImage(p.img, -p.iw / 2, -p.ih / 2);
    ctx.lineWidth = 2 / k;
    ctx.setLineDash([10 / k, 8 / k]);
    ctx.strokeStyle = 'rgba(139,92,246,0.95)';
    ctx.strokeRect(-p.iw / 2, -p.ih / 2, p.iw, p.ih);
    ctx.setLineDash([]);
    ctx.restore();
  };

  // Точка документа → локальные координаты фото (для щипка «на месте»)
  E.docToPlacementLocal = function (p, d) {
    const dx = d.x - p.x, dy = d.y - p.y;
    const r = -p.rot * Math.PI / 180;
    const rx = dx * Math.cos(r) - dy * Math.sin(r);
    const ry = dx * Math.sin(r) + dy * Math.cos(r);
    const fx = p.flip ? -1 : 1;
    return { x: rx / (p.scale * fx), y: ry / p.scale };
  };

  // Растрирует размещённое фото на новый слой.
  E.addImageLayer = function (p) {
    if (!p) return null;
    pushStructUndo();
    const L = makeLayer('Фото', E.doc.w, E.doc.h);
    const ctx = L.ctx;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot * Math.PI / 180);
    ctx.scale(p.scale * (p.flip ? -1 : 1), p.scale);
    ctx.drawImage(p.img, -p.iw / 2, -p.ih / 2);
    ctx.restore();
    E.layers.splice(E.activeIndex + 1, 0, L);
    E.activeIndex += 1;
    U.bus.emit('layers');
    U.bus.emit('pixels');
    E.requestRender();
    return L;
  };

  /* ---------- пипетка ---------- */
  E.pickColor = function (docX, docY) {
    const flat = E.getFlat();
    const x = U.clamp(Math.floor(docX), 0, E.doc.w - 1);
    const y = U.clamp(Math.floor(docY), 0, E.doc.h - 1);
    const d = flat.getContext('2d', { willReadFrequently: true }).getImageData(x, y, 1, 1).data;
    return U.rgbToHex(d[0], d[1], d[2]);
  };

  /* ---------- финальный композит ---------- */
  E.flattenCanvas = function (opts) {
    opts = opts || {};
    const scale = opts.scale || 1;
    const out = U.makeCanvas(E.doc.w * scale, E.doc.h * scale);
    const ctx = out.getContext('2d');
    ctx.scale(scale, scale);

    if (opts.background !== 'transparent') {
      if (opts.background === 'white') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, E.doc.w, E.doc.h);
      } else {
        ctx.drawImage(E.bgCanvas, 0, 0);
      }
    }
    for (const L of E.layers) {
      if (!L.visible) continue;
      ctx.globalAlpha = L.opacity;
      ctx.globalCompositeOperation = L.blend;
      ctx.drawImage(L.canvas, 0, 0);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    return out;
  };

  E.captureArtwork = function () {
    return {
      w: E.doc.w,
      h: E.doc.h,
      bg: Object.assign({}, E.bg),
      activeIndex: E.activeIndex,
      layers: E.layers.map((L) => ({
        name: L.name, opacity: L.opacity, blend: L.blend, visible: L.visible, locked: L.locked, canvas: L.canvas
      }))
    };
  };

  E.activeLayer = activeLayer;
  E.makeLayer = makeLayer;
  E.layerCount = () => E.layers.length;

  window.MIX.engine = E;
})();
