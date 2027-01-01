// Workspaces, the form builder, submissions, reviews and shared reports.
import { randomUUID } from 'node:crypto';
import * as c from './core.js';
const { q, one, tx, need, text, optional, int, ids, date } = c;

export const TYPES = ['short', 'long', 'single', 'multiple', 'dropdown', 'number', 'date', 'url', 'file', 'checkbox', 'rating', 'percent'];
const CHOICE = ['single', 'multiple', 'dropdown'];
const FREQUENCY = { ONCE: 0, DAILY: 1, WEEKLY: 7, MONTHLY: 30, CUSTOM: null };

// ---- access rules: every read and write of someone's work goes through these ----
export const myStudents = async mentorId => (await q(
  `select a.student_id as id from mentor_student_assignments a join users u on u.id = a.student_id
   where a.mentor_id = $1 and a.active and u.active`, [mentorId])).map(r => r.id);

async function ownWorkspace(id, mentor) {
  const w = await one('select * from tracking_workspaces where id = $1 and mentor_id = $2', [int(id, 'Workspace'), mentor.id]);
  need(w, 'Workspace not found.', 404);
  return w;
}
async function studentWorkspace(id, student) {
  const w = await one(
    `select w.*, u.name as mentor from tracking_workspaces w join users u on u.id = w.mentor_id
     join workspace_students ws on ws.workspace_id = w.id and ws.student_id = $2 and ws.active
     join mentor_student_assignments a on a.mentor_id = w.mentor_id and a.student_id = $2 and a.active
     where w.id = $1 and w.status <> 'DRAFT'`, [int(id, 'Workspace'), student.id]);
  need(w, 'Workspace not found.', 404);
  return w;
}
export async function canSee(submissionId, u) {
  const s = await one(`select s.*, w.mentor_id, w.name as workspace from student_submissions s
    join tracking_workspaces w on w.id = s.workspace_id where s.id = $1`, [int(submissionId, 'Submission')]);
  const ok = s && (
    u.role === 'STUDENT' ? s.student_id === u.id
    : s.status === 'DRAFT' ? false
    : u.role === 'HEAD' ? true
    : s.mentor_id === u.id && (await myStudents(u.id)).includes(s.student_id));
  need(ok, 'Submission not found.', 404);
  return s;
}

// ---- forms ----
export async function questions(versionId) {
  const list = await q('select * from custom_questions where form_version_id = $1 order by position', [versionId]);
  const options = await q(`select o.question_id, o.label from question_options o join custom_questions c on c.id = o.question_id
    where c.form_version_id = $1 order by o.position`, [versionId]);
  return list.map(x => ({
    id: x.id, key: x.key, title: x.title, description: x.description, type: x.type, required: x.required, placeholder: x.placeholder,
    min: x.min_value === null ? null : Number(x.min_value), max: x.max_value === null ? null : Number(x.max_value),
    options: options.filter(o => o.question_id === x.id).map(o => o.label),
  }));
}
const latestVersion = (wid, published) => one(`select * from workspace_form_versions where workspace_id = $1
  ${published ? 'and published_at is not null' : ''} order by version desc limit 1`, [wid]);

function cleanQuestions(list) {
  need(Array.isArray(list) && list.length <= 50, 'A form can have up to 50 questions.');
  const keys = new Set();
  return list.map((x, i) => {
    const label = `Question ${i + 1}`;
    need(TYPES.includes(x?.type), `${label}: choose a question type.`);
    const options = CHOICE.includes(x.type) ? [...new Set((x.options ?? []).map(o => optional(o, 200)).filter(Boolean))] : [];
    need(!CHOICE.includes(x.type) || (options.length >= 2 && options.length <= 40), `${label}: add 2 to 40 different options.`);
    const num = v => (v === '' || v === null || v === undefined ? null : (need(Number.isFinite(Number(v)), `${label}: limits must be numbers.`), Number(v)));
    const min = num(x.min), max = num(x.max);
    need(min === null || max === null || min <= max, `${label}: the minimum is larger than the maximum.`);
    let key = typeof x.key === 'string' && /^[\w-]{1,40}$/.test(x.key) ? x.key : randomUUID();
    if (keys.has(key)) key = randomUUID();
    keys.add(key);
    return { key, type: x.type, options, min, max, required: !!x.required, title: text(x.title, `${label} title`, { max: 300 }),
      description: optional(x.description, 1000), placeholder: optional(x.placeholder, 200) };
  });
}

