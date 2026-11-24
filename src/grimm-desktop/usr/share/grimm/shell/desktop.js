/* Grimm OS desktop page (desktop.html). Kept out of the HTML so the page can forbid inline scripts (Content-Security-Policy). */
"use strict";
/* ---------- wallpaper: a photo (cached at screen size by the shell) or the illustrated eclipse, coloured by the palette ---------- */
function wallFor(s) {
  const w = s.wall || 'eclipse', st = $('#stage'), art = w === 'art' || !s.wallSrc;
  st.classList.toggle('art', art); st.classList.toggle('photo', !art);
  st.style.backgroundImage = art ? '' : 'url("' + s.wallSrc + '")';
}

/* ---------- clock: one timer per minute ---------- */
function tick() {
  const d = new Date();
  const t = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  $('#clockT').textContent = t;
  $('#clockD').textContent = d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  $('#sideTime').textContent = t;
  const hr = d.getHours();
  $('#hello').textContent = (hr < 5 ? 'Good night' : hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening') + (userName ? ', ' + userName : '');
  $('#sideDate').textContent = d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
}

/* ---------- system stats: 5 s, or 15 s in Performance Mode ---------- */
const cpuH = [], ramH = []; let statT = 0, covered = false, userName = '';
const RING = 2 * Math.PI * 27;
function ring(id, pct, text, tip) {
  const c = $('#r' + id), p = Math.max(0, Math.min(100, pct));
  c.style.strokeDasharray = RING.toFixed(1); c.style.strokeDashoffset = (RING * (1 - p / 100)).toFixed(1);
  c.classList.toggle('hi', p >= 75 && p < 90); c.classList.toggle('max', p >= 90);
  $('#st' + id).textContent = text; $('#ring' + id).title = tip;
}
let swept = false;
function drawStats(s) {
  if (!swept) { swept = true; $('#side').classList.add('sweep'); setTimeout(() => $('#side').classList.remove('sweep'), 1200); }
  const ramPct = s.mem.total ? (s.mem.used / s.mem.total * 100) : 0;
  ring('Cpu', s.cpu, Math.round(s.cpu) + '%', 'CPU ' + Math.round(s.cpu) + '%');
  ring('Ram', ramPct, Math.round(ramPct) + '%', 'RAM ' + fmtBytes(s.mem.used) + ' of ' + fmtBytes(s.mem.total));
  ring('Disk', s.disk.pct, Math.round(s.disk.pct) + '%', 'Disk ' + fmtBytes(s.disk.used) + ' of ' + fmtBytes(s.disk.total));
}
/* Which parts of the widget are on (Settings → Appearance). With no stats showing, nothing is polled at all. */
const widgetParts = () => (G.S && typeof G.S.widget === 'string' ? G.S.widget : 'hello,clock,date,quote,cpu,ram,disk').split(',').filter(Boolean);
const wantStats = () => widgetParts().some(p => p === 'cpu' || p === 'ram' || p === 'disk');
function poll() {
  clearTimeout(statT);
  if (covered || !wantStats()) return;  // hidden by a maximized window, or no stats shown: no point reading them
  G.call('stats').then(drawStats).catch(() => {}).finally(() => { statT = setTimeout(poll, G.S.perfNow ? 15000 : 5000); });
}

/* ---------- dock ---------- */
let dockKeys = null, dockItems = [];  /* what the dock showed last time: anything new pops in */
/* The dock island may be half the screen less 130 px wide (it must not reach the clock). When the icons do not fit,
   they first get smaller (slot 34 -> 28 px, icons 22 -> 18 px); then pinned apps that are closed fold into a "+N" button, rightmost
   first, and only after them open apps that are not in front. The app in front is never folded. */
const SLOTS = [34, 31, 28], GAP = 2, SEP = 9;
function dockRoom() {
  const isl = $('#islApps'), d = $('#dockApps');
  const others = [...isl.children].filter(c => c !== d).reduce((s, c) => s + c.offsetWidth + GAP, 0);
  return $('#top').clientWidth / 2 - 130 - 8 - others;  /* 8: the island's own padding */
}
function dockFit(items) {
  const room = dockRoom(), split = list => list.some(it => it.pinned) && list.some(it => !it.pinned);
  const width = (list, slot, more) => (list.length + (more ? 1 : 0)) * (slot + GAP) + (split(list) ? SEP + GAP : 0);
  for (const slot of SLOTS) if (width(items, slot, false) <= room) return { slot, shown: items, folded: [] };
  const slot = SLOTS[SLOTS.length - 1], out = new Set();
  const order = [...items.filter(it => it.pinned && !it.running).reverse(), ...items.filter(it => it.running && !it.active).reverse()];
  let shown = items;
  while (order.length && width(shown, slot, true) > room) { out.add(order.shift().key); shown = items.filter(it => !out.has(it.key)); }
  return { slot, shown, folded: items.filter(it => out.has(it.key)) };
}
function renderDock(items) {
  dockItems = items;
  const { slot, shown, folded } = dockFit(items);
  $('#dockApps').style.setProperty('--slot', slot + 'px');
  const firstOpen = shown.findIndex(it => !it.pinned), seen = dockKeys;
  dockKeys = new Set(items.map(it => it.key));
  const more = folded.length ? [h('button', { class: 'db more', 'aria-label': folded.length + ' more apps: ' + folded.map(it => it.name).join(', '), onclick: e => G.call('overlay', { panel: 'more', keys: folded.map(it => it.key),
      x: Math.round(e.currentTarget.getBoundingClientRect().left) }) }, h('span', { text: '+' + folded.length }))] : [];
  $('#dockApps').replaceChildren(...shown.flatMap((it, i) => {
    const label = it.name + (it.running > 1 ? ' (' + it.running + ' windows)' : it.running ? ' (open)' : '');
    const b = h('button', { class: 'db' + (it.running ? ' on' : '') + (it.active ? ' cur' : '') + (seen && !seen.has(it.key) ? ' g-zoom' : ''), title: label, 'aria-label': label,
      onclick: e => { if (!it.running) launchBounce(e.currentTarget); G.call('dock.click', { key: it.key }); } }, appImg(it),
      it.running ? h('span', { class: 'dots', 'aria-hidden': 'true' }, Array.from({ length: Math.min(3, it.running) }, () => h('i'))) : null);
    return i === firstOpen && i > 0 ? [h('i', { class: 'dsep', 'aria-hidden': 'true' }), b] : [b];  /* divider: pinned | open */
  }), ...more);
  requestAnimationFrame(dockFits);
}
addEventListener('resize', () => renderDock(dockItems));

/* ---------- dock magnification (only while the mouse is over the dock; off in Performance Mode and Reduce motion) ---------- */
const MAG = 0.62, REACH = 92;  /* the icon under the mouse grows by 62%; neighbours within 92 px grow less */
let magX = null, magRaf = 0;
function magnify() {
  magRaf = 0;
  document.querySelectorAll('#dockApps .db').forEach(b => {
    if (magX == null) { b.style.removeProperty('--s'); return; }
    const r = b.getBoundingClientRect(), d = Math.abs(magX - (r.left + r.width / 2));
    const k = Math.max(0, 1 - d / REACH);
    b.style.setProperty('--s', (1 + MAG * (0.5 - 0.5 * Math.cos(Math.PI * k))).toFixed(3));  /* a smooth bell, not a cone */
  });
}
const quietDock = () => document.body.classList.contains('perf') || document.body.classList.contains('calm');
$('#dockApps').addEventListener('mousemove', e => {
  if (quietDock()) return;
  $('#dockApps').classList.add('mag'); magX = e.clientX;
  if (!magRaf) magRaf = requestAnimationFrame(magnify);
});
$('#dockApps').addEventListener('mouseleave', () => { $('#dockApps').classList.remove('mag'); magX = null; if (!magRaf) magRaf = requestAnimationFrame(magnify); setTimeout(dockFits, 420); });
function launchBounce(b) {
  if (quietDock()) return;
  b.classList.remove('launch'); void b.offsetWidth; b.classList.add('launch');
  setTimeout(() => b.classList.remove('launch'), 1300);
}
/* scroll sideways only when the dock is too long to fit; otherwise let magnified icons grow out of the island */
function dockFits() {
  const d = $('#dockApps');
  if (d.classList.contains('mag')) return;  /* magnified slots are wider for a moment: judge only at rest */
  d.classList.toggle('scroll', d.scrollWidth > d.clientWidth + 1);
}
new ResizeObserver(dockFits).observe($('#dockApps'));

/* ---------- status icons ---------- */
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
  const fill = h('i'); fill.style.width = Math.max(6, Math.min(100, bt.level)) + '%';  /* a capsule filled to the level */
  el.replaceChildren(...[h('i', { class: 'batcap', 'aria-hidden': 'true' }, fill), bt.level + '%', bt.charging ? icon('bolt') : null].filter(Boolean));  /* replaceChildren prints null as text */
  $('#island').classList.toggle('plugged', !!bt.charging); fitIsland();
  el.title = 'Battery ' + bt.level + '%' + (bt.filling ? ', charging' : bt.charging ? ', on the charger' : '');
}

