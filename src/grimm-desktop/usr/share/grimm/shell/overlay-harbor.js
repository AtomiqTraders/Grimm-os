/* Harbor's Control Centre: a bento of modules (after React Bits' Magic Bento, re-written in plain JS) with
   elastic sliders (after React Bits' Elastic Slider). It reads the same state as the Grimm dashboard in
   overlay.js (netNow, btNow, profNow, volNow, briNow, mediaNow) and calls the same shell commands; overlay.js
   calls hccSync() whenever that state changes. Motion is one-shot: the edge light follows the pointer only
   while it moves, the ripple plays once per press, the sliders spring back once when let go. */
const hcc = {};

/* ---------- Elastic Slider: drag past either end and the track stretches, then springs back ---------- */
function elastic({ label, lo, hi, min = 0, max = 100, step = 5, onInput, onLo }) {
  const fill = h('i'), track = h('div', { class: 'es-track' }, fill);
  const loEl = onLo ? h('button', { class: 'es-ic lo', 'aria-label': label + ': ' + 'lowest', onclick: onLo }, icon(lo))
    : h('span', { class: 'es-ic lo', 'aria-hidden': 'true' }, icon(lo));
  const hiEl = h('span', { class: 'es-ic hi', 'aria-hidden': 'true' }, icon(hi));
  const el = h('div', { class: 'es', role: 'slider', tabindex: '0', 'aria-label': label, 'aria-valuemin': String(min), 'aria-valuemax': String(max) }, loEl, track, hiEl);
  let v = min, drag = false, box = null;
  el.dragging = () => drag;
  el.set = val => {
    v = Math.max(min, Math.min(max, Math.round(val)));
    fill.style.width = (v - min) / (max - min) * 100 + '%';
    el.setAttribute('aria-valuenow', String(v)); el.setAttribute('aria-valuetext', v + '%');
  };
  const pick = val => { const old = v; el.set(val); if (v !== old) onInput(v); };
  const MAXS = 22;  /* the farthest the track stretches, in px; it eases toward it like a rubber band */
  const stretch = x => {
    const over = x < 0 ? x : x > box.width ? x - box.width : 0;
    const d = Math.sign(over) * MAXS * (1 - Math.exp(-Math.abs(over) / 60));
    track.style.transformOrigin = over < 0 ? 'right center' : 'left center';
    track.style.transform = d ? `scaleX(${1 + Math.abs(d) / box.width}) scaleY(${1 - Math.abs(d) / 80})` : '';
    (over < 0 ? loEl : hiEl).style.transform = d ? `translateX(${d}px) scale(1.2)` : '';
  };
  track.addEventListener('pointerdown', e => {
    drag = true; box = track.getBoundingClientRect(); track.setPointerCapture(e.pointerId); el.classList.add('drag');
    pick(min + (e.clientX - box.left) / box.width * (max - min));
  });
  track.addEventListener('pointermove', e => {
    if (!drag) return;
    const x = e.clientX - box.left; pick(min + x / box.width * (max - min)); stretch(x);
  });
  const end = () => { if (!drag) return; drag = false; el.classList.remove('drag'); track.style.transform = loEl.style.transform = hiEl.style.transform = ''; };
  track.addEventListener('pointerup', end); track.addEventListener('pointercancel', end);
  el.addEventListener('keydown', e => {
    const d = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: 20, PageDown: -20 }[e.key];
    if (e.key === 'Home') pick(min); else if (e.key === 'End') pick(max); else if (d) pick(v + d); else return;
    e.preventDefault();
  });
  return el;
}

