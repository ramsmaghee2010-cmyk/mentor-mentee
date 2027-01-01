import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../api/_p/core.js';
import { handler } from '../api/_p/router.js';
import { SCHEMA } from '../lib/schema.js';
import { testDatabase } from './db.js';

const store = new Map();
let aiCalls = [], aiFails = false;
const llm = { name: 'fake', async chat(messages) {
  if (aiFails) throw new Error('503');
  aiCalls.push(structuredClone(messages));
  if (messages.at(-1).role !== 'tool') return { message: { role: 'assistant', tool_calls: [{ id: '1', type: 'function', function: { name: 'list_submissions', arguments: '{}' } }] } };
  return { message: { role: 'assistant', content: `S1 has submitted.` } };
} };
const handle = handler({ files: { put: async (p, d) => store.set(p, d), get: async p => store.get(p), remove: async p => store.delete(p) }, ai: { llms: [llm] } });

function client() {
  let cookie = '';
  const send = async (url, init = {}) => {
    const r = await handle(new Request(`https://x.test/api/app${url}`, { ...init, headers: { cookie, ...init.headers } }));
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return r;
  };
  const api = async (action_, body = {}, want = 200) => {
    const r = await send('', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, action_ }) });
    const out = await r.json();
    assert.equal(r.status, want, `${action_}: ${r.status} ${out.error ?? ''}`);
    return out;
  };
  return { api, send };
}

