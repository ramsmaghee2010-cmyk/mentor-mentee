import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { SCHEMA } from '../../lib/schema.js';

// The database is injected, so tests can use an in-process Postgres.
let driver, ready;
export const useDatabase = d => { driver = d; ready = null; };
async function connect() {
  if (driver) return driver;
  // The Neon integration on this project adds its variables with a STORAGE_ prefix.
  const url = process.env.DATABASE_URL || process.env.STORAGE_DATABASE_URL || process.env.POSTGRES_URL || process.env.STORAGE_POSTGRES_URL;
  if (!url) throw new Fail('The database is not set up yet. Add a Postgres database in Vercel.', 503);
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 3, connectionTimeoutMillis: 10_000 });
  return (driver = {
    query: (s, p) => pool.query(s, p).then(r => r.rows),
    async tx(fn) {
      const c = await pool.connect();
      try {
        await c.query('begin');
        const out = await fn((s, p) => c.query(s, p).then(r => r.rows));
        await c.query('commit');
        return out;
      } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
    },
  });
}
export async function database() {
  const d = await connect();
  // One transaction with a lock: two servers starting together cannot collide, and a failure leaves no half-made schema.
  ready ??= d.tx(async run => {
    await run(`select pg_advisory_xact_lock(hashtext('mentortrack.schema'))`);
    for (const s of SCHEMA) await run(s);
  }).catch(e => { ready = null; throw e; });
  await ready;
  return d;
}
export const q = async (sql, params = []) => (await database()).query(sql, params);
export const one = async (sql, params) => (await q(sql, params))[0];
export const tx = async fn => (await database()).tx(fn);

export class Fail extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
export const need = (ok, message, status) => { if (!ok) throw new Fail(message, status); };

export const text = (v, label, { max = 200, min = 1 } = {}) => {
  const s = typeof v === 'string' ? v.trim() : '';
  need(s.length >= min, min > 1 ? `${label} needs at least ${min} characters.` : `${label} is required.`);
  need(s.length <= max, `${label} is too long.`);
  return s;
};
export const optional = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const int = (v, label) => { const n = Number(v); need(Number.isInteger(n) && n > 0, `${label} is required.`); return n; };
export const ids = v => [...new Set((Array.isArray(v) ? v : []).map(Number).filter(n => Number.isInteger(n) && n > 0))];
export const email = v => {
  const s = text(v, 'Email').toLowerCase();
  need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s), 'Enter a valid email address.');
  return s;
};
export const date = (v, label) => {
  need(typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) &&
    new Date(v).toISOString().startsWith(v), `${label} must be a date.`);
  return v;
};
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const sha = v => createHash('sha256').update(v).digest('hex');
export function hashPassword(password) {
  need(typeof password === 'string' && password.length >= 8 && password.length <= 200, 'Password needs at least 8 characters.');
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(password, salt, 64).toString('hex')}`;
}
export function checkPassword(password, stored) {
  const [salt, want] = stored.split(':');
  const got = scryptSync(String(password ?? ''), Buffer.from(salt, 'hex'), 64);
  return timingSafeEqual(got, Buffer.from(want, 'hex'));
}
export const sameSecret = (a, b) => !!a && !!b && timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(String(b))));

export async function newSession(userId) {
  const token = randomBytes(32).toString('base64url');
  await q(`insert into sessions values ($1, $2, now() + interval '12 hours')`, [sha(token), userId]);
  return token;
}
export const endSession = token => token && q('delete from sessions where token_hash = $1', [sha(token)]);
export const sessionUser = token => token ? one(
  `select u.id, u.role, u.name, u.email, u.must_change from sessions s join users u on u.id = s.user_id
   where s.token_hash = $1 and s.expires_at > now() and u.active`, [sha(token)]) : null;

export const notify = (userIds, message, link = '', dedupe = null) => Promise.all(ids(userIds).map(u =>
  q('insert into notifications(user_id, text, link, dedupe) values ($1,$2,$3,$4) on conflict do nothing', [u, message, link, dedupe])));
export const heads = async () => (await q(`select id from users where role = 'HEAD' and active`)).map(r => r.id);
export const log = (userId, action, detail = {}) =>
  q('insert into activity_logs(user_id, action, detail) values ($1,$2,$3)', [userId, action, JSON.stringify(detail)]);
