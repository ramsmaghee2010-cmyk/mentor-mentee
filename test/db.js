import { PGlite } from '@electric-sql/pglite';
export async function testDatabase() {
  const db = new PGlite();
  const run = on => (s, p) => on.query(s, p).then(r => r.rows);
  return { query: run(db), tx: fn => db.transaction(t => fn(run(t))) };
}
