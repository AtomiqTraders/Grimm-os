/* Grimm OS app page (app.html). Kept out of the HTML so the page can forbid inline scripts (Content-Security-Policy). */
"use strict";
const APP = G.q.get('app') || 'settings';
const root = $('#root');

/* ---------- Notes ---------- */
function notes() {
  const ta = h('textarea', { id: 'notes-text', 'aria-label': 'Note text', placeholder: 'Write here. Saved automatically.', spellcheck: 'false' });
  const foot = h('footer', { text: 'Loading…' });
  let t = 0, dirty = false;
  const save = () => { clearTimeout(t); if (!dirty) return; dirty = false; G.call('notes.set', { text: ta.value }).then(() => { foot.textContent = 'Saved · ' + ta.value.length + ' characters'; }); };
  ta.addEventListener('input', () => { dirty = true; foot.textContent = 'Editing…'; clearTimeout(t); t = setTimeout(save, 600); });
  addEventListener('beforeunload', save); document.addEventListener('visibilitychange', save);
  root.append(h('div', { class: 'notes' }, ta, foot));
  G.call('notes.get').then(v => { ta.value = v; foot.textContent = v.length + ' characters'; ta.focus(); });
}

/* ---------- Calculator ---------- */
function calcEval(s) {
  const t = s.match(/\d+\.?\d*|\.\d+|[+\-×÷]/g); if (!t) return '';
  if ('+-×÷'.includes(t[0])) { if (t[0] === '-') t.unshift('0'); else t.shift(); }
  while (t.length && '+-×÷'.includes(t[t.length - 1])) t.pop();
  if (!t.length) return '';
  const a = [parseFloat(t[0])];
  for (let i = 1; i < t.length; i += 2) {
    const op = t[i], n = parseFloat(t[i + 1]);
    if (op === '×') a[a.length - 1] *= n;
    else if (op === '÷') { if (n === 0) return 'Cannot divide by 0'; a[a.length - 1] /= n; }
    else a.push(op === '-' ? -n : n);
  }
  return String(parseFloat(a.reduce((x, y) => x + y, 0).toPrecision(12)));
}
function calc() {
  let ex = ''; const expEl = h('div', { class: 'cexp' }), val = h('div', { class: 'cval', text: '0' });
  const out = h('div', { class: 'cout', 'aria-live': 'polite' }, expEl, val);
  const show = () => {  /* the answer so far, quietly above the sum */
    val.textContent = ex || '0';
    const r = /\d[+\-×÷]\d/.test(ex) ? calcEval(ex) : ''; expEl.textContent = r && /^-?[\d.e+-]+$/.test(r) ? '= ' + r : '';
  };
  const press = k => {
    if (k === 'C') ex = ''; else if (k === '⌫') ex = ex.slice(0, -1);
    else if (k === '=') { const r = calcEval(ex); if (r === '') return; expEl.textContent = ex + ' ='; val.textContent = r; ex = /^-?[\d.]+$/.test(r) ? r : ''; return; }
    else if ('+-×÷'.includes(k)) { if (!ex && k !== '-') return; if (/[+\-×÷]$/.test(ex)) ex = ex.slice(0, -1); ex += k; }
    else if (k === '.') { if (/\.\d*$/.test(ex)) return; ex += /\d$/.test(ex) ? '.' : '0.'; }
    else ex += k;
    show();
  };
  const names = { '⌫': 'Backspace', '÷': 'Divide', '×': 'Multiply', '-': 'Minus', '+': 'Plus', '=': 'Equals', 'C': 'Clear' };
  const keys = h('div', { class: 'keys' }, ['C','⌫','÷','×','7','8','9','-','4','5','6','+','1','2','3','=','0','.'].map(k =>
    h('button', { class: k === '=' ? 'eq' : '+-×÷C⌫'.includes(k) ? 'op' : '', style: k === '0' ? 'grid-column:span 2' : k === '=' ? 'grid-row:span 2' : null,
      'aria-label': names[k] || k, text: k, onclick: () => press(k) })));
  root.append(h('div', { class: 'calc' }, out, keys));
  document.addEventListener('keydown', e => {
    const m = { '*': '×', '/': '÷', 'Enter': '=', 'Backspace': '⌫', 'Escape': 'C', 'c': 'C', 'Delete': 'C' };
    const k = m[e.key] || e.key;
    if (/^[\d.+\-×÷=C⌫]$/.test(k)) { press(k); e.preventDefault(); }
  });
}

function batHealthText(b) {
  return b.pct + '% of its original capacity' + (b.cycles ? ' · ' + b.cycles + ' charge cycles' : '');
}

