/* ─── match-format.js — Match ▸ Format: how this match is scored ─────────────────────────────────
   One row: the kind (Best of / first to · Points · Stocks, only the ones this game has), the preset
   and a line saying what is on air. Picking a preset sets up the engine that runs it (the series
   buttons, the race board, the Stock battle card); the presets and the rules live on the server
   (backend/match-format.js), which sends this game's list as matchFormatMeta.
   Loads after app.js; matchFormatApply(data) is called from applyState(). */
(function () {
  'use strict';
  const el = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let _wired = false, _sig = '', _presets = [];
  const WHERE = {
    series: 'Score it with the series buttons (the score and the game number).',
    points: 'Run it on the race board on this page: enter each race\'s places, the points add up.',
    stocks: 'Run it on the Stock battle card on this page: enter each team\'s split, then press the losing team after each game.'
  };

  function wire() {
    if (_wired) return; _wired = true;
    el('mf-kinds').addEventListener('click', (e) => {
      const b = e.target.closest('[data-kind]'); if (!b || b.classList.contains('is-on')) return;
      const first = _presets.find((p) => p.kind === b.dataset.kind);
      if (first) send('set_match_format', { preset: first.id });
    });
    el('mf-preset').addEventListener('change', function () { if (this.value) send('set_match_format', { preset: this.value }); });
    // any series length: the wording buttons and the number (wins needed in First to)
    el('mf-wording').addEventListener('click', (e) => {
      const b = e.target.closest('[data-lbl]'); if (b) send('set_series_label', { label: b.dataset.lbl });
    });
    el('mf-n').addEventListener('change', function () {
      const n = parseInt(this.value, 10); if (!n || n < 1) return;
      const ft = el('mf-wording').querySelector('[data-lbl="ft"]').classList.contains('is-on');
      send('set_best_of', { value: Math.min(99, ft ? 2 * n - 1 : n) });
    });
    el('mf-races').addEventListener('change', function () {
      const n = parseInt(this.value, 10); if (n >= 1) send('set_br', { format: { matches: Math.min(40, n) } });
    });
  }

  function matchFormatApply(data) {
    const card = el('match-format-card'); if (!card) return;
    const meta = data.matchFormatMeta || {};
    _presets = meta.presets || [];
    const cur = meta.current || {};
    if (!_presets.length) { card.style.display = 'none'; return; }
    card.style.display = '';
    wire();
    const kinds = meta.kinds || {};
    const offered = Object.keys(kinds).filter((k) => _presets.some((p) => p.kind === k));
    const sig = JSON.stringify([offered, cur.kind, cur.preset, _presets.map((p) => p.id)]);
    if (sig !== _sig) {
      _sig = sig;
      el('mf-kinds').innerHTML = offered.map((k) => `<button type="button" data-kind="${k}" class="${k === cur.kind ? 'is-on' : ''}">${esc(kinds[k].name)}</button>`).join('');
      el('mf-kinds').style.display = offered.length > 1 ? '' : 'none';
      // a length typed in the number box isn't a quick pick: it shows as itself at the top
      el('mf-preset').innerHTML = (cur.custom ? `<option value="" selected>${esc(cur.name)}</option>` : '')
        + _presets.filter((p) => p.kind === cur.kind)
        .map((p) => `<option value="${p.id}"${p.id === cur.preset ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
      const p = _presets.find((x) => x.id === cur.preset) || {};
      el('mf-note').textContent = [p.note ? p.note.charAt(0).toUpperCase() + p.note.slice(1) + '.' : '', WHERE[cur.kind] || ''].filter(Boolean).join(' ');
    }
    el('mf-now').textContent = cur.line || '';
    el('mf-series').style.display = cur.kind === 'series' ? '' : 'none';
    el('mf-points').style.display = cur.kind === 'points' ? '' : 'none';
    if (cur.kind === 'series') {
      const ft = cur.label === 'ft', bo = Number(cur.bestOf) || 1;
      el('mf-wording').querySelectorAll('[data-lbl]').forEach((b) => b.classList.toggle('is-on', b.dataset.lbl === (ft ? 'ft' : 'bo')));
      if (document.activeElement !== el('mf-n')) el('mf-n').value = ft ? Math.ceil(bo / 2) : bo;
    }
    if (cur.kind === 'points' && document.activeElement !== el('mf-races')) el('mf-races').value = cur.races || '';
  }
  window.matchFormatApply = matchFormatApply;
})();
