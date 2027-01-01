import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../api/_p/core.js';
import { handler } from '../api/_p/router.js';
import { testDatabase } from './db.js';

test('demo data: refused on a shared database, complete and private on a separate one', async () => {
  c.useDatabase(await testDatabase());
  process.env.ADMIN_SETUP_CODE = 'setup-code-for-tests';
  const handle = handler({ files: {} });
  const client = () => {
    let cookie = '';
    return async (action_, body = {}, status = 200) => {
      const res = await handle(new Request('https://x.test/api/app', { method: 'POST', body: JSON.stringify({ ...body, action_ }),
        headers: { 'content-type': 'application/json', cookie } }));
      const out = await res.json();
      assert.equal(res.status, status, `${action_}: ${JSON.stringify(out)}`);
      cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      return out;
    };
  };
  const head = client();
  await head('setup', { name: 'Real Head', email: 'head@college.test', password: 'head-password', code: 'setup-code-for-tests' });
  await head('login', { email: 'head@college.test', password: 'head-password', role: 'HEAD' });
  const before = await c.one(`select * from users where role = 'HEAD'`);

  const shared = 'postgres://u:p@ep-main-pooler.neon.test/db';
  const refused = async env => {
    Object.assign(process.env, env);
    await head('loadDemo', { confirm: 'DEMO' }, 403);
    assert.equal((await c.one('select count(*)::int as n from users')).n, 1);
  };
  process.env.STORAGE_DATABASE_URL = shared;
  await refused({ VERCEL_ENV: 'production', DATABASE_URL: 'postgres://u:p@ep-preview.neon.test/db' });
  await refused({ VERCEL_ENV: 'preview', DATABASE_URL: '' });
  // The same server under its direct and pooled names still counts as shared.
  await refused({ VERCEL_ENV: 'preview', DATABASE_URL: 'postgres://u:p@ep-main.neon.test/db' });

  process.env.DATABASE_URL = 'postgres://u:p@ep-preview-pooler.neon.test/db';
  const out = await head('loadDemo', { confirm: 'DEMO' });
  console.log(JSON.stringify(out.counts));
  assert.deepEqual([out.counts.departments, out.counts.mentors, out.counts.students, out.counts.assignments, out.counts.workspaces], [9, 9, 45, 45, 18]);
  for (const s of ['SUBMITTED', 'UNDER_REVIEW', 'NEEDS_CORRECTION', 'APPROVED', 'SHARED_WITH_PLACEMENT']) assert.ok(out.counts.by_status[s] > 0, s);
  assert.deepEqual(out.checks, { mentorsChecked: 9, studentsChecked: 45, problems: [] });
  assert.deepEqual((await c.q(`select year, count(*)::int as n from student_profiles group by year order by year`)).map(r => r.year), [1, 2, 3, 4]);
  assert.deepEqual(await c.one(`select * from users where role = 'HEAD'`), before);

  const dash = await head('dashboard');
  assert.equal(dash.stats.Students, 45);
  assert.equal(dash.byDepartment.length, 9);
  assert.equal(dash.byYear.length, 4);
  assert.ok(dash.attention.some(s => s.level === 'CRITICAL') && dash.attention.length < 45 && dash.unread > 0);
  assert.equal((await head('monitoring')).mentors.filter(m => m.students === 5 && m.shared > 0 && m.pending_reviews > 0).length, 9);

  // The issued logins really work, through the same door the page uses.
  assert.equal(out.logins.length, 54);
  const mentor = client(), student = client();
  const m = out.logins.find(l => l.role === 'MENTOR'), s = out.logins.find(l => l.role === 'STUDENT');
  await mentor('login', { email: m.email, password: m.password, role: 'MENTOR' });
  await student('login', { email: s.email, password: s.password, role: 'STUDENT' });
  assert.equal((await mentor('myStudents')).students.length, 5);
  assert.equal((await mentor('submissions')).items.every(x => x.mentor === m.name), true);
  assert.equal((await student('submissions')).items.every(x => x.student === s.name), true);
  await student('students', {}, 403);
  await student('loadDemo', { confirm: 'DEMO' }, 403);
  await mentor('loadDemo', { confirm: 'DEMO' }, 403);

  // Running it again adds nothing.
  const again = await head('loadDemo', { confirm: 'DEMO' });
  for (const k of ['mentors', 'students', 'workspaces', 'submissions', 'remarks', 'history_entries', 'shared_reports']) assert.equal(again.counts[k], out.counts[k], k);
});
