/* Grimm OS overlay page (overlay.html). Kept out of the HTML so the page can forbid inline scripts (Content-Security-Policy). */
"use strict";
let ST = null, cat = 'all', freq = [];
const tiles = new Map();  /* app key (+ pinned) -> its tile in the grid */
const CATS = [['all','All Apps'],['grimm','Grimm'],['web','Web apps'],['dev','Development'],['internet','Internet'],['media','Multimedia'],['office','Office'],['games','Games'],['util','Utilities'],['system','System']];
const hide = () => G.call('overlay', { panel: null });

/* ---------- launcher ---------- */
/* Typed shortcuts that live above the app list. Enter runs the first row. */
const SET_HITS = [['wifi wi-fi wireless network internet', 'wifi', 'Wi-Fi'], ['bluetooth headphones pair', 'bt', 'Bluetooth'],
  ['display brightness night light screen', 'display', 'Display and night light'], ['power battery saver performance', 'perf', 'Power and battery'],
  ['sound volume audio speaker', 'sound', 'Sound'], ['appearance theme dark light colour color accent wallpaper widget quote', 'look', 'Appearance'],
  ['dock pin', 'dock', 'Dock'], ['install get apps web apps', 'apps', 'Get apps and web apps'], ['update upgrade', 'updates', 'Updates'],
  ['about version system info', 'about', 'About this computer']];
