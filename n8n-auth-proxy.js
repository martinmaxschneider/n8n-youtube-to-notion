/**
 * Local-only reverse proxy that injects a long-lived n8n auth cookie.
 * n8n 1.0+ cannot disable the login UI; this keeps localhost usable without typing credentials.
 */
require('dotenv').config();

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const PUBLIC_PORT = Number(process.env.N8N_PORT || 4840);
const INTERNAL_PORT = Number(process.env.N8N_INTERNAL_PORT || 14840);
const JWT_SECRET = process.env.N8N_USER_MANAGEMENT_JWT_SECRET;
const JWT_HOURS = Number(process.env.N8N_USER_MANAGEMENT_JWT_DURATION_HOURS || 87600);
const COOKIE_NAME = 'n8n-auth';
const DB_PATH = process.env.N8N_DATABASE_PATH || path.join(os.homedir(), '.n8n', 'database.sqlite');

if (!JWT_SECRET) {
  console.error('Missing N8N_USER_MANAGEMENT_JWT_SECRET in .env');
  process.exit(1);
}

function base64url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function signJwt(payload, secret) {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64url(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const sig = crypto
    .createHmac('sha256', secret)
    .update(data)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `${data}.${sig}`;
}

function loadOwner() {
  if (!fs.existsSync(DB_PATH)) {
    throw new Error(`n8n database not found at ${DB_PATH}`);
  }
  const row = execFileSync(
    'sqlite3',
    [DB_PATH, 'SELECT id, email, password FROM user WHERE roleSlug = \'global:owner\' LIMIT 1;'],
    { encoding: 'utf8' },
  ).trim();
  if (!row) {
    throw new Error('No n8n owner user found — complete owner setup once, then restart.');
  }
  const [id, email, password] = row.split('|');
  return { id, email, password };
}

function makeToken() {
  const { id, email, password } = loadOwner();
  const hash = crypto
    .createHash('sha256')
    .update([email, password].join(':'))
    .digest('base64')
    .substring(0, 10);
  const now = Math.floor(Date.now() / 1000);
  return signJwt(
    { id, hash, usedMfa: false, iat: now, exp: now + JWT_HOURS * 3600 },
    JWT_SECRET,
  );
}

function mergeCookieHeader(existing, token) {
  const parts = String(existing || '')
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean)
    .filter((p) => !p.startsWith(`${COOKIE_NAME}=`));
  parts.push(`${COOKIE_NAME}=${token}`);
  return parts.join('; ');
}

function authSetCookie(token) {
  const maxAge = JWT_HOURS * 3600;
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

function normalizeSetCookie(value) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

let cachedToken = null;
let cachedAt = 0;

function getToken() {
  // Refresh hourly in case the owner password hash changes.
  if (!cachedToken || Date.now() - cachedAt > 60 * 60 * 1000) {
    cachedToken = makeToken();
    cachedAt = Date.now();
  }
  return cachedToken;
}

const server = http.createServer((req, res) => {
  let token;
  try {
    token = getToken();
  } catch (err) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`Auth proxy not ready: ${err.message}`);
    return;
  }

  const headers = { ...req.headers, host: `127.0.0.1:${INTERNAL_PORT}` };
  headers.cookie = mergeCookieHeader(req.headers.cookie, token);

  const upstream = http.request(
    {
      hostname: '127.0.0.1',
      port: INTERNAL_PORT,
      path: req.url,
      method: req.method,
      headers,
    },
    (upRes) => {
      const outHeaders = { ...upRes.headers };
      const cookies = normalizeSetCookie(upRes.headers['set-cookie']).filter(
        (c) => !c.startsWith(`${COOKIE_NAME}=`),
      );
      cookies.push(authSetCookie(token));
      outHeaders['set-cookie'] = cookies;
      res.writeHead(upRes.statusCode || 502, outHeaders);
      upRes.pipe(res);
    },
  );

  upstream.on('error', (err) => {
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`n8n upstream unavailable on :${INTERNAL_PORT} (${err.message})`);
  });

  req.pipe(upstream);
});

server.listen(PUBLIC_PORT, () => {
  console.log(`n8n auth proxy on http://localhost:${PUBLIC_PORT} → 127.0.0.1:${INTERNAL_PORT}`);
});
