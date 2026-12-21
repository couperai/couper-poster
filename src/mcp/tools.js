'use strict';
// MCP tools – lets AI agents (Claude, ChatGPT, etc.) schedule posts and read stats.
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { z } = require('zod');
const svc = require('../service');

const ok = data => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 1) }] });
const safe = fn => async (args) => { try { return ok(await fn(args || {})); } catch (e) { return { isError: true, content: [{ type: 'text', text: 'Error: ' + (e.issues ? JSON.stringify(e.issues) : e.message) }] }; } };

function buildServer({ account = null, autoPublish = false } = {}) {
  const { madeBy } = require('../brand');
  const s = new McpServer({ name: 'couper-poster', title: madeBy, version: require('../../package.json').version });
  if (account) return scopedServer(s, account, autoPublish);

  s.registerTool('health', { description: 'Status: which platforms are connected, dry-run or live, job health, queue counts.', inputSchema: {} }, safe(() => svc.health()));

  s.registerTool('list_posts', {
    description: 'List scheduled/published posts. Filter by ISO date range and status (pending_approval, approved, publishing, done, partial, failed, cancelled).',
    inputSchema: { from: z.string().optional(), to: z.string().optional(), status: z.string().optional(), limit: z.number().int().max(500).optional() },
  }, safe(a => svc.listPosts({ from: a.from ? Date.parse(a.from) : undefined, to: a.to ? Date.parse(a.to) : undefined, status: a.status, limit: a.limit || 50 })));

  s.registerTool('get_post', { description: 'Get one post with per-platform status, ids and links.', inputSchema: { id: z.number().int() } }, safe(a => svc.getPost(a.id)));

  s.registerTool('schedule_post', {
    description: 'Schedule a post to Instagram/Facebook/YouTube (optionally from one workspace: account). Media must be public URLs. New posts wait for human approval in the dashboard unless the server has AUTO_APPROVE=true. scheduled_at: ISO time with offset, unix ms, or "auto" (best time slot).',
    inputSchema: {
      type: z.enum(['reel', 'short', 'long', 'post', 'carousel', 'story']).default('reel'),
      scheduled_at: z.union([z.string(), z.number()]),
      platforms: z.array(z.enum(require('../platforms/names').NAMES)).optional(),
      video_url: z.string().optional(), cover_url: z.string().optional(), images: z.array(z.string()).optional(),
      caption: z.string().optional(), topic: z.string().optional(), niche: z.string().optional(), ext_id: z.string().optional(),
      youtube_title: z.string().optional(), youtube_description: z.string().optional(), youtube_tags: z.array(z.string()).optional(),
      youtube_privacy: z.enum(['private', 'unlisted', 'public']).optional(), youtube_playlist_id: z.string().optional(),
      instagram_caption: z.string().optional(), facebook_caption: z.string().optional(),
      account: z.string().optional().describe('Workspace to post from (Pro: list_workspaces gives keys like "ws:3"). Leave out for the main accounts.'),
    },
  }, safe(a => svc.createPost({
    account: a.account, ext_id: a.ext_id, type: a.type, scheduled_at: a.scheduled_at, platforms: a.platforms, video_url: a.video_url, cover_url: a.cover_url, images: a.images,
    caption: a.caption || '', topic: a.topic, niche: a.niche,
    options: {
      instagram: a.instagram_caption ? { caption: a.instagram_caption } : {},
      facebook: a.facebook_caption ? { caption: a.facebook_caption } : {},
      youtube: Object.fromEntries(Object.entries({ title: a.youtube_title, description: a.youtube_description, tags: a.youtube_tags, privacy: a.youtube_privacy, playlist_id: a.youtube_playlist_id }).filter(([, v]) => v !== undefined)),
    },
  }, 'mcp')));

  s.registerTool('cancel_post', { description: 'Cancel a post that is not yet published.', inputSchema: { id: z.number().int() } }, safe(a => svc.cancel(a.id)));
  s.registerTool('post_stats', { description: 'Latest metrics for one post on each platform: views, reach, skip_rate_3s, avg_watch_sec, retention_pct, hook_score, likes, comments, shares, saves.', inputSchema: { id: z.number().int() } }, safe(a => svc.postStats(a.id)));
  s.registerTool('stats_overview', { description: '30-day totals, followers per platform, follower growth and improvement hints.', inputSchema: {} }, safe(() => svc.overview()));
  s.registerTool('best_time_slots', { description: 'Recommended posting times (HH:MM, server timezone) per platform, learned from past stats.', inputSchema: {} }, safe(() => svc.bestSlots()));
  s.registerTool('list_comments', { description: 'Unified inbox: comments (IG, FB, YT, LinkedIn page, Threads) and Google Business reviews (text starts with ★N).', inputSchema: { platform: z.enum(require('../platforms/names').NAMES).optional(), unreplied: z.boolean().optional(), limit: z.number().int().max(200).optional() } }, safe(a => svc.comments(a)));
  s.registerTool('reply_comment', { description: 'Reply publicly to a comment (by inbox id). This is a public action.', inputSchema: { id: z.number().int(), text: z.string().min(1).max(1000) } }, safe(a => svc.replyComment(a.id, a.text, 'mcp')));
  s.registerTool('list_auto_reply_rules', { description: 'Keyword auto-reply rules.', inputSchema: {} }, safe(() => svc.listRules()));


  // Pro add-on tools
  for (const fn of require('../plugins').hooks.mcpTools) { try { fn(s, { z, safe, svc }); } catch (e) { console.error('pro mcp tools:', e.message); } }

  return s;
}

