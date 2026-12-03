// Serves the town and the account API on one origin.
// DATABASE_URL (Neon or Supabase Postgres) keeps the players. Without it, PGlite does.
import { createServer } from 'node:http';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { closeDatabase, ensureSchema, sql, usingHostedDatabase } from './db.mjs';
import { marketQuote } from './market.mjs';

const scryptAsync = promisify(scrypt);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 5173);
const COOKIE = 'll_session';
const MAX_SAVE = 500_000;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

function send(res, status, body, headers = {}) {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    'content-type': typeof body === 'string' || Buffer.isBuffer(body) ? (headers['content-type'] || 'text/plain; charset=utf-8') : 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_SAVE + 10_000) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function cookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return '';
}

function sessionCookie(token, secure) {
  const flags = [`${COOKIE}=${encodeURIComponent(token)}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=2592000'];
  if (secure) flags.push('Secure');
  return flags.join('; ');
}

function clearCookie(secure) {
  const flags = [`${COOKIE}=`, 'HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=0'];
  if (secure) flags.push('Secure');
  return flags.join('; ');
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 32);
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}

async function checkPassword(password, stored) {
  const [kind, saltHex, hashHex] = String(stored || '').split(':');
  if (kind !== 'scrypt' || !saltHex || !hashHex) return false;
  const actual = await scryptAsync(password, Buffer.from(saltHex, 'hex'), 32);
  const expected = Buffer.from(hashHex, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function validEmail(email) {
  return typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function playerFor(req) {
  const token = cookie(req, COOKIE);
  if (!token) return null;
  const rows = await sql(
    'select p.id, p.email from sessions s join players p on p.id = s.player_id where s.token = $1',
    [token],
  );
  return rows[0] || null;
}

async function openSession(res, playerId, secure) {
  const token = randomBytes(32).toString('hex');
  await sql('insert into sessions (token, player_id) values ($1, $2)', [token, playerId]);
  return sessionCookie(token, secure);
}

async function handleApi(req, res, url) {
  const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
  try {
    if (req.method === 'GET' && url.pathname === '/api/market/quote') {
      try {
        return send(res, 200, await marketQuote());
      } catch (error) {
        console.error('market quote failed');
        return send(res, error.status || 502, { error: 'The delayed quote is not available right now.' });
      }
    }
    if (req.method === 'GET' && url.pathname === '/api/account/session') {
      const player = await playerFor(req);
      if (!player) return send(res, 401, { error: 'Sign in first.' });
      return send(res, 200, { email: player.email });
    }
    if (req.method === 'POST' && (url.pathname === '/api/account/signup' || url.pathname === '/api/account/login')) {
      const body = JSON.parse(await readBody(req) || '{}');
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!validEmail(email) || password.length < 8 || password.length > 72) {
        return send(res, 400, { error: 'Use an email and a password of 8 to 72 characters.' });
      }
      if (url.pathname === '/api/account/signup') {
        const id = randomBytes(16).toString('hex');
        try {
          await sql('insert into players (id, email, password_hash) values ($1, $2, $3)', [id, email, await hashPassword(password)]);
        } catch (error) {
          if (error.code === '23505') return send(res, 409, { error: 'That email already has a ledger. Sign in.' });
          throw error;
        }
        const setCookie = await openSession(res, id, secure);
        return send(res, 201, { email }, { 'set-cookie': setCookie });
      }
      const rows = await sql('select id, password_hash from players where email = $1', [email]);
      const player = rows[0];
      if (!player || !(await checkPassword(password, player.password_hash))) {
        return send(res, 401, { error: 'Email or password does not match.' });
      }
      const setCookie = await openSession(res, player.id, secure);
      return send(res, 200, { email }, { 'set-cookie': setCookie });
    }
    if (req.method === 'POST' && url.pathname === '/api/account/logout') {
      const token = cookie(req, COOKIE);
      if (token) await sql('delete from sessions where token = $1', [token]);
      return send(res, 204, '', { 'content-type': 'text/plain; charset=utf-8', 'set-cookie': clearCookie(secure) });
    }
    if (url.pathname === '/api/account/save') {
      const player = await playerFor(req);
      if (!player) return send(res, 401, { error: 'Sign in first.' });
      if (req.method === 'GET') {
        const rows = await sql('select payload from saves where player_id = $1', [player.id]);
        if (!rows[0]) return send(res, 200, { save: null });
        try { return send(res, 200, { save: JSON.parse(rows[0].payload) }); }
        catch { return send(res, 200, { save: null }); }
      }
      if (req.method === 'PUT') {
        const raw = await readBody(req);
        if (raw.length > MAX_SAVE) return send(res, 413, { error: 'That save is too large.' });
        let save;
        try { save = JSON.parse(raw); } catch { return send(res, 400, { error: 'The save was not valid JSON.' }); }
        if (!save || typeof save !== 'object' || Array.isArray(save) || save.v !== 2 || save.started !== true) {
          return send(res, 400, { error: 'The save is not a Ledgerlands game.' });
        }
        await sql(
          `insert into saves (player_id, payload, updated_at) values ($1, $2, now())
           on conflict (player_id) do update set payload = excluded.payload, updated_at = now()`,
          [player.id, JSON.stringify(save)],
        );
        return send(res, 204, '', { 'content-type': 'text/plain; charset=utf-8' });
      }
      if (req.method === 'DELETE') {
        await sql('delete from saves where player_id = $1', [player.id]);
        return send(res, 204, '', { 'content-type': 'text/plain; charset=utf-8' });
      }
    }
    return send(res, 404, { error: 'Not found.' });
  } catch (error) {
    if (error.status === 413) return send(res, 413, { error: 'That save is too large.' });
    if (error instanceof SyntaxError) return send(res, 400, { error: 'The request was not valid JSON.' });
    if (!usingHostedDatabase()) console.error('account request failed', error);
    else console.error('account request failed');
    return send(res, 500, { error: 'The account server could not finish that.' });
  }
}

async function serveFile(req, res, url) {
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  if (rel.split('/').some(part => part === '..' || part === '.env' || part.startsWith('.env'))) return send(res, 403, 'Forbidden');
  const file = resolve(root, rel);
  if (file !== root && !file.startsWith(root + sep)) return send(res, 403, 'Forbidden');
  if (rel.split('/').includes('node_modules') || rel.split('/').includes('.git')) return send(res, 403, 'Forbidden');
  const type = TYPES[extname(file).toLowerCase()];
  if (!type) return send(res, 404, 'Not found');
  try {
    const body = await readFile(file);
    send(res, 200, body, { 'content-type': type, 'cache-control': 'no-store' });
  } catch {
    send(res, 404, 'Not found');
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  return serveFile(req, res, url);
});

try {
  await ensureSchema();
} catch (error) {
  if (usingHostedDatabase()) console.error('account database failed');
  else console.error('local database failed', error);
  process.exit(1);
}

server.listen(port, '127.0.0.1', () => {
  console.log(`Ledgerlands accounts on http://127.0.0.1:${port} (${usingHostedDatabase() ? 'hosted Postgres' : 'local Postgres'})`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    server.close();
    await closeDatabase();
    process.exit(0);
  });
}
