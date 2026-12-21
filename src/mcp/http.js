'use strict';
// MCP over Streamable HTTP at POST /mcp (stateless). Auth: Authorization: Bearer cp_… (API key from dashboard).
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { buildServer } = require('./tools');
const { checkApiKey } = require('../auth');

function mount(app) {
  // key from the Authorization header, or from the URL (/mcp/k/<key>) for apps whose custom connectors take only a URL (e.g. Claude)
  const auth = (req, res, next) => {
    const h = req.headers.authorization || '';
    const k = checkApiKey(req.params.key || (h.startsWith('Bearer ') ? h.slice(7).trim() : ''));
    if (!k) return res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'unauthorized' }, id: null });
    req.mcpAccount = k.account || null; req.mcpAutoPublish = !!(k.account && k.auto_publish);
    next();
  };
  const handle = async (req, res) => {
    const server = buildServer({ account: req.mcpAccount, autoPublish: req.mcpAutoPublish });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => { transport.close(); server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: e.message }, id: null });
    }
  };
  app.post('/mcp', auth, handle);
  app.post('/mcp/k/:key', (req, res, next) => { res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('Cache-Control', 'no-store'); next(); }, auth, handle);
  const na = (req, res) => res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed (stateless server)' }, id: null });
  app.get('/mcp', na); app.delete('/mcp', na); app.get('/mcp/k/:key', na); app.delete('/mcp/k/:key', na);
}

module.exports = { mount };
