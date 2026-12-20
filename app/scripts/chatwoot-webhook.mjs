// Registers (or replaces) this app's webhook in Chatwoot, so the WhatsApp assistant receives messages.
//   npm run chatwoot:webhook              register using the current secret
//   npm run chatwoot:webhook -- --rotate  first generate a NEW secret in .env.local (restart the app after)
// Nothing secret is printed. Needs CHATWOOT_BASE_URL, CHATWOOT_ACCOUNT_ID and an administrator's
// CHATWOOT_API_TOKEN in .env.local, plus APP_PUBLIC_URL (the address Chatwoot can reach).
import './load-env.mjs';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const rotate = process.argv.includes('--rotate');
const need = (k) => { if (!process.env[k]) { console.error(`${k} is not set in .env.local`); process.exit(1); } return process.env[k]; };

if (rotate) {
  const secret = randomBytes(24).toString('hex');
  const lines = readFileSync('.env.local', 'utf8').split(/\r?\n/).filter((l) => !l.startsWith('CHATWOOT_BOT_WEBHOOK_SECRET='));
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  writeFileSync('.env.local', [...lines, `CHATWOOT_BOT_WEBHOOK_SECRET=${secret}`, ''].join('\n'));
  process.env.CHATWOOT_BOT_WEBHOOK_SECRET = secret;
  console.log('New webhook secret written to .env.local — restart the app: pm2 restart clinic-platform --update-env');
}

const base = need('CHATWOOT_BASE_URL').replace(/\/$/, '');
const account = need('CHATWOOT_ACCOUNT_ID');
const publicUrl = need('APP_PUBLIC_URL').replace(/\/$/, '');
const secret = need('CHATWOOT_BOT_WEBHOOK_SECRET');
const headers = { api_access_token: need('CHATWOOT_API_TOKEN'), 'Content-Type': 'application/json' };
const api = `${base}/api/v1/accounts/${account}/webhooks`;

const list = await (await fetch(api, { headers })).json();
const hooks = Array.isArray(list) ? list : list.payload?.webhooks ?? list.payload ?? [];
for (const h of hooks) {
  if (String(h.url).includes('/api/chatwoot/webhook')) {
    await fetch(`${api}/${h.id}`, { method: 'DELETE', headers });
    console.log(`Removed old webhook ${h.id}`);
  }
}
const res = await fetch(api, {
  method: 'POST',
  headers,
  body: JSON.stringify({ url: `${publicUrl}/api/chatwoot/webhook?token=${secret}`, subscriptions: ['message_created'] }),
});
console.log(res.ok ? 'Webhook registered (message created).' : `Chatwoot refused it: HTTP ${res.status} — the token must belong to an administrator.`);
process.exit(res.ok ? 0 : 1);
