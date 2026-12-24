/* Couper Poster dashboard – vanilla JS, no build step. */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let lang = localStorage.getItem('cp_lang') || 'hi';
  const t = k => (I18N[lang] && I18N[lang][k]) || I18N.en[k] || k;
  const safeHref = u => (/^https?:\/\//i.test(String(u || '')) ? esc(u) : '#');
  const fmtN = v => (v == null || v === '' ? '–' : Number(v).toLocaleString('en-IN'));
  const fmtT = ms => new Date(ms).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const toast = m => { const el = $('#toast'); el.textContent = m; el.classList.add('on'); setTimeout(() => el.classList.remove('on'), 2200); };

  async function api(method, url, body, raw) {
    const r = await fetch(url, { method, credentials: 'same-origin', headers: { 'X-Requested-With': 'couper-poster', ...(body && !raw ? { 'Content-Type': 'application/json' } : {}) }, body: raw ? body : body ? JSON.stringify(body) : undefined });
    if (r.status === 401) { showLogin(); throw new Error('login'); }
    const j = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
    if (!r.ok) throw new Error(j.error ? j.error + (j.details ? ' ' + JSON.stringify(j.details) : '') : r.status);
    return j;
  }
  const A = (m, u, b) => api(m, '/api/v1' + u, b);

  function applyI18n() { $$('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); }); document.documentElement.lang = lang === 'hi' ? 'hi' : 'en'; }

  // ---------- auth ----------
  function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault(); $('#loginErr').textContent = '';
    const f = new FormData(e.target);
    const r = await fetch('/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: f.get('username'), password: f.get('password') }) });
    if (!r.ok) { $('#loginErr').textContent = (await r.json()).error; return; }
    boot();
  });
  $('#logout').onclick = async () => { await fetch('/auth/logout', { method: 'POST' }); location.reload(); };
  $('#lang').value = lang;
  $('#lang').onchange = e => { lang = e.target.value; localStorage.setItem('cp_lang', lang); applyI18n(); render(current); };

  // ---------- tabs ----------
  let current = location.hash.replace('#', '').split('-')[0] || 'overview';
  $$('#tabs button').forEach(b => b.onclick = () => render(b.dataset.tab));
  function render(tab) {
    current = tab; location.hash = tab;
    $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    $$('.tab').forEach(s => s.classList.toggle('hidden', s.id !== 'tab-' + tab));
    (extraTabs[tab] || ({ overview, calendar, posts, stats, inbox, pro, settings })[tab] || overview)().catch(e => { if (e.message !== 'login') $('#tab-' + tab).innerHTML = `<p class="err">${esc(e.message)}</p>`; });
  }

  let health = null;
  const PLAT = { instagram: ['IG', 'Instagram'], facebook: ['FB', 'Facebook'], youtube: ['YT', 'YouTube'], linkedin: ['IN', 'LinkedIn'], gbp: ['GBP', 'Google Business'], pinterest: ['PIN', 'Pinterest'], threads: ['TH', 'Threads'], bluesky: ['BS', 'Bluesky'], telegram: ['TG', 'Telegram'], reddit: ['RD', 'Reddit'], quora: ['QA', 'Quora'] };
  const short = p => (PLAT[p] || [p])[0];
  function platBoxes(selected) {
    const has = (health && health.platforms) || {};
    $('#platBoxes').innerHTML = Object.keys(PLAT).map(p => `<label class="inline${has[p] ? '' : ' mute'}" title="${has[p] ? '' : esc(t('not_connected'))}"><input type="checkbox" name="p_${p}" ${selected.includes(p) ? 'checked' : ''}> ${PLAT[p][1]}${['reddit', 'quora'].includes(p) ? ' ✋' : ''}</label>`).join('');
  }
  async function boot() {
    const me = await (await fetch('/auth/me')).json();
    if (!me.user) return showLogin();
    $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
    applyI18n();
    health = await A('GET', '/health');
    const b = $('#modeBadge'); b.textContent = health.posting_enabled ? t('live') : t('dry_run'); b.className = 'badge ' + (health.posting_enabled ? 'live' : 'dry');
    features = await A('GET', '/features');
    if (features.pro) {
      $('#tabs button[data-tab="pro"]').remove();
      await new Promise(res => { const sc = document.createElement('script'); sc.src = '/pro/ui.js?v=' + encodeURIComponent(features.version); sc.onload = res; sc.onerror = res; document.body.appendChild(sc); });
      applyI18n();
    }
    const known = ['overview', 'calendar', 'posts', 'stats', 'inbox', 'settings', ...(features.pro ? Object.keys(extraTabs) : ['pro'])];
    if (!known.includes(current)) current = 'overview';
    render(current);
  }

  // ---------- overview ----------
  async function overview() {
    const el = $('#tab-overview');
    // workspace picker (Pro workspaces): the overview of one workspace – its posts, views and followers
    const wsList = (window.CP && window.CP.wsList) ? await window.CP.wsList().catch(() => []) : [];
    let acc = ''; try { acc = localStorage.getItem('cp_ov_acc') || ''; } catch { /* ignore */ }
    if (acc && !wsList.some(w => w.account_key === acc)) acc = '';
    const q = acc ? '&account=' + encodeURIComponent(acc) : '';
    const [o, pend] = await Promise.all([A('GET', '/stats/overview' + (acc ? '?account=' + encodeURIComponent(acc) : '')), A('GET', '/posts?status=pending_approval&limit=100' + q)]);
    const fol = o.followers.map(f => `<div class="card kpi"><div class="v">${fmtN(f.followers)}</div><div class="l">${t('followers')} · ${esc(f.platform)}</div></div>`).join('');
    const picker = wsList.length ? `<div class="card" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><label class="inline">🗂️ Workspace <select id="ovAcc"><option value="">All (sab milake)</option>${wsList.map(w => `<option value="${esc(w.account_key)}"${w.account_key === acc ? ' selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>${acc ? `<span class="mute">Sirf is workspace ke posts, views aur followers</span>` : ''}</div>` : '';
    el.innerHTML = picker + `
      <div class="cards">
        <div class="card kpi"><div class="v">${fmtN(o.posts_30d)}</div><div class="l">${t('posts_30d')}</div></div>
        <div class="card kpi"><div class="v">${fmtN(o.views_30d)}</div><div class="l">${t('views')}</div></div>
        <div class="card kpi"><div class="v">${fmtN(o.likes_30d)}</div><div class="l">${t('likes')}</div></div>
        <div class="card kpi"><div class="v">${fmtN(o.comments_30d)}</div><div class="l">${t('comments')}</div></div>
        <div class="card kpi"><div class="v">${fmtN(o.shares_30d)}</div><div class="l">${t('shares')}</div></div>
        ${fol}
      </div>
      <div class="card"><h3>⏳ ${t('pending')} (${pend.length})</h3>${pend.length ? `<button class="btn primary sm" id="apAll">${t('approve_all')}</button>` : ''}${postTable(pend)}</div>
      <div class="card"><h3>💡 ${t('hints')}</h3>${o.hints.length ? o.hints.map(h => `<div class="hint">${esc(h)}</div>`).join('') : `<p class="mute">${t('none')}</p>`}</div>
      <div class="card"><h3>📈 ${t('followers')}</h3>${growthSvg(o.growth)}</div>`;
    bindPostActions(el, overview);
    const ov = $('#ovAcc'); if (ov) ov.onchange = () => { try { localStorage.setItem('cp_ov_acc', ov.value); } catch { /* ignore */ } overview(); };
    const ap = $('#apAll'); if (ap) ap.onclick = async () => { if (!confirm(t('confirm_approve'))) return; await A('POST', '/posts/approve', { ids: pend.map(p => p.id) }); toast(t('done')); overview(); };
  }

  function growthSvg(rows) {
    if (!rows.length) return `<p class="mute">${t('none')}</p>`;
    // Legend chips above the chart (name + latest count), so labels never pile up on top of each other
    const W = 700, H = 170, PAD = 16, cols = { instagram: '#d6249f', facebook: '#1877f2', youtube: '#e62117', linkedin: '#0a66c2', pinterest: '#e60023', threads: '#444', bluesky: '#0085ff', telegram: '#229ed9', gbp: '#34a853' };
    const days = [...new Set(rows.map(r => r.day))].sort();
    const xAt = (d) => days.length < 2 ? W / 2 : PAD + days.indexOf(d) / (days.length - 1) * (W - 2 * PAD);
    const plats = Object.keys(cols).filter(p => rows.some(r => r.platform === p && r.followers != null));
    let legend = '<div class="legend" style="display:flex;flex-wrap:wrap;gap:8px 16px;margin:4px 0 10px">';
    let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="followers"><line x1="${PAD}" y1="${H - PAD}" x2="${W - PAD}" y2="${H - PAD}" stroke="currentColor" stroke-opacity=".15"/>`;
    plats.forEach((p, k) => {
      const pts = rows.filter(r => r.platform === p && r.followers != null).sort((a, b) => a.day < b.day ? -1 : 1);
      const vals = pts.map(r => +r.followers), mn = Math.min(...vals), mx = Math.max(...vals);
      const first = vals[0], last = vals[vals.length - 1], diff = last - first;
      // each platform on its own scale (follower counts differ a lot); a flat line sits on its own row so lines don't overlap
      const flatY = PAD + (k + 1) * (H - 2 * PAD) / (plats.length + 1);
      const y = (v) => mx === mn ? flatY : H - PAD - ((v - mn) / (mx - mn)) * (H - 2 * PAD);
      const xy = pts.map(r => [xAt(r.day), y(+r.followers)]);
      svg += xy.length > 1 ? `<polyline fill="none" stroke="${cols[p]}" stroke-width="2.5" stroke-linejoin="round" points="${xy.map(a => a.map(n => n.toFixed(1)).join(',')).join(' ')}"/>` : '';
      const e = xy[xy.length - 1]; svg += `<circle cx="${e[0].toFixed(1)}" cy="${e[1].toFixed(1)}" r="4" fill="${cols[p]}"/>`;
      const ch = diff === 0 || pts.length < 2 ? '' : ` <span style="color:${diff > 0 ? '#15803d' : '#991b1b'};font-weight:600">${diff > 0 ? '+' : ''}${fmtN(diff)}</span>`;
      legend += `<span style="display:inline-flex;align-items:center;gap:6px;font-size:14px"><i style="width:10px;height:10px;border-radius:50%;background:${cols[p]};display:inline-block"></i>${esc(p)} <b>${fmtN(last)}</b>${ch}</span>`;
    });
    svg += days.length > 1 ? `<text x="${PAD}" y="${H - 2}" font-size="11" fill="currentColor" opacity=".55">${esc(days[0])}</text><text x="${W - PAD}" y="${H - 2}" font-size="11" fill="currentColor" opacity=".55" text-anchor="end">${esc(days[days.length - 1])}</text>` : '';
    return legend + '</div>' + svg + '</svg>' + (days.length < 2 ? `<p class="mute" style="margin:6px 0 0">${t('none') === 'Kuch nahi' ? 'Graph kal se banega – roz ka data jud raha hai.' : 'The line appears from tomorrow – daily data is being collected.'}</p>` : '');
  }

  // ---------- posts ----------
  function postTable(list, withStats) {
    if (!list.length) return `<p class="mute">${t('none')}</p>`;
    return `<div class="scroll"><table><tr><th>${t('scheduled')}</th><th>ID</th><th>Type</th><th>${t('caption')}</th><th>${t('status')}</th><th></th></tr>` +
      list.map(p => `<tr id="post-${p.id}">
        <td>${fmtT(p.scheduled_at)}</td><td>${esc(p.ext_id || p.id)}</td><td>${esc(p.type)}</td>
        <td style="max-width:320px">${esc((p.caption || '').split('\n')[0].slice(0, 90))}</td>
        <td><span class="st ${p.status}">${esc(p.status)}</span><br>${p.targets.map(x => `<span class="st ${x.status}" title="${esc(x.error || '')}">${short(x.platform)}:${esc(x.status)}</span>${x.permalink ? ` <a href="${safeHref(x.permalink)}" target="_blank" rel="noopener">↗</a>` : ''}${x.status === 'failed' || x.status === 'dry_run' || x.status === 'skipped' ? ` <button class="btn sm" data-retry="${x.id}">${t('retry')}</button>` : ''}`).join(' ')}</td>
        <td class="row">
          ${p.status === 'pending_approval' ? `<button class="btn primary sm" data-approve="${p.id}">${t('approve')}</button>` : ''}
          ${['pending_approval', 'approved'].includes(p.status) ? `<button class="btn sm" data-edit="${p.id}">${t('edit')}</button><button class="btn sm" data-now="${p.id}">${t('publish_now')}</button><button class="btn sm danger" data-cancel="${p.id}">${t('cancel')}</button>` : ''}
          ${['done', 'partial'].includes(p.status) ? `<button class="btn sm" data-stats="${p.id}">${t('stats')}</button>` : ''}
        </td></tr>`).join('') + '</table></div>';
  }

  function bindPostActions(el, refresh) {
    el.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      try {
        if (b.dataset.approve) { if (!confirm(t('confirm_approve'))) return; await A('POST', `/posts/${b.dataset.approve}/approve`); }
        else if (b.dataset.cancel) { await A('POST', `/posts/${b.dataset.cancel}/cancel`); }
        else if (b.dataset.now) { if (!confirm(t('confirm_publish'))) return; await A('POST', `/posts/${b.dataset.now}/publish-now`); }
        else if (b.dataset.retry) { await A('POST', `/targets/${b.dataset.retry}/retry`); }
        else if (b.dataset.edit) { return openPost(await A('GET', `/posts/${b.dataset.edit}`)); }
        else if (b.dataset.stats) { const s = await A('GET', `/posts/${b.dataset.stats}/stats`); return alert(s.map(x => `${x.platform}: views ${fmtN(x.metrics.views)} · reach ${fmtN(x.metrics.reach)} · skip3s ${x.metrics.skip_rate_3s ?? '–'}% · avg ${x.metrics.avg_watch_sec ?? '–'}s · ret ${x.derived.retention_pct ?? '–'}% · hook ${x.derived.hook_score ?? '–'} · ❤ ${fmtN(x.metrics.likes)} 💬 ${fmtN(x.metrics.comments)} ↗ ${fmtN(x.metrics.shares)} 🔖 ${fmtN(x.metrics.saves)}`).join('\n')); }
        else return;
        toast(t('done')); refresh();
      } catch (err) { if (err.message !== 'login') alert(err.message); }
    };
  }

  async function posts() {
    const el = $('#tab-posts');
    const list = await A('GET', '/posts?limit=300');
    const up = list.filter(p => p.scheduled_at >= Date.now() - 3600000).sort((a, b) => a.scheduled_at - b.scheduled_at);
    const past = list.filter(p => p.scheduled_at < Date.now() - 3600000);
    el.innerHTML = `<div class="row" style="margin-bottom:10px"><button class="btn primary" id="newPost">+ ${t('new_post')}</button><button class="btn" id="syncNow">${t('sync_now')}</button></div>
      <div class="card"><h3>Upcoming</h3>${postTable(up)}</div><div class="card"><h3>History</h3>${postTable(past)}</div>`;
    $('#newPost').onclick = () => openPost();
    $('#syncNow').onclick = async () => { const r = await A('POST', '/jobs/sync'); toast(JSON.stringify(r)); posts(); };
    bindPostActions(el, posts);
  }

  // ---------- post dialog ----------
  const dlg = $('#postDlg'), pf = $('#postForm');
  const localInput = ms => { const d = new Date(ms - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
  function openPost(p) {
    pf.reset(); $('#postErr').textContent = '';
    pf.id.value = p ? p.id : '';
    editing = p;
    platBoxes(p ? p.targets.map(tg => tg.platform) : ['instagram', 'facebook', 'youtube']);
    ['li_caption', 'gbp_caption', 'gbp_cta', 'pin_title', 'pin_link', 'rd_sub', 'rd_title', 'qa_url'].forEach(k => { pf[k].value = ''; });
    pf.when.value = localInput(p ? p.scheduled_at : Date.now() + 3600000);
    if (p) {
      pf.type.value = p.type === 'short' ? 'reel' : p.type; pf.video_url.value = p.video_url || ''; pf.cover_url.value = p.cover_url || '';
      pf.images.value = (p.images || []).join('\n'); pf.caption.value = p.caption || ''; pf.niche.value = p.niche || ''; pf.topic.value = p.topic || '';
      const y = p.options.youtube || {}; pf.yt_title.value = y.title || ''; pf.yt_desc.value = y.description || ''; pf.yt_tags.value = (y.tags || []).join(', ');
      pf.yt_privacy.value = y.privacy || ''; pf.yt_playlist.value = y.playlist_id || ''; pf.fb_caption.value = (p.options.facebook || {}).caption || '';
      const op = p.options || {};
      pf.li_caption.value = (op.linkedin || {}).caption || ''; pf.gbp_caption.value = (op.gbp || {}).caption || ''; pf.gbp_cta.value = (op.gbp || {}).cta_url || '';
      pf.pin_title.value = (op.pinterest || {}).title || ''; pf.pin_link.value = (op.pinterest || {}).link || '';
      pf.rd_sub.value = (op.reddit || {}).subreddit || ''; pf.rd_title.value = (op.reddit || {}).title || ''; pf.qa_url.value = (op.quora || {}).question_url || '';
    }
    dlg.showModal();
  }
  $('#postCancel').onclick = () => dlg.close();
  async function uploadInto(fileInput, field) {
    const f = fileInput.files[0]; if (!f) return;
    toast(t('uploading'));
    const ext = f.name.split('.').pop();
    const r = await api('POST', '/api/v1/upload?ext=' + encodeURIComponent(ext), f, true);
    field.value = r.url; toast(t('done'));
  }
  $('#videoFile').onchange = e => uploadInto(e.target, pf.video_url).catch(x => alert(x.message));
  $('#coverFile').onchange = e => uploadInto(e.target, pf.cover_url).catch(x => alert(x.message));
  let editing = null;
  const clean = o => { Object.keys(o).forEach(k => { if (!o[k]) delete o[k]; }); return o; };
  pf.addEventListener('submit', async e => {
    e.preventDefault();
    const yt = { title: pf.yt_title.value || undefined, description: pf.yt_desc.value || undefined, privacy: pf.yt_privacy.value || undefined, playlist_id: pf.yt_playlist.value || undefined };
    if (pf.yt_tags.value) yt.tags = pf.yt_tags.value.split(',').map(s => s.trim()).filter(Boolean);
    Object.keys(yt).forEach(k => yt[k] === undefined && delete yt[k]);
    const body = {
      type: pf.type.value, scheduled_at: pf.auto.checked ? 'auto' : new Date(pf.when.value).toISOString(),
      platforms: Object.keys(PLAT).filter(x => pf['p_' + x] && pf['p_' + x].checked),
      video_url: pf.video_url.value || undefined, cover_url: pf.cover_url.value || undefined,
      images: pf.images.value.split('\n').map(s => s.trim()).filter(Boolean), caption: pf.caption.value,
      niche: pf.niche.value || undefined, topic: pf.topic.value || undefined,
      options: {
        ...((editing && editing.options) || {}),
        facebook: pf.fb_caption.value ? { caption: pf.fb_caption.value } : {}, youtube: yt, instagram: ((editing && editing.options) || {}).instagram || {},
        linkedin: clean({ caption: pf.li_caption.value }), gbp: clean({ caption: pf.gbp_caption.value, cta_url: pf.gbp_cta.value }),
        pinterest: clean({ title: pf.pin_title.value, link: pf.pin_link.value }), reddit: clean({ subreddit: pf.rd_sub.value, title: pf.rd_title.value }),
        quora: clean({ question_url: pf.qa_url.value }),
      },
    };
    try {
      if (pf.id.value) await A('PATCH', '/posts/' + pf.id.value, body); else await A('POST', '/posts', body);
      dlg.close(); toast(t('saved')); render(current);
    } catch (err) { $('#postErr').textContent = err.message; }
  });

  // ---------- calendar (drag & drop) ----------
  let calMonth = new Date(); calMonth.setDate(1);
  async function calendar() {
    const el = $('#tab-calendar');
    const y = calMonth.getFullYear(), m = calMonth.getMonth();
    const first = new Date(y, m, 1), start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    const end = new Date(start); end.setDate(start.getDate() + 42);
    const list = await A('GET', `/posts?from=${start.toISOString()}&to=${end.toISOString()}&limit=1000`);
    const key = d => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const by = {}; list.forEach(p => { const k = key(new Date(p.scheduled_at)); (by[k] = by[k] || []).push(p); });
    const dows = lang === 'hi' ? ['Som', 'Mangal', 'Budh', 'Guru', 'Shukra', 'Shani', 'Ravi'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(start); d.setDate(start.getDate() + i);
      const ps = (by[key(d)] || []).sort((a, b) => a.scheduled_at - b.scheduled_at);
      cells += `<div class="day ${d.getMonth() !== m ? 'other' : ''} ${key(d) === key(new Date()) ? 'today' : ''}" data-day="${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}">
        <div class="d">${d.getDate()}</div>${ps.map(p => `<span class="chip ${p.status}" draggable="${['pending_approval', 'approved'].includes(p.status)}" data-id="${p.id}" data-ts="${p.scheduled_at}" title="${esc(p.status)}">${new Date(p.scheduled_at).toTimeString().slice(0, 5)} ${esc(p.ext_id || p.type)}</span>`).join('')}</div>`;
    }
    el.innerHTML = `<div class="cal-head"><button class="btn" id="cp">${t('prev')}</button><b>${first.toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', { month: 'long', year: 'numeric' })}</b><button class="btn" id="cn">${t('next')}</button><button class="btn ghost" id="ct">${t('today')}</button><span class="mute">${t('drag_hint')}</span></div>
      <div class="cal">${dows.map(x => `<div class="dow">${x}</div>`).join('')}${cells}</div>`;
    $('#cp').onclick = () => { calMonth.setMonth(calMonth.getMonth() - 1); calendar(); };
    $('#cn').onclick = () => { calMonth.setMonth(calMonth.getMonth() + 1); calendar(); };
    $('#ct').onclick = () => { calMonth = new Date(); calMonth.setDate(1); calendar(); };
    $$('.chip', el).forEach(c => {
      c.ondragstart = e => e.dataTransfer.setData('text/plain', c.dataset.id + '|' + c.dataset.ts);
      c.onclick = async () => openPost(await A('GET', '/posts/' + c.dataset.id));
    });
    $$('.day', el).forEach(d => {
      d.ondragover = e => { e.preventDefault(); d.classList.add('over'); };
      d.ondragleave = () => d.classList.remove('over');
      d.ondrop = async e => {
        e.preventDefault(); d.classList.remove('over');
        const [id, ts] = e.dataTransfer.getData('text/plain').split('|');
        const old = new Date(Number(ts)); const [yy, mm, dd] = d.dataset.day.split('-').map(Number);
        const n = new Date(yy, mm - 1, dd, old.getHours(), old.getMinutes());
        try { await A('PATCH', '/posts/' + id, { scheduled_at: n.toISOString() }); toast(t('saved')); calendar(); } catch (err) { alert(err.message); }
      };
    });
  }

  // ---------- stats ----------
  async function stats() {
    const el = $('#tab-stats');
    const o = await A('GET', '/stats/overview');
    const pro = health.edition === 'pro';
    el.innerHTML = `<div class="row" style="margin-bottom:10px"><button class="btn" id="colNow">${t('collect_now')}</button><button class="btn" id="pushNow">${t('push_now')}</button><a class="btn" href="/api/v1/stats/export.csv">${t('export_csv')}</a></div>
      <div class="card"><h3>Per post (latest)</h3><div class="scroll"><table><tr><th>ID</th><th>Platform</th><th>${t('views')}</th><th>Reach</th><th>${t('skip3')}</th><th>Avg s</th><th>${t('retention')}</th>${pro ? `<th>${t('hook')}</th>` : ''}<th>❤</th><th>💬</th><th>↗</th><th>🔖</th></tr>
      ${o.recent.map(r => `<tr><td>${r.permalink ? `<a href="${safeHref(r.permalink)}" target="_blank" rel="noopener">${esc(r.ext_id)}</a>` : esc(r.ext_id)}</td><td>${esc(r.platform)}</td><td>${fmtN(r.metrics.views)}</td><td>${fmtN(r.metrics.reach)}</td><td>${esc(r.metrics.skip_rate_3s ?? '–')}%</td><td>${r.metrics.avg_watch_sec != null ? Number(r.metrics.avg_watch_sec).toFixed(1) : '–'}</td><td>${esc(r.derived.retention_pct ?? '–')}%</td>${pro ? `<td>${esc(r.derived.hook_score ?? '–')}</td>` : ''}<td>${fmtN(r.metrics.likes)}</td><td>${fmtN(r.metrics.comments)}</td><td>${fmtN(r.metrics.shares)}</td><td>${fmtN(r.metrics.saves)}</td></tr>`).join('') || `<tr><td class="mute">${t('none')}</td></tr>`}</table></div></div>
      ${pro ? '' : proTeaser()}`;
    $('#colNow').onclick = async () => { toast('…'); await A('POST', '/jobs/stats'); stats(); };
    $('#pushNow').onclick = async () => { const r = await A('POST', '/jobs/push-stats'); toast(t('done') + ' ' + r.posts); };
  }

  async function inbox() {
    const el = $('#tab-inbox');
    const onlyUn = localStorage.getItem('cp_unrep') === '1';
    const pro = health.edition === 'pro';
    const accSel = localStorage.getItem('cp_inbox_acc') || '';
    const wsList = (window.CP && window.CP.wsList) ? await window.CP.wsList().catch(() => []) : [];
    const accName = a => !a ? 'Main account' : ((wsList.find(w => w.account_key === a) || {}).name || a);
    const [cs, rules] = await Promise.all([A('GET', '/comments?limit=200' + (onlyUn ? '&unreplied=1' : '') + (accSel ? '&account=' + encodeURIComponent(accSel) : '')), A('GET', '/rules')]);
    el.innerHTML = `<div class="card"><h3>💬 Comments</h3><label class="inline"><input type="checkbox" id="unrep" ${onlyUn ? 'checked' : ''}> ${t('unreplied')}</label>
      ${wsList.length ? `<label class="inline">Workspace <select id="inAcc"><option value="">All</option>${wsList.map(w => `<option value="${esc(w.account_key)}"${w.account_key === accSel ? ' selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>` : ''}
      <div class="scroll"><table>${cs.map(c => `<tr><td><span class="st">${esc(c.platform)}</span>${wsList.length ? `<br><span class="st skipped">${esc(accName(c.account))}</span>` : ''}<br><span class="mute">${fmtT(c.created_at)}</span></td><td><b>${esc(c.author)}</b>: ${esc(c.text)}${c.hidden ? ' <span class="st failed">hidden</span>' : ''}<br><span class="mute">${esc(c.ext_id || '')} ${c.permalink ? `<a href="${safeHref(c.permalink)}" target="_blank" rel="noopener">↗</a>` : ''}</span>${c.reply_text ? `<div class="hint">↳ ${esc(c.reply_text)}</div>` : ''}</td>
      <td>${c.replied ? '✓' : `<div class="row"><input data-rt="${c.id}" placeholder="${t('reply')}…"><button class="btn sm" data-rep="${c.id}">${t('reply')}</button></div>`}</td></tr>`).join('') || `<tr><td class="mute">${t('none')}</td></tr>`}</table></div></div>
      <div class="card"><h3>🤖 ${t('rules')}</h3>
      <table><tr><th>${t('keyword')}</th><th>Match</th>${pro ? `<th>${t('where')}</th>` : ''}<th>${t('reply_text')}</th>${pro ? `<th>${t('dm_text')}</th>` : ''}<th>Hits</th><th></th></tr>${rules.map(r => `<tr><td>${esc(r.keyword)}</td><td>${esc(r.match)}</td>${pro ? `<td>${esc(r.channel || 'both')}</td>` : ''}<td>${esc(r.reply_text)}</td>${pro ? `<td>${esc(r.dm_text || '')}</td>` : ''}<td>${esc(r.hits)}</td><td><button class="btn sm danger" data-delrule="${r.id}">${t('delete')}</button></td></tr>`).join('')}</table>
      <form id="ruleForm" class="grid2"><div><label>${t('keyword')}</label><input name="keyword" required placeholder="DUKAAN"></div><div class="grid2"><div><label>Match</label><select name="match"><option>contains</option><option>exact</option><option>regex</option></select></div>
      ${pro ? `<div><label>${t('where')}</label><select name="channel"><option value="both">comment + DM</option><option value="comment">comment</option><option value="dm">DM</option></select></div>` : ''}</div>
      <div><label>${t('reply_text')}</label><textarea name="reply_text" required rows="2"></textarea></div>${pro ? `<div><label>${t('dm_text')}</label><textarea name="dm_text" rows="2"></textarea></div>` : '<div></div>'}
      <div><button class="btn primary">${t('add')}</button></div></form>
      <p class="mute">AUTO_REPLY_ENABLED=${esc(health.auto_reply)} · POSTING_ENABLED=${esc(health.posting_enabled)}</p></div>
      ${pro ? '' : proTeaser()}`;
    $('#unrep').onchange = e => { localStorage.setItem('cp_unrep', e.target.checked ? '1' : '0'); inbox(); };
    if ($('#inAcc')) $('#inAcc').onchange = e => { localStorage.setItem('cp_inbox_acc', e.target.value); inbox(); };
    el.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return;
      try {
        if (b.dataset.rep) { const v = $(`[data-rt="${b.dataset.rep}"]`).value.trim(); if (!v) return; await A('POST', `/comments/${b.dataset.rep}/reply`, { text: v }); toast(t('done')); inbox(); }
        if (b.dataset.delrule) { await A('DELETE', '/rules/' + b.dataset.delrule); inbox(); }
      } catch (err) { alert(err.message); }
    };
    $('#ruleForm').onsubmit = async e => { e.preventDefault(); const f = new FormData(e.target); try { await A('POST', '/rules', { keyword: f.get('keyword'), match: f.get('match'), channel: f.get('channel') || 'both', reply_text: f.get('reply_text'), dm_text: f.get('dm_text') || null }); inbox(); } catch (err) { alert(err.message); } };
  }

  // ---------- Pro teaser (Community edition) ----------
  let features = { pro_features: [] };
  function proTeaser() {
    return `<div class="card pro-card"><h3>✨ Couper Poster Pro <span class="badge">by Couper Ai Technologies</span></h3>
      <p class="mute">${t('pro_hint')}</p><ul>${(features.pro_features || []).map(f => `<li>🔒 ${esc(f)}</li>`).join('')}</ul>
      <a class="btn primary" href="https://github.com/couperai/couper-poster#pro" target="_blank" rel="noopener">${t('pro_more')}</a></div>`;
  }
  async function pro() { $('#tab-pro').innerHTML = proTeaser(); }

  // ---------- plugin tabs (Pro add-on registers its tabs here) ----------
  const extraTabs = {};
  window.CP = {
    A, api, t, esc, safeHref, fmtN, fmtT, toast, health: () => health, $, $$,
    addStrings: (lang2, obj) => Object.assign(I18N[lang2] = I18N[lang2] || {}, obj),
    registerTab(id, label, fn) {
      extraTabs[id] = fn;
      if (!$('#tab-' + id)) { const s = document.createElement('section'); s.id = 'tab-' + id; s.className = 'tab hidden'; $('main').appendChild(s); }
      if (!$(`#tabs button[data-tab="${id}"]`)) { const b = document.createElement('button'); b.dataset.tab = id; b.textContent = label; b.onclick = () => render(id); $('#tabs').insertBefore(b, $('#tabs button[data-tab="settings"]')); }
    },
  };

  // ---------- settings ----------
  async function settings() {
    const el = $('#tab-settings');
    const [h, keys, ev] = await Promise.all([A('GET', '/health'), A('GET', '/api-keys'), A('GET', '/events?limit=150')]);
    // tidy: connected platforms first, the rest folded away; raw health JSON and the long event log folded too
    const on = Object.keys(PLAT).filter(p => h.platforms[p]), off = Object.keys(PLAT).filter(p => !h.platforms[p]);
    const evRow = e => `<tr><td class="mute">${fmtT(e.at)}</td><td><span class="st ${e.level === 'error' ? 'failed' : e.level === 'warn' ? 'pending_approval' : ''}">${esc(e.kind)}</span></td><td>${esc(e.message)}</td></tr>`;
    const errs = ev.filter(e => e.level === 'error').length;
    el.innerHTML = `<div class="card"><h3>${t('platforms')}</h3><div class="row wrap">${on.map(p => `<span class="st posted">${PLAT[p][1]} ✓</span>`).join(' ') || '<span class="mute">–</span>'}</div>
      ${off.length ? `<details style="margin-top:8px"><summary class="mute">+ ${off.length} more platforms (not set up yet)</summary><div class="row wrap" style="margin-top:6px">${off.map(p => `<span class="st skipped">${PLAT[p][1]}</span>`).join(' ')}</div><p class="mute">${t('manual_note')}</p></details>` : ''}</div>
      <div class="card"><h3>${t('health')}</h3><div class="row wrap"><span class="st ${h.ok === false ? 'failed' : 'posted'}">${h.ok === false ? '✗' : '✓'} ${esc(h.edition || '')} ${esc(h.version || '')}</span>${h.posting_enabled !== undefined ? `<span class="st ${h.posting_enabled ? 'posted' : 'pending_approval'}">posting ${h.posting_enabled ? 'ON' : 'OFF (dry-run)'}</span>` : ''}${errs ? `<span class="st failed">${errs} errors in log</span>` : ''}</div>
      <div class="row"><button class="btn" id="sSync">${t('sync_now')}</button><button class="btn" id="sRep">${t('report_now')}</button></div>
      <details><summary class="mute">Technical details</summary><pre>${esc(JSON.stringify(h, null, 2))}</pre></details></div>
      <div class="card"><h3>${t('api_keys')}</h3>
      <table>${keys.map(k => `<tr><td>${esc(k.name)}</td><td>${esc(k.prefix)}…</td><td>${fmtT(k.created_at)}</td><td>${k.last_used_at ? fmtT(k.last_used_at) : '–'}</td><td>${k.revoked ? 'revoked' : `<button class="btn sm danger" data-revoke="${k.id}">${t('delete')}</button>`}</td></tr>`).join('')}</table>
      <div class="row"><input id="keyName" placeholder="claude-agent"><button class="btn primary" id="mkKey">${t('create_key')}</button></div><pre id="newKey" class="hidden"></pre>
      <p class="mute">MCP: POST ${esc(location.origin)}/mcp · Header: Authorization: Bearer cp_…</p></div>
      <div class="card"><h3>${t('events')}</h3><table>${ev.slice(0, 10).map(evRow).join('')}</table>
      ${ev.length > 10 ? `<details><summary class="mute">+ ${ev.length - 10} older</summary><div class="scroll"><table>${ev.slice(10).map(evRow).join('')}</table></div></details>` : ''}</div>`;
    $('#sSync').onclick = async () => toast(JSON.stringify(await A('POST', '/jobs/sync')));
    $('#sRep').onclick = async () => { await A('POST', '/jobs/report'); toast(t('done')); };
    $('#mkKey').onclick = async () => { const r = await A('POST', '/api-keys', { name: $('#keyName').value || 'agent' }); const p = $('#newKey'); p.textContent = r.key + '\n' + r.note; p.classList.remove('hidden'); };
    el.querySelectorAll('[data-revoke]').forEach(b => b.onclick = async () => { await A('DELETE', '/api-keys/' + b.dataset.revoke); settings(); });
  }

  boot().catch(() => showLogin());
})();
