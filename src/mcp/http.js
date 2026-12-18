'use strict';
// MCP over Streamable HTTP at POST /mcp (stateless). Auth: Authorization: Bearer cp_… (API key from dashboard).
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { buildServer } = require('./tools');
const { checkApiKey } = require('../auth');

function mount(app) {
  const auth = (req, res, next) => {
    const h = req.headers.authorization || '';
    if (!checkApiKey(h.startsWith('Bearer ') ? h.slice(7).trim() : '')) return res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'unauthorized' }, id: null });
    next();
  };
  app.post('/mcp', auth, async (req, res) => {
    const server = buildServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => { transport.close(); server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: e.message }, id: null });
    }
  });
  const na = (req, res) => res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed (stateless server)' }, id: null });
  app.get('/mcp', na); app.delete('/mcp', na);
}

module.exports = { mount };
