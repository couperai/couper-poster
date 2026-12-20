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
  console.log('✓ core multi-account publish'); process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