/* ---------- System Monitor ---------- */
function monitor() {
  const T = {}; const tile = (id, label) => { const b = h('b'), s = h('small'), m = h('i'); T[id] = { b, s, m };
    return h('div', { class: 'tile' }, h('span', { text: label }), b, h('div', { class: 'meter' }, m), s); };
  const spC = document.createElementNS(NS, 'polyline'), spR = document.createElementNS(NS, 'polyline');
  const spark = p => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('class', 'spark'); s.setAttribute('viewBox', '0 0 100 22'); s.setAttribute('preserveAspectRatio', 'none'); s.append(p); return s; };
  const tC = tile('cpu', 'CPU'), tR = tile('ram', 'Memory'); tC.append(spark(spC)); tR.append(spark(spR));
  const endMsg = h('p', { class: 'note', style: 'margin-top:8px' });
  const body = h('tbody'), shell = h('b'), up = h('b'), cores = h('b'), batT = h('dt', { text: 'Battery health', hidden: true }), bat = h('dd', { hidden: true });
  root.append(h('div', { class: 'pad' },
    h('div', { class: 'tiles' }, tC, tR, tile('swap', 'Swap'), tile('disk', 'Disk (/)')),
    h('h2', { text: 'Overview' }),
    h('dl', { class: 'kv' }, h('dt', { text: 'Grimm shell memory (PSS)' }), h('dd', null, shell), h('dt', { text: 'Uptime' }), h('dd', null, up), h('dt', { text: 'CPU threads' }), h('dd', null, cores), batT, bat),
    h('h2', { text: 'Using the most memory' }),
    h('table', { class: 'procs' }, h('thead', null, h('tr', null, h('th', { text: 'Program' }), h('th', { text: 'Processes' }), h('th', { text: 'Memory' }), h('th', { 'aria-label': 'Actions' }))), body),
    endMsg,
    h('p', { class: 'note', style: 'margin-top:8px', text: 'Memory is resident memory per program, added up across its processes. Shared libraries count once per process, so totals run a little high.' })));
  const hc = [], hr = []; let t = 0, armed = null;
  /* End asks twice: the first click turns the button red for 4 seconds */
  const endBtn = p => h('button', { class: 'btn ghost', style: 'height:24px;font-size:12px', text: 'End', onclick: () =>
    confirmDialog({ title: 'End ' + p.name + '?', body: 'Its ' + p.n + ' process' + (p.n === 1 ? '' : 'es') + ' will be asked to close. Anything unsaved in it may be lost.', ok: 'End', danger: true })
      .then(yes => yes && G.call('proc.end', { name: p.name }).then(n => { toast('Ended ' + p.name + ' (' + n + ' process' + (n === 1 ? '' : 'es') + ')'); poll(); })
        .catch(e => toast(e.message, 'bad'))) });
  const set = (id, pct, big, small) => { T[id].b.textContent = big; T[id].s.textContent = small; setMeter(T[id].m, pct); };
  function draw(s) {
    const rp = s.mem.total ? s.mem.used / s.mem.total * 100 : 0;
    set('cpu', s.cpu, Math.round(s.cpu) + '%', s.load ? 'Load ' + s.load.join(' ') : '');
    set('ram', rp, Math.round(rp) + '%', fmtBytes(s.mem.used) + ' of ' + fmtBytes(s.mem.total));
    const sp = s.swap.total ? s.swap.used / s.swap.total * 100 : 0;
    set('swap', sp, s.swap.total ? Math.round(sp) + '%' : 'Off', s.swap.total ? fmtBytes(s.swap.used) + ' of ' + fmtBytes(s.swap.total) : 'No swap');
    set('disk', s.disk.pct, Math.round(s.disk.pct) + '%', fmtBytes(s.disk.used) + ' of ' + fmtBytes(s.disk.total));
    hc.push(s.cpu); hr.push(rp); if (hc.length > 40) { hc.shift(); hr.shift(); }
    spC.setAttribute('points', sparkPoints(hc, 100)); spR.setAttribute('points', sparkPoints(hr, 100));
    shell.textContent = fmtBytes(s.shellKb); up.textContent = fmtUptime(s.uptime); cores.textContent = s.cores;
    batT.hidden = bat.hidden = !s.batHealth; if (s.batHealth) bat.textContent = batHealthText(s.batHealth);
    body.replaceChildren(...s.procs.map(p => h('tr', null, h('td', { text: p.name }), h('td', { text: p.n }), h('td', { text: fmtBytes(p.kb) }), h('td', null, p.end ? endBtn(p) : null))));
  }
  function poll() { clearTimeout(t); if (document.hidden) return; G.call('stats', { procs: true }).then(draw).finally(() => { t = setTimeout(poll, 2000); }); }
  document.addEventListener('visibilitychange', poll);
  poll();
}

/* The current wallpaper as a CSS background: a bundled photo, your own picture, or the illustrated eclipse */
const PHOTOS = ['eclipse', 'nebula', 'starlake', 'beacon', 'fjord', 'lake', 'mist', 'pines', 'dusk'];
const PHOTO_NAMES = { starlake: 'Star lake' };
function wallBg(thumb) {
  const w = G.S.wall || 'eclipse';
  if (PHOTOS.includes(w)) return 'url("../walls/' + w + (thumb ? '-thumb' : '') + '.jpg")';
  if (w === 'custom' && G.S.wallUri) return 'url("' + G.S.wallUri + '")';
  const mine = (G.S.userWalls || []).find(u => u.id === w);  /* one of your own pictures */
  if (mine) return 'url("' + (thumb || !G.S.wallSrc ? mine.thumb : G.S.wallSrc) + '")';
  return 'radial-gradient(circle at 50% 46%,var(--disc) 0 15%,var(--ring) 16% 18%,transparent 19%),linear-gradient(var(--sky1),var(--sky2))';
}

