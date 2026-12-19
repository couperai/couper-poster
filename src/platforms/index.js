'use strict';
// Platform registry. Order = publish order (slowest processing first). "assist" platforms never auto-post.
const assist = require('./assist');
const platforms = {
  instagram: require('./instagram'),
  facebook: require('./facebook'),
  threads: require('./threads'),
  linkedin: require('./linkedin'),
  pinterest: require('./pinterest'),
  gbp: require('./gbp'),
  bluesky: require('./bluesky'),
  telegram: require('./telegram'),
  youtube: require('./youtube'),
  reddit: assist.reddit,
  quora: assist.quora,
};
const NAMES = Object.keys(platforms);
if (NAMES.join() !== require('./names').NAMES.join()) throw new Error('platforms/names.js out of sync');
const LABELS = { instagram: 'Instagram', facebook: 'Facebook', youtube: 'YouTube', linkedin: 'LinkedIn', gbp: 'Google Business', pinterest: 'Pinterest', threads: 'Threads', bluesky: 'Bluesky', telegram: 'Telegram', reddit: 'Reddit', quora: 'Quora' };
// platforms we read comments/reviews from
const COMMENT_PLATFORMS = NAMES.filter(n => platforms[n].comments);
const ACCOUNT_COMMENT_PLATFORMS = NAMES.filter(n => platforms[n].accountComments);
module.exports = { platforms, NAMES, LABELS, COMMENT_PLATFORMS, ACCOUNT_COMMENT_PLATFORMS };
