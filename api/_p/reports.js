// Dashboards, the attention indicator, placement monitoring and CSV export.
import * as c from './core.js';
import { myStudents, due, periodDays, sharedActions, detail, canSee } from './work.js';
const { q, one, need, text, optional, int, ids, date } = c;

const DONE = ['APPROVED', 'SHARED_WITH_PLACEMENT', 'ACKNOWLEDGED'];

// Suggested from recorded facts only. Missing data is a reason to check in, not a judgement on ability.
export async function attention(studentIds, mentorId = null) {
  if (!studentIds.length) return new Map();
  const people = await q(`select u.id, u.name, p.register_number, p.year, p.department_id, d.name as department from users u
    join student_profiles p on p.user_id = u.id join departments d on d.id = p.department_id where u.id = any($1) order by p.register_number`, [studentIds]);
  const work = await q(`select ws.student_id, w.id, w.name, w.frequency, w.custom_days, w.deadline::text, w.start_date::text, w.mentor_id
    from workspace_students ws join tracking_workspaces w on w.id = ws.workspace_id
    join mentor_student_assignments a on a.mentor_id = w.mentor_id and a.student_id = ws.student_id and a.active
    where ws.active and w.status = 'PUBLISHED' and ws.student_id = any($1) and ($2::int is null or w.mentor_id = $2)`, [studentIds, mentorId]);
  const subs = await q(`select s.student_id, s.workspace_id, s.status, s.submitted_at from student_submissions s
    join tracking_workspaces w on w.id = s.workspace_id
    where s.status <> 'DRAFT' and s.student_id = any($1) and ($2::int is null or w.mentor_id = $2) order by s.number`, [studentIds, mentorId]);
  const concerns = await q(`select distinct student_id from mentor_remarks where concern and student_id = any($1)
    and created_at > now() - interval '30 days' and ($2::int is null or mentor_id = $2)`, [studentIds, mentorId]);
  return new Map(people.map(p => {
    const reasons = [];
    let missed = 0, pending = 0, corrections = 0, last = null;
    for (const w of work.filter(x => x.student_id === p.id && x.start_date <= c.today())) {
      const mine = subs.filter(s => s.student_id === p.id && s.workspace_id === w.id), latest = mine.at(-1);
      if (latest && (!last || latest.submitted_at > last)) last = latest.submitted_at;
      if (latest?.status === 'NEEDS_CORRECTION') { corrections++; reasons.push(`Correction pending: ${w.name}`); continue; }
      if (!due(w, latest)) continue;
      pending++;
      const days = periodDays(w), since = latest?.submitted_at ?? w.start_date;
      const periods = days > 0 ? Math.floor((Date.now() - new Date(since)) / 864e5 / days) : 0;
      if (!latest && w.deadline && w.deadline < c.today()) { missed++; reasons.push(`Missed deadline: ${w.name}`); }
      else if (periods >= 2) { missed++; reasons.push(`${periods} update periods missed: ${w.name}`); }
      else if (periods === 1) reasons.push(`Update due: ${w.name}`);
    }
    const concern = concerns.some(x => x.student_id === p.id);
    if (concern) reasons.push('Mentor recorded a concern');
    const level = missed >= 2 || (missed && (corrections || concern)) ? 'CRITICAL' : reasons.length ? 'NEEDS_ATTENTION' : 'ON_TRACK';
    return [p.id, { ...p, level, reasons, pending, last }];
  }));
}

const groups = (rows, key) => Object.entries(Object.groupBy(rows, r => r[key])).map(([name, list]) => ({
  name, assigned: list.length, approved: list.filter(x => x.done).length,
  percent: Math.round(100 * list.filter(x => x.done).length / list.length),
}));

async function reminders(u) {
  const soon = await q(`select w.id, w.name, w.deadline::text from tracking_workspaces w
    join workspace_students ws on ws.workspace_id = w.id and ws.student_id = $1 and ws.active
    where w.status = 'PUBLISHED' and w.deadline between $2::date and $2::date + w.reminder_days
    and not exists (select 1 from student_submissions s where s.workspace_id = w.id and s.student_id = $1 and s.status <> 'DRAFT')`, [u.id, c.today()]);
  for (const w of soon) await c.notify([u.id], `Deadline ${w.deadline}: ${w.name}`, `workspace:${w.id}`, `deadline:${w.id}:${w.deadline}`);
}

