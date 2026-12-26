// One-time permission for the YouTube API (OAuth for a desktop app, with PKCE).
//   node scripts/youtube-auth.mjs
// Needs video/secrets/client_secret.json (downloaded from Google Cloud Console). Prints a link; open it in your own browser,
// choose the channel's Google account and press Allow. The refresh token is saved in video/secrets/token.json (git-ignored).
// After that the upload scripts need no sign-in. To revoke: https://myaccount.google.com/permissions
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve('video/secrets');
const secretFile = resolve(dir, 'client_secret.json'), tokenFile = resolve(dir, 'token.json');
if (!existsSync(secretFile)) { console.error('missing: ' + secretFile); process.exit(1); }
const cfg = JSON.parse(readFileSync(secretFile, 'utf8')).installed;
// youtube.force-ssl is the one YouTube asks for on captions; yt-analytics.readonly lets the report read our own channel's numbers (both added 2026-11-05)
const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube', 'https://www.googleapis.com/auth/youtube.force-ssl',
  'https://www.googleapis.com/auth/yt-analytics.readonly'];   // read-only channel statistics for the analytics report (added 2026-11-05)

const b64 = (b) => b.toString('base64url');
const verifier = b64(randomBytes(48)), challenge = b64(createHash('sha256').update(verifier).digest());
const state = b64(randomBytes(16));

const server = createServer();
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const redirect = `http://127.0.0.1:${server.address().port}`;

const url = cfg.auth_uri + '?' + new URLSearchParams({
  client_id: cfg.client_id, redirect_uri: redirect, response_type: 'code', scope: SCOPES.join(' '),
  access_type: 'offline', prompt: 'consent', state, code_challenge: challenge, code_challenge_method: 'S256',
});
console.log('\nOpen this link in your own browser (not the app pane), choose the channel account and press Allow:\n\n' + url + '\n');
console.log('Waiting up to 10 minutes ...');

const code = await new Promise((ok, fail) => {
  const timer = setTimeout(() => fail(new Error('timed out')), 10 * 60 * 1000);
  server.on('request', (req, res) => {
    const q = new URL(req.url, redirect).searchParams;
    if (!q.has('code') && !q.has('error')) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(q.get('code') && q.get('state') === state ? '<h2>Done. You can close this tab.</h2>' : '<h2>Not allowed. Go back to the terminal.</h2>');
    clearTimeout(timer);
    if (q.get('state') !== state) return fail(new Error('state mismatch'));
    q.get('code') ? ok(q.get('code')) : fail(new Error('Google said: ' + q.get('error')));
  });
}).finally(() => server.close());

const r = await fetch(cfg.token_uri, {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ code, client_id: cfg.client_id, client_secret: cfg.client_secret, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: verifier }),
});
const t = await r.json();
if (!r.ok || !t.refresh_token) { console.error('no refresh token received:', t.error || '', t.error_description || ''); process.exit(1); }
writeFileSync(tokenFile, JSON.stringify({ refresh_token: t.refresh_token, scope: t.scope, created: new Date().toISOString() }, null, 2) + '\n');
console.log('Saved video/secrets/token.json. Scopes granted: ' + t.scope);
