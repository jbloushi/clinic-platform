// Loads app/.env.local and app/.env into process.env for the CLI scripts, the same way the
// running app sees them: a variable already set in the shell wins, then .env.local, then .env.
// Without this the scripts only saw .env (database URL) and silently ignored DATA_PROVIDER,
// USE_MOCK_DATA and the rest, which live in .env.local.
// Used as:  tsx --import ./scripts/load-env.mjs scripts/<script>.ts
import { existsSync, readFileSync } from 'node:fs';

function parse(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2];
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.lastIndexOf(quote) > 0) {
      value = value.slice(1, value.lastIndexOf(quote));
    } else {
      value = value.replace(/\s+#.*$/, '').trim(); // inline comment on an unquoted value
    }
    out[m[1]] = value;
  }
  return out;
}

for (const file of ['.env.local', '.env']) {
  if (!existsSync(file)) continue;
  for (const [key, value] of Object.entries(parse(readFileSync(file, 'utf8')))) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