export const dashboardActions = {
  async dashboard(b, u) {
    if (u.role === 'STUDENT') await reminders(u);
    const unread = (await one('select count(*)::int as n from notifications where user_id = $1 and read_at is null', [u.id])).n;
    const { items } = await sharedActions.submissions({}, u);
    const recent = items.slice(0, 8);
    if (u.role === 'STUDENT') {
      const feedback = await q(`select m.body, m.created_at, u.name, m.submission_id from mentor_remarks m join users u on u.id = m.mentor_id
        join student_submissions s on s.id = m.submission_id where s.student_id = $1 and not m.internal order by m.id desc limit 3`, [u.id]);
      const mine = (await attention([u.id])).get(u.id);
      const total = (await one(`select count(*)::int as n from workspace_students ws join tracking_workspaces w on w.id = ws.workspace_id
        where ws.student_id = $1 and ws.active and w.status in ('PUBLISHED','PAUSED','CLOSED')`, [u.id])).n;
      return { unread, recent, feedback, stats: { 'Assigned tasks': total, 'Pending': mine.pending,
        'Approved submissions': items.filter(s => DONE.includes(s.status)).length } };
    }
    if (u.role === 'MENTOR') {
      const list = [...(await attention(await myStudents(u.id), u.id)).values()];
      const active = (await one(`select count(*)::int as n from tracking_workspaces where mentor_id = $1 and status = 'PUBLISHED'`, [u.id])).n;
      return { unread, recent, attention: list.filter(x => x.level !== 'ON_TRACK'), stats: {
        'My students': list.length, 'Active workspaces': active,
        'Waiting for review': items.filter(s => ['SUBMITTED', 'UNDER_REVIEW'].includes(s.status)).length,
        'Approved': items.filter(s => DONE.includes(s.status)).length,
        'Students with updates due': list.filter(x => x.pending).length,
        'Need attention': list.filter(x => x.level !== 'ON_TRACK').length } };
    }
    const everyone = (await q(`select id from users where role = 'STUDENT' and active`)).map(r => r.id);
    const list = [...(await attention(everyone)).values()];
    const pairs = await q(`select d.name as department, y.label as year, exists(select 1 from student_submissions s
        where s.workspace_id = w.id and s.student_id = ws.student_id and s.status = any($1)) as done
      from workspace_students ws join tracking_workspaces w on w.id = ws.workspace_id and w.status in ('PUBLISHED','PAUSED','CLOSED')
      join student_profiles p on p.user_id = ws.student_id join departments d on d.id = p.department_id join academic_years y on y.year = p.year
      where ws.active`, [DONE]);
    const n = await one(`select (select count(*) from users where role='MENTOR' and active)::int as mentors,
      (select count(*) from tracking_workspaces where status='PUBLISHED')::int as workspaces,
      (select count(*) from placement_shared_reports where status='SHARED')::int as waiting`);
    return { unread, recent, attention: list.filter(x => x.level !== 'ON_TRACK'), byDepartment: groups(pairs, 'department'), byYear: groups(pairs, 'year'),
      stats: { 'Students': everyone.length, 'Mentors': n.mentors, 'Active workspaces': n.workspaces, 'Submissions': items.length,
        'Approved': items.filter(s => DONE.includes(s.status)).length, 'Reports to acknowledge': n.waiting,
        'Need attention': list.filter(x => x.level !== 'ON_TRACK').length } };
  },
  async attentionList(b, u) {
    need(u.role !== 'STUDENT', 'Not allowed.', 403);
    const who = u.role === 'MENTOR' ? await myStudents(u.id) : (await q(`select id from users where role = 'STUDENT' and active`)).map(r => r.id);
    return { students: [...(await attention(who, u.role === 'MENTOR' ? u.id : null)).values()] };
  },
  // Everything recorded about one student, limited to what the viewer may see.
  async student(b, u) {
    const id = u.role === 'STUDENT' ? u.id : int(b.id, 'Student');
    if (u.role === 'MENTOR') need((await myStudents(u.id)).includes(id), 'Student not found.', 404);
    const profile = await one(`select u.id, u.name, u.email, p.register_number, p.year, d.name as department from users u
      join student_profiles p on p.user_id = u.id join departments d on d.id = p.department_id where u.id = $1`, [id]);
    need(profile, 'Student not found.', 404);
    const mentorId = u.role === 'MENTOR' ? u.id : null;
    const { items } = await sharedActions.submissions({}, u);
    return {
      profile, attention: (await attention([id], mentorId)).get(id),
      mentors: await q(`select u.name from mentor_student_assignments a join users u on u.id = a.mentor_id where a.student_id = $1 and a.active`, [id]),
      submissions: items.filter(s => s.student_id === id),
      observations: u.role === 'STUDENT' ? [] : await q(`select m.body, m.concern, m.created_at, u.name from mentor_remarks m join users u on u.id = m.mentor_id
        where m.student_id = $1 and m.submission_id is null and ($2::int is null or m.mentor_id = $2) order by m.id desc`, [id, mentorId]),
      reports: u.role === 'STUDENT' ? [] : await q(`select r.id, r.version, r.status, r.created_at, w.name as workspace from placement_shared_reports r
        join tracking_workspaces w on w.id = r.workspace_id where r.student_id = $1 and ($2::int is null or r.mentor_id = $2) order by r.id desc`, [id, mentorId]),
    };
  },
  async reports(b, u) {
    need(u.role !== 'STUDENT', 'Not allowed.', 403);
    return { items: await q(`select r.id, r.version, r.status, r.approved_at, r.created_at as shared_at, r.submission_id, w.name as workspace,
      s.name as student, p.register_number, p.year, d.name as department, m.name as mentor, r.mentor_id from placement_shared_reports r
      join tracking_workspaces w on w.id = r.workspace_id join users s on s.id = r.student_id join student_profiles p on p.user_id = s.id
      join departments d on d.id = p.department_id join users m on m.id = r.mentor_id
      where ($1::int is null or r.mentor_id = $1) order by r.id desc limit 1000`, [u.role === 'MENTOR' ? u.id : null]) };
  },
  async report(b, u) {
    need(u.role !== 'STUDENT', 'Not allowed.', 403);
    const r = await one('select * from placement_shared_reports where id = $1 and ($2::int is null or mentor_id = $2)',
      [int(b.id, 'Report'), u.role === 'MENTOR' ? u.id : null]);
    need(r, 'Report not found.', 404);
    return { id: r.id, version: r.version, status: r.status, sharedAt: r.created_at, ...r.snapshot,
      comments: await q(`select c.body, c.created_at, u.name from placement_comments c join users u on u.id = c.head_id where c.report_id = $1 order by c.id`, [r.id]) };
  },
};

