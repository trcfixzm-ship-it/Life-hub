// Friendly one-step starter: creates .env, installs packages, starts the app, opens the browser.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const { spawn, spawnSync } = require('child_process');

const root = __dirname;
process.chdir(root);

const major = Number(process.versions.node.split('.')[0]);
if (major < 18) {
  console.log(`\nYour Node.js is too old (${process.versions.node}). Please install the LTS version from https://nodejs.org and try again.`);
  process.exit(1);
}

async function ask(rl, q) {
  process.stdout.write(q);
  rl.lines = rl.lines || rl[Symbol.asyncIterator]();
  const { value } = await rl.lines.next();
  return (value || '').trim();
}

async function makeEnv() {
  if (fs.existsSync('.env')) return;
  console.log('\nFirst-time setup. Two quick questions (you can press Enter to skip either one).\n');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const email = await ask(rl, 'Your email (this becomes the admin account): ');
  const wa = (await ask(rl, 'Your WhatsApp number with country code, digits only (e.g. 260971234567): ')).replace(/\D/g, '');
  rl.close();

  let env = fs.readFileSync('.env.example', 'utf8');
  const secret = crypto.randomBytes(48).toString('hex');
  env = env.replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${secret}`);
  if (email) env = env.replace(/^# ?ADMIN_EMAIL=.*$/m, `ADMIN_EMAIL=${email}`);
  env = env.replace(/^WHATSAPP_NUMBER=.*$/m, `WHATSAPP_NUMBER=${wa}`);
  fs.writeFileSync('.env', env);
  console.log('\nSettings saved to .env (a secret key was generated for you).');
  if (email) console.log(`IMPORTANT: create your account on the website using ${email} first. That account is the admin.`);
}

function install() {
  if (fs.existsSync(path.join('node_modules', 'express'))) return;
  console.log('\nInstalling the app\'s parts. This can take a few minutes the first time...\n');
  const r = spawnSync('npm', ['install'], { stdio: 'inherit', shell: true });
  if (r.status !== 0) {
    console.log('\nInstall failed. Check your internet connection and try again. If it keeps failing, send a screenshot of this window to whoever built the app.');
    process.exit(1);
  }
}

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? `start "" "${url}"`
    : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  spawn(cmd, { shell: true, stdio: 'ignore', detached: true }).unref();
}

(async () => {
  await makeEnv();
  install();
  require('dotenv').config();
  const port = process.env.PORT || 3000;
  console.log(`\nStarting the app. Your browser will open at http://localhost:${port}`);
  console.log('Keep this window open while you use the app. Close it to stop the app.\n');
  const server = spawn('node', ['src/server.js'], { stdio: 'inherit' });
  setTimeout(() => openBrowser(`http://localhost:${port}`), 2500);
  server.on('exit', (code) => {
    console.log(`\nThe app stopped${code ? ' because of an error (see messages above)' : ''}.`);
    process.exit(code || 0);
  });
})();
