// Runs after `next build`. Adds a Content-Security-Policy to every exported page (NFR-SEC-03).
// GitHub Pages cannot send headers, so it goes in a <meta> tag. Next.js puts small inline scripts in each page;
// instead of allowing every inline script, we allow exactly those, by hash. Injected scripts will not run.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import nextEnv from '@next/env';

nextEnv.loadEnvConfig(process.cwd());
const api = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co');
const ws = `${api.protocol === 'https:' ? 'wss' : 'ws'}://${api.host}`;

let count = 0;
for (const f of readdirSync('out', { recursive: true })) {
  if (!String(f).endsWith('.html')) continue;
  const path = join('out', String(f));
  const html = readFileSync(path, 'utf8');
  const hashes = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  const policy = [
    "default-src 'self'",
    `script-src 'self' ${[...new Set(hashes)].join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${api.origin}`,
    `connect-src 'self' ${api.origin} ${ws}`,
    "object-src 'none'", "base-uri 'self'", "form-action 'self'",
  ].join('; ');
  // straight after the charset, before any script
  const out = html.replace('<head><meta charSet="utf-8"/>', (head) => `${head}<meta http-equiv="Content-Security-Policy" content="${policy}"/>`);
  if (out === html) throw new Error(`No <head> in ${path}`);
  writeFileSync(path, out);
  count++;
}
console.log(`Content-Security-Policy added to ${count} pages`);
