// Checks the real database, file storage and AI service of a deployment. No secret is ever returned.
import { randomUUID } from 'node:crypto';
import * as c from './core.js';
import { providers } from '../_llm.js';

const check = async fn => { try { return { ok: true, ...await fn() }; } catch (e) { console.error(e.message); return { ok: false, error: e.code ?? e.name }; } };

export async function health({ files, ai }) {
  return {
    database: await check(async () => {
      const { n } = await c.one(`select count(*)::int as n from information_schema.tables where table_schema = current_schema()`);
      // Write, read back, and remove one marked row.
      const mark = randomUUID();
      await c.log(null, 'health.check', { mark });
      const row = await c.one(`select id from activity_logs where action = 'health.check' and detail->>'mark' = $1`, [mark]);
      await c.q('delete from activity_logs where id = $1', [row.id]);
      return { tables: n };
    }),
    setupCodeConfigured: (process.env.ADMIN_SETUP_CODE?.length ?? 0) > 0,
    setupCodeLongEnough: (process.env.ADMIN_SETUP_CODE?.length ?? 0) >= 12,
    privateFileStorage: await check(async () => {
      const path = `platform/health/${randomUUID()}`;
      await files.put(path, Buffer.from('%PDF-check'), 'application/pdf');
      const text = await new Response(await files.get(path)).text();
      await files.remove?.(path);
      c.need(text === '%PDF-check', 'File content differs.');
      return {};
    }),
    ai: await check(async () => {
      const llms = ai?.llms ?? providers();
      c.need(llms.length, 'No key');
      for (const llm of llms) {
        try {
          const { message } = await llm.chat([{ role: 'user', content: 'Reply with the single word OK.' }]);
          if (message.content) return { provider: llm.name };
        } catch (e) { console.error(llm.name, e.message); }
      }
      throw new Error('No provider answered');
    }),
  };
}