/* ---------- Magic Bento: the edges of the cards near the pointer light up; a press sends a ripple ---------- */
function bento(root, sel) {
  let cards = [], raf = 0, px = 0, py = 0;
  const REACH = 140;
  const paint = () => {
    raf = 0;
    for (const [c, r] of cards) {
      const dx = Math.max(r.left - px, 0, px - r.right), dy = Math.max(r.top - py, 0, py - r.bottom);
      c.style.setProperty('--mx', (px - r.left) + 'px'); c.style.setProperty('--my', (py - r.top) + 'px');
      c.style.setProperty('--g', Math.max(0, 1 - Math.hypot(dx, dy) / REACH).toFixed(2));
    }
  };
  root.addEventListener('pointerenter', () => { cards = [...root.querySelectorAll(sel)].map(c => [c, c.getBoundingClientRect()]); });
  root.addEventListener('pointermove', e => {
    if (document.body.classList.contains('perf')) return;
    px = e.clientX; py = e.clientY; if (!raf) raf = requestAnimationFrame(paint);
  });
  root.addEventListener('pointerleave', () => { cancelAnimationFrame(raf); raf = 0; cards.forEach(([c]) => c.style.setProperty('--g', '0')); });
  root.addEventListener('pointerdown', e => {
    const c = e.target.closest(sel); if (!c || e.target.closest('.es-track')) return;
    if (document.body.classList.contains('perf') || document.body.classList.contains('calm')) return;
    const r = c.getBoundingClientRect(), s = Math.hypot(r.width, r.height) * 2;
    const rip = h('span', { class: 'rip' });
    rip.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
    c.append(rip); setTimeout(() => rip.remove(), 700);
  });
}

