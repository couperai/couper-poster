#!/usr/bin/env node
'use strict';
// MCP over stdio (for an agent running on the same server). Logs go to stderr so stdout stays clean.
console.log = (...a) => console.error(...a);
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { buildServer } = require('./tools');

(async () => {
  const server = buildServer();
  await server.connect(new StdioServerTransport());
  console.error('couper-poster MCP (stdio) ready');
})();
