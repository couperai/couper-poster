/* Couper Poster – side menu (☰) + motion helpers. Loaded after app.js; no libraries. */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const header = $('#app header');
  const tabs = $('#tabs');
  const right = $('#app header .right');
  if (!header || !tabs) return;
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- side drawer: tabs + language + logout move into it ----
  const burger = document.createElement('button');
  burger.className = 'fx-burger'; burger.type = 'button'; burger.setAttribute('aria-label', 'Menu'); burger.setAttribute('aria-expanded', 'false');
  burger.innerHTML = '<span></span><span></span><span></span>';
  header.insertBefore(burger, header.firstChild);

  const title = document.createElement('div');
  title.className = 'fx-title';
  header.insertBefore(title, right || null);

  const drawer = document.createElement('aside');
  drawer.className = 'fx-drawer'; drawer.setAttribute('aria-label', 'Menu');
  const head = document.createElement('div'); head.className = 'fx-drawer-head';
  head.innerHTML = '<span class="logo">P</span><b>Couper Poster</b>';
  const close = document.createElement('button'); close.type = 'button'; close.className = 'fx-close'; close.setAttribute('aria-label', 'Close'); close.textContent = '×';
  head.appendChild(close);
  drawer.appendChild(head);
  drawer.appendChild(tabs);                // same #tabs element – app.js keeps working (Pro tabs are added here too)
  if (right) { right.classList.add('fx-drawer-foot'); drawer.appendChild(right); }
  const shade = document.createElement('div'); shade.className = 'fx-shade';
  document.body.appendChild(shade); document.body.appendChild(drawer);

  const open = on => { document.body.classList.toggle('fx-open', on); burger.setAttribute('aria-expanded', String(on)); if (on) { const b = tabs.querySelector('button.on') || tabs.querySelector('button'); b && b.focus({ preventScroll: true }); } };
  burger.onclick = () => open(!document.body.classList.contains('fx-open'));
  close.onclick = () => open(false);
  shade.onclick = () => open(false);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') open(false); });
  tabs.addEventListener('click', e => { if (e.target.closest('button')) setTimeout(() => open(false), 120); });

  // header shows the open tab's name
  const syncTitle = () => { const b = tabs.querySelector('button.on'); title.textContent = b ? b.textContent.trim() : ''; title.dataset.tab = b ? b.dataset.tab : ''; title.classList.remove('fx-in'); void title.offsetWidth; title.classList.add('fx-in'); };
  new MutationObserver(syncTitle).observe(tabs, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true, characterData: true });
  syncTitle();


  // ---- brand background: giant "COUPER AI" watermark, orbit rings, rising particles ----
  const app = $('#app');
  if (app && !$('.fx-bg', app)) {
    const bg = document.createElement('div'); bg.className = 'fx-bg'; bg.setAttribute('aria-hidden', 'true');
    bg.innerHTML = '<div class="fx-ring"></div><div class="fx-ring r2"></div><div class="fx-mark">COUPER AI</div>';
    if (false) for (let i = 0; i < 18; i++) { // particles now drawn by galaxy.js
      const p = document.createElement('i'); p.className = 'fx-p' + (i % 3 === 1 ? ' b' : i % 3 === 2 ? ' v' : '');
      const size = 3 + (i * 7) % 6;
      p.style.cssText = `left:${(i * 53) % 100}%;width:${size}px;height:${size}px;animation-duration:${14 + (i * 5) % 12}s;animation-delay:${-(i * 1.7) % 20}s`;
      bg.appendChild(p);
    }
    app.insertBefore(bg, app.firstChild);
  }

  // ---- "Made by Couper Ai Technologies" branding ----
  const by = header.querySelector('.brand .mute');
  if (by) { by.textContent = 'by Couper Ai Technologies'; by.classList.add('fx-by'); }
  if (!$('.fx-badge')) {
    const a = document.createElement('a');
    a.className = 'fx-badge'; a.href = 'https://couperai.com'; a.target = '_blank'; a.rel = 'noopener';
    a.innerHTML = '<span class="logo">P</span><span><small>Made by</small><b>Couper Ai Technologies</b></span>';
    app.appendChild(a);
  }

  // ---- empty states ("Nothing" / "Kuch nahi") get a small radar animation ----
  const EMPTY = new Set(['Nothing', 'Kuch nahi']);
  const markEmpty = () => document.querySelectorAll('.tab:not(.hidden) p.mute:not(.fx-empty)').forEach(p => { if (EMPTY.has(p.textContent.trim())) p.classList.add('fx-empty'); });
  let emptyQueued = false;
  new MutationObserver(() => { if (emptyQueued) return; emptyQueued = true; requestAnimationFrame(() => { emptyQueued = false; markEmpty(); }); }).observe($('main'), { subtree: true, childList: true });
  markEmpty();

  // ---- numbers count up from 0 when a KPI card appears ----
  const fmt = new Intl.NumberFormat('en-IN');
  // The animation's own text changes must not restart it (that made numbers jump up and down and hung the page).
  function countUp(el) {
    if (el.__fxAnim) return;
    const raw = el.textContent.trim();
    if (el.dataset.fxDone === raw) return;
    const target = Number(raw.replace(/[,\s]/g, ''));
    if (!isFinite(target) || target === 0 || reduce) { el.dataset.fxDone = raw; return; }
    el.__fxAnim = true;
    let wrote = '';
    const t0 = performance.now(), dur = Math.min(1200, 400 + Math.log10(Math.abs(target) + 1) * 250);
    const step = t => {
      if (wrote && el.textContent !== wrote) { el.__fxAnim = false; el.dataset.fxDone = el.textContent.trim(); return; } // the app put a new value: keep it
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      if (p < 1) { wrote = fmt.format(Math.round(target * e)); el.textContent = wrote; requestAnimationFrame(step); }
      else { el.textContent = raw; el.dataset.fxDone = raw; el.__fxAnim = false; }
    };
    requestAnimationFrame(step);
  }
  let kpiQueued = false;
  new MutationObserver(() => {
    if (kpiQueued) return; kpiQueued = true;
    requestAnimationFrame(() => { kpiQueued = false; document.querySelectorAll('.tab:not(.hidden) .kpi .v').forEach(countUp); });
  }).observe($('main'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });

  // ---- soft spotlight that follows the mouse on cards ----
  if (!reduce) document.addEventListener('pointermove', e => {
    const c = e.target.closest && e.target.closest('.card');
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty('--mx', `${e.clientX - r.left}px`); c.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true });
})();
