/* ─── stock-battle.js — Match ▸ Stock battle (team custom-stock sets: Tekken 3v3 FT10) ──────────
   Each team splits a pool of stocks over its players before the set; winner stays, the loser of a
   game loses one stock, an eliminated player rotates out. The panel only sends the facts (the
   allocation, who lost a game, who is in); the server keeps the count (backend/ws/stock-battle.js).
   Shown for fighting games (feature 'fgc'). Loads after app.js; stockBattleApply(data) is called
   from applyState(). */
(function () {
  'use strict';
  const el = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const isActive = (n) => n && n === document.activeElement;
  let _wired = false, _sig = '';

  function sideHtml(k, side, total, maxEach, teamName, minEach, carry) {
    const players = (side && side.players) || [];
    const sum = players.reduce((t, p) => t + (Number(p.alloc) || 0), 0);
    const lo = Math.max(1, minEach || 1);
    const bad = players.some((p) => (Number(p.alloc) || 0) < lo || (Number(p.alloc) || 0) > maxEach) || sum !== total;
    const rows = players.map((p, i) => {
      const left = Number(p.left) || 0, alloc = Number(p.alloc) || 0;
      return `<div class="sbt-row${i === side.active && left > 0 ? ' now' : ''}${alloc && left <= 0 ? ' out' : ''}">
        <input type="radio" name="sbt-in-${k}" data-sbt="active" data-side="${k}" data-i="${i}" ${i === side.active ? 'checked' : ''} ${left <= 0 ? 'disabled' : ''} title="In now">
        <input type="text" class="input-text" data-sbt="name" data-side="${k}" data-i="${i}" value="${esc(p.name)}" placeholder="Player ${i + 1}">
        <input type="number" class="input-text sbt-num" data-sbt="alloc" data-side="${k}" data-i="${i}" min="1" max="${maxEach}" value="${alloc || ''}" title="Stocks given to this player (1 to ${maxEach})">
        <span class="sbt-left" title="Stocks left">${left}/${alloc}</span>
      </div>`;
    }).join('');
    return `<div class="sbt-side sbt-${k}"><div class="sbt-head"><b>${esc(teamName)}</b>
        <span class="sbt-sum ${bad ? 'bad' : 'ok'}">${sum}/${total} allocated${bad ? ' — each player ' + (lo === maxEach ? lo : lo + ' to ' + maxEach) + ', total ' + total : ''}</span></div>
      ${rows}
      <button class="btn btn-danger btn-sm sbt-lost" data-sbt="lost" data-side="${k}" type="button">${esc(teamName)} lost the game${carry ? ' (player out)' : ' (−1 stock)'}</button>
    </div>`;
  }

  function wire() {
    if (_wired) return; _wired = true;
    const host = el('sbt-sides');
    host.addEventListener('change', (e) => {
      const t = e.target; const k = t.dataset.side; const i = parseInt(t.dataset.i, 10);
      if (!k) return;
      if (t.dataset.sbt === 'active') send('set_stock_battle', { side: k, active: i });
      else if (t.dataset.sbt === 'name' || t.dataset.sbt === 'alloc') {
        const players = []; players[i] = t.dataset.sbt === 'name' ? { name: t.value.trim() } : { alloc: parseInt(t.value, 10) || 0 };
        send('set_stock_battle', { side: k, players: Array.from({ length: i + 1 }, (_, j) => players[j] || {}) });
      }
    });
    host.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sbt="lost"]'); if (!b) return;
      const wl = el('sbt-wl'); const n = wl && wl.value !== '' ? parseInt(wl.value, 10) : null;
      send('stock_battle_game', n ? { loser: b.dataset.side, winnerLeft: n } : { loser: b.dataset.side });
      if (wl) wl.value = '';
    });
    el('sbt-total')?.addEventListener('change', function () { send('set_stock_battle', { total: parseInt(this.value, 10) || 10 }); });
    el('sbt-max')?.addEventListener('change', function () { send('set_stock_battle', { maxEach: parseInt(this.value, 10) || 8 }); });
    el('sbt-size')?.addEventListener('change', function () { send('set_stock_battle', { size: parseInt(this.value, 10) || 3 }); });
    el('sbt-show')?.addEventListener('change', function () { send('set_stock_battle', { visible: this.checked }); });
    el('sbt-undo')?.addEventListener('click', () => send('stock_battle_undo'));
    el('sbt-reset')?.addEventListener('click', async () => {
      const ok = typeof appConfirm === 'function' ? await appConfirm('Start the set again? Every player goes back to their allocated stocks.', 'Restart set') : confirm('Restart the set?');
      if (ok) send('stock_battle_reset');
    });
    el('sbt-names')?.addEventListener('click', () => send('stock_battle_names_from_teams'));
  }

  function stockBattleApply(data) {
    const card = el('stock-battle-card'); if (!card) return;
    const g = ((data.games || {})[data.activeGame]) || {};
    // Shown when the match format is a stock format (Match ▸ Format), or for a set already under
    // way from before the format picker existed.
    const cur = ((data.matchFormatMeta || {}).current) || {};
    const begun = ['blue', 'orange'].some((k) => (((data.stockBattle || {})[k] || {}).players || []).some((p) => Number(p.alloc) > 0));
    const picked = ((data.matchFormat || {}).byGame || {})[data.activeGame];
    const on = cur.kind === 'stocks' || (!picked && begun && (g.features || []).some((f) => f === 'fgc' || f === 'stocks'));
    card.style.display = on ? '' : 'none';
    if (!on) return;
    wire();
    const s = data.stockBattle || {};
    const total = Number(s.total) || 10, maxEach = Number(s.maxEach) || 8, minEach = s.minEach == null ? 1 : Number(s.minEach);
    const carry = s.perGame === 'carry';
    el('sbt-wl-wrap').style.display = carry ? '' : 'none';
    if (!isActive(el('sbt-total'))) el('sbt-total').value = total;
    if (!isActive(el('sbt-max'))) el('sbt-max').value = maxEach;
    if (!isActive(el('sbt-size'))) el('sbt-size').value = String(((s.blue && s.blue.players) || []).length || 3);
    el('sbt-show').checked = !!s.visible;
    const tn = (k, d) => ((data.teams && data.teams[k] && data.teams[k].name) || d);
    const sig = JSON.stringify([s.blue, s.orange, total, maxEach, tn('blue'), tn('orange')]);
    // don't rebuild under a field the producer is typing in
    const host = el('sbt-sides');
    if (sig !== _sig && !host.contains(document.activeElement)) {
      _sig = sig;
      host.innerHTML = sideHtml('blue', s.blue || {}, total, maxEach, tn('blue', 'Team A'), minEach, carry) + sideHtml('orange', s.orange || {}, total, maxEach, tn('orange', 'Team B'), minEach, carry);
    }
    const sumOf = (k, f) => ((s[k] && s[k].players) || []).reduce((t, p) => t + (Number(p[f]) || 0), 0);
    // stocks taken FROM a team = what it allocated minus what it has left (not the pool size, so an
    // empty split reads 0, not 10)
    const takenFrom = (k) => Math.max(0, sumOf(k, 'alloc') - sumOf(k, 'left'));
    const st = el('sbt-status');
    const ready = sumOf('blue', 'alloc') > 0 && sumOf('orange', 'alloc') > 0;
    if (st) st.textContent = s.winner ? `${tn(s.winner, s.winner)} win the set ${takenFrom(s.winner === 'blue' ? 'orange' : 'blue')}–${takenFrom(s.winner)}`
      : !ready ? `Enter each team's split of ${total} stocks to start the set`
      : `Stocks taken: ${tn('blue', 'Team A')} ${takenFrom('orange')} · ${tn('orange', 'Team B')} ${takenFrom('blue')} (first to ${total})`;
  }
  window.stockBattleApply = stockBattleApply;
})();
