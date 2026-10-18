// node test/slobs-paste.test.js
// Pasting everything from Streamlabs Desktop's Remote Control "Show details" into one Streamlabs
// field fills Address, Port and API token (control-panel/slobs-paste.js). A plain single value is
// an ordinary paste.
'use strict';
const assert = require('assert');
const { parse } = require('../control-panel/slobs-paste');
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };
const TOK = '6b8f2c1d9e0a4b7c8d1e2f3a4b5c6d7e8f9a0b1c';

let r = parse('IP Addresses: 172.16.25.177, fe80::4613:7a6c:6f84:a553\nPort: 59650\nAPI Token: ' + TOK);
ok(r.ip === '172.16.25.177' && r.port === '59650' && r.token === TOK, 'labelled block: all three');
r = parse('172.16.25.177, fe80::4613:7a6c:6f84:a553\n59650\n' + TOK);
ok(r.ip === '172.16.25.177' && r.port === '59650' && r.token === TOK, 'unlabelled lines: all three');
r = parse('172.16.25.177, fe80::4613:7a6c:6f84:a553');
ok(r && r.ip === '172.16.25.177' && !r.token && !r.port, 'the address line alone keeps the IPv4 address');
r = parse(JSON.stringify({ ipAddresses: ['fe80::1', '192.168.1.40'], port: 59651, token: TOK, version: '1.0' }));
ok(r.ip === '192.168.1.40' && r.port === '59651' && r.token === TOK, 'decoded QR JSON');
ok(parse('192.168.1.40') === null, 'a single address pastes normally');
ok(parse(TOK) === null, 'a single token pastes normally');
ok(parse('59650') === null, 'a single port pastes normally');
r = parse('Address: 10.0.0.7  Port: 59650  Token: ' + TOK);
ok(r.ip === '10.0.0.7' && r.port === '59650' && r.token === TOK, 'labels on one line');
// Streamlabs' Third Party Connections box: VPN adapter (Radmin 26.x) listed before the home network.
r = parse('26.151.178.187, 192.168.4.47, fdfd::1a97:b2bb, fe80::7d6e:e957:6187:cd96, 2001:db8::1');
ok(r && r.ip === '192.168.4.47', 'the home network address wins over a VPN adapter listed first');
r = parse('25.4.9.1, 10.0.0.12');
ok(r && r.ip === '10.0.0.12', 'Hamachi 25.x loses to 10.x');
console.log('slobs-paste: ' + pass + ' checks passed');