/* ---------- Settings ---------- */
/* Settings. With a host element it runs embedded (the Welcome screen shows its pages one at a time) and returns go(). */
function settings(host) {
  const embed = !!host;
  const sections = [['look', 'Appearance', 'g'], ['display', 'Display', 'sun'], ['perf', 'Power', 'leaf'], ['wifi', 'Wi-Fi', 'wifi'], ['bt', 'Bluetooth', 'bt'],
    ['sound', 'Sound', 'vol'], ['dock', 'Dock', 'grid'], ['apps', 'Get apps', 'dl'], ['move', 'Move in', 'box'], ['updates', 'Updates', 'refresh'], ['about', 'About', 'app']];
  const nav = h('nav', { 'aria-label': 'Settings sections' }), main = embed ? host : h('main');
  if (!embed) root.append(h('div', { class: 'set' }, nav, main));
  let cur = embed ? null : G.q.get('section') || 'look';
  const ind = h('i', { class: 'ind', 'aria-hidden': 'true' });
  function go(id) {
    cur = id; nav.querySelectorAll('button').forEach(b => b.setAttribute('aria-current', String(b.dataset.id === id)));
    const b = nav.querySelector('button[data-id="' + id + '"]');
    if (b) {  /* slide the highlight over; the first time it just appears there */
      if (!ind.placed) ind.style.transition = 'none';
      ind.style.transform = 'translateY(' + b.offsetTop + 'px)'; ind.style.height = b.offsetHeight + 'px';
      if (!ind.placed) { void ind.offsetWidth; ind.style.transition = ''; ind.placed = true; }
    }
    main.replaceChildren(); main.scrollTop = 0; PAGES[id]();
    replay(main, 'g-stagger'); clearTimeout(go.t); go.t = setTimeout(() => main.classList.remove('g-stagger'), 900);  /* only this page's first draw rises in */
  }
  if (!embed) { nav.append(ind); sections.forEach(([id, name, ic]) => nav.append(h('button', { 'data-id': id, onclick: () => go(id) }, icon(ic), name))); }
  const head = (t, d) => main.append(h('h1', { text: t }), h('p', { class: 'note', text: d }));
  const set = (k, v) => G.call('settings.set', { k, v });
  let syncs = [];
  G.on('settings', () => syncs.forEach(f => f()));
  if (!embed) G.on('section', id => go(id));

  const PAGES = {
    look() {
      syncs = [];
      head('Appearance', 'One colour, taken from your wallpaper or picked by you, styles everything: the desktop, apps, window borders, notifications and the terminal. An app that is already open picks it up the next time you open it.');
      const win = (m, half) => h('i', { class: 'mwin' + (half ? ' half' : ''), 'data-m': m }, h('b'), h('s'), h('s'));
      const mcards = [['dark', 'Dark'], ['light', 'Light'], ['auto', 'Auto']].map(([id, n]) => h('button', { class: 'mcard', 'data-v': id, onclick: () => set('mode', id) },
        h('i', null, id === 'auto' ? [win('light'), win('dark', true)] : win(id)), h('span', { text: n })));
      const COLORS = [['wallpaper', 'From your wallpaper'], ['violet', 'Violet'], ['blue', 'Blue'], ['teal', 'Teal'], ['green', 'Green'], ['amber', 'Amber'], ['red', 'Red'], ['pink', 'Pink']];
      const cname = h('p', { class: 'cname' });
      const cBtns = COLORS.map(([id, n]) => h('button', { class: 'acc' + (id === 'wallpaper' ? ' own' : ''), 'data-v': id, title: n, 'aria-label': n, onclick: () => set('color', id) }));
      /* Wallpapers in two groups: Grimm OS's own, and Yours (pictures you added, kept in ~/.local/share/grimm/wallpapers) */
      const walls = [...PHOTOS.map(id => [id, PHOTO_NAMES[id] || id[0].toUpperCase() + id.slice(1)]), ['art', 'Grimm art']];
      const wmsg = h('p', { class: 'note' });
      const wcard = (id, n, pv) => h('button', { class: 'wcard', 'data-id': id, onclick: () => set('wall', id) }, pv, h('span', { text: n }));
      const wcards = walls.map(([id, n]) => wcard(id, n, id === 'art' ? h('i', { class: 'art' }) : h('img', { alt: '', src: '../walls/' + id + '-thumb.jpg' })));
      const addWalls = () => { wmsg.textContent = 'Choose one or more pictures…';
        G.call('wall.add').then(r => { wmsg.textContent = r && r.failed ? r.failed + (r.failed === 1 ? ' picture' : ' pictures') + ' could not be used.' : ''; })
          .catch(e => { wmsg.textContent = e.message === 'cancelled' ? '' : e.message; }); };
      const addCard = h('button', { class: 'wcard wadd', onclick: addWalls }, h('i', { class: 'pick' }, icon('plus')), h('span', { text: 'Add pictures' }));
      const yours = h('div', { class: 'wgrid' });
      let yoursKey = null;
      const drawYours = () => {
        const list = G.S.userWalls || [], key = list.map(u => u.id).join();
        if (key === yoursKey) return; yoursKey = key;
        yours.replaceChildren(...list.map((u, i) => h('div', { class: 'wmine' }, wcard(u.id, 'Picture ' + (i + 1), h('img', { alt: '', src: u.thumb })),
          h('button', { class: 'ibtn wdel', title: 'Remove from Yours', 'aria-label': 'Remove picture ' + (i + 1) + ' from your wallpapers',
            onclick: () => G.call('wall.remove', { id: u.id }) }, icon('x')))), addCard);
      };
      const fx = swRow('Rounded corners, shadows and fades', 'For every window. Uses the graphics chip; turn off if windows flicker.', () => G.S.effects !== false, v => set('effects', v));
      const PARTS = [['hello', 'Greeting'], ['clock', 'Clock'], ['date', 'Date'], ['quote', 'Quote'], ['cpu', 'CPU'], ['ram', 'RAM'], ['disk', 'Disk']];
      const parts = () => (typeof G.S.widget === 'string' ? G.S.widget : PARTS.map(p => p[0]).join(',')).split(',').filter(Boolean);
      let lastParts = parts().length ? parts() : PARTS.map(p => p[0]);
      const wShow = swRow('Show the widget', 'The clock and system panel on the right of the desktop', () => parts().length > 0,
        v => set('widget', v ? lastParts.join(',') : ''));
      const wBtns = PARTS.map(([id, n]) => h('button', { class: 'chip wpart', 'data-id': id, onclick: () => {
        const cur = new Set(parts()); cur.has(id) ? cur.delete(id) : cur.add(id);
        set('widget', PARTS.map(p => p[0]).filter(p => cur.has(p)).join(','));
      } }, n));
      const quote = h('input', { id: 'quote', class: 'field', style: 'flex:1', maxlength: '80', 'aria-label': 'Desktop quote' }); quote.value = G.S.quote || '';
      const qform = h('form', { class: 'addrow', onsubmit: e => { e.preventDefault(); set('quote', quote.value.trim() || 'Better things are coming.'); } }, quote, h('button', { class: 'btn', type: 'submit', text: 'Save' }));
      const layout = segRow('Layout', 'Grimm: floating islands along the top. Harbor: a menu bar at the top and a dock at the bottom. Atlas: Harbor in graphite, with Spotlight and an app grid.',
        [['grimm', 'Grimm'], ['harbor', 'Harbor'], ['atlas', 'Atlas']], () => G.S.layout || 'grimm', v => set('layout', v));
      const colourBox = h('div', null, h('div', { class: 'accs' }, cBtns), cname);  /* Atlas is always graphite: no colour to pick */
      const colourAtlas = h('p', { class: 'note', text: 'Atlas is graphite with a blue accent, whatever the wallpaper. Pick Grimm or Harbor to colour the desktop from your wallpaper.' });
      main.append(h('h2', { text: 'Layout' }), layout,
        h('h2', { text: 'Style' }), h('div', { class: 'mgrid' }, mcards),
        h('p', { class: 'note', style: 'margin-top:8px', text: 'Auto is light by day (07:00 to 18:00) and dark at night.' }),
        h('h2', { text: 'Colour' }), colourBox, colourAtlas,
        h('h2', { text: 'Wallpaper' }), h('h3', { class: 'wgroup', text: 'Grimm OS' }), h('div', { class: 'wgrid' }, wcards),
        h('p', { class: 'note', style: 'margin-top:6px', text: 'Photos by NASA and others, all public domain or CC0.' }),
        h('h3', { class: 'wgroup', text: 'Yours' }), yours, wmsg,
        h('p', { class: 'note', style: 'margin-top:6px', text: 'Pictures you add are copied into Grimm, so they stay even if you move or delete the originals. Removing one here never touches the original.' }),
        h('h2', { text: 'Window effects' }), h('div', null, fx),
        h('h2', { text: 'Home screen widget' }), wShow, h('div', { class: 'wparts' }, wBtns),
        h('p', { class: 'note', style: 'margin-top:8px', text: 'With CPU, RAM and Disk all off, the widget stops reading system stats, so the desktop uses even less power.' }),
        h('h2', { text: 'Desktop quote' }), qform);
      const sync = () => {
        const modes = G.S.modes || {}, sw = G.S.swatches || {}, color = G.S.color || 'wallpaper';
        main.style.setProperty('--wthumb', wallBg(true));
        mcards.forEach(c => c.setAttribute('aria-pressed', String((G.S.mode || 'dark') === c.dataset.v)));
        main.querySelectorAll('.mwin').forEach(x => { const m = modes[x.dataset.m]; if (!m) return;
          x.style.setProperty('--mp', m.panel); x.style.setProperty('--mt', m.text); x.style.setProperty('--ma', m.accent); x.style.setProperty('--ma2', m.accent2); });
        cBtns.forEach(b => { if (sw[b.dataset.v]) b.style.setProperty('--c', sw[b.dataset.v]); b.setAttribute('aria-pressed', String(color === b.dataset.v)); });
        cname.textContent = (COLORS.find(c => c[0] === color) || COLORS[0])[1];
        colourBox.hidden = G.S.layout === 'atlas'; colourAtlas.hidden = G.S.layout !== 'atlas';
        drawYours();
        main.querySelectorAll('.wcard[data-id]').forEach(c => c.setAttribute('aria-pressed', String((G.S.wall || 'eclipse') === c.dataset.id)));
        wShow.sync(); fx.sync(); layout.sync();
        const on = new Set(parts()); if (on.size) lastParts = [...on];
        wBtns.forEach(b => { b.setAttribute('aria-pressed', String(on.has(b.dataset.id))); b.disabled = !on.size; });
      };
      syncs.push(sync); sync();
    },
    move() {
      syncs = [];
      head('Move in', 'Bring your files, Wi-Fi networks, browsers and app list over from your old computer.');
      const box = h('div'), msg = h('p', { class: 'note' }), tool = h('div', { class: 'btnrow' });
      main.append(box, msg, h('h2', { text: 'How it works' }), h('ol', { class: 'how' },
        h('li', null, 'On the old computer, run grimm-move with a USB drive or second disk plugged in. It works on Ubuntu, Mint, Debian and most Linux systems:',
          h('pre', { class: 'code', text: 'bash grimm-move plan\nbash grimm-move export /media/YOU/YOUR-DRIVE' })),
        h('li', { text: 'Plug that drive into this computer and press Look again.' }),
        h('li', { text: 'Press Bring it over. Your files come back first, then Grimm OS offers your Wi-Fi networks and apps.' })), tool);
      const act = (label, p) => { msg.textContent = label; return p.then(r => { msg.textContent = ''; return r; }).catch(e => { msg.textContent = e.message; }); };
      function draw(r) {
        const rows = r.backups.map(b => h('div', { class: 'dev' }, icon('box'), h('span', null, b.host + (b.os ? ' · ' + b.os : ''),
          h('small', { class: 'note', style: 'display:block', text: [b.date, fmtBytes(b.bytes / 1024), (b.drive === 'your home folder' ? 'in ' : 'on ') + b.drive, b.wifi ? 'Wi-Fi saved' : ''].filter(Boolean).join(' · ') })),
          h('button', { class: 'btn', text: 'Bring it over', onclick: () => act('Opening a terminal…', G.call('move.import', { dir: b.dir })) })));
        box.replaceChildren(...(r.movedFrom ? [h('p', { class: 'okc', style: 'margin-bottom:8px' }, icon('check'), 'Moved in from ' + r.movedFrom.host + ' on ' + r.movedFrom.date + '.')] : []),
          ...(rows.length ? rows : [h('p', { class: 'note', text: 'No backups found on your drives yet.' })]),
          h('div', { class: 'btnrow' }, h('button', { class: 'btn ghost', onclick: refresh }, icon('refresh'), 'Look again'),
            h('button', { class: 'btn ghost', onclick: () => act('Opening your other drives…', G.call('move.mount')).then(refresh) }, icon('box'), 'Look on other drives')));
        tool.replaceChildren(...r.drives.slice(0, 2).map(d => h('button', { class: 'btn ghost', onclick: () => act('Copying…', G.call('move.tool', { drive: d })).then(p => { if (p) msg.textContent = 'Saved as ' + p + '. Run it on the old computer.'; }) }, icon('dl'), 'Put grimm-move on ' + d)));
      }
      function refresh() { return G.call('move.find').then(draw).catch(e => { msg.textContent = e.message; }); }
      refresh();
    },
    display() {
      syncs = [];
      head('Display', 'Screen brightness and night light.');
      const night = segRow('Night light', 'Warmer colours are easier on the eyes at night. Evening = 19:00 to 07:00.',
        [['off', 'Off'], ['auto', 'Evening'], ['on', 'Always']], () => G.S.night, v => set('night', v));
      const r = h('input', { type: 'range', min: '5', max: '100', id: 'set-bri', 'aria-label': 'Brightness' });
      const val = h('b', { style: 'width:48px;text-align:right;font-variant-numeric:tabular-nums' });
      const send = throttled(v => G.call('bright.set', { pct: v }));
      r.addEventListener('input', () => { val.textContent = r.value + '%'; send(+r.value); });
      const briRow = h('div', { class: 'row' }, h('div', null, 'Brightness', r), val);
      main.append(h('div', null, briRow, night));
      const draw = b => { if (!b || !b.available) { briRow.replaceChildren(h('div', null, 'Brightness', h('small', { text: 'This screen has no brightness control (normal for desktop monitors).' }))); return; }
        if (document.activeElement !== r) r.value = b.pct; val.textContent = b.pct + '%'; };
      G.on('bright', b => { if (cur === 'display') draw(b); });
      G.call('bright.get').then(draw).catch(() => draw(null));
      syncs.push(() => night.sync());
    },
    perf() {
      syncs = [];
      head('Power', 'Battery, power mode and Performance Mode. Grimm OS turns Performance Mode on by itself only on very weak machines (2 GB of RAM or two CPU threads).');
      const prof = h('div'), bat = h('div');
      const r = [swRow('Performance Mode', 'No transitions or animations, and system stats update every 15 seconds instead of 5.', () => G.S.perfNow, v => set('perf', v)),
        swRow('Reduce motion', 'Keep the look, drop the transitions', () => G.S.calm, v => set('calm', v)),
        swRow('Quit apps when you close them', 'Apps that keep running in the background after you click ✕ (Claude, Discord, Brave) are closed fully, so they stop using memory.', () => G.S.quit !== false, v => set('quit', v))];
      main.append(prof, h('div', null, r), h('p', { class: 'note', text: G.S.lowSpec ? 'This machine counts as low-spec.' : 'This machine does not count as low-spec.' }), bat);
      syncs.push(() => r.forEach(x => x.sync()));
      const NAMES = { 'power-saver': 'Saver', balanced: 'Balanced', performance: 'Fast' };
      const drawProf = p => {
        if (!p || !p.available) { prof.replaceChildren(); return; }
        const row = segRow('Power mode', 'Saver: longest battery, slower. Fast: full speed, more heat and fan.', p.options.map(o => [o, NAMES[o] || o]),
          () => p.current, v => G.call('profile.set', { name: v }).then(() => G.call('profile.get')).then(drawProf).catch(() => {}));
        prof.replaceChildren(row);
      };
      G.call('profile.get').then(drawProf).catch(() => {});
      G.call('about').then(a => { if (a.batHealth) bat.append(h('h2', { text: 'Battery' }), h('dl', { class: 'kv' }, h('dt', { text: 'Health' }), h('dd', { text: batHealthText(a.batHealth) })),
        h('p', { class: 'note', style: 'margin-top:6px', text: a.batHealth.pct < 60 ? 'This battery is worn out. A replacement would give you much more time unplugged.' : 'Grimm OS warns you at 15% and 5%, and puts the laptop to sleep at 3%.' })); });
    },
    bt() {
      syncs = [];
      head('Bluetooth', 'Headphones, speakers, mice and keyboards.');
      const status = h('p', { class: 'note' }), msg = h('p', { class: 'note' }), mine = h('div'), near = h('div');
      const radio = h('button', { class: 'sw', role: 'switch', 'aria-label': 'Bluetooth' });
      const scanB = h('button', { class: 'btn ghost' }, icon('refresh'), 'Find devices');
      main.append(h('div', null, h('div', { class: 'row' }, h('div', null, 'Bluetooth', status), scanB, radio)), msg,
        h('h2', { text: 'Your devices' }), mine, h('h2', { text: 'Nearby' }), near);
      let st = null;
      const fail = e => { msg.textContent = e.message; };
      const DONE = { 'bt.connect': 'Connected', 'bt.disconnect': 'Disconnected', 'bt.forget': 'Forgotten' };
      const act = (label, cmd, args) => { msg.textContent = label + '…';
        return G.call(cmd, args).then(() => { msg.textContent = ''; toast((DONE[cmd] || 'Done') + (args.name ? ': ' + args.name : '')); refresh(); })
          .catch(e => { msg.textContent = ''; toast(e.message, 'bad'); }); };
      function refresh() {
        return G.call('bt.status').then(s => {
          st = s;
          if (!s.available) { status.textContent = 'No Bluetooth adapter found.'; radio.disabled = scanB.disabled = true; mine.replaceChildren(); return; }
          radio.setAttribute('aria-checked', String(s.powered)); scanB.disabled = !s.powered;
          status.textContent = s.powered ? (s.devices.some(d => d.connected) ? 'Connected to ' + s.devices.filter(d => d.connected).map(d => d.name).join(', ') : 'On') : 'Off';
          mine.replaceChildren(...(s.devices.length ? s.devices.map(d => h('div', { class: 'dev' }, icon('bt'), h('span', { text: d.name }),
            d.connected ? h('button', { class: 'btn ghost', text: 'Disconnect', onclick: () => act('Disconnecting', 'bt.disconnect', { mac: d.mac, name: d.name }) })
              : h('button', { class: 'btn', text: 'Connect', disabled: !s.powered, onclick: () => act('Connecting to ' + d.name, 'bt.connect', { mac: d.mac, paired: true, name: d.name }) }),
            h('button', { class: 'ibtn', 'aria-label': 'Forget ' + d.name, title: 'Forget', onclick: () => confirmDialog({ title: 'Forget ' + d.name + '?', body: 'You will have to pair it again to use it.', ok: 'Forget', danger: true })
              .then(yes => yes && act('Forgetting', 'bt.forget', { mac: d.mac, name: d.name })) }, icon('x'))))
            : [h('p', { class: 'note', text: 'No devices yet. Put your device in pairing mode, then press Find devices.' })]));
        }).catch(fail);
      }
      radio.onclick = () => { radio.disabled = true; G.call('bt.power', { on: !(st && st.powered) }).then(refresh).catch(fail).finally(() => { radio.disabled = false; }); };
      scanB.onclick = () => {
        scanB.disabled = true; msg.textContent = 'Looking for devices for 8 seconds…';
        G.call('bt.scan').then(list => {
          msg.textContent = list.length ? '' : 'Nothing found. Is the device in pairing mode?';
          near.replaceChildren(...list.map(d => h('div', { class: 'dev' }, icon('bt'), h('span', { text: d.name }),
            h('button', { class: 'btn', text: 'Pair', onclick: () => act('Pairing with ' + d.name, 'bt.connect', { mac: d.mac, name: d.name }).then(() => near.replaceChildren()) }))));
        }).catch(fail).finally(() => { scanB.disabled = !(st && st.powered); });
      };
      refresh();
    },
    updates() {
      syncs = [];
      head('Updates', 'Security updates install by themselves every day. Everything else waits here for you.');
      const box = h('div'); main.append(box);
      if (G.S.live) { box.append(h('p', { class: 'note', text: 'You are running the live system. Install Grimm OS to get updates.' })); return; }
      const draw = u => {
        if (!u.available) { box.replaceChildren(h('p', { class: 'note', text: 'Could not read the update list.' })); return; }
        box.replaceChildren(h('div', { class: 'row' }, h('div', null, u.count ? u.count + ' update' + (u.count === 1 ? '' : 's') + ' available' : 'Grimm OS is up to date',
          h('small', { text: u.count ? 'Installs in a terminal window. You will be asked for your password.' : 'The list refreshes once a day.' })),
          u.count ? h('button', { class: 'btn', onclick: () => G.call('updates.install').catch(e => box.append(h('p', { class: 'err', text: e.message }))) }, icon('dl'), 'Install') : h('span', { class: 'okc' }, icon('check'), 'Up to date')),
          u.names.length ? h('ul', { class: 'upl' }, u.names.map(n => h('li', { text: n }))) : null,
          u.count > u.names.length ? h('p', { class: 'note', text: '…and ' + (u.count - u.names.length) + ' more.' }) : null);
      };
      box.append(h('p', { class: 'note', text: 'Checking…' }));
      G.on('updates', u => { if (cur === 'updates') draw(u); });
      G.call('updates.get').then(draw).catch(e => box.replaceChildren(h('p', { class: 'err', text: e.message })));
    },
    wifi() {
      syncs = [];
      head('Wi-Fi', 'Phone USB tethering shows up as a wired connection and connects by itself.');
      const status = h('p', { class: 'note' }), list = h('div', { class: 'net' }), msg = h('p', { class: 'note' });
      const radio = h('button', { class: 'sw', role: 'switch', 'aria-label': 'Wi-Fi' });
      const scanB = h('button', { class: 'btn ghost' }, icon('refresh'), 'Scan');
      main.append(h('div', null, h('div', { class: 'row' }, h('div', null, 'Wi-Fi', status), scanB, radio)), msg, list);
      let net = null, open = null;
      function drawStatus(n) {
        net = n; if (!n || !n.available) { status.textContent = 'NetworkManager is not running.'; radio.disabled = scanB.disabled = true; return; }
        radio.setAttribute('aria-checked', String(!!n.wifiOn));
        status.textContent = n.state === 'wifi' ? 'Connected to ' + n.name : n.state === 'wired' ? 'Wired: ' + n.name : n.wifiOn ? 'Not connected' : 'Off';
      }
      function scan() {
        if (!net || !net.wifiOn) { list.replaceChildren(); return; }
        msg.textContent = 'Looking for networks…'; scanB.disabled = true;
        G.call('net.scan').then(nets => {
          msg.textContent = nets.length ? '' : 'No networks found.';
          list.replaceChildren(...nets.map(n => {
            const row = h('div', { class: 'nrow' + (open === n.ssid ? ' open' : '') });
            const btn = h('button', null, wifiIcon(n.signal >= 70 ? 3 : n.signal >= 40 ? 2 : 1), h('span', { text: n.ssid }),
              n.secure ? icon('lock', 'lk') : null, n.inUse ? h('span', { class: 'chip', style: 'flex:none', text: 'Connected' }) : null);
            row.append(btn);
            btn.onclick = () => {
              if (n.inUse) { msg.textContent = 'Disconnecting…'; G.call('net.disconnect', { name: net.name }).then(() => { msg.textContent = 'Disconnected.'; }).catch(e => { msg.textContent = e.message; }); return; }
              if (n.secure && !n.known) { open = open === n.ssid ? null : n.ssid; scan(); return; }
              connect(n.ssid, '');
            };
            if (open === n.ssid && !n.inUse) {
              const pw = h('input', { id: 'wifi-pw', class: 'field', type: 'password', placeholder: 'Password', 'aria-label': 'Password for ' + n.ssid, autocomplete: 'off' });
              row.append(h('form', { onsubmit: e => { e.preventDefault(); connect(n.ssid, pw.value); } }, pw, h('button', { class: 'btn', type: 'submit', text: 'Connect' })));
              setTimeout(() => pw.focus(), 0);
            }
            return row;
          }));
        }).catch(e => { msg.textContent = e.message; }).finally(() => { scanB.disabled = false; });
      }
      function connect(ssid, password) {
        msg.textContent = 'Connecting to ' + ssid + '…';
        G.call('net.connect', { ssid, password }).then(() => { msg.textContent = ''; toast('Connected to ' + ssid); open = null; scan(); })
          .catch(e => { msg.textContent = 'Could not connect: ' + e.message; });
      }
      radio.onclick = () => { radio.disabled = true; G.call('net.radio', { on: !(net && net.wifiOn) }).finally(() => { radio.disabled = false; }); };
      scanB.onclick = scan;
      G.on('net', n => { if (cur === 'wifi') drawStatus(n); });
      G.call('net.status').then(n => { drawStatus(n); scan(); });
    },
    sound() {
      syncs = [];
      head('Sound', 'Output volume for the default speaker or headphones.');
      const r = h('input', { type: 'range', min: '0', max: '100', id: 'set-vol', 'aria-label': 'Volume' });
      const val = h('b', { style: 'width:48px;text-align:right;font-variant-numeric:tabular-nums' });
      const mute = h('button', { class: 'btn ghost', onclick: () => G.call('vol.mute') });
      const draw = v => { if (!v || !v.available) { main.append(h('p', { class: 'err', text: 'No sound server found.' })); return; }
        if (document.activeElement !== r) r.value = Math.round(v.level * 100); val.textContent = v.muted ? 'Muted' : Math.round(v.level * 100) + '%'; mute.textContent = v.muted ? 'Unmute' : 'Mute'; };
      r.addEventListener('input', () => { val.textContent = r.value + '%'; G.call('vol.set', { v: r.value / 100 }); });
      main.append(h('div', null, h('div', { class: 'row' }, h('div', null, r), val, mute)));
      G.on('volume', v => { if (cur === 'sound') draw(v); });
      G.call('vol.get').then(draw);
    },
    dock() {
      head('Dock', 'Pin more apps from the launcher: hover an app and press the pin.');
      const box = h('div');
      main.append(box);
      const draw = () => G.call('apps.all').then(apps => {
        const by = Object.fromEntries(apps.map(a => [a.key, a]));
        const pins = G.S.pinned.filter(k => by[k]);
        box.replaceChildren(...(pins.length ? pins.map((k, i) => h('div', { class: 'pinrow' }, appImg(by[k]), h('span', { text: by[k].name }),
          h('button', { class: 'ibtn', 'aria-label': 'Move ' + by[k].name + ' up', disabled: i === 0, onclick: () => G.call('pin.move', { key: k, dir: -1 }) }, icon('up')),
          h('button', { class: 'ibtn', 'aria-label': 'Move ' + by[k].name + ' down', disabled: i === pins.length - 1, onclick: () => G.call('pin.move', { key: k, dir: 1 }) }, icon('down')),
          h('button', { class: 'ibtn', 'aria-label': 'Unpin ' + by[k].name, onclick: () => G.call('pin', { key: k, on: false }) }, icon('x'))))
          : [h('p', { class: 'note', text: 'Nothing pinned.' })]));
      });
      syncs = [draw]; draw();
    },
    apps() {
      head('Get apps', 'Web apps are the lightest way to use a service: they open as a browser tab and cost no extra memory.');
      const SUGGEST = [['WhatsApp', 'web.whatsapp.com'], ['Discord', 'discord.com/app'], ['Spotify', 'open.spotify.com'], ['YouTube', 'youtube.com'],
        ['Gmail', 'mail.google.com'], ['Google Docs', 'docs.google.com'], ['TradingView', 'tradingview.com/chart'], ['GitHub', 'github.com']];
      const mine = h('div'), sug = h('div', { style: 'display:flex;flex-wrap:wrap;gap:6px;margin-top:10px' }), wmsg = h('p', { class: 'note' });
      const nm = h('input', { id: 'wa-name', class: 'field', placeholder: 'Name', 'aria-label': 'Web app name', style: 'width:130px', maxlength: '40' });
      const url = h('input', { id: 'wa-url', class: 'field', placeholder: 'example.com', 'aria-label': 'Web address', style: 'flex:1' });
      const add = (name, u) => G.call('webapps.add', { name, url: u }).then(() => { nm.value = url.value = ''; wmsg.textContent = ''; toast(name + ' added to the launcher'); drawWeb(); })
        .catch(e => { wmsg.textContent = e.message; });
      main.append(h('h2', { text: 'Web apps' }), mine,
        h('form', { class: 'addrow', onsubmit: e => { e.preventDefault(); add(nm.value.trim(), url.value.trim()); } }, nm, url, h('button', { class: 'btn', type: 'submit', text: 'Add' })),
        wmsg, sug, h('h2', { text: 'Desktop apps' }), h('p', { class: 'note', text: 'Installed from the official sources in a terminal window. You will be asked for your password.' }));
      function drawWeb() {
        G.call('webapps.list').then(list => {
          const have = new Set(list.map(w => w.name.toLowerCase()));
          mine.replaceChildren(...list.map(w => h('div', { class: 'pinrow' }, appImg(w), h('span', null, w.name, h('small', { class: 'note', style: 'display:block', text: w.url })),
            h('button', { class: 'ibtn', 'aria-label': 'Remove ' + w.name, title: 'Remove', onclick: () => confirmDialog({ title: 'Remove ' + w.name + '?', body: 'It leaves the launcher and the dock. You can add it again any time.', ok: 'Remove', danger: true })
              .then(yes => yes && G.call('webapps.remove', { key: w.key }).then(() => { toast(w.name + ' removed'); drawWeb(); })) }, icon('x')))));
          sug.replaceChildren(...SUGGEST.filter(([n]) => !have.has(n.toLowerCase())).map(([n, u]) => h('button', { class: 'chip', title: u, onclick: () => add(n, u) }, '+ ' + n)));
        });
      }
      drawWeb();
      const box = h('div'); main.append(box);
      const APPS = [['discord', 'Discord', 'Official .deb from discord.com', ['discord.desktop']],
        ['vscode', 'VS Code', 'Microsoft apt repository, updates with apt', ['code.desktop']],
        ['spotify', 'Spotify', 'Flathub (Flatpak)', ['com.spotify.Client.desktop', 'spotify.desktop']]];
      const draw = () => G.call('apps.all').then(apps => {
        const have = new Set(apps.map(a => a.key));
        box.replaceChildren(...APPS.map(([id, name, src, keys]) => h('div', { class: 'getrow' }, h('div', null, name, h('small', { text: src })),
          keys.some(k => have.has(k)) ? h('span', { class: 'okc' }, icon('check'), 'Installed')
            : h('button', { class: 'btn', onclick: () => G.call('apps.install', { name: id }) }, icon('dl'), 'Install'))));
        if (G.S.live) box.append(h('p', { class: 'note', style: 'margin-top:10px', text: 'You are running the live system: anything installed now is gone after a restart. Install Grimm OS first.' }));
      });
      syncs = []; draw(); G.on('apps', () => { if (cur === 'apps') draw(); });
    },
    about() {
      syncs = [];
      head('About', '');
      G.call('about').then(a => {
        main.append(h('dl', { class: 'kv' }, ...[['System', a.os], ['Version', a.version], ['Kernel', a.kernel], ['Processor', a.cpu], ['CPU threads', a.cores],
          ['Memory', fmtBytes(a.memKb)], ['Disk (/)', fmtBytes(a.diskKb)], ['Computer name', a.host], ['Session', a.live ? 'Live (not installed)' : 'Installed']].concat(a.batHealth ? [['Battery health', batHealthText(a.batHealth)]] : [])
          .flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: String(v) })])),
          h('h2', { text: 'Shell' }), h('button', { class: 'btn ghost', text: 'Restart the Grimm shell', onclick: () => G.call('shell.reload') }),
          h('p', { class: 'note', style: 'margin-top:6px', text: 'Reloads the desktop, launcher and dock. Your open apps keep running.' }),
          h('h2', { text: 'Licence' }),
          h('p', { class: 'note', text: '© 2026 Sanskar Tiwari (Grimm). Grimm OS is free software under the GNU GPL, version 3 or later: you may use, change and share it. The names Grimm OS and Rune and the Grimm logo are trademarks. Built on Debian and the Linux kernel; each Debian package keeps its own licence. Details: /usr/share/doc/grimm-desktop/copyright' }));
      });
    },
  };
  if (!embed) go(cur);
  return go;
}

