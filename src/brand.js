'use strict';
// Couper Poster is made by Couper Ai Technologies. This attribution appears in the dashboard, reports,
// API headers and MCP server info. Under the licence, the copyright notice must stay in all copies (see LICENSE / NOTICE).
const pkg = require('../package.json');

const BRAND = Object.freeze({
  product: 'Couper Poster',
  company: 'Couper Ai Technologies',
  url: 'https://github.com/couperai/couper-poster',
  version: pkg.version,
});

const madeBy = `${BRAND.product} by ${BRAND.company}`;
const footer = `— ${madeBy} · ${BRAND.url}`;

module.exports = { BRAND, madeBy, footer };