/* ---------- the living island ---------- */
/* Change what the island holds and spring its width from the old size to the new one. Nothing animates in
   Performance Mode or with Reduce motion; the change just happens. */
let morphAnim = null;
function morph(change) {
  const isl = $('#island'), before = isl.getBoundingClientRect().width;
  if (morphAnim) morphAnim.cancel();
  change();
  const after = isl.getBoundingClientRect().width;
  if (Math.abs(after - before) < 1 || document.body.classList.contains('perf') || document.body.classList.contains('calm')) return;
  morphAnim = isl.animate([{ width: before + 'px' }, { width: after + 'px' }],
    { duration: 520, easing: 'linear(0, 0.16 6%, 0.53 16%, 0.86 27%, 1.03 38%, 1.07 46%, 1.05 56%, 1.01 70%, 1)' });
  morphAnim.onfinish = morphAnim.oncancel = () => { morphAnim = null; };
}

/* The clock stays in the middle of the screen; the rest of the island grows to the right, up to the status island. */
function fitIsland() {
  const isl = $('#island'), clock = $('#clockBtn');
  if (!isl.classList.contains('moment')) fitIsland.half = clock.getBoundingClientRect().width / 2 + 4;  // + the island's padding
  const half = fitIsland.half || 80;  // while a moment hides the clock, the island keeps its place
  const left = Math.round(innerWidth / 2 - half);
  const room = Math.max(120, Math.floor($('#islRight').getBoundingClientRect().left - left - 28));
  isl.style.setProperty('--il', left + 'px');
  isl.style.maxWidth = Math.min(560, room) + 'px';
  isl.classList.toggle('tight', room < 360);
  isl.classList.toggle('tiny', room < 250);
}
new ResizeObserver(fitIsland).observe($('#islApps'));
new ResizeObserver(fitIsland).observe($('#islRight'));
new ResizeObserver(fitIsland).observe($('#clockBtn'));
addEventListener('resize', fitIsland);