function buildHcc() {
  const settings = section => () => { G.call('builtin.open', { name: 'settings', section }); hide(); };
  /* a round toggle with its name; the name opens the matching Settings page */
  const row = (ic, label, toggle, section) => {
    const sub = h('small');
    const btn = h('button', { class: 'cic', 'aria-label': label, onclick: toggle }, icon(ic));
    const r = h('div', { class: 'crow' }, btn,
      h('button', { class: 'ctext', title: label + ' settings', onclick: settings(section) }, h('b', { text: label }), sub));
    r.set = (on, text) => { r.classList.toggle('on', !!on); btn.setAttribute('aria-pressed', String(!!on)); sub.textContent = text; };
    return r;
  };
  hcc.wifi = row('wifi', 'Wi-Fi', () => netNow && G.call('net.radio', { on: !netNow.wifiOn }), 'wifi');
  hcc.bt = row('bt', 'Bluetooth', () => btNow && btNow.available && G.call('bt.power', { on: !btNow.powered }).then(() => G.call('bt.status')).then(drawBt).catch(() => {}), 'bt');
  hcc.night = row('moon', 'Night light', () => G.call('settings.set', { k: 'night', v: G.S.night === 'off' ? 'on' : 'off' }), 'display');
  const conn = h('div', { class: 'bc conn' }, hcc.wifi, hcc.bt, hcc.night);

  /* a whole card that toggles one thing */
  const solo = (ic, label, toggle) => {
    const sub = h('small');
    const c = h('button', { class: 'bc solo', onclick: toggle }, h('span', { class: 'cic' }, icon(ic)), h('span', null, h('b', { text: label }), sub));
    c.set = (on, text) => { c.classList.toggle('on', !!on); c.setAttribute('aria-pressed', String(!!on)); sub.textContent = text; };
    return c;
  };
  hcc.dnd = solo('belloff', 'Do Not Disturb', () => G.call('settings.set', { k: 'dnd', v: !G.S.dnd }));
  hcc.perf = solo('bolt', 'Performance', () => G.call('settings.set', { k: 'perf', v: !G.S.perfNow }));

  /* power mode: the three profiles side by side */
  hcc.profBtns = {};
  const seg = h('div', { class: 'seg3', role: 'group', 'aria-label': 'Power mode' },
    [['power-saver', 'leaf', 'Saver'], ['balanced', 'eq', 'Balanced'], ['performance', 'bolt', 'Fast']].map(([k, ic, t]) =>
      (hcc.profBtns[k] = h('button', { onclick: () => G.call('profile.set', { name: k }).then(() => G.call('profile.get')).then(drawProfile).catch(() => {}) }, icon(ic), h('span', { text: t })))));
  hcc.prof = h('div', { class: 'bc wide' }, h('h4', { text: 'Power mode' }), seg);

  /* display and sound: elastic sliders */
  const setBri = throttled(v => G.call('bright.set', { pct: v }));
  hcc.bri = elastic({ label: 'Screen brightness', lo: 'sun', hi: 'sun', min: 5, onInput: setBri });
  hcc.briCard = h('div', { class: 'bc wide' }, h('h4', { text: 'Display' }), hcc.bri);
  hcc.vol = elastic({ label: 'Volume', lo: 'volLow', hi: 'vol', onInput: v => G.call('vol.set', { v: v / 100 }), onLo: () => G.call('vol.mute') });
  hcc.volCard = h('div', { class: 'bc wide' }, h('h4', { text: 'Sound' }), hcc.vol);

  /* now playing: only while a player is open */
  hcc.art = h('img', { alt: '' }); hcc.mTitle = h('b'); hcc.mArtist = h('small');
  hcc.mPlay = h('button', { class: 'ibtn', 'aria-label': 'Play', onclick: () => G.call('media.control', { action: 'toggle' }).catch(() => {}) });
  hcc.mPrev = h('button', { class: 'ibtn', 'aria-label': 'Previous', onclick: () => G.call('media.control', { action: 'prev' }).catch(() => {}) }, icon('prev'));
  hcc.mNext = h('button', { class: 'ibtn', 'aria-label': 'Next', onclick: () => G.call('media.control', { action: 'next' }).catch(() => {}) }, icon('next'));
  hcc.media = h('div', { class: 'bc wide media', hidden: true },
    h('button', { class: 'mtext', title: 'Show the player', onclick: () => { G.call('media.raise'); hide(); } }, hcc.art, h('span', null, hcc.mTitle, hcc.mArtist)),
    hcc.mPrev, hcc.mPlay, hcc.mNext);

  /* settings, lock and power: round buttons; Restart, Shut down and Log out ask first */
  const ASK = { reboot: ['Restart now?', 'Open apps will close. Save your work first.', 'Restart'],
    shutdown: ['Shut down now?', 'Open apps will close. Save your work first.', 'Shut down'],
    logout: ['Log out?', 'Open apps will close and you will be back at the login screen.', 'Log out'] };
  const pw = (ic, label, fn) => h('button', { class: 'pw', 'aria-label': label, title: label, onclick: fn }, icon(ic));
  const act = action => () => {
    const run = () => { G.call('power', { action }); hide(); };
    if (!ASK[action]) { run(); return; }
    confirmDialog({ title: ASK[action][0], body: ASK[action][1], ok: ASK[action][2], danger: true }).then(yes => { if (yes) run(); });
  };
  const power = h('div', { class: 'bc wide pwrow' }, pw('gear', 'Grimm Settings', settings()), pw('lock', 'Lock', act('lock')),
    pw('moon', 'Sleep', act('suspend')), pw('restart', 'Restart', act('reboot')), pw('power', 'Shut down', act('shutdown')), pw('logout', 'Log out', act('logout')));

  $('#hcc').append(h('div', { class: 'bento' }, conn, hcc.dnd, hcc.perf, hcc.prof, hcc.briCard, hcc.volCard, hcc.media, power));
  bento($('#hcc'), '.bc');
  hcc.built = true; hccSync();
}

