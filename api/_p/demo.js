// DEMO DATA: a fictional college, loaded by the Placement Head on a Preview that has its own database.
// It is created through the app's own actions, so the same checks, history and notifications apply.
import { randomInt } from 'node:crypto';
import * as c from './core.js';
import { headActions, anyone } from './people.js';
import { mentorActions, studentActions, sharedActions } from './work.js';
import { dashboardActions, headReportActions } from './reports.js';
const { q, one, need } = c;

const DOMAIN = '@demo-college.example';
const TAG = 'DEMO DATA';

// The safety rule: never write demo records into the database that Production uses.
// STORAGE_DATABASE_URL is shared with Production, so the Preview needs its own DATABASE_URL on another server address.
const host = url => { try { return new URL(url).hostname.replace('-pooler.', '.'); } catch { return ''; } };
export function demoGuard() {
  if (process.env.VERCEL_ENV !== 'preview') return { allowed: false, reason: 'Demo data can only be loaded on a Preview deployment.' };
  const own = host(process.env.DATABASE_URL), shared = host(process.env.STORAGE_DATABASE_URL);
  if (!own || !shared || own === shared) return { allowed: false, reason: 'Preview still uses the Production database. Add a DATABASE_URL for Preview only that points to a separate Neon branch.' };
  return { allowed: true };
}

// name, code, mentor, five students
const COLLEGE = [
  ['AI & DS', 'AD', 'Dr. Meera Nair', ['Aarav Menon', 'Diya Raman', 'Kabir Shetty', 'Ananya Iyer', 'Rohan Das']],
  ['CSE', 'CS', 'Dr. Arvind Rao', ['Ishaan Verma', 'Saanvi Pillai', 'Vivaan Reddy', 'Nitya Kumar', 'Aditya Bose']],
  ['IT', 'IT', 'Ms. Kavya Sharma', ['Reyansh Gupta', 'Myra Joseph', 'Arjun Nambiar', 'Tara Krishnan', 'Yash Patel']],
  ['CSE (CS)', 'CY', 'Mr. Farhan Ali', ['Zoya Khan', 'Dev Malhotra', 'Ira Sen', 'Nikhil Prasad', 'Sara Thomas']],
  ['Mechanical', 'ME', 'Dr. Suresh Babu', ['Karthik Raja', 'Priya Mohan', 'Harish Gowda', 'Divya Suresh', 'Manoj Pandey']],
  ['Civil', 'CE', 'Ms. Lakshmi Devi', ['Sneha Kulkarni', 'Ajay Yadav', 'Pooja Hegde', 'Rahul Mishra', 'Keerthi Vasan']],
  ['Aerospace', 'AE', 'Dr. Vikram Sethi', ['Neil Fernandes', 'Anika Dutta', 'Siddharth Jain', 'Riya Chatterjee', 'Om Prakash']],
  ['ECE', 'EC', 'Dr. Shalini George', ['Varun Shankar', 'Bhavya Narayan', 'Gokul Anand', 'Mithra Selvam', 'Imran Sheikh']],
  ['EEE', 'EE', 'Mr. Prakash Iyer', ['Deepak Murthy', 'Swathi Ramesh', 'Tarun Bhat', 'Nandini Ghosh', 'Joel Mathew']],
];

const ask = (title, type, extra = {}) => ({ title, type, required: true, ...extra });
const PROGRESS = ask('Progress percentage', 'percent');
const FORMS = {
  'AI Project Progress': [PROGRESS, ask('GitHub link', 'url'), ask('What did you build?', 'long'), ask('Model stage', 'single', { options: ['Data collection', 'Training', 'Evaluation', 'Deployment'] })],
  'Weekly Progress Tracking': [PROGRESS, ask('What did you complete this week?', 'long'), ask('Hours spent', 'number', { min: 0, max: 80 }), ask('Any blocker?', 'short', { required: false })],
  'Internship Preparation': [PROGRESS, ask('Companies applied to', 'number', { min: 0, max: 100 }), ask('Next interview date', 'date'), ask('Areas practised', 'multiple', { options: ['Aptitude', 'Communication', 'Technical', 'Group discussion'] })],
  'Coding Practice': [PROGRESS, ask('Problems solved', 'number', { min: 0, max: 500 }), ask('Main language', 'dropdown', { options: ['C', 'C++', 'Java', 'Python', 'JavaScript'] }), ask('Practice profile link', 'url')],
  'Resume Building': [PROGRESS, ask('Resume link', 'url'), ask('Resume is one page', 'checkbox'), ask('Rate your resume', 'rating')],
  'Mini Project Development': [PROGRESS, ask('Project title', 'short'), ask('Project link', 'url'), ask('Current phase', 'single', { options: ['Design', 'Build', 'Test', 'Report'] })],
  'Technical Skill Assessment': [PROGRESS, ask('Skill assessed', 'short'), ask('Self rating', 'rating'), ask('What will you improve?', 'long')],
  'Placement Readiness': [PROGRESS, ask('Mock interviews done', 'number', { min: 0, max: 50 }), ask('Ready for campus drives', 'single', { options: ['Yes', 'Almost', 'Not yet'] }), ask('Portfolio link', 'url')],
};
const KINDS = Object.keys(FORMS);

