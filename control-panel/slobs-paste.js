/* slobs-paste.js — paste everything from Streamlabs Desktop's Remote Control page in one go.
 *
 * Settings > Remote Control > Show details lists the PC's IP addresses (all of them, comma
 * separated), the port and the API token. A producer copies the lot and pastes it into any of
 * the Address / Port / API token fields; this pulls the three apart and fills each field. It also
 * reads the JSON a decoded Streamlabs QR code gives. Plain single values paste as normal.
 *
 * parse(text) -> { ip, port, token } with only the parts it found, or null for an ordinary paste.
 */
(function (root) {
  'use strict';
  const V4 = /\b(\d{1,3}(?:\.\d{1,3}){3})\b/g;
  const isV4 = (s) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) && s.split('.').every((n) => Number(n) <= 255);
  // Streamlabs lists every address of the PC, VPN adapters first as often as not (26.x Radmin,
  // 25.x Hamachi). Another PC on the same network reaches it on the home network address, so that
  // wins: 192.168.x / 10.x / 172.16-31.x (in Streamlabs' order), then anything else; link-local 169.254 last.
  const v4Rank = (ip) => { const [a, b] = ip.split('.').map(Number);
    return (a === 192 && b === 168) || a === 10 || (a === 172 && b >= 16 && b <= 31) ? 0 : a === 169 && b === 254 ? 9 : 5; };
  const bestV4 = (list) => list.filter(isV4).sort((x, y) => v4Rank(x) - v4Rank(y))[0];

  function fromJson(text) {
    let o; try { o = JSON.parse(text); } catch (e) { return null; }
    if (!o || typeof o !== 'object') return null;
    const ips = [].concat(o.ipAddresses || o.addresses || o.ips || o.ip || o.address || o.host || []).map(String);
    const out = {};
    const ip = bestV4(ips) || ips.find((s) => s && !s.includes(':'));
    if (ip) out.ip = ip;
    const port = Number(o.port);
    if (port > 0 && port < 65536) out.port = String(port);
    const tok = o.token || o.apiToken || o.api_token || o.key;
    if (typeof tok === 'string' && tok.trim()) out.token = tok.trim();
    return Object.keys(out).length ? out : null;
  }

  function parse(text) {
    const t = String(text || '').trim();
    if (!t) return null;
    if (t[0] === '{') { const j = fromJson(t); if (j) return j; }
    const out = {};
    // Labelled lines ("IP Addresses: ...", "Port: 59650", "API Token: abc...") in any order or case.
    const lab = (re) => { const m = t.match(re); return m ? m[1].trim() : ''; };
    const ipLine = lab(/ip\s*addresse?s?\s*[:=]\s*([^\n\r]+)/i) || lab(/address(?:es)?\s*[:=]\s*([^\n\r]+)/i);
    const portLab = lab(/port\s*[:=]\s*(\d{2,5})/i);
    const tokLab = lab(/(?:api\s*)?token\s*[:=]\s*([A-Za-z0-9._~+\/=-]{8,})/i);
    const v4s = ((ipLine || t).match(V4) || []).filter(isV4);
    if (v4s.length) out.ip = bestV4(v4s);
    if (portLab) out.port = portLab;
    if (tokLab) out.token = tokLab;
    // Unlabelled: a long token-looking word, and a lone port number next to it.
    if (!out.token) {
      const words = t.split(/[\s,;]+/).filter((w) => /^[A-Za-z0-9._~+\/=-]{24,}$/.test(w) && !isV4(w) && !w.includes('::'));
      if (words.length) out.token = words.sort((a, b) => b.length - a.length)[0];
    }
    if (!out.port) { const p = (t.match(/(?:^|[\s,;:])(\d{4,5})(?=$|[\s,;])/) || [])[1]; if (p && Number(p) < 65536 && !(out.ip && out.ip.includes(p))) out.port = p; }
    // A single plain value is an ordinary paste (just an IP, just a token): let the field take it.
    const parts = Object.keys(out).length;
    const looksList = /[\n\r,]|[:=]\s/.test(t);
    if (!parts || (parts === 1 && !looksList)) return null;
    return out;
  }

  const api = { parse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SlobsPaste = api;

  // Panel wiring: any of the three Streamlabs fields accepts the whole block.
  if (typeof document !== 'undefined') {
    const wire = () => {
      ['input-slobs-ip', 'input-slobs-port', 'input-slobs-token'].forEach((id) => {
        const inp = document.getElementById(id);
        if (!inp || inp._slobsPaste) return;
        inp._slobsPaste = true;
        inp.addEventListener('paste', (e) => {
          const text = (e.clipboardData || window.clipboardData).getData('text');
          const got = parse(text);
          if (!got) return;
          e.preventDefault();
          const set = (fid, v) => { const f = document.getElementById(fid); if (f && v) { f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); } };
          set('input-slobs-ip', got.ip);
          set('input-slobs-port', got.port);
          set('input-slobs-token', got.token);
          const filled = [got.ip && 'address', got.port && 'port', got.token && 'token'].filter(Boolean);
          if (typeof window.showToast === 'function') window.showToast('Filled the ' + filled.join(', ') + ' from Streamlabs. Press Save, then Test connection.', '#22c55e', 5000);
        });
      });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
  }
})(typeof window !== 'undefined' ? window : globalThis);
