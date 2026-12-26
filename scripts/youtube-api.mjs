// Small helper for the YouTube Data API: access token from the saved refresh token, and JSON calls.
// Keys live in video/secrets/ (git-ignored). Run scripts/youtube-auth.mjs once to create token.json.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const cfg = JSON.parse(readFileSync(resolve('video/secrets/client_secret.json'), 'utf8')).installed;
const { refresh_token } = JSON.parse(readFileSync(resolve('video/secrets/token.json'), 'utf8'));

let cached = null;
export async function accessToken() {
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const r = await fetch(cfg.token_uri, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: cfg.client_id, client_secret: cfg.client_secret, refresh_token, grant_type: 'refresh_token' }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`token refresh failed: ${j.error} ${j.error_description || ''}`);
  cached = { token: j.access_token, until: Date.now() + j.expires_in * 1000 };
  return cached.token;
}

export async function api(path, { method = 'GET', query = {}, body } = {}) {
  const url = `https://www.googleapis.com/youtube/v3/${path}?` + new URLSearchParams(query);
  const r = await fetch(url, {
    method, headers: { Authorization: `Bearer ${await accessToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${j.error?.message || ''}`);
  return j;
}
