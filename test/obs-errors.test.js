// node test/obs-errors.test.js
// OBS connect errors read as what to do (backend/integrations/obs-errors.js). The classic trap:
// copying OBS's Show Connect Info while "Enable WebSocket server" is off gives ECONNREFUSED.
'use strict';
const assert = require('assert');
const { friendlyObsError, isThisPc, hostPort } = require('../backend/integrations/obs-errors');
let pass = 0;
const ok = (c, why) => { assert.ok(c, why); pass++; };

ok(hostPort('ws://10.0.0.176:4455').host === '10.0.0.176' && hostPort('10.0.0.176').port === '4455', 'host and default port');
ok(isThisPc('127.0.0.1') && !isThisPc('203.0.113.9'), 'loopback is this PC; a documentation address is not');
const refused = friendlyObsError(new Error('connect ECONNREFUSED 10.0.0.176:4455'), 'ws://10.0.0.176:4455');
ok(/Nothing is answering at 10\.0\.0\.176:4455/.test(refused) && /Enable WebSocket server/.test(refused), 'refused names the address and the Enable tick: ' + refused);
ok(!/127\.0\.0\.1 also works/.test(friendlyObsError(new Error('connect ECONNREFUSED 127.0.0.1:4455'), 'ws://127.0.0.1:4455')), 'no "use 127.0.0.1" when already using it');
ok(/No reply from/.test(friendlyObsError(new Error('connect ETIMEDOUT 203.0.113.9:4455'), '203.0.113.9')), 'timeouts point at the IP and firewall');
ok(/refused the password/.test(friendlyObsError(new Error('Authentication failed.'), 'x')), 'auth failures name the password');
ok(friendlyObsError(new Error('something else'), 'x') === 'something else', 'anything unknown stays as it was');
console.log('obs-errors: all ' + pass + ' checks passed');
