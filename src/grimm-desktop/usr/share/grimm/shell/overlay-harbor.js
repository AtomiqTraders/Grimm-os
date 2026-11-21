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
