/* Couper AI space scene: real-colour galaxy (milky way, nebula, twinkling stars, shooting stars),
   a glowing sun, a rotating Earth carrying the Couper AI logo, and a moon orbiting it.
   One fixed <canvas> behind the page. ~40 fps, pauses when the tab is hidden, one still frame for reduced motion.
   Also runs scroll reveal for [data-reveal]. */
(() => {
  if (window.__couperGalaxy) return; window.__couperGalaxy = 1;
  document.documentElement.classList.add('fx-js');
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cv = document.createElement('canvas');
  cv.className = 'fx-galaxy'; cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:0;pointer-events:none;background:#f6f7f9';
  document.body.prepend(cv);
  const ctx = cv.getContext('2d');
  const TAU = Math.PI * 2;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

  // ---------- static textures (made once) ----------
  const logo = new Image(); logo.src = '/brand/couper-ai-mark-white.png';
  const TW = 512, TH = 256;
  const land = mk(TW, TH), clouds = mk(TW, TH), moonTex = mk(128, 128);
  (function paintEarth() {
    const g = land.getContext('2d');
    const oc = g.createLinearGradient(0, 0, 0, TH);
    oc.addColorStop(0, '#0b3a6e'); oc.addColorStop(0.5, '#1162a8'); oc.addColorStop(1, '#0b3a6e');
    g.fillStyle = oc; g.fillRect(0, 0, TW, TH);
    seed = 11;
    const conts = [[0.12, 0.35, 70], [0.2, 0.62, 55], [0.48, 0.32, 85], [0.52, 0.6, 60], [0.72, 0.38, 90], [0.83, 0.68, 45], [0.33, 0.5, 30]];
    for (const [cx, cy, size] of conts) {
      for (let i = 0; i < 70; i++) {
        const a = rnd() * TAU, d = Math.pow(rnd(), 0.7) * size;
        const x = cx * TW + Math.cos(a) * d * 1.3, y = cy * TH + Math.sin(a) * d * 0.7, r = 6 + rnd() * 16;
        const col = rnd() < 0.3 ? '#8a7a4a' : rnd() < 0.5 ? '#2f7d43' : '#3f8f4e';
        for (const ox of [0, -TW, TW]) { g.fillStyle = col; g.beginPath(); g.arc(x + ox, y, r, 0, TAU); g.fill(); }
      }
    }
    g.fillStyle = 'rgba(235,245,255,.9)'; g.fillRect(0, 0, TW, 10); g.fillRect(0, TH - 12, TW, 12); // ice caps
    const c = clouds.getContext('2d');
    seed = 29;
    for (let i = 0; i < 160; i++) {
      const x = rnd() * TW, y = 20 + rnd() * (TH - 40), rx = 10 + rnd() * 34, ry = 3 + rnd() * 8;
      for (const ox of [0, -TW, TW]) { c.fillStyle = `rgba(255,255,255,${0.18 + rnd() * 0.35})`; c.beginPath(); c.ellipse(x + ox, y, rx, ry, 0, 0, TAU); c.fill(); }
    }
    const m = moonTex.getContext('2d');
    const mg = m.createRadialGradient(50, 45, 5, 64, 64, 64); mg.addColorStop(0, '#e9e7e2'); mg.addColorStop(1, '#9d9a94');
    m.fillStyle = mg; m.beginPath(); m.arc(64, 64, 64, 0, TAU); m.fill();
    seed = 5;
    for (let i = 0; i < 26; i++) { const x = 15 + rnd() * 98, y = 15 + rnd() * 98, r = 2 + rnd() * 9; m.fillStyle = 'rgba(110,106,100,.35)'; m.beginPath(); m.arc(x, y, r, 0, TAU); m.fill(); m.strokeStyle = 'rgba(255,255,255,.18)'; m.lineWidth = 1; m.beginPath(); m.arc(x - 0.6, y - 0.6, r, Math.PI, 1.6 * Math.PI); m.stroke(); }
  })();

  // ---------- sky layer (re-made on resize) ----------
  let sx0 = 0.5, sy0 = 0.5, W = 0, H = 0, dpr = 1, sky = null, stars = [], shoot = null, mx = 0.5, my = 0.5, scrollY0 = 0;
  function paintSky() {
    sky = mk(Math.round(W * dpr), Math.round(H * dpr));
    const g = sky.getContext('2d'); g.scale(dpr, dpr);
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#fbfbf8'); bg.addColorStop(0.5, '#f6f7f9'); bg.addColorStop(1, '#f1f4f8');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    const neb = [[0.2, 0.25, 0.5, '62,196,186', 0.10], [0.8, 0.6, 0.5, '43,108,176', 0.08], [0.55, 0.1, 0.4, '150,120,220', 0.07], [0.1, 0.9, 0.4, '11,110,110', 0.06]];
    for (const [x, y, r, c, al] of neb) {
      const R = Math.max(W, H) * r, gr = g.createRadialGradient(x * W, y * H, 0, x * W, y * H, R);
      gr.addColorStop(0, `rgba(${c},${al})`); gr.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
    }
    g.save(); g.translate(W / 2, H / 2); g.rotate(-0.42);
    const L = Math.hypot(W, H), band = Math.min(W, H) * 0.2;
    seed = 99;
    const n = Math.round((W * H) / 1400);
    for (let i = 0; i < n; i++) {
      const x = (rnd() - 0.5) * L, gy = (rnd() + rnd() + rnd() - 1.5) / 1.5 * band;
      g.fillStyle = `rgba(${rnd() < 0.3 ? '11,110,110' : '20,33,61'},${0.05 + rnd() * 0.12})`; g.fillRect(x, gy, 1, 1);
    }
    g.restore();
  }
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = innerWidth; H = innerHeight; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintSky();
    seed = 3;
    const n = Math.round(Math.min(220, (W * H) / 6000));
    const cols = ['20,33,61', '11,110,110', '43,108,176', '62,150,190'];
    stars = Array.from({ length: n }, () => ({ x: rnd() * W, y: rnd() * H, z: 0.3 + rnd() * 0.9, r: 0.5 + rnd() * 1.5, c: cols[Math.floor(rnd() * 4)], tw: rnd() * TAU, sp: 0.6 + rnd() * 1.6 }));
    if (reduce) draw(0);
  }

  // ---------- scene geometry ----------
  function layout() {
    const small = W < 760;
    const r = Math.max(70, Math.min(small ? 120 : 230, Math.min(W, H) * (small ? 0.22 : 0.26)));
    sx0 += (mx - sx0) * 0.06; sy0 += (my - sy0) * 0.06;
    const px = (sx0 - 0.5) * 70, py = (sy0 - 0.5) * 45 - Math.min(scrollY0, 2000) * 0.04;
    return {
      sun: { x: W * (small ? 0.06 : 0.04) - px * 0.35, y: H * (small ? 0.06 : 0.09) - py * 0.35, r: Math.max(24, Math.min(W, H) * 0.045) },
      earth: { x: W * (small ? 0.78 : 0.84) + px, y: H * (small ? 0.86 : 0.74) + py, r },
    };
  }
  function drawSun(s, t) {
    const pulse = 1 + 0.06 * Math.sin(t / 900);
    const halo = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r * 7 * pulse);
    halo.addColorStop(0, 'rgba(255,190,90,.45)'); halo.addColorStop(0.25, 'rgba(255,170,70,.14)'); halo.addColorStop(1, 'rgba(255,120,60,0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 7 * pulse, 0, TAU); ctx.fill();
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(t / 20000);
    for (let i = 0; i < 12; i++) {
      ctx.rotate(TAU / 12);
      const len = s.r * (2.2 + (i % 3) * 0.6) * pulse;
      const rg = ctx.createLinearGradient(0, 0, len, 0); rg.addColorStop(0, 'rgba(255,170,60,.30)'); rg.addColorStop(1, 'rgba(255,170,60,0)');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.moveTo(0, -s.r * 0.18); ctx.lineTo(len, 0); ctx.lineTo(0, s.r * 0.18); ctx.fill();
    }
    ctx.restore();
    const core = ctx.createRadialGradient(s.x - s.r * 0.3, s.y - s.r * 0.3, 0, s.x, s.y, s.r);
    core.addColorStop(0, '#fffbe8'); core.addColorStop(0.6, '#ffd27a'); core.addColorStop(1, '#ff9d3c');
    ctx.fillStyle = core; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.fill();
  }
  // flat texture (land + moving clouds), twice as wide so a half-turn can be sampled without wrapping
  const comp = mk(TW * 2, TH), cc = comp.getContext('2d');
  function compose(t) {
    const sl = (t / 120) % TW, sc = (t / 80) % TW;
    cc.drawImage(land, -sl, 0); cc.drawImage(land, TW - sl, 0); cc.drawImage(land, 2 * TW - sl, 0);
    cc.drawImage(clouds, -sc, 0); cc.drawImage(clouds, TW - sc, 0); cc.drawImage(clouds, 2 * TW - sc, 0);
  }
  function sphereMap(cx, cy, r) {
    // one 1-px column per screen column, no overlap (no stripes)
    const R = Math.round(r), x0 = Math.round(cx) - R;
    for (let c = 0; c < 2 * R; c++) {
      const n0 = (c - R) / R, n1 = (c + 1 - R) / R, nm = (n0 + n1) / 2;
      const h = Math.sqrt(Math.max(0, 1 - nm * nm)) * R;
      if (h < 0.5) continue;
      const u0 = (Math.asin(n0) / Math.PI + 0.5) * TW, u1 = (Math.asin(Math.min(1, n1)) / Math.PI + 0.5) * TW;
      ctx.drawImage(comp, u0, 0, Math.max(0.5, u1 - u0), TH, x0 + c, cy - h, 1, h * 2);
    }
  }
  function drawEarth(e, s, t) {
    const { x, y, r } = e;
    // atmosphere glow
    const atm = ctx.createRadialGradient(x, y, r * 0.9, x, y, r * 1.35);
    atm.addColorStop(0, 'rgba(60,150,230,.35)'); atm.addColorStop(0.4, 'rgba(62,196,186,.12)'); atm.addColorStop(1, 'rgba(60,120,255,0)');
    ctx.fillStyle = atm; ctx.beginPath(); ctx.arc(x, y, r * 1.35, 0, TAU); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.clip();
    compose(t); sphereMap(x, y, r);
    // day/night shading from the sun's direction
    const a = Math.atan2(s.y - y, s.x - x), lx = x + Math.cos(a) * r * 0.55, ly = y + Math.sin(a) * r * 0.55;
    const sh = ctx.createRadialGradient(lx, ly, r * 0.1, x, y, r * 1.15);
    sh.addColorStop(0, 'rgba(255,255,255,.12)'); sh.addColorStop(0.45, 'rgba(0,5,20,0)'); sh.addColorStop(0.8, 'rgba(0,5,20,.55)'); sh.addColorStop(1, 'rgba(0,3,12,.9)');
    ctx.fillStyle = sh; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.restore();
    ctx.strokeStyle = 'rgba(140,210,255,.55)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x, y, r, a - 1.3, a + 1.3); ctx.stroke();
    // Couper AI on the Earth
    const glow = 0.75 + 0.25 * Math.sin(t / 1200);
    ctx.save(); ctx.shadowColor = `rgba(62,196,186,${0.9 * glow})`; ctx.shadowBlur = r * 0.18;
    if (logo.complete && logo.naturalWidth) { const lw = r * 0.62, lh = lw * logo.naturalHeight / logo.naturalWidth; ctx.globalAlpha = 0.95; ctx.drawImage(logo, x - lw / 2, y - lh * 0.75, lw, lh); }
    ctx.globalAlpha = 1; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(r * 0.2)}px 'Public Sans',system-ui,sans-serif`;
    ctx.fillText('COUPER AI', x, y + r * 0.38);
    ctx.restore();
  }
  function moonPos(e, t) {
    const ang = t / 5200, tilt = -0.28;
    const ox = Math.cos(ang) * e.r * 1.75, oy = Math.sin(ang) * e.r * 0.42;
    return { x: e.x + ox * Math.cos(tilt) - oy * Math.sin(tilt), y: e.y + ox * Math.sin(tilt) + oy * Math.cos(tilt), r: e.r * 0.2, front: Math.sin(ang) > 0 };
  }
  function drawOrbit(e) {
    ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(-0.28); ctx.strokeStyle = 'rgba(20,33,61,.18)'; ctx.lineWidth = 1; ctx.setLineDash([3, 6]);
    ctx.beginPath(); ctx.ellipse(0, 0, e.r * 1.75, e.r * 0.42, 0, 0, TAU); ctx.stroke(); ctx.restore();
  }
  function drawMoon(m, s) {
    ctx.drawImage(moonTex, m.x - m.r, m.y - m.r, m.r * 2, m.r * 2);
    const a = Math.atan2(s.y - m.y, s.x - m.x);
    const sh = ctx.createLinearGradient(m.x + Math.cos(a) * m.r, m.y + Math.sin(a) * m.r, m.x - Math.cos(a) * m.r, m.y - Math.sin(a) * m.r);
    sh.addColorStop(0, 'rgba(0,0,10,0)'); sh.addColorStop(0.55, 'rgba(0,0,10,.25)'); sh.addColorStop(1, 'rgba(0,0,10,.85)');
    ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(m.x, m.y, m.r + 0.5, 0, TAU); ctx.fill();
  }

  // small planets on big orbits around the sun (solar system feel)
  const PLANETS = [{ k: 0.42, sp: 1 / 9000, r: 9, c1: '#f0a27a', c2: '#b4532a', ring: false, ph: 0.6 }, { k: 0.66, sp: 1 / 15000, r: 14, c1: '#f3dca0', c2: '#b8935a', ring: true, ph: 2.2 }, { k: 0.9, sp: 1 / 24000, r: 7, c1: '#9ec9f0', c2: '#3b6ea8', ring: false, ph: 4.1 }];
  function drawPlanets(sun, t) {
    const D = Math.hypot(W, H);
    for (const p of PLANETS) {
      const a = D * p.k, b = a * 0.42, ang = p.ph + t * p.sp;
      ctx.save(); ctx.translate(sun.x, sun.y); ctx.rotate(0.5);
      ctx.strokeStyle = 'rgba(20,33,61,.10)'; ctx.setLineDash([2, 7]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(0, 0, a, b, 0, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      const x = Math.cos(ang) * a, y = Math.sin(ang) * b;
      const gr = ctx.createRadialGradient(x - p.r * 0.4, y - p.r * 0.4, 1, x, y, p.r);
      gr.addColorStop(0, p.c1); gr.addColorStop(1, p.c2);
      if (p.ring) { ctx.strokeStyle = 'rgba(184,147,90,.55)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(x, y, p.r * 2, p.r * 0.6, -0.5, 0, TAU); ctx.stroke(); }
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, p.r, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }
  function drawGlow() {
    const x = mx * W, y = my * H, R = 220;
    const g = ctx.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, 'rgba(62,196,186,.12)'); g.addColorStop(1, 'rgba(62,196,186,0)');
    ctx.fillStyle = g; ctx.fillRect(x - R, y - R, R * 2, R * 2);
  }

  // ---------- frame ----------
  function draw(t) {
    ctx.drawImage(sky, 0, 0, W, H);
    const ox = (mx - 0.5) * 18, oy = (my - 0.5) * 18;
    for (const st of stars) {
      if (!reduce) { st.x += 0.02 * st.z; if (st.x > W + 4) st.x = -4; }
      const al = 0.15 + 0.45 * (0.5 + 0.5 * Math.sin(st.tw + t / 1000 * st.sp));
      const sx = st.x + ox * st.z, sy = st.y + oy * st.z;
      ctx.fillStyle = `rgba(${st.c},${al})`; ctx.beginPath(); ctx.arc(sx, sy, st.r * st.z, 0, TAU); ctx.fill();
      if (st.r > 1.6) { ctx.strokeStyle = `rgba(${st.c},${al * 0.4})`; ctx.lineWidth = 0.6; ctx.beginPath(); ctx.moveTo(sx - 5, sy); ctx.lineTo(sx + 5, sy); ctx.moveTo(sx, sy - 5); ctx.lineTo(sx, sy + 5); ctx.stroke(); }
    }
    if (!reduce) {
      if (!shoot && Math.random() < 0.006) shoot = { x: Math.random() * W * 0.8, y: Math.random() * H * 0.5, life: 0 };
      if (shoot) {
        const L = ++shoot.life, x = shoot.x + L * 11, y = shoot.y + L * 5;
        const g = ctx.createLinearGradient(x - 120, y - 55, x, y); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(11,110,110,.7)');
        ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x - 120, y - 55); ctx.lineTo(x, y); ctx.stroke();
        if (L > 40) shoot = null;
      }
    }
    if (!reduce) drawGlow();
    const { sun, earth } = layout();
    drawPlanets(sun, t);
    drawSun(sun, t);
    const moon = moonPos(earth, t);
    drawOrbit(earth);
    if (!moon.front) drawMoon(moon, sun);
    drawEarth(earth, sun, t);
    if (moon.front) drawMoon(moon, sun);
  }
  const t0 = performance.now(); let last = 0;
  function loop(now) {
    if (document.hidden) return;
    if (now - last > 24) { last = now; draw(now - t0); }
    requestAnimationFrame(loop);
  }
  addEventListener('resize', resize);
  addEventListener('scroll', () => { scrollY0 = scrollY; if (reduce) draw(0); }, { passive: true });
  addEventListener('pointermove', e => { mx = e.clientX / W; my = e.clientY / H; }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !reduce) requestAnimationFrame(loop); });
  logo.onload = () => { if (reduce) draw(0); };
  resize();
  if (reduce) draw(0); else requestAnimationFrame(loop);

  // scroll reveal for [data-reveal] (written content fades / rises in)
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('fx-shown'); io.unobserve(e.target); } }), { threshold: 0.12 }) : null;
  const watch = () => document.querySelectorAll('[data-reveal]:not(.fx-watch)').forEach(el => { el.classList.add('fx-watch'); if (io && !reduce) io.observe(el); else el.classList.add('fx-shown'); });
  watch(); new MutationObserver(watch).observe(document.body, { childList: true, subtree: true });
})();
