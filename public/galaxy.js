/* Couper AI background: a web of small moving stars on the off-white page (couperai.com look).
   Small navy/teal dots drift slowly and twinkle, with a light depth shift on mouse move.
   Pauses when the tab is hidden; still for reduced motion. Also runs scroll reveal for [data-reveal]. */
(() => {
  if (window.__couperGalaxy) return; window.__couperGalaxy = 1;
  document.documentElement.classList.add('fx-js');
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cv = document.createElement('canvas');
  cv.className = 'fx-galaxy'; cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:0;pointer-events:none';
  document.body.prepend(cv);
  const ctx = cv.getContext('2d');
  const COLS = ['20,33,61', '11,110,110', '43,108,176'];
  let hasMouse = false, W = 0, H = 0, stars = [], mx = 0.5, my = 0.5, sx = 0.5, sy = 0.5;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(90, (W * H) / 14000));
    stars = Array.from({ length: n }, () => ({
      x: Math.random() * W, y: Math.random() * H,
      z: 0.3 + Math.random() * 0.9,                 // depth: nearer stars are bigger and faster
      r: 0.6 + Math.random() * 1.2,
      c: COLS[Math.floor(Math.random() * COLS.length)],
      tw: Math.random() * Math.PI * 2, sp: 0.5 + Math.random() * 1.5,
    }));
    if (reduce) draw(0);
  }

  function draw(t) {
    ctx.clearRect(0, 0, W, H);
    sx += (mx - sx) * 0.05; sy += (my - sy) * 0.05;
    const ox = (sx - 0.5) * 24, oy = (sy - 0.5) * 24;
    // web of thin lines between nearby stars (and to the cursor)
    const pts = stars.map(s => [s.x + ox * s.z, s.y + oy * s.z]);
    const cx = mx * W, cy = my * H, LINK = 120;
    ctx.lineWidth = 0.7;
    // lines grouped into 4 strengths, one stroke per group (a stroke per line was too slow on big screens)
    const groups = [[], [], [], []], L2 = LINK * LINK;
    for (let i = 0; i < pts.length; i++) {
      const x1 = pts[i][0], y1 = pts[i][1];
      for (let j = i + 1; j < pts.length; j++) {
        const dx = x1 - pts[j][0], dy = y1 - pts[j][1], d2 = dx * dx + dy * dy;
        if (d2 < L2) groups[Math.min(3, Math.floor(Math.sqrt(d2) / LINK * 4))].push(x1, y1, pts[j][0], pts[j][1]);
      }
    }
    groups.forEach((g, k) => {
      if (!g.length) return;
      ctx.strokeStyle = `rgba(11,110,110,${(0.16 * (1 - (k + 0.5) / 4)).toFixed(3)})`; ctx.beginPath();
      for (let q = 0; q < g.length; q += 4) { ctx.moveTo(g[q], g[q + 1]); ctx.lineTo(g[q + 2], g[q + 3]); }
      ctx.stroke();
    });
    if (hasMouse) {
      ctx.strokeStyle = 'rgba(16,185,129,0.22)'; ctx.beginPath();
      for (const [x1, y1] of pts) { const dx = x1 - cx, dy = y1 - cy; if (dx * dx + dy * dy < 170 * 170) { ctx.moveTo(x1, y1); ctx.lineTo(cx, cy); } }
      ctx.stroke();
    }
    for (const s of stars) {
      if (!reduce) {
        s.y -= 0.18 * s.z; s.x += 0.06 * s.z;       // slow upward drift
        if (s.y < -4) { s.y = H + 4; s.x = Math.random() * W; }
        if (s.x > W + 4) s.x = -4;
      }
      const a = (0.18 + 0.4 * (0.5 + 0.5 * Math.sin(s.tw + t / 1000 * s.sp))) * s.z;
      const x = s.x + ox * s.z, y = s.y + oy * s.z;
      ctx.fillStyle = `rgba(${s.c},${a})`;
      ctx.beginPath(); ctx.arc(x, y, s.r * s.z, 0, Math.PI * 2); ctx.fill();
      if (s.r * s.z > 1.4) {                        // a soft cross on the brightest stars
        ctx.strokeStyle = `rgba(${s.c},${a * 0.35})`; ctx.lineWidth = 0.6;
        ctx.beginPath(); ctx.moveTo(x - 4, y); ctx.lineTo(x + 4, y); ctx.moveTo(x, y - 4); ctx.lineTo(x, y + 4); ctx.stroke();
      }
    }
  }

  const t0 = performance.now(); let last = 0, running = false;
  function loop(now) {
    if (document.hidden) { running = false; return; }
    running = true;
    if (now - last > 40) { last = now; draw(now - t0); }
    requestAnimationFrame(loop);
  }
  const start = () => { if (!running && !reduce && !document.hidden) { running = true; requestAnimationFrame(loop); } };
  let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(resize, 150); });
  addEventListener('pointermove', e => { hasMouse = true; mx = e.clientX / W; my = e.clientY / H; }, { passive: true });
  document.addEventListener('visibilitychange', start);
  resize();
  if (reduce) draw(0); else start();

  // scroll reveal for [data-reveal]
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('fx-shown'); io.unobserve(e.target); } }), { threshold: 0.12 }) : null;
  const watch = () => document.querySelectorAll('[data-reveal]:not(.fx-watch)').forEach(el => { el.classList.add('fx-watch'); if (io && !reduce) io.observe(el); else el.classList.add('fx-shown'); });
  let wq = false;
  watch(); new MutationObserver(() => { if (wq) return; wq = true; requestAnimationFrame(() => { wq = false; watch(); }); }).observe(document.body, { childList: true, subtree: true });
})();