// A workspace key: only that workspace's posts – schedule (always from this workspace), list, get, cancel, stats.
function scopedServer(s, account, autoPublish) {
  const own = id => { const p = svc.getPost(id); if (!p || p.account !== account) throw new Error('post not found in this workspace'); return p; };
  const info = () => { const f = require('../plugins').hooks.accountInfo; return f ? f(account) : { account }; };
  s.registerTool('my_workspace', { description: 'This workspace: name and the connected Facebook Page, Instagram and YouTube channel that posts go to.', inputSchema: {} }, safe(() => info()));
  s.registerTool('list_posts', { description: "This workspace's scheduled/published posts.", inputSchema: { from: z.string().optional(), to: z.string().optional(), status: z.string().optional(), limit: z.number().int().max(500).optional() } },
    safe(a => svc.listPosts({ account, from: a.from ? Date.parse(a.from) : undefined, to: a.to ? Date.parse(a.to) : undefined, status: a.status, limit: a.limit || 50 })));
  s.registerTool('get_post', { description: 'One post of this workspace with per-platform status and links.', inputSchema: { id: z.number().int() } }, safe(a => own(a.id)));
  s.registerTool('schedule_post', {
    description: (autoPublish ? 'Publishes at the scheduled time without dashboard approval. ' : 'Waits for approval in the dashboard. ') + "Schedule a post to this workspace's Instagram/Facebook/YouTube. Media must be public URLs. scheduled_at: ISO time with offset, unix ms, or \"auto\".",
    inputSchema: {
      type: z.enum(['reel', 'short', 'long', 'post', 'carousel', 'story']).default('reel'), scheduled_at: z.union([z.string(), z.number()]),
      platforms: z.array(z.enum(['instagram', 'facebook', 'youtube'])).optional(), video_url: z.string().optional(), cover_url: z.string().optional(), images: z.array(z.string()).optional(),
      caption: z.string().optional(), youtube_title: z.string().optional(), youtube_description: z.string().optional(), youtube_privacy: z.enum(['private', 'unlisted', 'public']).optional(),
    },
  }, safe(a => svc.createPost({ account, type: a.type, scheduled_at: a.scheduled_at, platforms: a.platforms, video_url: a.video_url, cover_url: a.cover_url, images: a.images, caption: a.caption || '',
    options: { youtube: Object.fromEntries(Object.entries({ title: a.youtube_title, description: a.youtube_description, privacy: a.youtube_privacy }).filter(([, v]) => v !== undefined)) } }, 'mcp', { autoPublish })));
  s.registerTool('cancel_post', { description: 'Cancel a post of this workspace that is not yet published.', inputSchema: { id: z.number().int() } }, safe(a => { own(a.id); return svc.cancel(a.id); }));
  s.registerTool('post_stats', { description: 'Latest metrics of one post of this workspace.', inputSchema: { id: z.number().int() } }, safe(a => { own(a.id); return svc.postStats(a.id); }));
  return s;
}

module.exports = { buildServer };