function hccSync() {
  if (!hcc.built) return;
  const n = netNow;
  hcc.wifi.hidden = !n || !n.available;
  if (n && n.available) hcc.wifi.set(n.wifiOn, n.state === 'wifi' ? n.name : n.state === 'wired' ? 'Wired' : n.wifiOn ? 'Not connected' : 'Off');
  hcc.bt.hidden = !btNow || !btNow.available;
  if (btNow && btNow.available) { const on = btNow.devices.filter(d => d.connected); hcc.bt.set(btNow.powered, !btNow.powered ? 'Off' : on.length ? on.map(d => d.name).join(', ') : 'On'); }
  if (G.S) {
    hcc.night.set(G.S.night !== 'off', { off: 'Off', on: 'On', auto: 'Evenings' }[G.S.night]);
    hcc.dnd.set(G.S.dnd, G.S.dnd ? 'On' : 'Off');
    hcc.perf.set(G.S.perfNow, G.S.perfNow ? 'On' : 'Off');
  }
  hcc.prof.hidden = !profNow || !profNow.available;
  if (profNow && profNow.available) for (const [k, b] of Object.entries(hcc.profBtns)) {
    b.hidden = !profNow.options.includes(k); b.classList.toggle('on', profNow.current === k); b.setAttribute('aria-pressed', String(profNow.current === k));
  }
  hcc.briCard.hidden = !briNow || !briNow.available;
  if (briNow && briNow.available && !hcc.bri.dragging()) hcc.bri.set(briNow.pct);
  hcc.volCard.hidden = !volNow || !volNow.available;
  if (volNow && volNow.available) {
    if (!hcc.vol.dragging()) hcc.vol.set(volNow.muted ? 0 : volNow.level * 100);
    hcc.vol.classList.toggle('muted', !!volNow.muted);
    hcc.vol.querySelector('.es-ic.lo').replaceChildren(icon(volNow.muted ? 'mute' : 'volLow'));
  }
  const m = mediaNow;
  hcc.media.hidden = !m;
  if (m) {
    hcc.art.src = m.art || m.icon || ''; hcc.art.hidden = !hcc.art.src;
    hcc.mTitle.textContent = m.title; hcc.mArtist.textContent = m.artist || m.app;
    hcc.mPlay.replaceChildren(icon(m.playing ? 'pause' : 'play')); hcc.mPlay.setAttribute('aria-label', m.playing ? 'Pause' : 'Play');
    hcc.mPrev.disabled = !m.prev; hcc.mNext.disabled = !m.next;
  }
}

/* ---------- Animated List (React Bits, by David Haz; MIT + Commons Clause, see
   /usr/share/doc/grimm-desktop/REACT-BITS-LICENSE), ported to plain JS: rows pop in one after another on a
   spring, and a ring glides between rows on a damped spring as the selection moves. The ring's spring runs
   only until it settles; scrolling fades the edges of the list. ---------- */