/* ---------- Welcome (first login) ---------- */
function welcome(st) {
  const STEPS = [['hello', 'Hello'], ['look', 'Make it yours'], ['wifi', 'Get online'], ['move', 'Move in'], ['apps', 'Web apps'], ['done', 'Ready']];
  const rail = h('aside', null, h('div', { class: 'brand', text: 'GRIMM OS' }));
  const body = h('div', { class: 'wbody' }), emb = h('main');
  const back = h('button', { class: 'btn ghost', text: 'Back' }), next = h('button', { class: 'btn' }), skip = h('button', { class: 'btn ghost', text: 'Skip setup' });
  root.append(h('div', { class: 'wel' }, rail, h('section', null, body, h('footer', null, skip, h('span', { class: 'sp' }), back, next))));
  const go = settings(emb);
  const name = (st.user || '').split(' ')[0];
  const finish = () => G.call('welcome.done');
  const stepEls = STEPS.map(([id, label], i) => { const b = h('button', { class: 'step', onclick: () => show(i) }, h('i', { text: i + 1 }), label); rail.append(b); return b; });
  let at = 0;
  function show(i) {
    at = i; const id = STEPS[i][0];
    stepEls.forEach((b, j) => { b.classList.toggle('on', j === i); b.classList.toggle('done', j < i); b.firstChild.textContent = j < i ? '✓' : j + 1; });
    back.hidden = i === 0; skip.hidden = i === STEPS.length - 1;
    next.textContent = i === 0 ? 'Set it up' : i === STEPS.length - 1 ? 'Start using Grimm OS' : 'Next';
    body.scrollTop = 0;
    if (id === 'hello') {
      body.replaceChildren(h('div', { class: 'hero g-stagger' },
        h('div', { class: 'banner', style: 'background-image:' + wallBg() }, h('b', { text: 'GRIMM OS' })),
        h('h1', { text: 'Welcome' + (name ? ', ' + name : '') + '.' }),
        h('p', { class: 'note', style: 'font-size:14px', text: 'A few quick steps and this computer is set up the way you like it. Everything here can be changed later in Grimm Settings.' }),
        h('div', { class: 'feats g-stagger' },
          h('div', { class: 'feat' }, icon('bolt'), h('b', { text: 'Fast' }), 'Built for 4 GB laptops. The desktop idles at under 1% CPU.'),
          h('div', { class: 'feat' }, icon('moon'), h('b', { text: 'Calm' }), 'Nothing runs that you did not ask for. No ads, no nagging.'),
          h('div', { class: 'feat' }, icon('spark'), h('b', { text: 'Yours' }), 'Colours that follow your wallpaper, and your files from your old computer.'))));
    } else if (id === 'done') {
      const K = [['Super + Space', 'Launcher: apps, settings, sums, > commands'], ['Super + D', 'Dashboard: Wi-Fi, sound, brightness, power'], ['Super + N', 'Do Not Disturb'],
        ['Super + ← / →', 'Snap a window to half the screen'], ['Super + 1 2 3 4', 'Snap to a quarter'], ['Print', 'Screenshot (Shift + Print for an area)'], ['Ctrl + Shift + Esc', 'System Monitor']];
      body.replaceChildren(h('div', { class: 'hero g-stagger' }, h('h1', { text: 'You are all set.' }),
        h('p', { class: 'note', style: 'font-size:14px;margin-bottom:16px', text: 'A few keys worth knowing:' }),
        h('dl', { class: 'kbd' }, K.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])),
        G.S.live ? h('div', { class: 'btnrow', style: 'margin-top:20px' }, h('button', { class: 'btn', onclick: () => G.call('apps.launch', { key: 'grimm-installer.desktop' }) }, icon('dl'), 'Install Grimm OS on this computer'),
          h('p', { class: 'note', text: 'You are trying Grimm OS from a USB stick. Nothing is saved until you install it.' })) : null));
    } else { body.replaceChildren(emb); go(id); }
  }
  next.onclick = () => at === STEPS.length - 1 ? finish() : show(at + 1);
  back.onclick = () => show(Math.max(0, at - 1));
  skip.onclick = finish;
  show(0);
}

G.call('hello').then(st => {
  G.S = st.settings; applyLook(st.settings);
  if (APP === 'welcome') { welcome(st); return; }
  ({ notes, calc, monitor, settings })[APP]();
});
