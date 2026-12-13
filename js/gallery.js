/* ============================================================
   MIX — gallery.js
   Галерея: IndexedDB, автосохранение, загрузка работ
   ============================================================ */
'use strict';

(function () {
  const U = MIX.util;
  const bus = U.bus;

  const DB_NAME = 'mix-gallery';
  const STORE = 'artworks';
  let db = null;

  function open() {
    if (db) return Promise.resolve(db);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) {
          const store = d.createObjectStore(STORE, { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt');
        }
      };
      req.onsuccess = () => { db = req.result; resolve(db); };
      req.onerror = () => reject(req.error);
    });
  }

  function tx(mode, fn) {
    return open().then((d) => new Promise((resolve, reject) => {
      const t = d.transaction(STORE, mode);
      const store = t.objectStore(STORE);
      let result;
      try { result = fn(store); } catch (err) { reject(err); return; }
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }

  function reqToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  /* ---------- сериализация работы ---------- */
  async function serialize(art, meta) {
    const layers = [];
    for (const L of art.layers) {
      const blob = await U.canvasToBlob(L.canvas, 'image/png');
      layers.push({
        name: L.name, opacity: L.opacity, blend: L.blend,
        visible: L.visible, locked: !!L.locked, blob
      });
    }
    // миниатюра — собирается из самих слоёв работы,
    // а не из текущего холста движка (иначе копия/переименование
    // чужой работы получало бы чужую картинку)
    const maxSide = 320;
    const s = Math.min(1, maxSide / Math.max(art.w, art.h));
    const flat = U.makeCanvas(
      Math.max(1, Math.round(art.w * s)),
      Math.max(1, Math.round(art.h * s))
    );
    const tctx = flat.getContext('2d');
    if (art.bg && art.bg.color) {
      tctx.fillStyle = art.bg.color;
      tctx.fillRect(0, 0, flat.width, flat.height);
    }
    tctx.scale(s, s);
    for (const L of art.layers) {
      if (L.visible === false) continue;
      tctx.globalAlpha = L.opacity !== undefined ? L.opacity : 1;
      tctx.globalCompositeOperation = L.blend || 'source-over';
      tctx.drawImage(L.canvas, 0, 0);
    }
    tctx.globalAlpha = 1;
    tctx.globalCompositeOperation = 'source-over';
    const thumbBlob = await U.canvasToBlob(flat, 'image/jpeg', 0.72);

    return {
      id: meta.id,
      name: meta.name,
      createdAt: meta.createdAt || Date.now(),
      updatedAt: Date.now(),
      w: art.w,
      h: art.h,
      bg: art.bg,
      activeIndex: art.activeIndex,
      layers,
      thumb: thumbBlob
    };
  }

  function deserialize(rec) {
    return Promise.all(rec.layers.map(async (L) => {
      const canvas = await U.blobToCanvas(L.blob);
      return { name: L.name, opacity: L.opacity, blend: L.blend, visible: L.visible, locked: L.locked, canvas };
    })).then((layers) => ({
      id: rec.id,
      name: rec.name,
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
      w: rec.w, h: rec.h,
      bg: rec.bg,
      activeIndex: rec.activeIndex || 0,
      layers
    }));
  }

  /* ---------- API ---------- */
  const G = {
    async save(art, meta) {
      const rec = await serialize(art, meta);
      await tx('readwrite', (store) => store.put(rec));
      return rec.id;
    },

    async load(id) {
      const rec = await tx('readonly', (store) => reqToPromise(store.get(id)));
      if (!rec) return null;
      return deserialize(rec);
    },

    async list() {
      const recs = await tx('readonly', (store) => reqToPromise(store.getAll()));
      recs.sort((a, b) => b.updatedAt - a.updatedAt);
      return recs.map((r) => ({
        id: r.id, name: r.name, updatedAt: r.updatedAt, w: r.w, h: r.h, thumb: r.thumb
      }));
    },

    async remove(id) {
      await tx('readwrite', (store) => store.delete(id));
    },

    async clearAll() {
      await tx('readwrite', (store) => store.clear());
    },

    async duplicate(id) {
      const art = await G.load(id);
      if (!art) return null;
      art.id = U.uid();
      art.name = art.name + ' копия';
      await G.saveArtwork(art);
      return art.id;
    },

    async saveArtwork(art) {
      const rec = await serialize({ w: art.w, h: art.h, bg: art.bg, activeIndex: art.activeIndex, layers: art.layers }, { id: art.id, name: art.name, createdAt: art.createdAt });
      await tx('readwrite', (store) => store.put(rec));
    },

    async estimate() {
      try {
        if (navigator.storage && navigator.storage.estimate) {
          const e = await navigator.storage.estimate();
          return { usage: e.usage, quota: e.quota };
        }
      } catch (err) { /* noop */ }
      return null;
    }
  };

  window.MIX.gallery = G;
})();
