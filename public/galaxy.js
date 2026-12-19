/* Couper AI "galaxy" background: twinkling stars, constellation lines, slow drift, soft nebula, rare shooting star.
   One <canvas> behind the page. Light theme colours (navy + teal). Pauses when the tab is hidden; off for reduced motion. */
(() => {
  if (window.__couperGalaxy) return; window.__couperGalaxy = 1;
  document.documentElement.classList.add('fx-js');
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cv = document.createElement('canvas');
  cv.className = 'fx-galaxy'; cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:0;pointer-events:none';
  document.body.prepend(cv);
  const ctx = cv.getContext('2d');
  const COLORS = ['20,33,61', '11,110,110', '62,196,186', '43,108,176'];
  let W = 0, H = 0, dpr = 1, stars = [], shoot = null, t0 = performance.now(), mx = 0.5, my = 0.5;
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(160, (W * H) / 9000));
    stars = Array.from({ length: n }, (_, i) => ({
      x: Math.random() * W, y: Math.random() * H, z: 0.3 + Math.random() * 0.9,
      r: 0.6 + Math.random() * 1.6, c: COLORS[i % 7 === 0 ? 1 : i % 5 === 0 ? 2 : i % 9 === 0 ? 3 : 0],
      tw: Math.random() * Math.PI * 2, sp: 0.6 + Math.random() * 1.4,
    }));
  }
  function nebula(t) {
    const blobs = [[0.18, 0.22, '62,196,186', 0.10], [0.82, 0.18, '43,108,176', 0.08], [0.6, 0.85, '11,110,110', 0.07]];
    for (const [bx, by, c, a] of blobs) {
      const x = (bx + Math.sin(t / 9000 + bx * 6) * 0.04) * W, y = (by + Math.cos(t / 11000 + by * 6) * 0.04) * H;
      const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(W, H) * 0.45);
      g.addColorStop(0, `rgba(${c},${a})`); g.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
  }
  function frame(now) {
    const t = now - t0;
    ctx.clearRect(0, 0, W, H);
    nebula(t);
    const ox = (mx - 0.5) * 24, oy = (my - 0.5) * 24;
    // constellation lines between near stars
    for (let i = 0; i < stars.length; i++) {
      const a = stars[i];
      if (!reduce) { a.x += 0.04 * a.z; a.y -= 0.015 * a.z; if (a.x > W + 5) a.x = -5; if (a.y < -5) a.y = H + 5; }
      for (let j = i + 1; j < stars.length; j++) {
        const b = stars[j], dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy;
        if (d2 < 9000) {
          ctx.strokeStyle = `rgba(20,33,61,${0.07 * (1 - d2 / 9000)})`; ctx.lineWidth = 0.7;
          ctx.beginPath(); ctx.moveTo(a.x + ox * a.z, a.y + oy * a.z); ctx.lineTo(b.x + ox * b.z, b.y + oy * b.z); ctx.stroke();
        }
      }
    }
    for (const s of stars) {
      const al = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(s.tw + t / 1000 * s.sp));
      ctx.fillStyle = `rgba(${s.c},${al})`;
      ctx.beginPath(); ctx.arc(s.x + ox * s.z, s.y + oy * s.z, s.r * s.z, 0, Math.PI * 2); ctx.fill();
      if (s.r > 1.9) { ctx.strokeStyle = `rgba(${s.c},${al * 0.35})`; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(s.x + ox * s.z - 4, s.y + oy * s.z); ctx.lineTo(s.x + ox * s.z + 4, s.y + oy * s.z); ctx.moveTo(s.x + ox * s.z, s.y + oy * s.z - 4); ctx.lineTo(s.x + ox * s.z, s.y + oy * s.z + 4); ctx.stroke(); }
    }
    // rare shooting star
    if (!reduce) {
      if (!shoot && Math.random() < 0.004) shoot = { x: Math.random() * W * 0.7, y: Math.random() * H * 0.4, life: 0 };
      if (shoot) {
        shoot.life += 1; const L = shoot.life, x = shoot.x + L * 9, y = shoot.y + L * 4;
        const g = ctx.createLinearGradient(x - 90, y - 40, x, y); g.addColorStop(0, 'rgba(11,110,110,0)'); g.addColorStop(1, 'rgba(11,110,110,.55)');
        ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x - 90, y - 40); ctx.lineTo(x, y); ctx.stroke();
        if (L > 45) shoot = null;
      }
    }
    if (!reduce && !document.hidden) requestAnimationFrame(frame);
  }
  addEventListener('resize', resize);
  addEventListener('pointermove', e => { mx = e.clientX / W; my = e.clientY / H; }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !reduce) requestAnimationFrame(frame); });
  resize(); requestAnimationFrame(frame);
  // scroll reveal for [data-reveal] (written content fades / rises in)
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('fx-shown'); io.unobserve(e.target); } }), { threshold: 0.12 }) : null;
  const watch = () => document.querySelectorAll('[data-reveal]:not(.fx-watch)').forEach(el => { el.classList.add('fx-watch'); if (io && !reduce) io.observe(el); else el.classList.add('fx-shown'); });
  watch(); new MutationObserver(watch).observe(document.body, { childList: true, subtree: true });
})();
