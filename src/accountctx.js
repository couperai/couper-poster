'use strict';
// Run fn with one connected account's tokens (Pro add-on: workspace "ws:<id>"); no account = the .env account.
const cfg = require('./config');

async function runAs(account, fn) {
  if (!account) return fn();
  const { hooks } = require('./plugins');
  const creds = hooks.accountCreds ? await hooks.accountCreds(account) : null;
  if (!creds) throw Object.assign(new Error(`account ${account} is not connected`), { status: 409 });
  return cfg.withAccount({ ...creds, __account: account }, fn);
}

module.exports = { runAs };