function actionRows(raw) {
  const rows = [], q = raw.toLowerCase();
  const row = (ic, label, sub, fn) => rows.push({ ic, label, sub, fn });
  if (raw.startsWith('>')) { const cmd = raw.slice(1).trim(); if (cmd) row('term', 'Run: ' + cmd, 'Opens in a terminal', () => G.call('run', { cmd })); return rows; }
  if (raw.startsWith('?')) { const t = raw.slice(1).trim(); if (t) row('globe', 'Search the web: ' + t, 'DuckDuckGo', () => G.call('web.search', { q: t })); return rows; }
  const m = evalMath(raw);
  if (m !== null) row('eq', '= ' + m.toLocaleString(undefined, { maximumFractionDigits: 10 }), 'Enter copies the result', () => G.call('clip.copy', { text: String(m) }));
  if (q.length >= 3) {
    SET_HITS.filter(([words]) => words.split(' ').some(w => w.startsWith(q))).slice(0, 2)
      .forEach(([, sec, label]) => row('gear', label, 'Grimm Settings', () => G.call('builtin.open', { name: 'settings', section: sec })));
    if ('lock'.startsWith(q)) row('lock', 'Lock the screen', '', () => G.call('power', { action: 'lock' }));
    if ('sleep'.startsWith(q) || 'suspend'.startsWith(q)) row('moon', 'Sleep', '', () => G.call('power', { action: 'suspend' }));
    if ('do not disturb'.startsWith(q) || q === 'dnd' || 'focus'.startsWith(q)) row('belloff', G.S.dnd ? 'Turn off Do Not Disturb' : 'Turn on Do Not Disturb', '', () => G.call('settings.set', { k: 'dnd', v: !G.S.dnd }));
  }
  return rows;
}
function drawLauncher() {
  const raw = $('#q').value.trim(), q = raw.toLowerCase();
  $('.lcols').classList.toggle('searching', !!q);
  const apps = ST.apps;
  if (!q) drawCats(apps);
  const pins = new Set(G.S.pinned);
  const acts = q ? actionRows(raw) : [];
  const list = /^[>?]/.test(raw) ? [] : apps.filter(a => q ? (a.name.toLowerCase().includes(q) || a.kw.includes(q)) : (cat === 'all' || a.cats.includes(cat)));
  if (q) list.sort((a, b) => a.name.toLowerCase().indexOf(q) - b.name.toLowerCase().indexOf(q) || a.name.localeCompare(b.name));
  if (q && !acts.length && !list.length) acts.push({ ic: 'globe', label: 'Search the web: ' + raw, sub: 'DuckDuckGo', fn: () => G.call('web.search', { q: raw }) });
  const actEls = acts.map((r, i) => h('div', { class: 'lapp' + (i === 0 ? ' first' : '') },
    h('button', { onclick: () => { r.fn(); hide(); }, title: r.label.length > 48 ? r.label : null }, icon(r.ic, 'ai'), h('span', null, r.label, r.sub ? h('small', { class: 'lsub', text: r.sub }) : null))));
  const byKey = Object.fromEntries(apps.map(a => [a.key, a]));
  const fr = !q && cat === 'all' ? freq.map(k => byKey[k]).filter(Boolean) : [];
  const frEl = fr.length >= 2 ? [h('div', { class: 'lhead', text: 'Frequent' }), h('div', { class: 'freq' }, fr.map(a =>
    h('button', { title: a.name, onclick: () => launch(a.key) }, appImg(a), h('span', { text: a.name })))), h('div', { class: 'lhead', text: 'All apps' })] : [];
  const pinBtn = a => { const pinned = pins.has(a.key); return h('button', { class: 'ibtn pinb', 'aria-pressed': String(pinned), 'aria-label': (pinned ? 'Unpin ' : 'Pin ') + a.name + (pinned ? ' from' : ' to') + ' the dock',
    title: pinned ? 'Unpin from dock' : 'Pin to dock', onclick: () => G.call('pin', { key: a.key, on: !pinned }) }, icon('pin')); };
  if (!q) {  /* browsing: a grid of big icons. Tiles are kept between draws so their icons never reload (no blinking). */
    if (tiles.apps !== apps) { tiles.clear(); tiles.apps = apps; }
    const tileFor = a => {
      const k = a.key + (pins.has(a.key) ? '|p' : '');
      if (!tiles.has(k)) tiles.set(k, h('div', { class: 'gapp' },
        h('button', { onclick: () => launch(a.key), title: a.name.length > 24 ? a.name : null, 'aria-label': a.name }, appImg(a), h('span', { text: a.name })), pinBtn(a)));
      return tiles.get(k);
    };
    $('#apps').replaceChildren(...frEl, h('div', { class: 'agrid' }, list.map(tileFor)));
    rows = [];
    return;
  }
  const appEls = list.map((a, i) => {
    const pinned = pins.has(a.key);
    return h('div', { class: 'lapp' },
      h('button', { onclick: () => launch(a.key), title: a.name.length > 48 ? a.name : null }, appImg(a), h('span', { text: a.name })),
      h('button', { class: 'ibtn pinb', 'aria-pressed': String(pinned), 'aria-label': (pinned ? 'Unpin ' : 'Pin ') + a.name + (pinned ? ' from' : ' to') + ' the dock',
        title: pinned ? 'Unpin from dock' : 'Pin to dock', onclick: () => G.call('pin', { key: a.key, on: !pinned }) }, icon('pin')));
  });
  $('#apps').replaceChildren(...(actEls.length ? [h('div', { class: 'lhead', text: 'Suggestions' }), ...actEls] : []),
    ...(appEls.length ? [h('div', { class: 'lhead', text: 'Apps' }), ...appEls] : []));
  rows = [...actEls, ...appEls]; rows.forEach((r, i) => r.addEventListener('mousemove', () => select(i)));
  select(0);
}
/* Categories are drawn once per app list. Choosing one slides the highlight over and lets the grid settle in. */
let catKey = '';
function drawCats(apps) {
  const present = new Set(apps.flatMap(a => a.cats));
  const list = CATS.filter(([id]) => id === 'all' || present.has(id));
  if (!list.some(c => c[0] === cat)) cat = 'all';
  const key = list.map(c => c[0]).join();
  if (key !== catKey) {
    catKey = key;
    $('#cats').replaceChildren(h('i', { class: 'ind', 'aria-hidden': 'true' }), ...list.map(([id, name]) =>
      h('button', { class: 'lcat', 'data-id': id, onclick: () => pickCat(id) }, name)));
  }
  let on = null;
  $('#cats').querySelectorAll('.lcat').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.id === cat)); if (b.dataset.id === cat) on = b; });
  const ind = $('#cats .ind');
  if (on) { ind.style.transform = 'translateY(' + on.offsetTop + 'px)'; ind.style.height = on.offsetHeight + 'px'; }
}
function pickCat(id) {
  if (id === cat) return;
  cat = id; drawLauncher(); $('#apps').scrollTop = 0; replay($('#apps'), 'swap');
}
/* Command palette (ported from shadcn's Command / cmdk): one highlighted row, moved with the arrow keys while typing */
let rows = [], sel = 0;
function select(i) {
  if (!rows.length) return;
  sel = Math.max(0, Math.min(rows.length - 1, i));
  rows.forEach((r, j) => r.dataset.selected = String(j === sel));
  rows[sel].scrollIntoView({ block: 'nearest' });
}
function launch(key) { G.call('apps.launch', { key }); hide(); }
$('#q').addEventListener('input', drawLauncher);
$('#q').addEventListener('keydown', e => {
  const searching = !!$('#q').value.trim();
  if (e.key === 'Enter') { const r = searching ? rows[sel] : null, f = r ? r.querySelector('button') : $('#apps .gapp button'); if (f) f.click(); }
  else if (searching && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { select(sel + (e.key === 'ArrowDown' ? 1 : -1)); e.preventDefault(); }
  else if (e.key === 'ArrowDown') { const f = $('#apps .freq button, #apps .gapp button'); if (f) { f.focus(); e.preventDefault(); } }
});
$('#apps').addEventListener('keydown', e => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const all = [...document.querySelectorAll('#apps .lapp>button:first-child, #apps .freq>button, #apps .gapp>button:first-child')]; const i = all.indexOf(document.activeElement);
  const n = all[i + (e.key === 'ArrowDown' ? 1 : -1)]; if (n) { n.focus(); e.preventDefault(); } else if (e.key === 'ArrowUp') $('#q').focus();
});
$('#setBtn').onclick = () => { G.call('builtin.open', { name: 'settings' }); hide(); };

