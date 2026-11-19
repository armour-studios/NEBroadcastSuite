// node test/interview-nav.test.js
//
// Issue #9: "The Interview page is gone, so I can't control who is shown on the interview scene."
// The interview controls (each player's mic button pulls them into the Interview / Desk room and
// makes them the interviewee; Return sends them back) live in Cameras > Talent Rooms. Nothing in
// either layout was called Interview and search found nothing, so producers could not find them.
// This keeps a named way in: Production > Interview (Classic), Talent > Interview (Modern) and a
// search result, all landing on the Talent Rooms list.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const CP = path.join(__dirname, '..', 'control-panel');
const read = (f) => fs.readFileSync(path.join(CP, f), 'utf8');
const shell = read('app/01-shell.js');
const appJs = read('app.js');
const ui = read('ui-style.js');
const search = read('navsearch.js');
const cams = read('camera-feeds.js');
const html = read('index.html');

// Production sub-nav: an Interview tab that shows the camera pane (the shared Talent Rooms list).
const tabs = shell.match(/const TABS = \[((?:\[[^\]]*\],?\s*)+)\];/);
assert.ok(tabs && /\['interview', 'Interview'\]/.test(tabs[1]), 'Production sub-nav has an Interview tab');
assert.ok(/interview:\s*camTab/.test(shell), 'Interview shows the camera pane');
assert.ok(/panes\[k\] === panes\[which\]/.test(shell), 'Cameras and Interview share a pane without hiding each other');
assert.ok(/which === 'interview'[^\n]*cfShowInterview\(\)/.test(shell), 'Interview opens the Talent Rooms list');
assert.ok(/\['cameras', 'interview', 'rundown'/.test(shell), 'a remembered Interview tab is restored');
assert.ok(appJs.includes("['interview', 'Interview']"), 'app.js is rebuilt from the parts');

// The Talent Rooms list it lands on.
assert.ok(/function cfShowInterview\(\)\s*\{\s*\r?\n\s*cfShowSubtab\('talent'\)/.test(cams), 'cfShowInterview opens the Talent Rooms sub-tab');
assert.ok(cams.includes("el('cf-talent-section')") && html.includes('id="cf-talent-section"'), 'the Talent Rooms section is the scroll target');
assert.ok(/data-move="interview"/.test(cams), 'player rows still carry the move-to-Interview button');

// Modern: Talent > Interview, and Rundown does not mirror it as one of its own tabs.
assert.ok(/label: 'Interview', go: \{ tab: 'produccion', click: '#pd-subnav > button\[data-pd="interview"\]' \}, pd: 'interview'/.test(ui), 'Modern Talent page has an Interview tab');
const rundown = ui.match(/\{ id: 'show',[^\n]*\n[^\n]*/);
assert.ok(rundown && (rundown[0].match(/:not\(\[data-pd="interview"\]\)/g) || []).length === 2, 'Rundown leaves Interview to the Talent page');
assert.ok(/pdActive\(\) === 'interview'\) \? 'people'/.test(ui), 'Interview highlights Talent in the Modern sidebar');

// Search finds it by name.
assert.ok(/\{ n: 'Interview', w: 'Production', k: '[^']*interview[^']*', to: \{ prod: 'interview' \} \}/.test(search), 'search has an Interview result');
assert.ok(/W_ROW_MODERN = \{[^}]*'Interview': 'Talent'/.test(search), 'Modern search says it lives on Talent');

console.log('interview-nav: all assertions passed');
