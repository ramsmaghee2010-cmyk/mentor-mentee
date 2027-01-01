// Checks the real database, file storage and AI service of a deployment. No secret is ever returned.
import { randomUUID } from 'node:crypto';
import * as c from './core.js';
import { providers } from '../_llm.js';
import { createHead } from './people.js';
import { demoGuard } from './demo.js';

// Each check has its own time limit, so one slow service cannot hide the others.
const check = async (name, fn, seconds = 20) => {
  const started = Date.now();
  let timer, out;
  try {
    const limit = new Promise((_, no) => { timer = setTimeout(() => no(new Error('timed out')), seconds * 1000); });
    out = { ok: true, ...await Promise.race([fn(), limit]) };
  } catch (e) { out = { ok: false, error: e.code ?? e.message.slice(0, 80) }; }
  clearTimeout(timer);
  out.ms = Date.now() - started;
  console.log('health', name, JSON.stringify(out));
  return out;
};

export async function health({ files, ai }) {
  const [database, privateFileStorage, aiResult, headSetup] = await Promise.all([
    check('database', async () => {
      const { n } = await c.one(`select count(*)::int as n from information_schema.tables where table_schema = current_schema()`);
      // Write, read back, and remove one marked row.
      const mark = randomUUID();
      await c.log(null, 'health.check', { mark });
      const row = await c.one(`select id from activity_logs where action = 'health.check' and detail->>'mark' = $1`, [mark]);
      await c.q('delete from activity_logs where id = $1', [row.id]);
      return { tables: n };
    }),
    check('storage', async () => {
      const path = `platform/health/${randomUUID()}`;
      await files.put(path, Buffer.from('%PDF-check'), 'application/pdf');
      const text = await new Response(await files.get(path)).text();
      await files.remove?.(path);
      c.need(text === '%PDF-check', 'File content differs.');
      return {};
    }),
    check('ai', async () => {
      const llms = ai?.llms ?? providers();
      c.need(llms.length, 'No key');
      for (const llm of llms) {
        try {
          const { message } = await llm.chat([{ role: 'user', content: 'Reply with the single word OK.' }]);
          if (message.content) return { provider: llm.name };
        } catch (e) { console.error(llm.name, e.message); }
      }
      throw new Error('No provider answered');
    }, 55),
    // First-time setup as a dry run: create the Head on the real database, then roll everything back.
    check('headSetup', async () => {
      const undo = new Error('undo');
      let headExists;
      await c.tx(async run => {
        headExists = (await run(`select 1 from users where role = 'HEAD'`)).length > 0;
        if (!headExists) await createHead(run, ['Health check', `${randomUUID()}@health.invalid`, c.hashPassword(randomUUID())]);
        throw undo;
      }).catch(e => { if (e !== undo) throw e; });
      return { headExists };
    }),
  ]);
  const length = process.env.ADMIN_SETUP_CODE?.length ?? 0;
  return { database, privateFileStorage, ai: aiResult, headSetup, previewHasOwnDatabase: demoGuard().allowed, setupCodeConfigured: length > 0, setupCodeAtLeast16: length >= 16 };
}
