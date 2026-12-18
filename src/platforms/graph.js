'use strict';
// Minimal Meta Graph API client (Instagram API with Facebook Login + Facebook Pages).
const cfg = require('../config');

class ApiError extends Error {
  constructor(message, { status, code, subcode, transient, body } = {}) {
    super(message);
    this.status = status; this.code = code; this.subcode = subcode; this.transient = !!transient; this.body = body;
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const base = () => `https://graph.facebook.com/${cfg.graphVersion}`;

function toForm(params) {
  const f = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    f.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  }
  return f;
}

async function call(method, pathOrUrl, params = {}, { token, headers = {} } = {}) {
  const url = new URL(pathOrUrl.startsWith('http') ? pathOrUrl : base() + pathOrUrl);
  const p = { ...params, access_token: token };
  const init = { method, headers: { ...headers } };
  if (method === 'GET' || method === 'DELETE') {
    for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null) url.searchParams.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  } else {
    init.body = toForm(p);
  }
  let res;
  try { res = await fetch(url, init); }
  catch (e) { throw new ApiError('network: ' + e.message, { transient: true }); }
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = { raw: text }; }
  if (!res.ok || body.error) {
    const e = body.error || {};
    // 1,2,4,17,32,341,368(temp) and 5xx are usually transient
    const transient = res.status >= 500 || e.is_transient || [1, 2, 4, 17, 32, 341, 613].includes(e.code);
    throw new ApiError(`Meta API ${res.status}: ${e.message || text.slice(0, 300)}${e.error_user_msg ? ' – ' + e.error_user_msg : ''}`,
      { status: res.status, code: e.code, subcode: e.error_subcode, transient, body });
  }
  return body;
}

const get = (p, params, o) => call('GET', p, params, o);
const post = (p, params, o) => call('POST', p, params, o);
const del = (p, params, o) => call('DELETE', p, params, o);

// Fetch metrics one-by-one-tolerant: try all at once, fall back to individual metrics if Meta rejects one.
async function insightsTolerant(path, metrics, extra, token) {
  const out = {};
  const parse = body => { for (const m of body.data || []) { const v = m.total_value ? m.total_value.value : (m.values && m.values.length ? m.values[m.values.length - 1].value : undefined); if (v !== undefined) out[m.name] = v; } };
  try { parse(await get(path, { metric: metrics.join(','), ...extra }, { token })); return out; }
  catch (e) { if (e.transient) throw e; }
  for (const m of metrics) {
    try { parse(await get(path, { metric: m, ...extra }, { token })); } catch (e) { if (e.transient) throw e; }
  }
  return out;
}

module.exports = { ApiError, call, get, post, del, sleep, insightsTolerant, base };
