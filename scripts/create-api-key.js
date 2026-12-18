#!/usr/bin/env node
'use strict';
// Create an API key for AI agents / MCP. Usage: npm run api-key -- my-agent
const { createApiKey } = require('../src/auth');
const name = process.argv[2] || 'agent';
const key = createApiKey(name);
console.log(`API key for "${name}" (shown once, store it safely):\n${key}`);
