"use strict";
/* Grimm OS shell: shared helpers and the bridge to the system helper (grimm-shell.py). */
const NS = 'http://www.w3.org/2000/svg';
const $ = (s, r = document) => r.querySelector(s);
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (props) for (const k in props) {
    const v = props[k];
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) { if (c == null || c === false) continue; e.append(c.nodeType ? c : document.createTextNode(c)); }
  return e;
}

const ICONS = {
  g: '<path d="M19 6H9l-4 4v6l4 4h10v-7h-7"/>',
  grid: '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>',
  power: '<path d="M12 3v8M7 6.3a7 7 0 1 0 10 0"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  x: '<path d="M7 7l10 10M17 7L7 17"/>',
  pin: '<path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7"/>',
  up: '<path d="M12 19V6M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v13M6 13l6 6 6-6"/>',
  left: '<path d="M15 6l-6 6 6 6"/>',
  right: '<path d="M9 6l6 6-6 6"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  logout: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10"/>',
  restart: '<path d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4h4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
  wifi0: '<path d="M3 3l18 18M8.5 16.5a5 5 0 0 1 4-1.4M5 12.5a10 10 0 0 1 4.3-2.3M15 10.6a10 10 0 0 1 4 1.9M2 8.8a15 15 0 0 1 3.6-2.2M10.4 5.1A15 15 0 0 1 22 8.8"/><circle cx="12" cy="19.5" r=".8"/>',
  wired: '<rect x="8" y="3" width="8" height="6" rx="1"/><path d="M12 9v4M5 13h14M5 13v4M12 13v4M19 13v4"/><rect x="3" y="17" width="4" height="4" rx=".8"/><rect x="10" y="17" width="4" height="4" rx=".8"/><rect x="17" y="17" width="4" height="4" rx=".8"/>',
  vol: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  volLow: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/>',
  mute: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9.5l5 5M22 9.5l-5 5"/>',
  bat: '<rect x="3" y="7" width="16" height="10" rx="2"/><path d="M21 10.5v3"/>',
  bolt: '<path d="M12 6l-3 6h4l-2 6"/>',
  app: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9 12h6M12 9v6"/>',
  dl: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5"/>',
  wired2: '<path d="M7 7h10v7H7zM10 14v4h4v-4M12 3v4"/>',
  wifi: '<path d="M2 8.8a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r=".8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  bt: '<path d="M7 7l10 10-5 4V3l5 4L7 17"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0"/>',
  belloff: '<path d="M8.5 5.2A6 6 0 0 1 18 11v4M6 11v5l-2 2h13M10 20a2 2 0 0 0 4 0M3 3l18 18"/>',
  term: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 10l3 2-3 2M12 15h5"/>',
  eq: '<path d="M6 9h12M6 15h12"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  box: '<path d="M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  leaf: '<path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15M5 19l7-7"/>',
};
(function injectIcons() {
  const s = Object.entries(ICONS).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24">${v}</symbol>`).join('');
  document.addEventListener('DOMContentLoaded', () => document.body.insertAdjacentHTML('afterbegin',
    `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${s}</svg>`));
})();
function icon(name, cls) {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('class', 'ic' + (cls ? ' ' + cls : '')); s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS(NS, 'use'); u.setAttribute('href', '#i-' + name); s.append(u); return s;
}
/* Wi-Fi icon with 0-4 lit arcs */
function wifiIcon(level) {
  const s = document.createElementNS(NS, 'svg'); s.setAttribute('class', 'ic'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  const arcs = ['M2 8.8a15 15 0 0 1 20 0', 'M5 12.5a10 10 0 0 1 14 0', 'M8.5 16a5 5 0 0 1 7 0'];
  arcs.forEach((d, i) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); if (level < 3 - i) p.setAttribute('opacity', '.3'); s.append(p); });
  const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', '12'); c.setAttribute('cy', '19.5'); c.setAttribute('r', '1'); c.setAttribute('fill', 'currentColor'); s.append(c);
  return s;
}
/* App icon, or the app's first letter on an accent tile when it has none (never a bare placeholder) */
function letterIcon(it) {
  const name = (it && it.name || '?').replace(/^[^\p{L}\p{N}]+/u, '');
  return h('span', { class: 'ai lettr', 'aria-hidden': 'true', text: (name[0] || '?').toUpperCase() });
}
function appImg(it) {
  if (it && it.icon) { const i = h('img', { class: 'ai', src: it.icon, alt: '', draggable: 'false' }); i.onerror = () => i.replaceWith(letterIcon(it)); return i; }
  return letterIcon(it);
}
function fmtBytes(kb) {
  const gb = kb / 1048576; if (gb >= 1) return gb.toFixed(gb >= 10 ? 0 : 1) + ' GB';
  return Math.round(kb / 1024) + ' MB';
}
function fmtUptime(s) {
  const d = Math.floor(s / 86400), hh = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return (d ? d + 'd ' : '') + (d || hh ? hh + 'h ' : '') + m + 'm';
}
function sparkPoints(arr, max) {
  const n = arr.length; if (n < 2) return '';
  const hi = max || Math.max(...arr, 1);
  return arr.map((v, i) => (i * 100 / (n - 1)).toFixed(1) + ',' + (21 - Math.min(1, v / hi) * 19).toFixed(1)).join(' ');
}
function setMeter(el, pct) {
  el.style.transform = 'scaleX(' + Math.max(0, Math.min(1, pct / 100)) + ')';
  el.className = pct >= 90 ? 'max' : pct >= 75 ? 'hi' : '';
}
/* A row of buttons where one is chosen (power mode, night light) */
function segRow(title, desc, opts, get, set) {
  const bs = opts.map(([v, label]) => h('button', { 'data-v': v, onclick: () => set(v) }, label));
  const r = h('div', { class: 'row' }, h('div', null, title, desc ? h('small', { text: desc }) : null), h('div', { class: 'seg', role: 'group', 'aria-label': title }, bs));
  r.sync = () => bs.forEach(b => b.setAttribute('aria-pressed', String(get() === b.dataset.v))); r.sync(); return r;
}
/* Fire at most one request at a time while a slider moves, always ending on the last value */
function throttled(fn) {
  let busy = false, next = null;
  const go = v => { busy = true; Promise.resolve(fn(v)).catch(() => {}).finally(() => { busy = false; if (next !== null) { const n = next; next = null; go(n); } }); };
  return v => { if (busy) next = v; else go(v); };
}
/* Safe arithmetic for the launcher: + - * / ^, brackets, and % as "per cent". No eval. */
function evalMath(src) {
  const s = src.replace(/\s+/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/,/g, '');
  if (!/^[\d.+\-*/^%()]+$/.test(s) || !/\d/.test(s) || !/[+\-*/^%()]/.test(s.replace(/^-/, ''))) return null;
  let i = 0; const peek = () => s[i];
  const num = () => { const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i)); if (!m) throw 0; i += m[0].length; return parseFloat(m[0]); };
  const atom = () => { if (peek() === '(') { i++; const v = expr(); if (s[i++] !== ')') throw 0; return v; } return num(); };
  const post = () => { let v = atom(); while (peek() === '%') { i++; v /= 100; } return v; };
  const pow = () => { const b = post(); if (peek() === '^') { i++; return Math.pow(b, unary()); } return b; };
  const unary = () => { if (peek() === '-') { i++; return -unary(); } if (peek() === '+') { i++; return unary(); } return pow(); };
  const term = () => { let v = unary(); while (peek() === '*' || peek() === '/') { const o = s[i++]; const r = unary(); v = o === '*' ? v * r : v / r; } return v; };
  const expr = () => { let v = term(); while (peek() === '+' || peek() === '-') { const o = s[i++]; const r = term(); v = o === '+' ? v + r : v - r; } return v; };
  try { const v = expr(); return i === s.length && isFinite(v) ? parseFloat(v.toPrecision(12)) : null; } catch (e) { return null; }
}
function fmtAgo(s) {
  if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago'; return Math.floor(s / 86400) + ' d ago';
}
function swRow(title, desc, get, set) {
  const b = h('button', { class: 'sw', role: 'switch', 'aria-label': title, onclick: () => set(!get()) });
  const r = h('div', { class: 'row' }, h('div', null, title, desc ? h('small', { text: desc }) : null), b);
  r.sync = () => b.setAttribute('aria-checked', String(!!get())); r.sync(); return r;
}

