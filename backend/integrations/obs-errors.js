'use strict';
// Turns a raw obs-websocket connect error ("connect ECONNREFUSED 10.0.0.176:4455") into what the
// producer should do about it. OBS's Tools > WebSocket Server Settings > Show Connect Info window
// opens even while the server is OFF, so copying its IP / port / password and getting "refused" is
// the classic first-run trap: the fix is the Enable WebSocket server tick, not the address.
const os = require('os');

function hostPort(url) {
  const m = String(url || '').match(/^(?:wss?:\/\/)?\[?([^\]/:]+)\]?(?::(\d+))?/i);
  return { host: m ? m[1] : '', port: m && m[2] ? m[2] : '4455' };
}

// Is this host one of this PC's own addresses (OBS on the same machine)?
function isThisPc(host) {
  if (!host) return false;
  if (/^(127\.|localhost$|::1$)/i.test(host)) return true;
  try {
    return Object.values(os.networkInterfaces()).some((list) => (list || []).some((a) => a && a.address === host));
  } catch (e) { return false; }
}

function friendlyObsError(err, url) {
  const raw = err && err.message ? err.message : String(err || '');
  const code = (err && err.code) || (raw.match(/\b(ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EAI_AGAIN)\b/) || [])[1] || '';
  const { host, port } = hostPort(url);
  const at = host ? host + ':' + port : 'that address';
  const local = isThisPc(host);
  if (code === 'ECONNREFUSED') {
    const loop = /^(127\.|localhost$|::1$)/i.test(host);
    return 'Nothing is answering at ' + at + '. Make sure OBS is open, then in OBS open Tools > WebSocket Server Settings, tick "Enable WebSocket server" and click Apply '
      + '(the Connect Info window opens even while the server is off). Check the port is ' + port + ' there too.'
      + (local ? (loop ? '' : ' OBS is on this PC, so 127.0.0.1 also works as the IP.') : ' If OBS is on another PC, it must be allowed through that PC\'s firewall.');
  }
  if (code === 'ETIMEDOUT' || code === 'EHOSTUNREACH' || code === 'ENETUNREACH' || /timed out|handshake/i.test(raw)) {
    return 'No reply from ' + at + '. Check the IP: OBS\'s "Best Guess" can pick the wrong network adapter'
      + (local ? ' (OBS is on this PC: use 127.0.0.1)' : ' (on the OBS PC, run ipconfig and use its LAN address)')
      + ', and that the OBS PC\'s firewall allows OBS. If OBS is still starting, wait a moment and test again.';
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'Could not find "' + host + '". Use the OBS PC\'s IP address (for example 192.168.1.20), or 127.0.0.1 if OBS is on this PC.';
  if (/auth|identif|password/i.test(raw)) return 'OBS refused the password. Copy it again from Tools > WebSocket Server Settings > Show Connect Info, or turn off authentication there.';
  return raw;
}

module.exports = { friendlyObsError, isThisPc, hostPort };
