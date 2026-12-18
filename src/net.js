'use strict';
// SSRF guard: media URLs must be http(s) and must not point at this server's private network
// (e.g. another app on localhost:3100, cloud metadata 169.254.169.254, 10.x, 192.168.x …).
const dns = require('dns').promises;
const net = require('net');

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
  return v === '::' || v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('ff');
}

function checkUrlSyntax(u) {
  let url;
  try { url = new URL(u); } catch { throw Object.assign(new Error('invalid URL: ' + String(u).slice(0, 80)), { status: 400 }); }
  if (!['https:', 'http:'].includes(url.protocol)) throw Object.assign(new Error('only http(s) media URLs are allowed'), { status: 400 });
  if (url.username || url.password) throw Object.assign(new Error('URLs with credentials are not allowed'), { status: 400 });
  return url;
}

// Resolves the host and rejects private / loopback / link-local addresses.
async function assertPublicUrl(u) {
  const url = checkUrlSyntax(u);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => { throw Object.assign(new Error('cannot resolve ' + host), { status: 400 }); });
  for (const a of addrs) if (isPrivateIp(a.address)) throw Object.assign(new Error(`blocked private address for ${host}`), { status: 400 });
  return url;
}

// fetch() that re-checks every redirect hop (redirects could otherwise bounce to localhost)
async function safeFetch(u, init = {}, hops = 5) {
  let current = u;
  for (let i = 0; i <= hops; i++) {
    await assertPublicUrl(current);
    const res = await fetch(current, { ...init, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { current = new URL(res.headers.get('location'), current).toString(); continue; }
    return res;
  }
  throw new Error('too many redirects');
}

module.exports = { isPrivateIp, checkUrlSyntax, assertPublicUrl, safeFetch };
