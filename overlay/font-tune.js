/* font-tune.js — keep capitals the same height whatever font the producer picks.
 *
 * Some fonts (Industry is the one producers hit) hint certain sizes so round capitals (S, D, G, O)
 * land a pixel shorter than flat ones (E, K): "sEEK", "sEEd", "dOSTOYEVSKY". Which sizes break
 * depends on the font AND the weight (Industry 600 / 700 break at 9, 10.5, 11, 15.5-18, 22.5-24,
 * 25.5-26, 29.5-31px and up; 400, 500, 800 and 900 never do), so no fixed CSS size is safe.
 *
 * This measures every piece of text on the page as it is actually drawn: its own computed font
 * family, weight and size (not the body's: overlays put the brand font on an inner element), whether
 * that size comes from a stylesheet, an inline style or a script (name-fitting loops). It draws a
 * few capitals on a canvas in that font (verified to match the page's own text rendering cell for
 * cell, 378 size / weight combinations) and, if their heights differ, sets the element's size to
 * the nearest size within 1.5px that draws them evenly (smaller first). Text added or restyled
 * later is re-checked on the next frame; a size a script sets afterwards is taken as the new one.
 *
 *   FontTune.run()   re-check now
 *   FontTune.report() -> [{ text, font, fixed }] every text that is or was uneven (tests / harnesses)
 *   ?fonttune=0      turn it off for one browser source
 */
(function () {
  'use strict';
  if (window.FontTune) return;   // served pages get it injected AND may load it themselves
  if (new URLSearchParams(location.search).get('fonttune') === '0') { window.FontTune = { run() {}, report() { return []; } }; return; }
  const SAMPLE = ['S', 'E', 'D', 'G', 'O', 'K', 'C', 'B', 'H', '0', '8'];
  const STEPS = [-0.5, 0.5, -1, 1, -1.5, 1.5];
  const cache = new Map();          // 'weight|px|family' -> even?
  const loaded = new Set();         // fonts asked of document.fonts.load
  const touched = new Map();        // element -> { orig: its own inline font-size before us, set: what we wrote }
  const seen = [];                  // report rows
  let checked = new WeakSet();      // text elements the last pass looked at
  let canvas = null, ctx = null, queued = false, running = false;

  function inkHeights(font) {
    if (!canvas) { canvas = document.createElement('canvas'); canvas.width = 120; canvas.height = 120; ctx = canvas.getContext('2d', { willReadFrequently: true }); }
    return SAMPLE.map((ch) => {
      ctx.clearRect(0, 0, 120, 120); ctx.fillStyle = '#fff'; ctx.font = font; ctx.textBaseline = 'alphabetic';
      ctx.fillText(ch, 10, 90);
      const d = ctx.getImageData(0, 0, 120, 120).data;
      let top = 999, bot = -1;
      for (let y = 0; y < 120; y++) for (let x = 0; x < 120; x++) if (d[(y * 120 + x) * 4 + 3] > 128) { if (y < top) top = y; if (y > bot) bot = y; }
      return bot - top;
    });
  }
  function even(fam, w, px) {
    const key = w + '|' + px + '|' + fam;
    if (!cache.has(key)) { const h = inkHeights(w + ' ' + px + 'px ' + fam); cache.set(key, Math.max(...h) - Math.min(...h) <= 0); }
    return cache.get(key);
  }
  // elements that draw text of their own (a direct, non-blank text node)
  function textElements() {
    const out = [];
    const walk = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
    const set = new Set();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement;
      if (!el || set.has(el) || !/\S/.test(n.nodeValue)) continue;
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|TITLE)$/.test(el.tagName)) continue;
      set.add(el); out.push(el);
    }
    return out;
  }
  async function ensureLoaded(fonts) {
    const want = fonts.filter((f) => !loaded.has(f));
    if (!want.length || !document.fonts || !document.fonts.load) return;
    want.forEach((f) => loaded.add(f));
    try { await Promise.all(want.map((f) => document.fonts.load(f))); } catch (e) {}
  }
  async function run() {
    if (running) { queued = true; return; }
    running = true;
    try {
      try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
      const els = textElements();
      checked = new WeakSet(els);
      // what each element would draw WITHOUT our override: drop our own size, read, and decide
      const jobs = [];
      els.forEach((el) => {
        const t = touched.get(el);
        if (t) {
          // a script (or the page) set its own size since: that becomes the size to keep even
          if (el.style.fontSize !== t.set) { t.orig = el.style.fontSize; }
          else el.style.fontSize = t.orig;
        }
        const cs = getComputedStyle(el);
        const px = parseFloat(cs.fontSize);
        if (!(px > 0) || cs.visibility === 'hidden') { if (t && el.style.fontSize !== t.orig) el.style.fontSize = t.orig; return; }
        jobs.push({ el, fam: cs.fontFamily, w: cs.fontWeight, px: Math.round(px * 2) / 2 });
      });
      await ensureLoaded(Array.from(new Set(jobs.flatMap((j) => [0, ...STEPS].map((d) => j.w + ' ' + (j.px + d) + 'px ' + j.fam)))));
      jobs.forEach(({ el, fam, w, px }) => {
        let use = px;
        if (!even(fam, w, px)) {
          const d = STEPS.find((s) => even(fam, w, px + s));
          if (d != null) use = px + d;
          if (!seen.some((r) => r.el === el)) seen.push({ el, text: (el.textContent || '').trim().slice(0, 40), font: w + ' ' + px + 'px ' + fam, fixed: d != null ? use + 'px' : '' });
        }
        let t = touched.get(el);
        if (use === px) { if (t) { if (el.style.fontSize !== t.orig) el.style.fontSize = t.orig; touched.delete(el); } return; }
        if (!t) { t = { orig: el.style.fontSize, set: '' }; touched.set(el, t); }
        t.set = use + 'px';
        if (el.style.fontSize !== t.set) el.style.fontSize = t.set;
      });
    } finally {
      running = false;
      if (queued) { queued = false; schedule(); }
    }
  }
  // re-check after anything that can change a font changes (new elements, classes, inline styles, the
  // font itself): at most one pass every 150ms, so a HUD updating many times a second stays cheap
  let timer = 0, last = 0;
  function schedule() {
    if (timer) return;
    const wait = Math.max(0, 150 - (Date.now() - last));
    timer = setTimeout(() => requestAnimationFrame(() => { timer = 0; last = Date.now(); run(); }), wait);
  }
  function report() { return seen.map((r) => ({ text: r.text, font: r.font, fixed: r.fixed, now: r.el.isConnected ? getComputedStyle(r.el).fontSize : 'removed' })); }
  window.FontTune = { run: schedule, report };
  function start() {
    schedule();
    const mo = new MutationObserver((list) => {
      // our own writes come back as style mutations on elements we touched: skip those
      for (const m of list) {
        if (m.type === 'attributes' && m.attributeName === 'style') { const t = touched.get(m.target); if (t && m.target.style.fontSize === t.set) continue; }
        // new words in an element already checked (a clock tick, a score) do not change its font
        if (m.type === 'characterData') continue;
        if (m.type === 'childList' && m.target.nodeType === 1 && checked.has(m.target)
            && Array.prototype.every.call(m.addedNodes, (n) => n.nodeType === 3)) continue;
        schedule(); return;
      }
    });
    mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style', 'class'] });
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => { cache.clear(); schedule(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.addEventListener('load', () => schedule());   // linked stylesheets can finish after DOMContentLoaded
})();