let media = null;
function renderMedia(m) {
  const changed = !!m !== !!media || (m && media && (m.title !== media.title || m.artist !== media.artist));
  media = m;
  const draw = () => {
    $('#media').hidden = !m;
    $('#island').classList.toggle('has-media', !!m);
    $('#island').classList.toggle('playing', !!(m && m.playing));
    if (!m) return;
    const art = $('#mArt'); art.src = m.art || m.icon || ''; art.hidden = !art.src;
    $('#mTitle').textContent = m.title; $('#mArtist').textContent = m.artist || m.app;
    $('#mText').title = m.title + (m.artist ? ' · ' + m.artist : '') + ' (' + m.app + ')';
    $('#mPlay').replaceChildren(icon(m.playing ? 'pause' : 'play'));
    $('#mPlay').setAttribute('aria-label', m.playing ? 'Pause' : 'Play');
    $('#mPrev').disabled = !m.prev; $('#mNext').disabled = !m.next;
  };
  if (changed && !$('#island').classList.contains('moment')) morph(draw); else draw();
}

/* a moment (volume, brightness, charging): replaces the island's content for a second and a half */
let momentT = 0;
function moment(o) {
  const kinds = { vol: o.muted || o.pct === 0 ? 'mute' : o.pct < 50 ? 'volLow' : 'vol', bright: 'sun', charge: 'bolt' };
  const draw = () => {
    $('#island').classList.add('moment');
    $('#osd').hidden = false; $('#osd').classList.toggle('charge', o.kind === 'charge');
    $('#oIc').replaceChildren(icon(kinds[o.kind] || 'vol'));
    $('#oBar i').style.width = (o.muted ? 0 : Math.max(0, Math.min(100, o.pct))) + '%';
    $('#oPct').textContent = o.kind === 'charge' ? o.pct + '% · ' + (o.filling ? 'Charging' : 'Plugged in') : o.muted ? 'Muted' : o.pct + '%';
  };
  if ($('#island').classList.contains('moment')) draw(); else morph(draw);
  clearTimeout(momentT);
  momentT = setTimeout(() => morph(() => { $('#island').classList.remove('moment'); $('#osd').hidden = true; }), o.kind === 'charge' ? 2600 : 1500);
}