/* ---------- bridge ---------- */
const G = (() => {
  const q = new URLSearchParams(location.search);
  const WIN = q.get('win') || 'desktop';
  let seq = 0; const pend = new Map(), ls = {};
  const native = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.grimm);
  window.__grimm = {
    reply(id, ok, data) { const p = pend.get(id); if (!p) return; pend.delete(id); ok ? p.res(data) : p.rej(new Error(data || 'Request failed')); },
    event(name, data) { (ls[name] || []).forEach(f => { try { f(data); } catch (e) { console.error(e); } }); },
  };
  return {
    win: WIN, q, native, S: null,
    call(cmd, args) {
      if (!native) return Promise.reject(new Error('Grimm shell host is not running'));
      return new Promise((res, rej) => {
        const id = ++seq; pend.set(id, { res, rej });
        window.webkit.messageHandlers.grimm.postMessage(JSON.stringify({ id, win: WIN, cmd, args: args || {} }));
      });
    },
    on(name, f) { (ls[name] || (ls[name] = [])).push(f); },
  };
})();
/* Accent colours you can pick on top of any theme, with the text colour that reads on each */
const ACCENT_INK = { '#8f6ff7': '#ffffff', '#4c8dff': '#ffffff', '#2ec4b6': '#03201c', '#3ddc97': '#04140c',
  '#ff9d3d': '#1a0c00', '#ff5d73': '#ffffff', '#ff4fa3': '#22000f' };
const THEMES = [['eclipse', 'Eclipse'], ['aurora', 'Aurora'], ['ember', 'Ember'], ['neon', 'Neon'], ['lake', 'Lake'], ['mist', 'Mist']];
function applyLook(s) {
  if (!s) return;
  const r = document.documentElement;
  if (r.dataset.skin !== s.skinNow) r.dataset.skin = s.skinNow;
  if (s.accent && ACCENT_INK[s.accent]) { r.style.setProperty('--accent', s.accent); r.style.setProperty('--accent-ink', ACCENT_INK[s.accent]); }
  else { r.style.removeProperty('--accent'); r.style.removeProperty('--accent-ink'); }
  document.body.classList.toggle('perf', !!s.perfNow);
  document.body.classList.toggle('calm', !!s.calm);
}
G.on('settings', s => { G.S = s; applyLook(s); });
document.addEventListener('contextmenu', e => { if (!e.target.closest('input,textarea')) e.preventDefault(); });
