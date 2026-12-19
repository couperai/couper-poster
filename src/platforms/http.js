'use strict';
// Small JSON HTTP helper shared by the newer platform adapters.
const { ApiError } = require('./graph');

async function request(method, url, { headers = {}, json, form, body, query, expect = 'json' } = {}) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null) u.searchParams.set(k, v);
  const h = { ...headers };
  let b = body;
  if (json !== undefined) { h['Content-Type'] = 'application/json'; b = JSON.stringify(json); }
  if (form) { h['Content-Type'] = 'application/x-www-form-urlencoded'; b = new URLSearchParams(form); }
  let res;
  try { res = await fetch(u, { method, headers: h, body: b }); }
  catch (e) { throw new ApiError('network: ' + e.message, { transient: true }); }
  const text = await res.text();
  let data; try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!res.ok) {
    const msg = (data && (data.message || (data.error && (data.error.message || data.error)) || data.error_description)) || text.slice(0, 300);
    throw new ApiError(`${u.hostname} ${res.status}: ${typeof msg === 'string' ? msg : JSON.stringify(msg).slice(0, 300)}`, { status: res.status, transient: res.status >= 500 || res.status === 429, body: data });
  }
  return expect === 'response' ? { data, res } : data;
}

async function download(url) {
  const { safeFetch } = require('../net');
  const r = await safeFetch(url);
  if (!r.ok) throw new ApiError(`download ${r.status} for ${url}`, { transient: r.status >= 500 || r.status === 429 });
  return { buf: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') || '' };
}

module.exports = { request, download, ApiError };