export async function cleanAnswer(x, v, fileCheck) {
  const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) || (x.type === 'checkbox' && v === false);
  if (empty) return { empty: true };
  const bad = m => { throw new c.Fail(`${x.title}: ${m}`); };
  const range = (n, lo, hi, what) => { if ((lo !== null && n < lo) || (hi !== null && n > hi)) bad(`${what} must be between ${lo ?? 'any'} and ${hi ?? 'any'}.`); };
  switch (x.type) {
    case 'short': case 'long': {
      if (typeof v !== 'string') bad('type your answer.');
      const s = v.trim();
      if (!s) return { empty: true };
      range(s.length, x.min, Math.min(x.max ?? Infinity, x.type === 'short' ? 500 : 10000), 'length');
      return { value: s };
    }
    case 'single': case 'dropdown':
      if (!x.options.includes(v)) bad('choose one of the options.');
      return { value: v };
    case 'multiple':
      if (!Array.isArray(v) || !v.every(o => x.options.includes(o))) bad('choose from the options.');
      return { value: [...new Set(v)] };
    case 'number': case 'percent': case 'rating': {
      const n = Number(v);
      if (typeof v === 'boolean' || !Number.isFinite(n)) bad('enter a number.');
      if (x.type === 'number') range(n, x.min, x.max, 'value');
      else {
        if (!Number.isInteger(n)) bad('enter a whole number.');
        if (x.type === 'percent') range(n, 0, 100, 'value'); else range(n, 1, 5, 'rating');
      }
      return { value: n };
    }
    case 'date': return { value: date(v, x.title) };
    case 'url': {
      let url; try { url = new URL(String(v)); } catch { bad('enter a full link, starting with https://'); }
      if (!['http:', 'https:'].includes(url.protocol)) bad('enter a web link.');
      return { value: url.href.slice(0, 2000) };
    }
    case 'checkbox': if (v !== true) bad('tick the box or leave it empty.'); return { value: true };
    case 'file': {
      const list = ids(v);
      if (!list.length || list.length > 5 || !(await fileCheck(list))) bad('upload the file again.');
      return { value: list };
    }
  }
}

// ---- one submission, with everything around it ----
export async function detail(s, viewer) {
  const qs = await questions(s.form_version_id);
  const values = await q('select question_id, value from submission_answers where submission_id = $1', [s.id]);
  const fileIds = qs.filter(x => x.type === 'file').flatMap(x => values.find(a => a.question_id === x.id)?.value ?? []);
  const remarks = await q(`select m.id, m.body, m.internal, m.created_at, u.name from mentor_remarks m join users u on u.id = m.mentor_id
    where m.submission_id = $1 ${viewer.role === 'MENTOR' ? '' : 'and not m.internal'} order by m.id`, [s.id]);
  return {
    submission: { id: s.id, workspaceId: s.workspace_id, workspace: s.workspace, studentId: s.student_id, number: s.number,
      status: s.status, progress: s.progress_status, late: s.late, submittedAt: s.submitted_at },
    questions: qs,
    answers: Object.fromEntries(values.map(a => [a.question_id, a.value])),
    files: fileIds.length ? await q('select id, name, size from submission_files where id = any($1)', [fileIds]) : [],
    remarks,
    history: await q(`select h.from_status, h.to_status, h.created_at, u.name, u.role from approval_history h
      join users u on u.id = h.actor_id where h.submission_id = $1 order by h.id`, [s.id]),
  };
}

const move = async (s, to, actor, run = q) => {
  // The old status is part of the condition, so two clicks cannot both succeed.
  const rows = await run(`update student_submissions set status = $3, updated_at = now() where id = $1 and status = $2 returning id`, [s.id, s.status, to]);
  need(rows.length, 'This submission changed. Reload and try again.', 409);
  await run('insert into approval_history(submission_id, actor_id, from_status, to_status) values ($1,$2,$3,$4)', [s.id, actor.id, s.status, to]);
};

export const periodDays = w => (w.frequency === 'CUSTOM' ? w.custom_days : FREQUENCY[w.frequency]);
export const due = (w, last) => {
  if (!last?.submitted_at || last.status === 'NEEDS_CORRECTION') return true;
  const days = periodDays(w);
  return days > 0 && Date.now() - new Date(last.submitted_at) >= days * 864e5;
};