function look(s) {
  applyLook(s); wallFor(s);
  $('#dndBtn').hidden = !s.dnd;
  $('#quote').textContent = '“' + (s.quote || 'Better things are coming.') + '”';
  document.documentElement.style.setProperty('--wblur', s.wallBlur ? 'url("' + s.wallBlur + '")' : 'none');
  document.body.classList.toggle('glass', !!s.wallBlur && s.wall !== 'art');
  const on = new Set(widgetParts());
  document.querySelectorAll('#side [data-w]').forEach(el => { el.hidden = !on.has(el.dataset.w); });
  $('#side').hidden = !on.size;
  $('#side .rings').hidden = !['cpu', 'ram', 'disk'].some(p => on.has(p));
  $('#side blockquote').classList.toggle('first', !['hello', 'clock', 'date'].some(p => on.has(p)));
  $('#side .rings').classList.toggle('first', !['hello', 'clock', 'date', 'quote'].some(p => on.has(p)));
  if (wantStats() && !statT) poll(); else if (!wantStats()) { clearTimeout(statT); statT = 0; }
}

const panel = name => G.call('overlay', { panel: name });
$('#menuBtn').onclick = () => panel('launcher');
$('#clockBtn').onclick = () => panel('dash');
$('#netBtn').onclick = () => panel('dash');
$('#volBtn').onclick = () => panel('dash');
$('#powerBtn').onclick = () => panel('dash');
$('#dndBtn').onclick = () => G.call('settings.set', { k: 'dnd', v: false });
$('#mPlay').onclick = () => G.call('media.control', { action: 'toggle' }).catch(() => {});
$('#mNext').onclick = () => G.call('media.control', { action: 'next' }).catch(() => {});
$('#mPrev').onclick = () => G.call('media.control', { action: 'prev' }).catch(() => {});
$('#mText').onclick = () => G.call('media.raise').catch(() => {});

G.on('settings', look);
G.on('dock', renderDock);
G.on('title', t => { $('#title').textContent = t || ''; });
G.on('net', renderNet);
G.on('volume', renderVol);
G.on('battery', renderBat);
G.on('media', renderMedia);
G.on('osd', moment);
G.on('covered', c => { covered = !!c; if (!covered) { swept = false; poll(); } else { clearTimeout(statT); statT = 0; } });

G.call('hello').then(st => {
  document.body.classList.add('ready');  /* first, so the islands show even if something below fails; it all lands in the same frame */
  G.S = st.settings; userName = (st.user || '').split(' ')[0]; look(st.settings);
  renderDock(st.dock); renderNet(st.net); renderVol(st.volume); renderBat(st.battery); renderMedia(st.media || null);
  $('#title').textContent = st.title || '';
  covered = !!st.covered;
  tick(); poll();
}).catch(e => { $('#title').textContent = e.message; tick(); document.body.classList.add('ready'); });
