'use strict';
/*
 * "Assist" platforms – Reddit and Quora. Their rules/APIs do not allow automated posting by tools like this
 * (Reddit: no automated posting as a user without approval; Quora: no public posting API). So at the scheduled
 * time Couper Poster sends YOU the ready text + a one-tap link, and marks the target "manual". You post it yourself.
 */
const cfg = require('../config');

function redditLink(post) {
  const o = post.options.reddit || {};
  const sub = (o.subreddit || cfg.redditSubreddit || '').replace(/^r\//, '');
  const title = (o.title || (post.options.youtube || {}).title || post.caption.split('\n')[0] || '').replace(/#\S+/g, '').trim().slice(0, 300);
  const q = new URLSearchParams({ title });
  const link = o.link || (post.video_url && !/raw\.githubusercontent/.test(post.video_url) ? post.video_url : '');
  if (link) q.set('url', link); else q.set('text', o.body || post.caption);
  return { url: sub ? `https://www.reddit.com/r/${sub}/submit?${q}` : `https://www.reddit.com/submit?${q}`, title, sub };
}

function make(id) {
  return {
    assist: true,
    async publish(post) {
      const alerts = require('../worker/alerts');
      let text, url;
      if (id === 'reddit') {
        const r = redditLink(post);
        url = r.url;
        text = `Reddit${r.sub ? ' r/' + r.sub : ''} par post karne ka time ho gaya.\nTitle: ${r.title}\n\nEk tap mein kholiye (title pehle se bhara hai):\n${url}\n\nSubreddit ke rules zaroor padh lijiye – self-promotion limit hoti hai.`;
      } else {
        const o = post.options.quora || {};
        url = o.question_url || 'https://www.quora.com/';
        text = `Quora par jawab dene ka time ho gaya.\n${o.question_url ? 'Sawaal: ' + o.question_url + '\n' : ''}\nTaiyaar jawab:\n${(o.answer || post.caption).slice(0, 3500)}\n\nCopy karke Quora par paste kijiye: ${url}`;
      }
      await alerts.send(`${id === 'reddit' ? 'Reddit' : 'Quora'}: post aapko karni hai`, text);
      return { done: true, manual: true, remote_id: null, permalink: url, state: {} };
    },
    async mediaInsights() { return { raw: {} }; },
    async account() { return { followers: null, name: id + ' (assist)' }; },
    types: ['post', 'reel', 'short', 'long', 'carousel'],
  };
}

module.exports = { reddit: make('reddit'), quora: make('quora'), redditLink };
