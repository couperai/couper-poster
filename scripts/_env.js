'use strict';
// Helpers: update keys in .env (chmod 600) and read hidden input from terminal. Values are never printed.
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const ENV = process.env.COUPER_POSTER_ENV || path.resolve(__dirname, '..', '.env');

function setEnv(updates) {
  let txt = fs.existsSync(ENV) ? fs.readFileSync(ENV, 'utf8') : '';
  for (const [k, v] of Object.entries(updates)) {
    v = String(v).replace(/[\r\n]/g, ''); // no newline injection into .env
    const line = `${k}=${v.includes(' ') || v.includes('#') ? JSON.stringify(v) : v}`;
    const re = new RegExp(`^${k}=.*$`, 'm');
    txt = re.test(txt) ? txt.replace(re, () => line) : txt + (txt.endsWith('\n') || !txt ? '' : '\n') + line + '\n';
  }
  fs.writeFileSync(ENV, txt, { mode: 0o600 });
  fs.chmodSync(ENV, 0o600);
}

function ask(q, { hidden = false } = {}) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = function (s) { if (s.includes(q)) rl.output.write(s); else rl.output.write('*'); };
    }
    rl.question(q, a => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(a.trim()); });
  });
}

module.exports = { setEnv, ask, ENV };