test('the whole workflow with three roles', async () => {
  // With TEST_PG_URL the real driver is used against a real, empty PostgreSQL server.
  const db = process.env.TEST_PG_URL ? null : await testDatabase();
  if (db) c.useDatabase(db); else process.env.STORAGE_DATABASE_URL = process.env.TEST_PG_URL;
  process.env.ADMIN_SETUP_CODE = 'setup-code-for-tests';
  const head = client(), a = client(), b = client(), s1 = client(), s2 = client(), anon = client();
  const pw = 'password-123';

  // Head setup, once only, and never without the code.
  assert.equal((await anon.api('info')).needsSetup, true);
  const admin = { name: 'Head', email: 'head@c.edu', password: pw };
  await anon.api('setup', { ...admin, code: 'wrong' }, 403);
  for (let i = 0; i < 4; i++) await anon.api('setup', { ...admin, code: 'wrong' }, 403);
  await anon.api('setup', { ...admin, code: 'setup-code-for-tests' }, 429);
  await c.q(`delete from login_failures where email = 'setup'`);
  await anon.api('setup', { ...admin, code: 'setup-code-for-tests' });
  await anon.api('setup', { ...admin, email: 'h2@c.edu', code: 'setup-code-for-tests' }, 409);
  await head.api('login', { ...admin, role: 'HEAD' });

  await head.api('addDepartment', { name: 'CSE' });
  const dep = (await anon.api('info')).departments[0].id;
  for (const [name, mail, emp] of [['Mentor A', 'a@c.edu', 'E1'], ['Mentor B', 'b@c.edu', 'E2']])
    await head.api('addMentor', { name, email: mail, employeeId: emp, departmentId: dep, password: pw });

  // Student registration: the three academic fields cannot be skipped; register numbers are unique.
  const reg = { name: 'Asha', email: 's1@c.edu', registerNumber: '21cs001', departmentId: dep, year: 3, password: pw, confirm: pw };
  for (const missing of ['registerNumber', 'departmentId', 'year']) await anon.api('register', { ...reg, [missing]: '' }, 400);
  await anon.api('register', { ...reg, confirm: 'different-123' }, 400);
  await anon.api('register', reg);
  await anon.api('register', { ...reg, email: 'other@c.edu', registerNumber: '21CS001' }, 409);
  await anon.api('register', { ...reg, name: 'Bala', email: 's2@c.edu', registerNumber: '21CS002' });
  await s1.api('login', { role: 'STUDENT', email: '21cs001', password: pw });
  await s2.api('login', { role: 'STUDENT', email: 's2@c.edu', password: pw });
  await anon.api('login', { role: 'HEAD', email: 's1@c.edu', password: pw }, 401);

  const students = (await head.api('students')).students;
  const mentors = (await head.api('mentors')).mentors;
  const [asha, bala] = students, [mA, mB] = mentors;
  await head.api('assign', { mentorId: mA.id, studentIds: [asha.id] });
  await head.api('assign', { mentorId: mB.id, studentIds: [bala.id] });
  await head.api('addCollegeAssignment', { title: 'Internship progress', year: 3, departmentId: dep });

  // Mentors must change their temporary password before anything else.
  await a.api('login', { role: 'MENTOR', email: 'a@c.edu', password: pw });
  await a.api('myStudents', {}, 403);
  await a.api('changePassword', { current: pw, password: 'new-password-1' });
  await b.api('login', { role: 'MENTOR', email: 'b@c.edu', password: pw });
  await b.api('changePassword', { current: pw, password: 'new-password-2' });
  assert.deepEqual((await a.api('myStudents')).students.map(s => s.name), ['Asha']);
  assert.equal((await a.api('collegeAssignments')).items.length, 1);

  // Workspace and form.
  const w = { name: 'Weekly progress', startDate: '2026-01-01', frequency: 'WEEKLY', studentIds: [asha.id] };
  await a.api('saveWorkspace', { ...w, studentIds: [bala.id] }, 403);
  const { id } = await a.api('saveWorkspace', w);
  await b.api('workspace', { id }, 404);
  await b.api('saveForm', { id, questions: [] }, 404);
  await a.api('publish', { id }, 400);
  const form = [
    { key: 'done', type: 'long', title: 'Work done', required: true },
    { key: 'stage', type: 'single', title: 'Status', options: ['Planning', 'Testing'], required: true },
    { key: 'tech', type: 'multiple', title: 'Technologies', options: ['Python', 'React'] },
    { key: 'team', type: 'dropdown', title: 'Team', options: ['Solo', 'Group'] },
    { key: 'pct', type: 'percent', title: 'Progress' }, { key: 'link', type: 'url', title: 'GitHub' },
    { key: 'doc', type: 'file', title: 'Report' },
  ];
  await a.api('saveForm', { id, questions: form });
  await a.api('publish', { id });

  // Student isolation and server-side validation.
  assert.equal((await s1.api('myWorkspaces')).items[0].pending, true);
  assert.equal((await s2.api('myWorkspaces')).items.length, 0);
  await s2.api('openWorkspace', { id }, 404);
  let open = await s1.api('openWorkspace', { id });
  const q = Object.fromEntries(open.questions.map(x => [x.key, x.id]));
  const answers = { [q.done]: 'Built the login page', [q.stage]: 'Testing', [q.tech]: ['Python'], [q.team]: 'Solo', [q.pct]: 40, [q.link]: 'https://github.com/x/y' };
  for (const bad of [{ [q.stage]: 'Finished' }, { [q.pct]: 140 }, { [q.link]: 'javascript:alert(1)' }, { [q.done]: '' }, { [q.doc]: [999] }])
    await s1.api('submit', { id, versionId: open.versionId, answers: { ...answers, ...bad } }, 400);

  const upload = (who, name, bytes) => who.send(`?upload=${name}&workspace=${id}`, { method: 'POST', body: bytes });
  assert.equal((await upload(s1, 'x.pdf', 'not a pdf')).status, 400);
  assert.equal((await upload(s1, 'x.exe', '%PDF')).status, 400);
  assert.equal((await upload(s2, 'x.pdf', '%PDF-1')).status, 404);
  const file = await (await upload(s1, 'report.pdf', '%PDF-1.4 test')).json();

  await s1.api('submit', { id, versionId: open.versionId, answers: { [q.done]: 'half' }, draft: true });
  assert.equal((await a.api('submissions')).items.length, 0, 'mentor does not see drafts');
  assert.equal((await s1.api('openWorkspace', { id })).prefill[q.done], 'half');
  const first = await s1.api('submit', { id, versionId: open.versionId, answers: { ...answers, [q.doc]: [file.id] } });
  assert.ok((await a.api('notifications')).items.some(n => n.text.startsWith('New submission')));

  // Who may read it.
  await a.api('submission', { id: first.id });
  await b.api('submission', { id: first.id }, 404);
  await s2.api('submission', { id: first.id }, 404);
  assert.equal((await a.send(`?file=${file.id}`)).status, 200);
  assert.equal((await head.send(`?file=${file.id}`)).status, 200);
  assert.equal((await b.send(`?file=${file.id}`)).status, 404);
  assert.equal((await s2.send(`?file=${file.id}`)).status, 404);
  assert.equal((await anon.send(`?file=${file.id}`)).status, 401);
  await s1.api('review', { id: first.id, action: 'approve' }, 403);
  await b.api('review', { id: first.id, action: 'approve' }, 404);
  await head.api('review', { id: first.id, action: 'approve' }, 403);
  await s1.api('students', {}, 403);
  await anon.api('students', {}, 401);

  // Correction, resubmission (earlier version kept), approval, sharing.
  await a.api('review', { id: first.id, action: 'correction' }, 400);
  await a.api('review', { id: first.id, action: 'correction', remark: 'Add test results', note: 'secret note' });
  assert.equal((await s1.api('submission', { id: first.id })).remarks.length, 1, 'internal notes stay private');
  await a.api('saveForm', { id, questions: [...form, { key: 'extra', type: 'short', title: 'Blockers' }] });
  await a.api('publish', { id });
  open = await s1.api('openWorkspace', { id });
  const q2 = Object.fromEntries(open.questions.map(x => [x.key, x.id]));
  assert.equal(open.prefill[q2.done], 'Built the login page', 'answers survive a form change');
  const second = await s1.api('submit', { id, versionId: open.versionId, answers: { [q2.done]: '=HYPERLINK("x")', [q2.stage]: 'Testing' } });
  assert.notEqual(second.id, first.id);
  assert.equal((await s1.api('submission', { id: first.id })).answers[q.done], 'Built the login page');
  assert.equal((await s1.api('submission', { id: first.id })).questions.length, 7);
  await a.api('share', { id: second.id }, 409);
  await a.api('review', { id: second.id, action: 'approve', remark: 'Good', progress: 'On track' });
  await a.api('share', { id: second.id });
  await a.api('share', { id: second.id }, 409);

  // Placement Head: mentor, then students, then the report.
  const mon = (await head.api('monitoring')).mentors;
  assert.deepEqual([mon[0].students, mon[0].shared, mon[1].shared], [1, 1, 0]);
  const under = (await head.api('mentorStudents', { id: mA.id })).students;
  assert.equal(under[0].work[0].status, 'SHARED_WITH_PLACEMENT');
  assert.equal(under[0].work[0].remark, 'Good');
  assert.equal((await head.api('student', { id: asha.id })).submissions.length, 2);
  const report = (await head.api('reports')).items[0];
  const full = await head.api('report', { id: report.id });
  assert.ok(full.history.some(h => h.to_status === 'APPROVED'));
  assert.ok(!JSON.stringify(full).includes('secret note'));
  await b.api('report', { id: report.id }, 404);
  await head.api('decide', { id: report.id, action: 'return' }, 400);
  await head.api('decide', { id: report.id, action: 'acknowledge', comment: 'Noted' });
  await head.api('decide', { id: report.id, action: 'acknowledge' }, 409);
  assert.equal((await s1.api('submission', { id: second.id })).submission.status, 'ACKNOWLEDGED');

  for (const who of [head, a, b, s1]) assert.ok((await who.api('dashboard')).stats);
  const csv = await (await head.send('?export=csv')).text();
  assert.ok(csv.includes('21CS001'));
  assert.ok(!(await (await b.send('?export=csv')).text()).includes('21CS001'));
  assert.equal((await s1.send('?export=csv')).status, 403);

  // AI: scoped to the caller, names hidden from the provider, errors handled.
  aiCalls = [];
  assert.equal((await a.api('ask', { question: 'Did Asha submit?' })).reply, 'Asha has submitted.');
  assert.ok(!JSON.stringify(aiCalls).includes('Asha'));
  aiCalls = [];
  await b.api('ask', { question: 'Who submitted?' });
  assert.equal(aiCalls.at(-1).at(-1).content, '[]', 'another mentor sees none of it');
  aiFails = true;
  await s1.api('ask', { question: 'What is pending?' }, 502);

  // Unassigning removes the mentor's access; deactivating ends sessions; repeated bad logins lock.
  await head.api('assign', { mentorId: mA.id, studentIds: [asha.id], active: false });
  await a.api('submission', { id: second.id }, 404);
  await head.api('setActive', { id: bala.id, active: false });
  await s2.api('me', {}, 401);
  for (let i = 0; i < 5; i++) await anon.api('login', { role: 'HEAD', email: admin.email, password: 'nope' }, 401);
  await anon.api('login', { role: 'HEAD', ...admin }, 429);

  // Requests from another website are refused. Running the migration again keeps the data.
  assert.equal((await head.send('', { method: 'POST', headers: { origin: 'https://evil.test', 'content-type': 'application/json' }, body: '{"action_":"me"}' })).status, 403);
  for (const s of SCHEMA) await c.q(s);
  assert.equal((await head.api('students')).students.length, 2);

  // The health check exists on Preview only and shows no values.
  assert.equal((await anon.send('?health')).status, 401);
  process.env.VERCEL_ENV = 'preview';
  aiFails = false;
  const h = await (await anon.send('?health')).json();
  assert.deepEqual([h.database.ok, h.privateFileStorage.ok, h.setupCodeConfigured], [true, true, true]);
  assert.ok(!JSON.stringify(h).includes('setup-code-for-tests'));
  assert.deepEqual([h.headSetup.ok, h.headSetup.headExists], [true, true]);
  // With no Head yet, the dry run must leave no account behind.
  await c.q(`update users set role = 'MENTOR' where role = 'HEAD'`);
  const dry = await (await anon.send('?health')).json();
  assert.deepEqual([dry.headSetup.ok, dry.headSetup.headExists], [true, false]);
  assert.equal((await c.q(`select 1 from users where role = 'HEAD' or email like '%@health.invalid'`)).length, 0);
  delete process.env.VERCEL_ENV;
});