export const mentorActions = {
  async myStudents(b, u) {
    return { students: await q(`select u.id, u.name, p.register_number, p.year, d.name as department, p.department_id
      from users u join student_profiles p on p.user_id = u.id join departments d on d.id = p.department_id
      where u.id = any($1) order by p.register_number`, [await myStudents(u.id)]) };
  },
  async collegeAssignments(b, u) {
    const mine = await myStudents(u.id);
    return { items: await q(`select a.id, a.title, a.description, a.year, a.deadline::text, d.name as department from college_assignments a
      left join departments d on d.id = a.department_id where not a.archived
      and (cardinality(a.mentor_ids) = 0 or $1 = any(a.mentor_ids))
      and (cardinality(a.student_ids) = 0 or a.student_ids && $2::int[]) order by a.id desc`, [u.id, mine]) };
  },
  async workspaces(b, u) {
    return { items: await q(`select w.*, w.start_date::text, w.deadline::text,
      (select count(*)::int from workspace_students s where s.workspace_id = w.id and s.active) as students,
      (select count(*)::int from student_submissions s where s.workspace_id = w.id and s.status in ('SUBMITTED','UNDER_REVIEW')) as to_review
      from tracking_workspaces w where w.mentor_id = $1 order by w.id desc`, [u.id]) };
  },
  async workspace(b, u) {
    const w = await one('select *, start_date::text, deadline::text from tracking_workspaces where id = $1 and mentor_id = $2', [int(b.id, 'Workspace'), u.id]);
    need(w, 'Workspace not found.', 404);
    const v = await latestVersion(w.id, false);
    return { workspace: w, questions: v ? await questions(v.id) : [], unpublished: !!v && !v.published_at,
      studentIds: (await q('select student_id from workspace_students where workspace_id = $1 and active', [w.id])).map(r => r.student_id) };
  },
  async saveWorkspace(b, u) {
    const frequency = String(b.frequency);
    need(frequency in FREQUENCY, 'Choose how often students submit.');
    const custom = frequency === 'CUSTOM' ? int(b.customDays, 'Number of days') : null;
    const start = date(b.startDate, 'Start date'), deadline = b.deadline ? date(b.deadline, 'Deadline') : null;
    need(!deadline || deadline >= start, 'The deadline is before the start date.');
    const values = [text(b.name, 'Workspace name', { max: 120 }), optional(b.description), optional(b.instructions, 5000),
      b.departmentId ? int(b.departmentId, 'Department') : null, b.year ? int(b.year, 'Year') : null, start, deadline,
      frequency, custom, Math.min(Math.max(Number(b.reminderDays) || 1, 1), 30),
      b.collegeAssignmentId ? int(b.collegeAssignmentId, 'Assignment') : null];
    const students = ids(b.studentIds), mine = await myStudents(u.id);
    need(students.every(s => mine.includes(s)), 'You can only choose your own students.', 403);
    let w = b.id ? await ownWorkspace(b.id, u) : null;
    const fields = 'name, description, instructions, department_id, year, start_date, deadline, frequency, custom_days, reminder_days, college_assignment_id';
    const marks = values.map((_, i) => `$${i + 1}`).join(',');
    if (w) await q(`update tracking_workspaces set (${fields}) = (${marks}), updated_at = now() where id = $12`, [...values, w.id]);
    else w = await one(`insert into tracking_workspaces(${fields}, mentor_id) values (${marks}, $12) returning *`, [...values, u.id]);
    const before = (await q('select student_id from workspace_students where workspace_id = $1 and active', [w.id])).map(r => r.student_id);
    await q('update workspace_students set active = false where workspace_id = $1', [w.id]);
    for (const s of students) await q(`insert into workspace_students(workspace_id, student_id) values ($1,$2)
      on conflict (workspace_id, student_id) do update set active = true, updated_at = now()`, [w.id, s]);
    if (w.status === 'PUBLISHED') await c.notify(students.filter(s => !before.includes(s)), `New workspace: ${values[0]}`, `workspace:${w.id}`);
    await c.log(u.id, 'workspace.save', { id: w.id });
    return { id: w.id };
  },
  async saveForm(b, u) {
    const w = await ownWorkspace(b.id, u), list = cleanQuestions(b.questions);
    await tx(async run => {
      let [v] = await run('select * from workspace_form_versions where workspace_id = $1 order by version desc limit 1 for update', [w.id]);
      if (!v || v.published_at) [v] = await run('insert into workspace_form_versions(workspace_id, version) values ($1,$2) returning *', [w.id, (v?.version ?? 0) + 1]);
      await run('delete from custom_questions where form_version_id = $1', [v.id]);
      for (const [i, x] of list.entries()) {
        const [row] = await run(`insert into custom_questions(form_version_id, key, title, description, type, required, placeholder, min_value, max_value, position)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`, [v.id, x.key, x.title, x.description, x.type, x.required, x.placeholder, x.min, x.max, i]);
        for (const [j, label] of x.options.entries()) await run('insert into question_options(question_id, label, position) values ($1,$2,$3)', [row.id, label, j]);
      }
    });
    return { ok: true };
  },
  async publish(b, u) {
    const w = await ownWorkspace(b.id, u), v = await latestVersion(w.id, false);
    need(w.status !== 'ARCHIVED', 'This workspace is archived.');
    need(v && (await questions(v.id)).length, 'Add at least one question first.');
    const students = (await q('select student_id from workspace_students where workspace_id = $1 and active', [w.id])).map(r => r.student_id);
    need(students.length, 'Choose at least one student first.');
    await q('update workspace_form_versions set published_at = coalesce(published_at, now()) where id = $1', [v.id]);
    await q(`update tracking_workspaces set status = 'PUBLISHED', updated_at = now() where id = $1`, [w.id]);
    if (w.status !== 'PUBLISHED') await c.notify(students, `New workspace: ${w.name}`, `workspace:${w.id}`);
    await c.log(u.id, 'workspace.publish', { id: w.id, version: v.version });
    return { ok: true };
  },
  async setWorkspaceStatus(b, u) {
    const w = await ownWorkspace(b.id, u);
    need(['PAUSED', 'CLOSED', 'ARCHIVED', 'PUBLISHED'].includes(b.status), 'Unknown status.');
    need(b.status !== 'PUBLISHED' || await latestVersion(w.id, true), 'Publish the form first.');
    await q('update tracking_workspaces set status = $2, updated_at = now() where id = $1', [w.id, b.status]);
    await c.log(u.id, 'workspace.status', { id: w.id, status: b.status });
    return { ok: true };
  },
  async review(b, u) {
    const s = await canSee(b.id, u);
    const to = { start: 'UNDER_REVIEW', correction: 'NEEDS_CORRECTION', approve: 'APPROVED', comment: s.status }[b.action];
    need(to, 'Unknown action.');
    const remark = optional(b.remark, 3000), note = optional(b.note, 3000), progress = optional(b.progress, 60);
    if (b.action === 'start') need(s.status === 'SUBMITTED', 'Review has already started.', 409);
    else if (b.action !== 'comment') need(['SUBMITTED', 'UNDER_REVIEW'].includes(s.status), 'This submission cannot be reviewed now.', 409);
    if (b.action === 'correction') need(remark, 'Write what the student must correct.');
    if (b.action === 'comment') need(remark || note, 'Write a remark or a note.');
    if (to !== s.status) await move(s, to, u);
    for (const [body, internal] of [[remark, false], [note, true]]) if (body)
      await q('insert into mentor_remarks(student_id, submission_id, mentor_id, body, internal) values ($1,$2,$3,$4,$5)', [s.student_id, s.id, u.id, body, internal]);
    if (progress) await q('update student_submissions set progress_status = $2 where id = $1', [s.id, progress]);
    await q('insert into mentor_reviews(submission_id, mentor_id, action, progress_status) values ($1,$2,$3,$4)', [s.id, u.id, b.action, progress]);
    const message = { correction: 'Correction requested', approve: 'Submission approved' }[b.action] ?? (remark ? 'Mentor feedback added' : null);
    if (message) await c.notify([s.student_id], `${message}: ${s.workspace}`, `submission:${s.id}`);
    if (b.action === 'approve') await c.notify(await c.heads(), `A submission was approved in ${s.workspace}.`);
    await c.log(u.id, `review.${b.action}`, { submission: s.id });
    return { ok: true };
  },
  async share(b, u) {
    const s = await canSee(b.id, u);
    need(s.status === 'APPROVED', 'Approve the submission before sharing it.', 409);
    const d = await detail(s, { role: 'HEAD' });
    await tx(async run => {
      await move(s, 'SHARED_WITH_PLACEMENT', u, run);
      const [{ approved }] = await run(`select max(created_at) as approved from approval_history where submission_id = $1 and to_status = 'APPROVED'`, [s.id]);
      const [{ n }] = await run('select coalesce(max(version), 0) + 1 as n from placement_shared_reports where workspace_id = $1 and student_id = $2', [s.workspace_id, s.student_id]);
      await run(`insert into placement_shared_reports(submission_id, mentor_id, student_id, workspace_id, version, approved_at, snapshot)
        values ($1,$2,$3,$4,$5,$6,$7)`, [s.id, u.id, s.student_id, s.workspace_id, n, approved, JSON.stringify(d)]);
    });
    await c.notify(await c.heads(), `${u.name} shared a report: ${s.workspace}`, 'reports');
    await c.log(u.id, 'report.share', { submission: s.id });
    return { ok: true };
  },
  async addObservation(b, u) {
    const student = int(b.studentId, 'Student');
    need((await myStudents(u.id)).includes(student), 'Student not found.', 404);
    await q('insert into mentor_remarks(student_id, mentor_id, body, internal, concern) values ($1,$2,$3,true,$4)',
      [student, u.id, text(b.body, 'Note', { max: 3000 }), !!b.concern]);
    return { ok: true };
  },
};