/* ---------- dashboard ---------- */
let calOff = 0, todos = [], netNow = null, volNow = null, profNow = null, btNow = null, briNow = null, mediaNow = null;
const dash = {};
function buildDash() {
  /* calendar */
  dash.calTitle = h('h3'); dash.calBody = h('tbody');
  const cal = h('div', { class: 'card', 'data-part': 'clock' },
    h('div', { class: 'calh' }, dash.calTitle,
      h('button', { class: 'ibtn', 'aria-label': 'Previous month', onclick: () => { calOff--; drawCal(); } }, icon('left')),
      h('button', { class: 'ibtn', 'aria-label': 'Next month', onclick: () => { calOff++; drawCal(); } }, icon('right'))),
    h('table', { class: 'cal' }, h('thead', null, h('tr', null, ['Su','Mo','Tu','We','Th','Fr','Sa'].map(d => h('th', { text: d })))), dash.calBody));
  /* to-do */
  dash.todo = h('ul', { class: 'list' });
  const inp = h('input', { id: 'todo-new', class: 'field', placeholder: 'New task', 'aria-label': 'New task' });
  const todo = h('div', { class: 'card', 'data-part': 'clock' }, h('h3', { text: 'To-do' }), dash.todo,
    h('form', { class: 'addrow', onsubmit: e => { e.preventDefault(); const t = inp.value.trim(); if (t) { todos.push({ t, d: false }); inp.value = ''; saveTodos(); } } },
      inp, h('button', { class: 'btn', type: 'submit', text: 'Add' })));
  /* header: today's date, Settings and Lock */
  dash.date = h('div', { class: 'dhead-date' });
  const head = h('div', { class: 'dhead' }, dash.date, h('span', { class: 'sp' }),
    h('button', { class: 'ibtn', title: 'Grimm Settings', 'aria-label': 'Grimm Settings', onclick: () => { G.call('builtin.open', { name: 'settings' }); hide(); } }, icon('gear')),
    h('button', { class: 'ibtn', title: 'Lock', 'aria-label': 'Lock the screen', onclick: () => { G.call('power', { action: 'lock' }); hide(); } }, icon('lock')));
  /* quick-settings tiles: the big part toggles, the arrow opens the full settings page */
  const tile = (ic, label, toggle, section) => {
    const sub = h('small'), main = h('button', { class: 'tmain', onclick: () => { t.asked = Date.now(); toggle(); } }, icon(ic), h('span', null, h('b', { text: label }), sub));
    const t = h('div', { class: 'tile' }, main, section ? h('button', { class: 'tmore', title: label + ' settings', 'aria-label': label + ' settings',
      onclick: () => { G.call('builtin.open', { name: 'settings', section }); hide(); } }, icon('right')) : null);
    t.set = (on, text) => {
      if (t.classList.contains('on') !== !!on && Date.now() - (t.asked || 0) < 4000) { t.asked = 0; replay(t, 'g-pop'); }  /* the change you asked for */
      t.classList.toggle('on', !!on); main.setAttribute('aria-pressed', String(!!on)); sub.textContent = text;
    };
    return t;
  };
  dash.tWifi = tile('wifi', 'Wi-Fi', () => netNow && G.call('net.radio', { on: !netNow.wifiOn }), 'wifi');
  dash.tBt = tile('bt', 'Bluetooth', () => btNow && btNow.available && G.call('bt.power', { on: !btNow.powered }).then(() => G.call('bt.status')).then(drawBt).catch(() => {}), 'bt');
  dash.tNight = tile('moon', 'Night light', () => G.call('settings.set', { k: 'night', v: G.S.night === 'off' ? 'on' : 'off' }), 'display');
  dash.tDnd = tile('belloff', 'Do Not Disturb', () => G.call('settings.set', { k: 'dnd', v: !G.S.dnd }));
  dash.tProf = tile('leaf', 'Power', () => {  /* the subtitle says which mode: Balanced, Saver or Fast */
    if (!profNow || !profNow.available) return;
    const order = ['balanced', 'power-saver', 'performance'].filter(o => profNow.options.includes(o));
    const nxt = order[(order.indexOf(profNow.current) + 1) % order.length];
    G.call('profile.set', { name: nxt }).then(() => G.call('profile.get')).then(drawProfile).catch(() => {});
  }, 'perf');
  dash.tPerf = tile('bolt', 'Performance', () => G.call('settings.set', { k: 'perf', v: !G.S.perfNow }));
  dash.tBt.hidden = dash.tProf.hidden = true;
  const syncTiles = () => {
    dash.tNight.set(G.S.night !== 'off', { off: 'Off', on: 'On', auto: 'Evenings' }[G.S.night]);
    dash.tDnd.set(G.S.dnd, G.S.dnd ? 'On' : 'Off');
    dash.tPerf.set(G.S.perfNow, G.S.perfNow ? 'On' : 'Off');
    hccSync();
  };
  dash.sws = [{ sync: syncTiles }]; syncTiles();
  const tiles = h('div', { class: 'tiles', 'data-part': 'cc' }, dash.tWifi, dash.tBt, dash.tNight, dash.tDnd, dash.tProf, dash.tPerf);
  /* sliders */
  dash.vol = h('input', { type: 'range', min: '0', max: '100', step: '1', id: 'vol', 'aria-label': 'Volume' });
  dash.volPct = h('span', { class: 'fval' });
  dash.vol.addEventListener('input', () => { dash.volPct.textContent = dash.vol.value + '%'; fsFull(dash.volRow, dash.vol); G.call('vol.set', { v: dash.vol.value / 100 }); });
  dash.mute = h('button', { class: 'fic', 'aria-label': 'Mute', onclick: () => G.call('vol.mute') });
  dash.volRow = h('div', { class: 'fs' }, dash.vol, dash.mute, dash.volPct);
  dash.bri = h('input', { type: 'range', min: '5', max: '100', step: '1', id: 'bri', 'aria-label': 'Screen brightness' });
  dash.briPct = h('span', { class: 'fval' });
  const setBri = throttled(v => G.call('bright.set', { pct: v }));
  dash.bri.addEventListener('input', () => { dash.briPct.textContent = dash.bri.value + '%'; fsFull(dash.briRow, dash.bri); setBri(+dash.bri.value); });
  dash.briRow = h('div', { class: 'fs', hidden: true }, dash.bri, h('span', { class: 'fic', 'aria-hidden': 'true' }, icon('sun')), dash.briPct);
  const sliders = h('div', { class: 'sliders', 'data-part': 'cc' }, dash.volRow, dash.briRow);
  /* power: Lock lives in the header; Restart, Shut down and Log out ask first in a dialog (ported from shadcn's Alert Dialog) */
  const ASK = { reboot: ['Restart now?', 'Open apps will close. Save your work first.'], shutdown: ['Shut down now?', 'Open apps will close. Save your work first.'],
    logout: ['Log out?', 'Open apps will close and you will be back at the login screen.'] };
  const pbtn = (ic, label, action, confirm) => h('button', { class: 'btn ghost', onclick: () => {
    const go = () => { G.call('power', { action }); hide(); };
    if (!confirm) { go(); return; }
    confirmDialog({ title: ASK[action][0], body: ASK[action][1], ok: label, danger: true }).then(yes => { if (yes) go(); });
  } }, icon(ic), h('span', { text: label }));
  const power = h('div', { class: 'power', 'data-part': 'cc' }, pbtn('moon', 'Sleep', 'suspend'), pbtn('restart', 'Restart', 'reboot', true),
    pbtn('power', 'Shut down', 'shutdown', true), pbtn('logout', 'Log out', 'logout', true));
  /* recent notifications */
  dash.notifs = h('ul', { class: 'nlist' });
  dash.nclear = h('button', { class: 'btn ghost', text: 'Clear', onclick: () => G.call('notifs.clear').then(drawNotifs) });
  const nc = h('div', { class: 'card', 'data-part': 'clock' }, h('div', { class: 'nhead' }, h('h3', { text: 'Notifications' }), dash.nclear), dash.notifs);
  $('#dash').append(head, tiles, sliders, nc, cal, todo, power);
}
/* the value label sits on the right of a fat slider: once the fill reaches it, it switches to the on-fill colour */
const fsFull = (row, inp) => { const f = (inp.value - inp.min) / (inp.max - inp.min); row.classList.toggle('full', f >= .84); row.classList.toggle('low', f < .13); };
function drawNotifs() {
  return G.call('notifs.get').then(list => {
    dash.nclear.hidden = !list.length;
    dash.notifs.replaceChildren(...(list.length ? list.map(n => h('li', null, h('b', { text: n.summary || n.app }),
      n.body ? h('span', { text: n.body }) : null, h('small', { text: (n.app ? n.app + ' · ' : '') + fmtAgo(n.ago) })))
      : [h('li', { class: 'note', text: 'Nothing new.' })]));
    if ($('#dash').dataset.mode === 'clock') replay(dash.notifs, 'g-stagger');  /* Harbor: they rise in turn (Animated List) */
  }).catch(() => {});
}
function drawBright(b) {
  briNow = b; hccSync();
  if (!dash.briRow) return;
  dash.briRow.hidden = !b || !b.available; if (!b || !b.available) return;
  if (document.activeElement !== dash.bri) { dash.bri.value = b.pct; dash.briPct.textContent = b.pct + '%'; fsFull(dash.briRow, dash.bri); }
}
const PROF_NAMES = { 'power-saver': 'Saver', balanced: 'Balanced', performance: 'Fast' };
function drawProfile(p) {
  profNow = p; hccSync(); if (!dash.tProf) return;
  dash.tProf.hidden = !p || !p.available; if (!p || !p.available) return;
  dash.tProf.set(p.current === 'power-saver', PROF_NAMES[p.current] || p.current);
}
function drawBt(b) {
  btNow = b; hccSync(); if (!dash.tBt) return;
  dash.tBt.hidden = !b || !b.available; if (!b || !b.available) return;
  const on = b.devices.filter(d => d.connected);
  dash.tBt.set(b.powered, !b.powered ? 'Off' : on.length ? on.map(d => d.name).join(', ') : 'On');
}
function drawCal() {
  const now = new Date(), d0 = new Date(now.getFullYear(), now.getMonth() + calOff, 1);
  const y = d0.getFullYear(), m = d0.getMonth(), first = d0.getDay(), days = new Date(y, m + 1, 0).getDate();
  dash.calTitle.textContent = d0.toLocaleDateString([], { month: 'long', year: 'numeric' });
  const rows = []; let tr = h('tr');
  for (let i = 0; i < first; i++) tr.append(h('td'));
  for (let d = 1; d <= days; d++) {
    if (tr.children.length === 7) { rows.push(tr); tr = h('tr'); }
    const today = calOff === 0 && d === now.getDate();
    tr.append(h('td', { class: today ? 'today' : null }, h('span', { text: d })));
  }
  rows.push(tr); dash.calBody.replaceChildren(...rows);
}
function drawTodos() {
  dash.todo.replaceChildren(...todos.map((it, i) => {
    const cb = h('input', { type: 'checkbox', id: 'todo-' + i }); cb.checked = it.d;
    cb.addEventListener('change', () => { it.d = cb.checked; saveTodos(); });
    return h('li', null, h('label', null, cb, h('span', { text: it.t })),
      h('button', { class: 'ibtn', 'aria-label': 'Delete task: ' + it.t, onclick: () => { todos.splice(i, 1); saveTodos(); } }, icon('x')));
  }));
  if (!todos.length) dash.todo.append(h('li', { class: 'note', text: 'Nothing on the list.' }));
}
function saveTodos() { drawTodos(); G.call('todos.set', { items: todos }); }
function drawNet(n) {
  netNow = n; hccSync(); if (!dash.tWifi) return;
  dash.tWifi.hidden = !n || !n.available; if (!n || !n.available) return;
  dash.tWifi.set(n.wifiOn, n.state === 'wifi' ? n.name : n.state === 'wired' ? 'Wired: ' + n.name : n.wifiOn ? 'Not connected' : 'Off');
}
function drawVol(v) {
  volNow = v; hccSync(); if (!dash.volRow) return;
  dash.volRow.hidden = !v || !v.available; if (!v || !v.available) return;
  if (document.activeElement !== dash.vol) { dash.vol.value = Math.round(v.level * 100); dash.volPct.textContent = v.muted ? 'Muted' : Math.round(v.level * 100) + '%'; fsFull(dash.volRow, dash.vol); }
  dash.mute.replaceChildren(icon(v.muted ? 'mute' : 'vol'));
  dash.mute.setAttribute('aria-label', v.muted ? 'Unmute' : 'Mute');
}

