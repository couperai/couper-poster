'use strict';
// Tiny logger that never prints secrets (tokens are scrubbed from any string).
const SECRET_RE = /(access_token=|refresh_token=|client_secret=|Bearer\s+|"access_token"\s*:\s*")([A-Za-z0-9._\-]{8,})/g;
const scrub = s => String(s).replace(SECRET_RE, (_, a) => a + '***');

function ts() { return new Date().toISOString(); }
function fmt(args) { return args.map(a => scrub(a instanceof Error ? (a.stack || a.message) : typeof a === 'object' ? JSON.stringify(a) : a)).join(' '); }

module.exports = {
  scrub,
  info: (...a) => console.log(`${ts()} INFO ${fmt(a)}`),
  warn: (...a) => console.warn(`${ts()} WARN ${fmt(a)}`),
  error: (...a) => console.error(`${ts()} ERROR ${fmt(a)}`),
};