const answer = (x, person, percent) => ({
  percent, short: `${TAG}: ${x.title.toLowerCase()} note from ${person.name}`, long: `${TAG}: completed the planned work and noted the next steps.`,
  single: x.options[percent % x.options.length], dropdown: x.options[percent % x.options.length], multiple: x.options.slice(0, 2),
  number: Math.min(x.max ?? 40, 3 + (percent % 20)), date: new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10),
  url: `https://example.com/demo/${person.register.toLowerCase()}`, checkbox: true, rating: 1 + (percent % 5),
}[x.type]);

// Letters and digits that are hard to confuse, so a password can be typed and never starts like a spreadsheet formula.
const newPassword = () => Array.from({ length: 12 }, () => 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'[randomInt(54)]).join('');

// Issues a fresh password to a demo account. Only ever touches the fictional domain.
async function credential(id) {
  const password = newPassword();
  const u = await one(`update users set password_hash = $2, must_change = false where id = $1 and role <> 'HEAD' and email like $3
    returning role, name, email`, [id, c.hashPassword(password), `%${DOMAIN}`]);
  return { role: u.role, name: u.name, email: u.email, password };
}

const daysAgo = (submissionId, days) => q(`update student_submissions set submitted_at = now() - make_interval(days => $2),
  updated_at = now() - make_interval(days => $2) where id = $1`, [submissionId, days])
  .then(() => q(`update approval_history set created_at = now() - make_interval(days => $2) where submission_id = $1`, [submissionId, days]));

async function work(workspace, mentor, student, percent, outcome, age) {
  const open = await studentActions.openWorkspace({ id: workspace }, student);
  const answers = Object.fromEntries(open.questions.map(x => [x.id, answer(x, student, percent)]));
  const { id } = await studentActions.submit({ id: workspace, versionId: open.versionId, answers }, student);
  const review = (action, remark, progress) => mentorActions.review({ id, action, remark, progress, note: '' }, mentor);
  if (outcome === 'correction') await review('correction', `${TAG}: please add the missing details and a working link.`, 'Needs work');
  if (outcome === 'review') await review('start', '', 'In review');
  if (outcome === 'approve' || outcome === 'share') await review('approve', `${TAG}: good progress, keep the same pace.`, 'On track');
  if (outcome === 'share') await mentorActions.share({ id }, mentor);
  await daysAgo(id, age);
}

// What each of a mentor's five students has done in the two workspaces. Older attempts come first.
const PLAN = [
  [[['approve', 9], ['share', 2]], [['approve', 1]]],
  [[['correction', 8], ['approve', 1]], [['share', 3]]],
  [[['approve', 10], ['review', 2]], [['submit', 1]]],
  [[['correction', 3]], []],
  [[['submit', 2]], []],
];

async function build(head) {
  const dept = {};
  for (const [name] of COLLEGE) {
    if (!await one('select 1 as x from departments where name = $1 and not archived', [name])) await headActions.addDepartment({ name }, head);
    dept[name] = (await one('select id from departments where name = $1', [name])).id;
  }
  const find = email => one('select id, name, role from users where email = $1', [email]);
  for (const [m, [department, code, mentorName, names]] of COLLEGE.entries()) {
    const email = `mentor.${code.toLowerCase()}${DOMAIN}`;
    if (!await find(email)) await headActions.addMentor({ name: `${mentorName} (Demo)`, email, password: newPassword(),
      employeeId: `DEMO-EMP-${String(m + 1).padStart(2, '0')}`, departmentId: dept[department] }, head);
    const mentor = await find(email);
    await q('update users set must_change = false where id = $1', [mentor.id]);
    const students = [];
    for (const [i, name] of names.entries()) {
      const register = `DEMO-${code}-${101 + i}`, mail = `${register.toLowerCase()}${DOMAIN}`;
      if (!await find(mail)) {
        // Years rotate from department to department, so all four are covered everywhere.
        await c.tx(async run => {
          const [u] = await run(`insert into users(role, name, email, password_hash) values ('STUDENT',$1,$2,$3) returning id`, [`${name} (Demo)`, mail, c.hashPassword(newPassword())]);
          await run('insert into student_profiles(user_id, register_number, department_id, year) values ($1,$2,$3,$4)', [u.id, register, dept[department], (m + i) % 4 + 1]);
        });
      }
      students.push({ ...await find(mail), register });
    }
    await headActions.assign({ mentorId: mentor.id, studentIds: students.map(s => s.id) }, head);

    for (const w of [0, 1]) {
      const name = `${KINDS[(m * 2 + w) % KINDS.length]} [${TAG}]`;
      // A workspace that already has work is left alone, so running this twice adds nothing.
      let row = await one(`select w.id, (select count(*)::int from student_submissions s where s.workspace_id = w.id) as n
        from tracking_workspaces w where mentor_id = $1 and name = $2`, [mentor.id, name]);
      if (row?.n) continue;
      const start = new Date(Date.now() - 28 * 864e5).toISOString().slice(0, 10);
      const { id } = await mentorActions.saveWorkspace({ id: row?.id, name, description: `${TAG}. Fictional sample workspace.`, instructions: `${TAG}: submit once a week.`,
        frequency: 'WEEKLY', startDate: start, deadline: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), studentIds: students.map(s => s.id) }, mentor);
      await mentorActions.saveForm({ id, questions: FORMS[KINDS[(m * 2 + w) % KINDS.length]] }, mentor);
      await mentorActions.publish({ id }, mentor);
      for (const [i, student] of students.entries()) {
        for (const [n, [outcome, age]] of PLAN[i][w].entries()) await work(id, mentor, student, 35 + ((m * 7 + i * 11 + n * 20) % 60), outcome, age);
      }
    }
    if (m % 3 === 0 && !await one('select 1 as x from mentor_remarks where student_id = $1 and concern', [students[3].id]))
      await mentorActions.addObservation({ studentId: students[3].id, concern: true, body: `${TAG}: has missed two mentoring meetings.` }, mentor);
  }
  const title = `Placement readiness review [${TAG}]`;
  if (!await one('select 1 as x from college_assignments where title = $1', [title]))
    await headReportActions.addCollegeAssignment({ title, description: `${TAG}: fictional college-wide task.` }, head);
}