/* ---------- panel switching (the helper shows/hides this window) ---------- */
function glassFor(s) {
  const r = document.documentElement.style;
  r.setProperty('--wblur', s && s.wallBlur ? 'url("' + s.wallBlur + '")' : 'none');
  document.body.classList.toggle('glass', !!(s && s.wallBlur && s.wall !== 'art'));
}
G.on('geom', g => { const r = document.documentElement.style;
  r.setProperty('--gx', -g.x + 'px'); r.setProperty('--gy', -g.y + 'px'); r.setProperty('--gw', g.sw + 'px'); r.setProperty('--gh', g.sh + 'px'); });
function show(name) {
  /* Harbor and Atlas have their own Control Centre ('dash', #hcc in overlay-harbor.js), and the clock's menu ('clock') shows the
     dashboard's calendar, notifications and to-do. The Grimm layout shows the whole dashboard at once. */
  const lay = G.S ? G.S.layout : 'grimm', bar = lay === 'harbor' || lay === 'atlas';  /* bar = the menu-bar-and-dock layouts */
  const isDash = name === 'dash' || name === 'clock', cc = name === 'dash' && bar, sp = name === 'launcher' && lay === 'atlas';
  $('#launcher').hidden = name !== 'launcher' || sp; $('#dash').hidden = !isDash || cc; $('#hcc').hidden = !cc;  /* the window itself grows in (picom) */
  $('#spot').hidden = !sp; $('#pad').hidden = name !== 'apps';  /* Atlas: Spotlight and the app grid (overlay-harbor.js) */
  $('#more').hidden = name !== 'more'; $('#ov').hidden = name !== 'overview';
  if (name === 'overview') return;  /* drawn by the 'overview' event, which comes first */
  if (name === 'more') { replay($('#moreGrid'), 'fan'); return; }
  if (sp) { openSpot(); return; }
  if (name === 'apps') { openPad(); return; }
  $('#dash').dataset.mode = name === 'clock' ? 'clock' : 'full';
  if (name === 'clock') name = 'dash';
  if (name === 'launcher') {
    $('#q').value = ''; cat = 'all'; $('#cats').classList.add('instant');  /* opening: the highlight starts at All Apps, no slide */
    drawLauncher(); $('#apps').scrollTop = 0; $('#q').focus(); setTimeout(() => $('#cats').classList.remove('instant'), 80);
    G.call('apps.frequent').then(f => { if (String(f) === String(freq)) return; freq = f; if (!$('#q').value) drawLauncher(); }).catch(() => {});
  }
  if (name === 'dash') {
    calOff = 0; drawCal(); G.call('todos.get').then(t => { todos = t; drawTodos(); }); G.call('vol.get').then(drawVol).catch(() => {});
    G.call('bright.get').then(drawBright).catch(() => {}); G.call('profile.get').then(drawProfile).catch(() => {}); drawNotifs();
    G.call('bt.status').then(drawBt).catch(() => {});
    const d = new Date();
    dash.date.replaceChildren(d.toLocaleDateString([], { weekday: 'long' }), h('small', { text: d.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' }) }));
    $('#dash').scrollTop = 0;
  }
}
document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
/* type anywhere in the launcher: the letters go to the search box */
document.addEventListener('keydown', e => {
  if ($('#launcher').hidden || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1 || document.activeElement === $('#q')) return;
  $('#q').focus();
});
/* the page is built before the window maps, so the search box gets its focus when the window does */
addEventListener('focus', () => { if (!$('#launcher').hidden && !$('#apps').contains(document.activeElement)) $('#q').focus();
  if (!$('#spot').hidden && spot.q) spot.q.focus(); if (!$('#pad').hidden && pad.q && !pad.grid.contains(document.activeElement)) pad.q.focus(); });
G.on('panel', show);
G.on('apps', a => { ST.apps = a; if (!$('#launcher').hidden) drawLauncher(); if (!$('#spot').hidden) drawSpot(false); if (!$('#pad').hidden) drawPad(); });
G.on('settings', s => glassFor(s));
G.on('settings', () => { if (dash.sws) dash.sws.forEach(r => r.sync()); if (!$('#launcher').hidden) drawLauncher(); });
G.on('net', drawNet);
G.on('volume', drawVol);
G.on('bright', drawBright);
G.on('media', m => { mediaNow = m; hccSync(); });
/* ---------- overview (tap Super) ---------- */
let ov = { items: [], w: 0, h: 0, sel: 0, cols: 1 };
const ovStill = () => document.body.classList.contains('perf') || document.body.classList.contains('calm');
/* the grid: try every column count, keep the one where the windows come out biggest */
function ovLayout(items, W, H) {
  const PAD = 48, TOP = 48, GX = 36, GY = 28, LAB = 34, n = items.length;
  const size = it => it.w && it.h ? [it.w, it.h] : [W * 0.5, H * 0.5];
  let best = null;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols), cw = (W - 2 * PAD - (cols - 1) * GX) / cols, ch = (H - TOP - PAD - (rows - 1) * GY) / rows - LAB;
    if (cw < 60 || ch < 40) continue;
    const sc = items.map(it => { const [w, h] = size(it); return Math.min(cw / w, ch / h, 0.85); });
    const area = items.reduce((s, it, i) => { const [w, h] = size(it); return s + w * h * sc[i] * sc[i]; }, 0);
    if (!best || area > best.area) best = { cols, rows, cw, ch, sc, area };
  }
  if (!best) return null;
  const { cols, rows, cw, ch, sc } = best, rects = [];
  const gridH = rows * (ch + LAB) + (rows - 1) * GY, y0 = TOP + Math.max(0, (H - TOP - PAD - gridH) / 2);
  for (let r = 0; r < rows; r++) {
    const row = items.slice(r * cols, r * cols + cols), widths = row.map((it, i) => size(it)[0] * sc[r * cols + i]);
    let x = (W - (widths.reduce((a, b) => a + b, 0) + (row.length - 1) * GX)) / 2;
    row.forEach((it, i) => {
      const k = r * cols + i, [w, h] = size(it), pw = w * sc[k], ph = h * sc[k];
      rects.push({ x, y: y0 + r * (ch + LAB + GY) + (ch - ph) / 2, w: pw, h: ph }); x += pw + GX;
    });
  }
  return { cols, rects };
}
function ovGo(i) {
  const it = ov.items[i], card = $('#ov').children[i + 1]; if (!it) return;
  const pic = card && card.querySelector('.pic');
  if (pic && !ovStill() && it.w && !it.hidden) {  /* the card flies back to where its window is, then the window comes forward */
    const r = card.rect; card.classList.add('fly');
    pic.style.transform = `translate(${it.x - r.x}px,${it.y - r.y}px) scale(${it.w / r.w},${it.h / r.h})`;
    setTimeout(() => G.call('win.activate', { xid: it.xid }), 190);
  } else G.call('win.activate', { xid: it.xid });
}
function ovSelect(i) {
  ov.sel = Math.max(0, Math.min(ov.items.length - 1, i));
  [...$('#ov').querySelectorAll('.ovw')].forEach((c, j) => c.classList.toggle('sel', j === ov.sel));
}
function drawOverview(fresh) {
  const box = $('#ov'), L = ovLayout(ov.items, ov.w, ov.h);
  const hint = h('div', { class: 'ovhint', text: 'Click a window to go to it  ·  arrows and Enter  ·  Esc or Super to close' });
  if (!ov.items.length || !L) { box.replaceChildren(hint, h('div', { class: 'ovempty', text: 'No windows are open.' })); return; }
  ov.cols = L.cols;
  if (!fresh && box.children.length === ov.items.length + 2) {  /* a window was closed: the rest glide to their new places */
    [...box.querySelectorAll('.ovw')].forEach((c, i) => { const r = L.rects[i]; c.rect = r; Object.assign(c.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px' });
      Object.assign(c.querySelector('.pic').style, { width: r.w + 'px', height: r.h + 'px' }); });
    return;
  }
  const cards = ov.items.map((it, i) => {
    const r = L.rects[i];
    const pic = h('div', { class: 'pic', onclick: () => ovGo(i) }, it.thumb ? h('img', { class: 'shot', alt: '', src: it.thumb }) : h('div', { class: 'big' }, h('img', { alt: '', src: it.icon })));
    Object.assign(pic.style, { width: r.w + 'px', height: r.h + 'px' });
    const card = h('div', { class: 'ovw' + (it.hidden ? ' min' : ''), title: it.title }, pic,
      h('div', { class: 'lab' }, h('img', { alt: '', src: it.icon }), h('span', { text: it.title || it.app })),
      h('button', { class: 'x', 'aria-label': 'Close ' + (it.title || it.app), onclick: e => { e.stopPropagation(); ovClose(i); } }, icon('x')));
    card.rect = r; Object.assign(card.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px' });
    if (!ovStill() && it.w && !it.hidden) {  /* start where the window is, then fly into the grid */
      card.classList.add('fly'); pic.style.transition = 'none';
      pic.style.transform = `translate(${it.x - r.x}px,${it.y - r.y}px) scale(${it.w / r.w},${it.h / r.h})`;
    } else if (!ovStill()) card.classList.add('g-zoom');
    return card;
  });
  box.replaceChildren(hint, ...cards, h('i', { hidden: true }));
  requestAnimationFrame(() => requestAnimationFrame(() => cards.forEach(c => { const p = c.querySelector('.pic');
    p.style.transition = ''; p.style.transform = ''; c.classList.remove('fly'); })));
  ovSelect(Math.max(0, ov.items.findIndex(it => it.active)));
}
function ovClose(i) {
  const it = ov.items[i]; if (!it) return;
  G.call('win.close', { xid: it.xid });
  const card = $('#ov').querySelectorAll('.ovw')[i]; card.classList.add('gone');
  setTimeout(() => { card.remove(); ov.items.splice(i, 1); if (!ov.items.length) { hide(); return; } drawOverview(false); ovSelect(Math.min(ov.sel, ov.items.length - 1)); }, 200);
}
G.on('overview', d => { ov = { items: d.items || [], w: d.w, h: d.h, sel: 0, cols: 1 }; drawOverview(true); });
document.addEventListener('keydown', e => {
  if ($('#ov').hidden || !ov.items.length) return;
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: ov.cols, ArrowUp: -ov.cols, Tab: e.shiftKey ? -1 : 1 }[e.key];
  if (step) { ovSelect(ov.sel + step); e.preventDefault(); } else if (e.key === 'Enter') ovGo(ov.sel);
});
$('#ov').addEventListener('click', e => { if (e.target === $('#ov')) hide(); });  /* a click on the empty space closes it */

/* the dock's "+N" panel: the apps that did not fit, each flying out of the button's corner in turn */
G.on('more', items => {
  $('#moreH').textContent = items.length + (items.length === 1 ? ' more app' : ' more apps');
  $('#moreGrid').style.setProperty('--cols', Math.min(4, Math.max(1, items.length)));  /* the shell sizes the window for the same */
  $('#moreGrid').replaceChildren(...items.map((it, i) => {
    const b = h('button', { title: it.name, onclick: () => { G.call('dock.click', { key: it.key }); hide(); } },
      appImg(it), it.running ? h('i', { 'aria-hidden': 'true' }) : null, h('span', { text: it.name }));
    b.style.setProperty('--i', i); b.style.setProperty('--dx', (i % 4) * 88 + 'px');
    return b;
  }));
});

G.call('hello').then(st => {
  ST = st; G.S = st.settings; applyLook(st.settings); glassFor(st.settings);
  $('#uname').textContent = st.user || 'Grimm'; $('#ava').textContent = (st.user || 'G').slice(0, 1).toUpperCase();
  mediaNow = st.media || null; buildDash(); buildHcc(); drawNet(st.net); drawVol(st.volume); drawBright(st.bright);
  show(G.q.get('panel') || 'launcher');
});
