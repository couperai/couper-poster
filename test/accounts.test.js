process.env.DATA_DIR=require('fs').mkdtempSync(require('os').tmpdir()+'/cp-acct-'); process.env.POSTING_ENABLED='true'; process.env.FB_PAGE_ID='envpage'; process.env.FB_PAGE_TOKEN='envtok';
const R=require('path').resolve(__dirname,'../src')+'/'; const assert=require('assert');
const cfg=require(R+'config'); const db=require(R+'db'); const {platforms}=require(R+'platforms'); const {hooks}=require(R+'plugins');
const seen=[]; platforms.facebook.publish=async()=>{seen.push(cfg.fbPageToken+'@'+cfg.fbPageId); return {done:true,remote_id:'x',permalink:'p',state:{}};};
hooks.accountCreds=async a=>a==='ws:7'?{fbPageId:'p7',fbPageToken:'t7'}:null;
require(R+'net').assertPublicUrl=async()=>{}; const pub=require(R+'worker/publisher');
(async()=>{
  const mk=acc=>db.upsertPost({scheduled_at:Date.now()-1000,type:'post',images:['https://example.com/a.jpg'],caption:'hi',platforms:['facebook'],approved:true,account:acc}).id;
  const a=mk(null), b=mk('ws:7'), c=mk('ws:9');
  require(R+'net').assertPublicUrl=async()=>{};
  await pub.publishDue();
  const st=id=>db.db.prepare('SELECT status,error FROM targets WHERE post_id=?').get(id);
  console.log(seen, st(a), st(b), st(c));
  assert.deepStrictEqual(seen.sort(),['envtok@envpage','t7@p7']); assert.strictEqual(st(c).status,'skipped');
  console.log('✓ core multi-account publish'); setTimeout(() => process.exit(0), 1500);
})().catch(e=>{console.error(e);process.exit(1)});
// workspace API keys: only that workspace's posts
(async () => {
  await new Promise(r => setTimeout(r, 300));
  const auth = require(R + 'auth'); const assert = require('assert');
  const key = auth.createApiKey('ws7', 'ws:7');
  const call = (method, path) => { let code = 200; const req = { method, path, headers: { authorization: 'Bearer ' + key } }; const res = { status(c) { code = c; return { json() {} }; } }; let passed = false; auth.requireAuth(req, res, () => { passed = true; }); return passed ? req.user.account : code; };
  assert.strictEqual(call('GET', '/posts'), 'ws:7'); assert.strictEqual(call('POST', '/posts'), 'ws:7');
  assert.strictEqual(call('GET', '/stats/overview'), 403); assert.strictEqual(call('GET', '/frontdesk/workspaces'), 403); assert.strictEqual(call('POST', '/api-keys'), 403);
  console.log('✓ workspace API key limited to its posts');
})();
(async () => {
  await new Promise(r => setTimeout(r, 500));
  const svc = require(R + 'service'); const assert = require('assert');
  const base = { type: 'post', scheduled_at: Date.now() + 3600e3, images: ['https://example.com/x.jpg'], caption: 'k', platforms: ['facebook'], account: 'ws:7' };
  assert.strictEqual(svc.createPost(base, 'mcp').status, 'pending_approval');
  assert.strictEqual(svc.createPost({ ...base, caption: 'k2' }, 'mcp', { autoPublish: true }).status, 'approved');
  console.log('✓ auto-publish workspace key skips approval, others wait');
})();