export const headReportActions = {
  async decide(b, u) {
    const r = await one('select * from placement_shared_reports where id = $1', [int(b.id, 'Report')]);
    need(r, 'Report not found.', 404);
    need(['comment', 'acknowledge', 'return'].includes(b.action), 'Unknown action.');
    const comment = optional(b.comment, 3000);
    need(b.action === 'acknowledge' || comment, 'Write a comment.');
    if (b.action !== 'comment') {
      need(r.status === 'SHARED', 'This report has already been decided.', 409);
      const to = b.action === 'acknowledge' ? 'ACKNOWLEDGED' : 'UNDER_REVIEW';
      await c.tx(async run => {
        await run('update placement_shared_reports set status = $2, updated_at = now() where id = $1', [r.id, b.action === 'acknowledge' ? 'ACKNOWLEDGED' : 'RETURNED']);
        const [s] = await run('update student_submissions set status = $2 where id = $1 and status = $3 returning id', [r.submission_id, to, 'SHARED_WITH_PLACEMENT']);
        need(s, 'This submission changed. Reload and try again.', 409);
        await run(`insert into approval_history(submission_id, actor_id, from_status, to_status) values ($1,$2,'SHARED_WITH_PLACEMENT',$3)`, [r.submission_id, u.id, to]);
      });
    }
    if (comment) await q('insert into placement_comments(report_id, head_id, body) values ($1,$2,$3)', [r.id, u.id, comment]);
    await c.notify([r.mentor_id], `Placement Head ${{ comment: 'commented on', acknowledge: 'acknowledged', return: 'returned' }[b.action]} your report.`, 'reports');
    await c.log(u.id, `report.${b.action}`, { report: r.id });
    return { ok: true };
  },
  async monitoring() {
    return { mentors: await q(`select u.id, u.name, p.employee_id, d.name as department,
      (select count(*)::int from mentor_student_assignments a where a.mentor_id = u.id and a.active) as students,
      (select count(*)::int from tracking_workspaces w where w.mentor_id = u.id and w.status = 'PUBLISHED') as workspaces,
      (select count(distinct s.student_id)::int from student_submissions s join tracking_workspaces w on w.id = s.workspace_id where w.mentor_id = u.id and s.status <> 'DRAFT') as updated,
      (select count(*)::int from student_submissions s join tracking_workspaces w on w.id = s.workspace_id where w.mentor_id = u.id and s.status in ('APPROVED','SHARED_WITH_PLACEMENT','ACKNOWLEDGED')) as approved,
      (select count(*)::int from student_submissions s join tracking_workspaces w on w.id = s.workspace_id where w.mentor_id = u.id and s.status in ('SUBMITTED','UNDER_REVIEW')) as pending_reviews,
      (select count(*)::int from placement_shared_reports r where r.mentor_id = u.id) as shared,
      (select max(created_at) from placement_shared_reports r where r.mentor_id = u.id) as last_shared
      from users u join mentor_profiles p on p.user_id = u.id join departments d on d.id = p.department_id order by u.name`) };
  },
  async mentorStudents(b) {
    const mentor = int(b.id, 'Mentor'), who = await myStudents(mentor);
    const list = await attention(who, mentor);
    const rows = await q(`select distinct on (s.student_id, s.workspace_id) s.student_id, s.id, s.status, s.submitted_at, w.name as workspace,
        (select body from mentor_remarks m where m.submission_id = s.id and not m.internal order by m.id desc limit 1) as remark,
        (select status from placement_shared_reports r where r.submission_id = s.id order by r.id desc limit 1) as shared
      from student_submissions s join tracking_workspaces w on w.id = s.workspace_id
      where w.mentor_id = $1 and s.student_id = any($2) and s.status <> 'DRAFT' order by s.student_id, s.workspace_id, s.number desc`, [mentor, who]);
    return { students: [...list.values()].map(p => ({ ...p, work: rows.filter(r => r.student_id === p.id) })) };
  },
  async collegeAssignmentList() {
    return { items: await q(`select a.*, a.deadline::text, d.name as department from college_assignments a
      left join departments d on d.id = a.department_id where not a.archived order by a.id desc`) };
  },
  async addCollegeAssignment(b, u) {
    const title = text(b.title, 'Title', { max: 150 }), students = ids(b.studentIds), mentors = ids(b.mentorIds);
    const dep = b.departmentId ? int(b.departmentId, 'Department') : null, year = b.year ? int(b.year, 'Year') : null;
    await q(`insert into college_assignments(title, description, department_id, year, mentor_ids, student_ids, deadline) values ($1,$2,$3,$4,$5,$6,$7)`,
      [title, optional(b.description, 5000), dep, year, mentors, students, b.deadline ? date(b.deadline, 'Deadline') : null]);
    const targets = (await q(`select distinct a.mentor_id, a.student_id from mentor_student_assignments a join student_profiles p on p.user_id = a.student_id
      where a.active and ($1::int is null or p.department_id = $1) and ($2::int is null or p.year = $2)
      and (cardinality($3::int[]) = 0 or a.mentor_id = any($3)) and (cardinality($4::int[]) = 0 or a.student_id = any($4))`, [dep, year, mentors, students]));
    await c.notify([...targets.map(t => t.mentor_id), ...mentors], `New college assignment: ${title}`, 'college');
    await c.notify(targets.map(t => t.student_id), `New assignment: ${title}`, 'college');
    await c.log(u.id, 'assignment.add', { title });
    return { ok: true };
  },
  async archiveCollegeAssignment(b, u) {
    await q('update college_assignments set archived = true, updated_at = now() where id = $1', [int(b.id, 'Assignment')]);
    await c.log(u.id, 'assignment.archive', { id: b.id });
    return { ok: true };
  },
};

// Spreadsheet programs run cells that start with = + - @, so those are quoted as text.
const cell = v => {
  const s = String(v instanceof Date ? v.toISOString() : v ?? '');
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};
export async function csv(u, filter) {
  need(u.role !== 'STUDENT', 'Not allowed.', 403);
  const { items } = await sharedActions.submissions({}, u);
  const match = (k, v) => !filter.get(k) || String(v) === filter.get(k);
  const rows = items.filter(s => match('mentor', s.mentor_id) && match('department', s.department) && match('year', s.year) &&
    (!filter.get('status') || (filter.get('status') === 'approved' ? DONE.includes(s.status) : filter.get('status') === 'pending' ? !DONE.includes(s.status) : s.status === filter.get('status'))));
  const head = ['Mentor', 'Student', 'Register number', 'Department', 'Year', 'Workspace', 'Update', 'Status', 'Progress', 'Late', 'Submitted'];
  return [head, ...rows.map(s => [s.mentor, s.student, s.register_number, s.department, s.year, s.workspace, s.number, s.status, s.progress, s.late ? 'Yes' : 'No', s.submitted_at])]
    .map(r => r.map(cell).join(',')).join('\r\n');
}
