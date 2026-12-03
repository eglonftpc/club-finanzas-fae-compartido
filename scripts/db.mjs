// One query helper. Postgres when DATABASE_URL is set (Neon or Supabase).
// An in-memory PGlite database when it is not, so the game still runs here.
import { readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const databaseUrl = process.env.DATABASE_URL?.trim() ?? '';
let pool;
let local;

export function usingHostedDatabase() {
  return databaseUrl !== '';
}

export function statements(sql) {
  return sql.replace(/--[^\n]*/g, '').split(';').map(s => s.trim()).filter(Boolean);
}

export async function sql(text, params = []) {
  if (databaseUrl !== '') {
    pool ??= new pg.Pool({ connectionString: databaseUrl, max: 5 });
    return (await pool.query(text, params)).rows;
  }
  local ??= startLocal().catch(error => { local = undefined; throw error; });
  return (await (await local).query(text, params)).rows;
}

async function startLocal() {
  const db = new PGlite();
  const files = (await readdir(join(root, 'migrations')).catch(() => [])).filter(f => f.endsWith('.sql')).sort();
  for (const file of files) await db.exec(await readFile(join(root, 'migrations', file), 'utf8'));
  return db;
}

export async function ensureSchema() {
  if (databaseUrl === '') {
    await sql('select 1 as ok');
    return;
  }
  const files = (await readdir(join(root, 'migrations')).catch(() => [])).filter(f => f.endsWith('.sql')).sort();
  for (const file of files) {
    for (const statement of statements(await readFile(join(root, 'migrations', file), 'utf8'))) {
      await sql(statement);
    }
  }
}

export async function closeDatabase() {
  if (pool) await pool.end();
  if (local) await (await local).close();
}