function animatedList(viewport) {
  const track = h('div', { class: 'al-track' }), ring = h('div', { class: 'al-ring', 'aria-hidden': 'true' });
  viewport.classList.add('al-vp'); viewport.replaceChildren(track, ring);
  const els = new Map(); let items = [], sel = -1, raf = 0, last = 0;
  const m = { y: 0, h: 0, vy: 0, vh: 0, ty: 0, th: 0, ready: false };
  const still = () => document.body.classList.contains('perf') || document.body.classList.contains('calm');
  const paint = () => { ring.style.transform = `translate3d(0,${m.y.toFixed(2)}px,0)`; ring.style.height = m.h.toFixed(2) + 'px'; };
  const step = t => {  /* the same damped spring as the original (omega, zeta), stepped per frame until it rests */
    const dt = Math.min(1 / 30, (t - last) / 1000 || 1 / 60); last = t;
    const w = 24, z = 0.74;
    m.vy += (w * w * (m.ty - m.y) - 2 * z * w * m.vy) * dt; m.vh += (w * w * (m.th - m.h) - 2 * z * w * m.vh) * dt;
    m.y += m.vy * dt; m.h += m.vh * dt;
    if (Math.abs(m.ty - m.y) > 0.05 || Math.abs(m.th - m.h) > 0.05 || Math.abs(m.vy) + Math.abs(m.vh) > 0.5) raf = requestAnimationFrame(step);
    else { m.y = m.ty; m.h = m.th; m.vy = m.vh = 0; raf = 0; }
    paint();
  };
  const fades = () => {
    const top = viewport.scrollTop, rest = viewport.scrollHeight - viewport.clientHeight - top;
    viewport.style.setProperty('--fade-t', Math.min(28, top) + 'px'); viewport.style.setProperty('--fade-b', Math.min(28, Math.max(0, rest)) + 'px');
  };
  viewport.addEventListener('scroll', fades, { passive: true });
  const api = {
    get selected() { return sel; },
    set(list, entrance) {
      items = list; const keep = new Set(list.map(i => i.id));
      for (const [id, el] of els) if (!keep.has(id)) { el.remove(); els.delete(id); }
      let order = 0;
      const rowsNow = list.map((it, i) => {
        let el = els.get(it.id), fresh = !el || entrance;
        if (!el) {
          el = h('button', { class: 'al-item', type: 'button' }, h('span', { class: 'al-lead' }, it.lead), h('span', { class: 'al-text' },
            h('b', { class: 'al-title', text: it.title }), it.sub ? h('small', { class: 'al-desc', text: it.sub }) : null),
            h('span', { class: 'al-meta', text: it.meta || '' }), h('i', { class: 'al-rim', 'aria-hidden': 'true' }));
          els.set(it.id, el);
        }
        el.onclick = () => it.fn(); el.onmousemove = () => { if (sel !== i) api.select(i); };
        el.querySelector('.al-meta').textContent = it.meta || '';  /* a kept row may have been first before */
        if (fresh && !still()) {  /* below and small, then up into place, each a little after the one before */
          el.dataset.state = 'below'; el.style.transitionDelay = '';
          const d = entrance ? Math.min(order++, 8) * 0.035 : 0;
          requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transitionDelay = d ? `${d}s, ${d}s, 0s` : ''; el.dataset.state = 'in'; }));
        } else el.dataset.state = 'in';
        return el;
      });
      track.replaceChildren(...rowsNow);
      viewport.scrollTop = 0; m.ready = false; api.select(list.length ? 0 : -1); fades();
    },
    select(i) {
      sel = Math.max(-1, Math.min(items.length - 1, i));
      const rowsNow = [...track.children];
      rowsNow.forEach((r, j) => { if (j === sel) r.dataset.selected = ''; else delete r.dataset.selected; });
      const el = rowsNow[sel];
      if (!el) { ring.style.opacity = '0'; return; }
      ring.style.opacity = '1'; m.ty = el.offsetTop; m.th = el.offsetHeight;
      const vt = viewport.scrollTop, vb = vt + viewport.clientHeight;
      if (m.ty < vt) viewport.scrollTop = m.ty - 6; else if (m.ty + m.th > vb) viewport.scrollTop = m.ty + m.th - viewport.clientHeight + 6;
      if (!m.ready || still()) { m.y = m.ty; m.h = m.th; m.vy = m.vh = 0; m.ready = true; cancelAnimationFrame(raf); raf = 0; paint(); return; }
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); }
    },
    move(d) { if (items.length) api.select(sel < 0 ? 0 : sel + d); },
    activate() { const it = items[sel]; if (it) it.fn(); },
  };
  return api;
}

