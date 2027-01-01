// Every request passes through here. The role check happens on the server, for every action.
import { randomUUID } from 'node:crypto';
import * as c from './core.js';
import { publicActions, anyone, headActions } from './people.js';
import { mentorActions, studentActions, sharedActions, canSee } from './work.js';
import { dashboardActions, headReportActions, csv } from './reports.js';
import { aiActions } from './ai.js';
import { health } from './health.js';
import { demoActions } from './demo.js';

const table = {};
const add = (roles, actions) => { for (const [name, fn] of Object.entries(actions)) table[name] = { roles, fn }; };
const ALL = ['STUDENT', 'MENTOR', 'HEAD'];
add(ALL, { ...anyone, ...sharedActions, ...dashboardActions, ...aiActions });
add(['STUDENT'], studentActions);
add(['MENTOR'], mentorActions);
add(['HEAD'], { ...headActions, ...headReportActions, ...demoActions });

const MAX_FILE = 4 * 1024 * 1024;
// The file's first bytes must match its extension.
const FILES = { pdf: ['application/pdf', '25504446'], png: ['image/png', '89504e47'], jpg: ['image/jpeg', 'ffd8ff'], jpeg: ['image/jpeg', 'ffd8ff'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '504b0304'],
  pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation', '504b0304'],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '504b0304'] };

const reply = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });
const cookie = (token, age) => `mt=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${age}`;
const tokenOf = req => /(?:^|;\s*)mt=([\w-]+)/.exec(req.headers.get('cookie') ?? '')?.[1];

export function handler({ files, ai } = {}) {
  return async function handle(req) {
    try {
      const url = new URL(req.url), token = tokenOf(req);
      // A page on another site must not be able to act for a signed-in user.
      const origin = req.headers.get('origin');
      if (req.method !== 'GET') c.need(!origin || new URL(origin).host === (req.headers.get('host') ?? url.host), 'Not allowed.', 403);
      const user = await c.sessionUser(token);

      // Deployment check for Preview only (Vercel protects previews with a login). It reports yes or no, never a value.
      if (req.method === 'GET' && url.searchParams.has('health') && process.env.VERCEL_ENV === 'preview') return reply(await health({ files, ai }));

      if (req.method === 'GET') {
        c.need(user, 'Please sign in.', 401);
        if (url.searchParams.has('file')) return await download(user, url.searchParams.get('file'));
        if (url.searchParams.get('export') === 'csv') return new Response('\ufeff' + await csv(user, url.searchParams), { headers: {
          'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="mentortrack.csv"', 'cache-control': 'no-store' } });
        c.need(false, 'Not found.', 404);
      }
      if (url.searchParams.has('upload')) {
        c.need(user?.role === 'STUDENT', 'Please sign in as a student.', 401);
        return reply(await upload(user, req, url.searchParams));
      }
      c.need(req.headers.get('content-type')?.startsWith('application/json'), 'Send JSON.', 415);
      const b = await req.json().catch(() => c.need(false, 'Invalid JSON.'));
      const name = String(b?.action_ ?? '');
      if (name === 'logout') { await c.endSession(token); return reply({ ok: true }, 200, { 'set-cookie': cookie('', 0) }); }
      let out;
      if (Object.hasOwn(publicActions, name)) out = await publicActions[name](b);
      else {
        c.need(user, 'Please sign in.', 401);
        const entry = Object.hasOwn(table, name) && table[name];
        c.need(entry && entry.roles.includes(user.role), 'You are not allowed to do that.', 403);
        c.need(!user.must_change || ['me', 'changePassword'].includes(name), 'Change your temporary password first.', 403);
        out = await entry.fn(b, user, ai);
      }
      if (out.token) return reply({ ok: true }, 200, { 'set-cookie': cookie(out.token, 43200) });
      return reply(out);
    } catch (e) {
      if (e.status) return reply({ error: e.message }, e.status);
      console.error(e);
      return reply({ error: 'Something went wrong. Please try again.' }, 500);
    }
  };

  async function upload(user, req, params) {
    const w = await c.one(`select w.id from tracking_workspaces w join workspace_students s on s.workspace_id = w.id
      and s.student_id = $2 and s.active where w.id = $1 and w.status = 'PUBLISHED'`, [c.int(params.get('workspace'), 'Workspace'), user.id]);
    c.need(w, 'Workspace not found.', 404);
    const name = c.text(params.get('upload'), 'File name', { max: 150 }).replace(/[^\w. ()-]/g, '_');
    const type = FILES[name.split('.').pop().toLowerCase()];
    c.need(type, 'Allowed files: PDF, PNG, JPG, DOCX, PPTX, XLSX.');
    c.need(Number(req.headers.get('content-length') ?? 0) <= MAX_FILE, 'The file must be under 4 MB.', 413);
    const data = Buffer.from(await req.arrayBuffer());
    c.need(data.length && data.length <= MAX_FILE, 'The file must be under 4 MB.', 413);
    c.need(data.toString('hex', 0, 4).startsWith(type[1]), 'That file does not match its extension.');
    const { n } = await c.one(`select count(*)::int as n from submission_files where owner_id = $1 and created_at > now() - interval '1 day'`, [user.id]);
    c.need(n < 30, 'Daily upload limit reached.', 429);
    const path = `platform/files/${randomUUID()}`;
    await files.put(path, data, type[0]);
    return c.one(`insert into submission_files(owner_id, workspace_id, path, name, mime, size) values ($1,$2,$3,$4,$5,$6) returning id, name`,
      [user.id, w.id, path, name, type[0], data.length]);
  }

  async function download(user, id) {
    const f = await c.one('select * from submission_files where id = $1', [c.int(id, 'File')]);
    c.need(f, 'File not found.', 404);
    if (f.owner_id !== user.id) {
      // Others may open it only through a submitted answer that they are allowed to see.
      const used = await c.q(`select a.submission_id from submission_answers a join custom_questions q on q.id = a.question_id and q.type = 'file'
        join student_submissions s on s.id = a.submission_id where s.student_id = $1 and s.status <> 'DRAFT' and a.value @> to_jsonb($2::int)`, [f.owner_id, f.id]);
      let ok = false;
      for (const u of used) ok ||= await canSee(u.submission_id, user).then(() => true, () => false);
      c.need(ok && user.role !== 'STUDENT', 'File not found.', 404);
    }
    return new Response(await files.get(f.path), { headers: { 'content-type': f.mime, 'cache-control': 'private, no-store',
      'content-disposition': `attachment; filename="${f.name}"`, 'x-content-type-options': 'nosniff' } });
  }
}
