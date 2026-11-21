/* Grimm OS desktop page, Harbor layout (desktop-harbor.html): a menu bar along the top and a floating dock at
   the bottom. Talks to the same shell as desktop.js (same events, same calls); only the arrangement differs.
   Nothing runs while idle: one timer a minute for the clock, and the dock's magnification only follows the mouse. */
"use strict";

/* ---------- wallpaper and look ---------- */
function look(s) {
  applyLook(s);
  const st = $('#stage'), art = (s.wall || 'eclipse') === 'art' || !s.wallSrc;
  st.classList.toggle('art', art);
  st.style.backgroundImage = art ? '' : 'url("' + s.wallSrc + '")';
  document.documentElement.style.setProperty('--wblur', s.wallBlur ? 'url("' + s.wallBlur + '")' : 'none');
  document.body.classList.toggle('glassy', !!s.wallBlur && s.wall !== 'art');
  $('#dndBtn').hidden = !s.dnd;
}

/* ---------- clock: one timer a minute ---------- */
function tick() {
  const d = new Date();
  $('#clock').textContent = d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) + '  ' +
    d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
}

/* ---------- the menu bar's status icons ---------- */
function renderNet(n) {
  const b = $('#netBtn');
  if (!n || !n.available) { b.hidden = true; return; }
  b.hidden = false;
  let ic, label;
  if (n.state === 'wifi') { ic = wifiIcon(n.signal >= 70 ? 3 : n.signal >= 40 ? 2 : 1); label = 'Wi-Fi: ' + n.name + ' (' + n.signal + '%)'; }
  else if (n.state === 'wired') { ic = icon('wired'); label = 'Wired: ' + n.name; }
  else { ic = icon('wifi0'); label = n.wifiOn ? 'Not connected' : 'Wi-Fi is off'; }
  b.replaceChildren(ic); b.title = label; b.setAttribute('aria-label', label);
}
function renderVol(v) {
  const b = $('#volBtn');
  if (!v || !v.available) { b.hidden = true; return; }
  b.hidden = false;
  const pct = Math.round(v.level * 100);
  b.replaceChildren(icon(v.muted || pct === 0 ? 'mute' : pct < 50 ? 'volLow' : 'vol'));
  b.title = v.muted ? 'Muted' : 'Volume ' + pct + '%'; b.setAttribute('aria-label', b.title);
}
function renderBat(bt) {
  const el = $('#bat');
  if (!bt || bt.level == null) { el.hidden = true; return; }
  el.hidden = false; el.classList.toggle('low', bt.level <= 15 && !bt.charging); el.classList.toggle('charging', !!bt.charging);
  const fill = h('i'); fill.style.width = Math.max(6, Math.min(100, bt.level)) + '%';
  el.replaceChildren(...[bt.level + '%', h('i', { class: 'batcap', 'aria-hidden': 'true' }, fill), bt.charging ? icon('bolt') : null].filter(Boolean));
  el.title = 'Battery ' + bt.level + '%' + (bt.filling ? ', charging' : bt.charging ? ', on the charger' : '');
}

/* ---------- dock ---------- */
let dockKeys = null;
function renderDock(items) {
  const seen = dockKeys, firstOpen = items.findIndex(it => !it.pinned);
  dockKeys = new Set(items.map(it => it.key));
  const all = h('button', { class: 'dk', id: 'allApps', 'data-label': 'All apps', 'aria-label': 'All apps', onclick: () => panel(G.S.layout === 'atlas' ? 'apps' : 'launcher') },
    h('span', { class: 'ai' }, icon('grid')));
  const tiles = items.flatMap((it, i) => {
    const label = it.name + (it.running > 1 ? ' (' + it.running + ' windows)' : '');
    const b = h('button', { class: 'dk' + (it.active ? ' cur' : '') + (seen && !seen.has(it.key) ? ' g-zoom' : ''), 'data-label': label, 'aria-label': label,
      onclick: e => { if (!it.running) launchBounce(e.currentTarget); G.call('dock.click', { key: it.key }); } },
      appImg(it), it.running ? h('i', { class: 'dot', 'aria-hidden': 'true' }) : null);
    return i === firstOpen && i > 0 ? [h('i', { class: 'dsep', 'aria-hidden': 'true' }), b] : [b];
  });
  $('#dock').replaceChildren(all, h('i', { class: 'dsep', 'aria-hidden': 'true' }), ...tiles);
}

/* magnification: icons grow upwards with the mouse's distance (a smooth bell), slots widen so neighbours make room */
const MAG = 0.5, REACH = 120;
let magX = null, magRaf = 0;
const quiet = () => document.body.classList.contains('perf') || document.body.classList.contains('calm');
function magnify() {
  magRaf = 0;
  document.querySelectorAll('#dock .dk').forEach(b => {
    if (magX == null) { b.style.removeProperty('--s'); return; }
    const r = b.getBoundingClientRect(), d = Math.abs(magX - (r.left + r.width / 2));
    const k = Math.max(0, 1 - d / REACH);
    b.style.setProperty('--s', (1 + MAG * (0.5 - 0.5 * Math.cos(Math.PI * k))).toFixed(3));
  });
}
function showTip(b) {
  const t = $('#tip');
  if (!b) { t.classList.remove('on'); return; }
  const r = b.getBoundingClientRect();
  t.textContent = b.dataset.label; t.style.left = (r.left + r.width / 2) + 'px'; t.classList.add('on');
}
$('#dock').addEventListener('mousemove', e => {
  showTip(e.target.closest('.dk'));
  if (quiet()) return;
  $('#dock').classList.add('mag'); magX = e.clientX;
  if (!magRaf) magRaf = requestAnimationFrame(magnify);
});
$('#dock').addEventListener('mouseleave', () => {
  showTip(null); $('#dock').classList.remove('mag'); magX = null;
  if (!magRaf) magRaf = requestAnimationFrame(magnify);
});
function launchBounce(b) {
  if (quiet()) return;
  b.classList.remove('launch'); void b.offsetWidth; b.classList.add('launch');
  setTimeout(() => b.classList.remove('launch'), 1300);
}

/* ---------- wiring ---------- */
const panel = name => G.call('overlay', { panel: name });
$('#mark').onclick = () => panel('launcher');
$('#clock').onclick = () => panel('clock');  /* calendar, notifications, to-do */
$('#ccBtn').onclick = () => panel('dash');
$('#netBtn').onclick = () => panel('dash');
$('#volBtn').onclick = () => panel('dash');
$('#dndBtn').onclick = () => G.call('settings.set', { k: 'dnd', v: false });

G.on('settings', look);
G.on('dock', renderDock);
G.on('title', t => { $('#app').textContent = t ? t.split(/ [—–-] /).pop().slice(0, 40) : 'Grimm OS'; });
G.on('net', renderNet);
G.on('volume', renderVol);
G.on('battery', renderBat);

G.call('hello').then(st => {
  document.body.classList.add('ready');
  G.S = st.settings; look(st.settings);
  renderDock(st.dock); renderNet(st.net); renderVol(st.volume); renderBat(st.battery);
  $('#app').textContent = st.title ? st.title.split(/ [—–-] /).pop().slice(0, 40) : 'Grimm OS';
  tick();
}).catch(e => { $('#app').textContent = e.message; tick(); document.body.classList.add('ready'); });