// Runs the permission rules against the loaded data, as every demo mentor and student.
export async function checkIsolation() {
  const people = await q(`select id, name, role from users where email like $1 and active order by id`, [`%${DOMAIN}`]);
  const refused = p => p.then(() => false, () => true);
  const out = { mentorsChecked: 0, studentsChecked: 0, problems: [] };
  for (const u of people) {
    const { items } = await sharedActions.submissions({}, u);
    const mine = u.role === 'MENTOR' ? (await mentorActions.myStudents({}, u)).students.map(s => s.id) : [u.id];
    if (!items.every(s => mine.includes(s.student_id))) out.problems.push(`${u.name} can list another person's work.`);
    const other = await one(`select s.id, s.student_id from student_submissions s join tracking_workspaces w on w.id = s.workspace_id
      where s.status <> 'DRAFT' and s.student_id <> all($1) limit 1`, [mine]);
    if (other && !await refused(sharedActions.submission({ id: other.id }, u))) out.problems.push(`${u.name} can open another person's submission.`);
    if (other && u.role === 'MENTOR' && !await refused(dashboardActions.student({ id: other.student_id }, u))) out.problems.push(`${u.name} can open another mentor's student.`);
    await anyone.me({}, u);
    out[u.role === 'MENTOR' ? 'mentorsChecked' : 'studentsChecked']++;
  }
  return out;
}

const counts = () => one(`with demo as (select id, role from users where email like '%${DOMAIN}'),
  ws as (select id from tracking_workspaces where mentor_id in (select id from demo)),
  subs as (select id, status from student_submissions where workspace_id in (select id from ws))
  select (select count(*) from departments where not archived)::int as departments,
    (select count(*) from demo where role = 'MENTOR')::int as mentors,
    (select count(*) from demo where role = 'STUDENT')::int as students,
    (select count(*) from mentor_student_assignments where active and mentor_id in (select id from demo))::int as assignments,
    (select count(*) from ws)::int as workspaces,
    (select count(*) from subs)::int as submissions,
    (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) as n from subs group by status) x) as by_status,
    (select count(*) from mentor_remarks where mentor_id in (select id from demo))::int as remarks,
    (select count(*) from approval_history where submission_id in (select id from subs))::int as history_entries,
    (select count(*) from placement_shared_reports where mentor_id in (select id from demo))::int as shared_reports,
    (select count(*) from notifications)::int as notifications,
    (select count(*) from activity_logs)::int as activity_entries`);

export const demoActions = {
  async demoStatus() {
    return { ...demoGuard(), loaded: !!await one(`select 1 as x from activity_logs where action = 'demo.loaded'`), counts: await counts() };
  },
  // Safe to run again: it adds nothing twice and issues new passwords for the demo accounts.
  async loadDemo(b, head) {
    const guard = demoGuard();
    need(guard.allowed, guard.reason, 403);
    need(b.confirm === 'DEMO', 'Confirm that you want to load demo data.');
    await build(head);
    await c.log(head.id, 'demo.loaded', { note: TAG });
    const logins = [];
    for (const u of await q(`select id from users where email like $1 order by role, id`, [`%${DOMAIN}`])) logins.push(await credential(u.id));
    return { counts: await counts(), checks: await checkIsolation(), logins };
  },
};
