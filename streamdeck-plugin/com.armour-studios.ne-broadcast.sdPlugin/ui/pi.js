/* pi.js — shared Property Inspector helpers. Load after sdpi-components.js.

   <p class="pi-help">…</p>              a one-line explanation under the title
   <sdpi-item data-show="op=start,reset">  shown only while setting "op" is one of the values
   <sdpi-item data-show="op!=none">        shown unless setting "op" is one of the values
   Several conditions: "op=add;mode=x" (all must hold).

   Values are read from the inputs themselves: Stream Deck does not echo didReceiveSettings back to
   the inspector and an sdpi-select's change event does not cross its shadow root, so after the first
   settings read this polls the inputs lightly (same approach the Graphic On Air inspector used). */
(function () {
  'use strict';
  var css = document.createElement('style');
  css.textContent =
    '.pi-help{margin:2px 8px 12px;font-size:11px;line-height:1.4;opacity:.72}' +
    '.pi-note{font-size:11px;line-height:1.35;opacity:.72}' +
    '[data-show]{transition:opacity .1s}';
  document.head.appendChild(css);

  var saved = {};
  function value(setting) {
    var el = document.querySelector('[setting="' + setting + '"]');
    var v = el ? el.value : undefined;
    if (el && el.tagName === 'SDPI-CHECKBOX') v = v === true || v === 'true' ? 'true' : (v === false || v === 'false' ? 'false' : undefined);
    if (v == null || v === '') v = saved[setting];
    if ((v == null || v === '') && el) v = el.getAttribute('default');
    return v == null ? '' : String(v);
  }
  function holds(cond) {
    var m = cond.match(/^\s*([\w-]+)\s*(!?=)\s*(.*)$/);
    if (!m) return true;
    var hit = m[3].split(',').map(function (s) { return s.trim(); }).indexOf(value(m[1])) >= 0;
    return m[2] === '=' ? hit : !hit;
  }
  function apply() {
    var rows = document.querySelectorAll('[data-show]');
    for (var i = 0; i < rows.length; i++) {
      var show = rows[i].getAttribute('data-show').split(';').every(holds);
      var want = show ? '' : 'none';
      if (rows[i].style.display !== want) rows[i].style.display = want;
    }
  }
  try {
    SDPIComponents.streamDeckClient.getSettings().then(function (p) {
      saved = (p && p.settings) || {};
      apply();
    });
  } catch (e) { /* not connected yet: the poll below covers it */ }
  document.addEventListener('DOMContentLoaded', apply);
  setInterval(apply, 250);
})();