export const studentActions = {
  async myAssignments(b, u) {
    return { items: await q(`select a.id, a.title, a.description, a.deadline::text from college_assignments a
      join student_profiles p on p.user_id = $1 where not a.archived
      and (a.department_id is null or a.department_id = p.department_id) and (a.year is null or a.year = p.year)
      and (cardinality(a.student_ids) = 0 or $1 = any(a.student_ids))
      and (cardinality(a.mentor_ids) = 0 or exists (select 1 from mentor_student_assignments m where m.student_id = $1 and m.active and m.mentor_id = any(a.mentor_ids)))
      order by a.id desc`, [u.id]) };
  },
  async myExtras(b, u) {
    return {
      links: await q(`select w.name as workspace, c.title, a.value #>> '{}' as url, s.id from submission_answers a
        join custom_questions c on c.id = a.question_id and c.type = 'url' join student_submissions s on s.id = a.submission_id
        join tracking_workspaces w on w.id = s.workspace_id where s.student_id = $1 and s.status <> 'DRAFT' order by s.id desc`, [u.id]),
      feedback: await q(`select m.body, m.created_at, u.name, m.submission_id as id, w.name as workspace from mentor_remarks m
        join users u on u.id = m.mentor_id join student_submissions s on s.id = m.submission_id join tracking_workspaces w on w.id = s.workspace_id
        where s.student_id = $1 and not m.internal order by m.id desc limit 100`, [u.id]),
    };
  },
  async myWorkspaces(b, u) {
    const list = await q(`select w.id, w.name, w.description, w.frequency, w.custom_days, w.status, w.deadline::text, w.start_date::text, m.name as mentor
      from tracking_workspaces w join users m on m.id = w.mentor_id
      join workspace_students ws on ws.workspace_id = w.id and ws.student_id = $1 and ws.active
      join mentor_student_assignments a on a.mentor_id = w.mentor_id and a.student_id = $1 and a.active
      where w.status in ('PUBLISHED','PAUSED','CLOSED') order by w.deadline nulls last, w.id`, [u.id]);
    const subs = await q(`select workspace_id, status, submitted_at from student_submissions where student_id = $1 and status <> 'DRAFT' order by number`, [u.id]);
    return { items: list.map(w => {
      const last = subs.filter(s => s.workspace_id === w.id).at(-1);
      return { ...w, last, pending: w.status === 'PUBLISHED' && w.start_date <= c.today() && due(w, last) };
    }) };
  },
  async openWorkspace(b, u) {
    const w = await studentWorkspace(b.id, u), v = await latestVersion(w.id, true);
    const all = await q('select * from student_submissions where workspace_id = $1 and student_id = $2 order by number', [w.id, u.id]);
    const draft = all.find(s => s.status === 'DRAFT'), last = all.filter(s => s.status !== 'DRAFT').at(-1);
    // Earlier answers are carried over by question key, even if the mentor has changed the form since.
    const source = draft ?? (last?.status === 'NEEDS_CORRECTION' ? last : null);
    const qs = await questions(v.id), prefill = {};
    if (source) {
      const old = await q('select c.key, a.value from submission_answers a join custom_questions c on c.id = a.question_id where a.submission_id = $1', [source.id]);
      for (const x of qs) { const hit = old.find(a => a.key === x.key); if (hit) prefill[x.id] = hit.value; }
    }
    const fileIds = qs.filter(x => x.type === 'file').flatMap(x => prefill[x.id] ?? []);
    return {
      workspace: { id: w.id, name: w.name, description: w.description, instructions: w.instructions, mentor: w.mentor,
        deadline: w.deadline && (await one('select $1::date::text as d', [w.deadline])).d, status: w.status },
      versionId: v.id, questions: qs, prefill,
      files: fileIds.length ? await q('select id, name from submission_files where id = any($1) and owner_id = $2', [fileIds, u.id]) : [],
      canSubmit: w.status === 'PUBLISHED' && (w.frequency !== 'ONCE' || !last || last.status === 'NEEDS_CORRECTION'),
    };
  },
  async submit(b, u) {
    const w = await studentWorkspace(b.id, u), v = await latestVersion(w.id, true);
    need(w.status === 'PUBLISHED', 'This workspace is not accepting submissions.', 409);
    need((await one('select start_date <= $2::date as ok from tracking_workspaces where id = $1', [w.id, c.today()])).ok, 'This workspace has not started yet.', 409);
    need(Number(b.versionId) === v.id, 'Your mentor changed the form. Reload the page.', 409);
    const asDraft = !!b.draft, cleaned = [];
    for (const x of await questions(v.id)) {
      const raw = b.answers?.[x.id];
      const a = await cleanAnswer(x, raw, async list => (await q(
        'select id from submission_files where id = any($1) and owner_id = $2 and workspace_id = $3', [list, u.id, w.id])).length === list.length);
      if (a.empty) need(asDraft || !x.required, `${x.title}: this answer is required.`);
      else cleaned.push([x.id, JSON.stringify(a.value)]);
    }
    const saved = await tx(async run => {
      await run('select 1 from workspace_students where workspace_id = $1 and student_id = $2 for update', [w.id, u.id]);
      const all = await run('select * from student_submissions where workspace_id = $1 and student_id = $2 order by number', [w.id, u.id]);
      const last = all.filter(s => s.status !== 'DRAFT').at(-1);
      need(w.frequency !== 'ONCE' || !last || last.status === 'NEEDS_CORRECTION', 'You have already submitted this.', 409);
      let s = all.find(x => x.status === 'DRAFT');
      if (!s) [s] = await run(`insert into student_submissions(workspace_id, student_id, form_version_id, number, status)
        values ($1,$2,$3,$4,'DRAFT') returning *`, [w.id, u.id, v.id, (all.at(-1)?.number ?? 0) + 1]);
      await run('delete from submission_answers where submission_id = $1', [s.id]);
      for (const [qid, value] of cleaned) await run('insert into submission_answers values ($1,$2,$3)', [s.id, qid, value]);
      await run(`update student_submissions set form_version_id = $2, updated_at = now() where id = $1`, [s.id, v.id]);
      if (!asDraft) {
        await move(s, 'SUBMITTED', u, run);
        await run(`update student_submissions set submitted_at = now(),
          late = coalesce((select deadline < $2::date from tracking_workspaces where id = $3), false) where id = $1`, [s.id, c.today(), w.id]);
      }
      return { id: s.id, resubmit: last?.status === 'NEEDS_CORRECTION' };
    });
    if (!asDraft) await c.notify([w.mentor_id], `${saved.resubmit ? 'Resubmission' : 'New submission'} from ${u.name}: ${w.name}`, `submission:${saved.id}`);
    return { id: saved.id, draft: asDraft };
  },
};

export const sharedActions = {
  async submissions(b, u) {
    const where = u.role === 'STUDENT' ? ['s.student_id = $1', [u.id]]
      : u.role === 'MENTOR' ? [`w.mentor_id = $1 and s.student_id = any($2) and s.status <> 'DRAFT'`, [u.id, await myStudents(u.id)]]
      : [`s.status <> 'DRAFT'`, []];
    return { items: await q(`select s.id, s.number, s.status, s.progress_status as progress, s.late, s.submitted_at, s.updated_at,
      s.student_id, s.workspace_id, w.name as workspace, st.name as student, p.register_number, p.year, d.name as department,
      m.name as mentor, w.mentor_id
      from student_submissions s join tracking_workspaces w on w.id = s.workspace_id join users m on m.id = w.mentor_id
      join users st on st.id = s.student_id join student_profiles p on p.user_id = st.id join departments d on d.id = p.department_id
      where ${where[0]} order by coalesce(s.submitted_at, s.updated_at) desc limit 1000`, where[1]) };
  },
  async submission(b, u) { return detail(await canSee(b.id, u), u); },
};
