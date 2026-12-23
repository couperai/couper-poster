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
      youtube_language: z.string().optional().describe('Video + title language, e.g. hi or en-US. Default: the workspace setting'), youtube_ai_label: z.boolean().optional().describe('YouTube altered/synthetic (AI) content label. Default: the workspace setting'),
      instagram_caption: z.string().optional(), facebook_caption: z.string().optional(),
      account: z.string().optional().describe('Workspace to post from (Pro: list_workspaces gives keys like "ws:3"). Leave out for the main accounts.'),
    },
  }, safe(a => svc.createPost({
    account: a.account, ext_id: a.ext_id, type: a.type, scheduled_at: a.scheduled_at, platforms: a.platforms, video_url: a.video_url, cover_url: a.cover_url, images: a.images,
    caption: a.caption || '', topic: a.topic, niche: a.niche,
    options: {
      instagram: a.instagram_caption ? { caption: a.instagram_caption } : {},
      facebook: a.facebook_caption ? { caption: a.facebook_caption } : {},
      youtube: Object.fromEntries(Object.entries({ title: a.youtube_title, description: a.youtube_description, tags: a.youtube_tags, privacy: a.youtube_privacy, playlist_id: a.youtube_playlist_id, language: a.youtube_language, synthetic: a.youtube_ai_label }).filter(([, v]) => v !== undefined)),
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

// A workspace key: full control of that one workspace – posts (schedule, edit, publish now, cancel), YouTube video details
// (title, description, tags, privacy, thumbnail, playlists) and stats – never another workspace, settings or keys.
function scopedServer(s, account, autoPublish) {
  const { runAs } = require('../accountctx');
  const yt = () => require('../platforms').platforms.youtube;
  const own = id => { const p = svc.getPost(id); if (!p || p.account !== account) throw new Error('post not found in this workspace'); return p; };
  const ownVideo = id => { const p = own(id); const t = p.targets.find(x => x.platform === 'youtube' && x.remote_id); if (!t) throw new Error('this post has no published YouTube video yet'); return t.remote_id; };
  const info = () => { const f = require('../plugins').hooks.accountInfo; return f ? f(account) : { account }; };
  const ytOpts = a => Object.fromEntries(Object.entries({ title: a.youtube_title, description: a.youtube_description, tags: a.youtube_tags, privacy: a.youtube_privacy, playlist_id: a.youtube_playlist_id, language: a.youtube_language, synthetic: a.youtube_ai_label, set_thumbnail: a.youtube_thumbnail_url ? true : undefined }).filter(([, v]) => v !== undefined));
  const plat = z.array(z.enum(['instagram', 'facebook', 'youtube', 'gbp'])).describe('gbp = Google Business Profile post');
  const ytFields = {
    youtube_title: z.string().max(100).optional(), youtube_description: z.string().max(5000).optional(), youtube_tags: z.array(z.string()).optional(),
    youtube_privacy: z.enum(['private', 'unlisted', 'public']).optional(), youtube_playlist_id: z.string().optional().describe('From youtube_playlists'),
    youtube_thumbnail_url: z.string().optional().describe('Public image URL for the custom YouTube thumbnail'),
    youtube_language: z.string().optional().describe('Video + title language, e.g. hi or en-US. Default: this workspace\'s setting'),
    youtube_ai_label: z.boolean().optional().describe('YouTube altered/synthetic (AI) content label. Default: this workspace\'s setting'),
  };

  s.registerTool('my_workspace', { description: 'This workspace: name and the connected Facebook Page, Instagram and YouTube channel that posts go to.', inputSchema: {} }, safe(() => info()));
  s.registerTool('list_posts', { description: "This workspace's scheduled/published posts.", inputSchema: { from: z.string().optional(), to: z.string().optional(), status: z.string().optional(), limit: z.number().int().max(500).optional() } },
    safe(a => svc.listPosts({ account, from: a.from ? Date.parse(a.from) : undefined, to: a.to ? Date.parse(a.to) : undefined, status: a.status, limit: a.limit || 50 })));
  s.registerTool('get_post', { description: 'One post of this workspace with per-platform status and links.', inputSchema: { id: z.number().int() } }, safe(a => own(a.id)));
  s.registerTool('schedule_post', {
    description: (autoPublish ? 'Publishes at the scheduled time without dashboard approval. ' : 'Waits for approval in the dashboard. ') + "Schedule a post to this workspace's Instagram/Facebook/YouTube. Media must be public URLs. scheduled_at: ISO time with offset, unix ms, or \"auto\".",
    inputSchema: {
      type: z.enum(['reel', 'short', 'long', 'post', 'carousel', 'story']).default('reel'), scheduled_at: z.union([z.string(), z.number()]),
      platforms: plat.optional(), video_url: z.string().optional(), cover_url: z.string().optional(), images: z.array(z.string()).optional(),
      caption: z.string().optional(), instagram_caption: z.string().optional(), facebook_caption: z.string().optional(), ...ytFields,
    },
  }, safe(a => svc.createPost({ account, type: a.type, scheduled_at: a.scheduled_at, platforms: a.platforms, video_url: a.video_url, cover_url: a.youtube_thumbnail_url || a.cover_url, images: a.images, caption: a.caption || '',
    options: { youtube: ytOpts(a), ...(a.instagram_caption ? { instagram: { caption: a.instagram_caption } } : {}), ...(a.facebook_caption ? { facebook: { caption: a.facebook_caption } } : {}) } }, 'mcp', { autoPublish })));
  s.registerTool('update_post', {
    description: 'Change a not-yet-published post of this workspace: time, caption, media, platforms, YouTube title/description/tags/privacy/playlist/thumbnail.',
    inputSchema: { id: z.number().int(), scheduled_at: z.union([z.string(), z.number()]).optional(), caption: z.string().optional(), video_url: z.string().optional(), cover_url: z.string().optional(), images: z.array(z.string()).optional(), platforms: plat.optional(), ...ytFields },
  }, safe(a => {
    const p = own(a.id);
    const body = Object.fromEntries(Object.entries({ scheduled_at: a.scheduled_at, caption: a.caption, video_url: a.video_url, cover_url: a.youtube_thumbnail_url || a.cover_url, images: a.images, platforms: a.platforms }).filter(([, v]) => v !== undefined));
    const yo = ytOpts(a); if (Object.keys(yo).length) body.options = { ...p.options, youtube: { ...(p.options.youtube || {}), ...yo } };
    return svc.updatePost(a.id, body);
  }));
  if (autoPublish) s.registerTool('publish_now', { description: 'Publish a post of this workspace right now instead of waiting for its time.', inputSchema: { id: z.number().int() } }, safe(a => { own(a.id); return svc.publishNow(a.id, 'session'); }));
  s.registerTool('cancel_post', { description: 'Cancel a post of this workspace that is not yet published.', inputSchema: { id: z.number().int() } }, safe(a => { own(a.id); return svc.cancel(a.id); }));

  // YouTube: published videos of this workspace's channel
  s.registerTool('youtube_update_video', { description: 'Change the title, description, tags or privacy of a published YouTube video of this workspace (by post id).', inputSchema: { id: z.number().int(), title: z.string().max(100).optional(), description: z.string().max(5000).optional(), tags: z.array(z.string()).optional(), privacy: z.enum(['private', 'unlisted', 'public']).optional() } },
    safe(a => { const v = ownVideo(a.id); return runAs(account, () => yt().updateVideo(v, a)); }));
  s.registerTool('youtube_set_thumbnail', { description: 'Set a custom thumbnail (public image URL) on a published YouTube video of this workspace (by post id).', inputSchema: { id: z.number().int(), image_url: z.string() } },
    safe(a => { const v = ownVideo(a.id); return runAs(account, () => yt().setThumbnail(v, a.image_url)); }));
  s.registerTool('youtube_playlists', { description: "Playlists on this workspace's YouTube channel.", inputSchema: {} }, safe(() => runAs(account, () => yt().playlists())));
  s.registerTool('youtube_create_playlist', { description: "Create a playlist on this workspace's YouTube channel.", inputSchema: { title: z.string().min(1).max(150), privacy: z.enum(['private', 'unlisted', 'public']).default('public'), description: z.string().max(5000).optional() } },
    safe(a => runAs(account, () => yt().createPlaylist(a.title, a.privacy, a.description || ''))));
  s.registerTool('youtube_add_to_playlist', { description: 'Add a published YouTube video of this workspace (by post id) to a playlist.', inputSchema: { id: z.number().int(), playlist_id: z.string() } },
    safe(a => { const v = ownVideo(a.id); return runAs(account, () => yt().addToPlaylist(v, a.playlist_id)); }));

  // comments that came in on this workspace's posts
  s.registerTool('list_comments', { description: "Comments on this workspace's posts (Instagram, Facebook, YouTube).", inputSchema: { platform: z.enum(['instagram', 'facebook', 'youtube']).optional(), unreplied: z.boolean().optional(), limit: z.number().int().max(500).optional() } },
    safe(a => svc.comments({ account, platform: a.platform, unreplied: a.unreplied, limit: a.limit || 100 })));
  s.registerTool('reply_comment', { description: (autoPublish ? '' : 'Needs a workspace key set to publish without approval. ') + 'Reply publicly to a comment of this workspace (by inbox id), from this workspace\'s account.', inputSchema: { id: z.number().int(), text: z.string().min(1).max(1000) } },
    safe(a => {
      const c = require('../db').db.prepare('SELECT account FROM comments WHERE id=?').get(a.id);
      if (!c || c.account !== account) throw new Error('comment not found in this workspace');
      return svc.replyComment(a.id, a.text, autoPublish ? 'session' : 'mcp');
    }));
  // Pro add-on: DMs, knowledge base, AI reply drafts for this workspace
  for (const fn of require('../plugins').hooks.scopedMcpTools || []) { try { fn(s, { z, safe, svc, account, autoPublish }); } catch (e) { console.error('pro scoped tools:', e.message); } }

  // stats
  s.registerTool('post_stats', { description: 'Latest metrics of one post of this workspace (views, reach, watch time, likes, comments, shares, saves).', inputSchema: { id: z.number().int() } }, safe(a => { own(a.id); return svc.postStats(a.id); }));
  s.registerTool('workspace_stats', { description: "This workspace's followers per platform (live) and totals of its posts over the last N days.", inputSchema: { days: z.number().int().min(1).max(365).default(30) } }, safe(async a => {
    const { platforms } = require('../platforms'); const cfg = require('../config');
    const followers = await runAs(account, async () => {
      const out = {};
      for (const p of ['instagram', 'facebook', 'youtube']) { if (!cfg.has[p]) continue; try { out[p] = await platforms[p].account(); } catch (e) { out[p] = { error: e.message }; } }
      return out;
    }).catch(e => ({ error: e.message }));
    const posts = svc.listPosts({ account, from: Date.now() - a.days * 86400000, limit: 500 });
    const tot = { posts: posts.length, published: posts.filter(p => p.status === 'posted').length, views: 0, likes: 0, comments: 0, shares: 0, saves: 0 };
    for (const p of posts) for (const st of svc.postStats(p.id)) for (const k of ['views', 'likes', 'comments', 'shares', 'saves']) tot[k] += Number(st.metrics[k] || 0);
    return { account, days: a.days, followers, totals: tot };
  }));
  return s;
}

module.exports = { buildServer };