/* ---------- Spotlight: Harbor's launcher. One search field, the results as an Animated List ---------- */
const spot = {};
function buildSpot() {
  spot.q = h('input', { id: 'sq', type: 'search', placeholder: 'Spotlight Search', 'aria-label': 'Search apps, settings, sums, > commands, ? the web', autocomplete: 'off', spellcheck: 'false' });
  spot.list = h('div', { class: 'spot-list', role: 'listbox', 'aria-label': 'Results' });
  spot.head = h('div', { class: 'spot-head' });
  $('#spot').append(h('label', { class: 'spot-bar' }, icon('search'), spot.q), spot.head, spot.list);
  spot.al = animatedList(spot.list);
  spot.q.addEventListener('input', () => drawSpot(false));
  spot.q.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { spot.al.move(e.key === 'ArrowDown' ? 1 : -1); e.preventDefault(); }
    else if (e.key === 'Enter') spot.al.activate();
  });
}
function drawSpot(entrance) {
  const raw = spot.q.value.trim(), q = raw.toLowerCase(), apps = (ST && ST.apps) || [];
  const appItem = a => ({ id: 'app:' + a.key, lead: appImg(a), title: a.name, sub: 'Application', meta: '', fn: () => launch(a.key) });
  let list;
  if (!q) {  /* nothing typed: what you open most, then the rest of the dock's apps */
    const byKey = Object.fromEntries(apps.map(a => [a.key, a]));
    const seen = new Set(), pick = [];
    for (const k of [...freq, ...(G.S.pinned || [])]) if (byKey[k] && !seen.has(k)) { seen.add(k); pick.push(byKey[k]); }
    list = pick.slice(0, 8).map(appItem);
    spot.head.textContent = list.length ? 'Suggestions' : '';
  } else {
    const acts = actionRows(raw).map((r, i) => ({ id: 'act:' + r.label, lead: icon(r.ic), title: r.label, sub: r.sub || 'Action', fn: () => { r.fn(); hide(); } }));
    const found = /^[>?]/.test(raw) ? [] : apps.filter(a => a.name.toLowerCase().includes(q) || a.kw.includes(q))
      .sort((a, b) => a.name.toLowerCase().indexOf(q) - b.name.toLowerCase().indexOf(q) || a.name.localeCompare(b.name));
    list = [...found.slice(0, 12).map(appItem), ...acts];
    if (!list.length) list.push({ id: 'web', lead: icon('globe'), title: 'Search the web for “' + raw + '”', sub: 'DuckDuckGo', fn: () => { G.call('web.search', { q: raw }); hide(); } });
    spot.head.textContent = found.length ? 'Top hits' : 'Suggestions';
  }
  if (list[0]) list[0].meta = '↵';
  spot.al.set(list, entrance);
}
function openSpot() {
  if (!spot.q) buildSpot();
  spot.q.value = ''; drawSpot(true); spot.q.focus();
  G.call('apps.frequent').then(f => { if (String(f) === String(freq)) return; freq = f; if (!spot.q.value) drawSpot(false); }).catch(() => {});
}

/* ---------- the app grid (Launchpad): every app, big, over the dimmed wallpaper; type to filter ---------- */
const pad = { tiles: new Map() };
function buildPad() {
  pad.q = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search apps', autocomplete: 'off', spellcheck: 'false' });
  pad.grid = h('div', { class: 'pad-grid' });
  $('#pad').append(h('label', { class: 'pad-search' }, icon('search'), pad.q), pad.grid);
  pad.q.addEventListener('input', drawPad);
  pad.q.addEventListener('keydown', e => { if (e.key === 'Enter') { const f = pad.grid.querySelector('button'); if (f) f.click(); } });
  $('#pad').addEventListener('click', e => { if (e.target === $('#pad') || e.target === pad.grid) hide(); });  /* a click on the empty space closes it */
}
function drawPad() {
  const q = pad.q.value.trim().toLowerCase(), apps = (ST && ST.apps) || [];
  if (pad.tiles.apps !== apps) { pad.tiles.clear(); pad.tiles.apps = apps; }
  const shown = apps.filter(a => !q || a.name.toLowerCase().includes(q) || a.kw.includes(q));
  pad.grid.replaceChildren(...shown.map(a => {
    if (!pad.tiles.has(a.key)) pad.tiles.set(a.key, h('button', { class: 'pad-app', title: a.name.length > 22 ? a.name : null, onclick: () => launch(a.key) }, appImg(a), h('span', { text: a.name })));
    return pad.tiles.get(a.key);
  }));
  if (!shown.length) pad.grid.append(h('p', { class: 'note', text: 'No apps match “' + pad.q.value.trim() + '”.' }));
}
function openPad() {
  if (!pad.q) buildPad();
  pad.q.value = ''; drawPad(); pad.grid.scrollTop = 0; replay(pad.grid, 'pad-in'); pad.q.focus();
}
