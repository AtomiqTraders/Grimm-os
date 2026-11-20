// Grimm OS website: reveal on scroll, the screenshot tour, the Rune demo and the card glow. No libraries.
document.documentElement.classList.add('js');

document.addEventListener('DOMContentLoaded', () => {
  const quiet = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // reveal sections as they scroll in (each once)
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add('in');
      if (e.target.classList.contains('term')) e.target.classList.add('play');
      seen.unobserve(e.target);
    }
  }, { threshold: 0.18, rootMargin: '0px 0px -40px 0px' });
  document.querySelectorAll('.reveal').forEach((el, i) => {
    el.style.transitionDelay = (el.closest('.bento, .steps, .stats, .qs') ? (i % 4) * 70 : 0) + 'ms';
    seen.observe(el);
  });

  // the tour: tabs swap the screenshot
  const shot = document.getElementById('shot');
  const cap = document.getElementById('cap');
  const tabs = [...document.querySelectorAll('.tabs [role="tab"]')];
  const pick = (btn) => {
    tabs.forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
    const src = 'img/' + btn.dataset.shot + '.webp';
    if (shot.getAttribute('src') === src) return;
    const next = new Image();
    next.onload = () => {
      shot.classList.add('swap');
      setTimeout(() => { shot.src = src; cap.textContent = btn.dataset.cap; shot.classList.remove('swap'); }, quiet ? 0 : 200);
    };
    next.src = src;
  };
  tabs.forEach((b, i) => {
    b.addEventListener('click', () => pick(b));
    b.addEventListener('keydown', (ev) => {
      const d = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      const t = tabs[(i + d + tabs.length) % tabs.length];
      t.focus(); pick(t);
    });
  });
  // warm the cache once the page has settled, so tab switches are instant
  addEventListener('load', () => setTimeout(() => tabs.forEach((b) => { new Image().src = 'img/' + b.dataset.shot + '.webp'; }), 1500));

  // cards: a border glow that follows the pointer
  if (!quiet) {
    document.querySelectorAll('.card').forEach((c) => c.addEventListener('pointermove', (ev) => {
      const r = c.getBoundingClientRect();
      c.style.setProperty('--mx', (ev.clientX - r.left) + 'px');
      c.style.setProperty('--my', (ev.clientY - r.top) + 'px');
    }));
  }
});
