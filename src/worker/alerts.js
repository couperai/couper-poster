'use strict';
// Alerts & reports via free channels: email (any SMTP, e.g. Gmail app password), Telegram bot, or a webhook
// (point the webhook at your own WhatsApp bot/CRM to get WhatsApp messages).
const cfg = require('../config');
const log = require('../log');
const { event } = require('../db');
const { footer, madeBy } = require('../brand');

let transporter = null;
function mailer() {
  if (!cfg.smtp.host || !cfg.alertEmailTo) return null;
  if (!transporter) {
    const nodemailer = require('nodemailer');
    transporter = nodemailer.createTransport({ host: cfg.smtp.host, port: cfg.smtp.port, secure: cfg.smtp.port === 465, auth: { user: cfg.smtp.user, pass: cfg.smtp.pass } });
  }
  return transporter;
}

async function send(title, text, { level = 'info', html } = {}) {
  if (!String(text).includes(footer)) text = `${text}\n\n${footer}`;
  const results = [];
  const m = mailer();
  if (m) results.push(m.sendMail({ from: cfg.smtp.from, to: cfg.alertEmailTo, subject: `[Couper Poster] ${title}`, text, html }).then(() => 'email'));
  if (cfg.telegramBotToken && cfg.telegramChatId) {
    results.push(fetch(`https://api.telegram.org/bot${cfg.telegramBotToken}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: cfg.telegramChatId, text: `${title}\n${text}`.slice(0, 4000), disable_web_page_preview: true }),
    }).then(r => { if (!r.ok) throw new Error('telegram ' + r.status); return 'telegram'; }));
  }
  if (cfg.alertWebhookUrl) {
    results.push(fetch(cfg.alertWebhookUrl, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(cfg.alertWebhookToken ? { Authorization: 'Bearer ' + cfg.alertWebhookToken } : {}) },
      body: JSON.stringify({ source: 'couper-poster', powered_by: madeBy, level, title, text }),
    }).then(r => { if (!r.ok) throw new Error('webhook ' + r.status); return 'webhook'; }));
  }
  const settled = await Promise.allSettled(results);
  const ok = settled.filter(s => s.status === 'fulfilled').map(s => s.value);
  settled.filter(s => s.status === 'rejected').forEach(s => log.warn('alert channel failed:', s.reason && s.reason.message));
  event(level, 'alert', `${title}: ${text.slice(0, 500)} [sent: ${ok.join(',') || 'none'}]`);
  return ok;
}

module.exports = { send };
