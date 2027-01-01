// Accounts, departments and who mentors whom.
import * as c from './core.js';
const { q, one, tx, need, text, int, ids, email } = c;

const department = async v => {
  const d = await one('select id from departments where id = $1 and not archived', [int(v, 'Department')]);
  need(d, 'Choose a department from the list.');
  return d.id;
};
const year = v => { const y = int(v, 'Academic year'); need(y <= 4, 'Academic year is required.'); return y; };
const regno = v => {
  const s = text(v, 'Register number', { max: 40 }).toUpperCase().replace(/\s+/g, '');
  need(/^[A-Z0-9/-]{3,}$/.test(s), 'Register number may use letters, numbers, / and -.');
  return s;
};
// Turns a database "already exists" error into a plain message.
const unique = async (fn, message) => {
  try { return await fn(); } catch (e) { if (e.code === '23505') throw new c.Fail(message, 409); throw e; }
};
const taken = 'That email, register number or employee ID already has an account.';

// The one and only Placement Head. Also used by the Preview health check, which undoes it.
export async function createHead(run, values) {
  await run('lock table users in exclusive mode');
  need(!(await run(`select 1 from users where role = 'HEAD'`)).length, 'Setup is already done.', 409);
  await run(`insert into users(role, name, email, password_hash) values ('HEAD',$1,$2,$3)`, values);
}

export const publicActions = {
  async info() {
    return {
      departments: await q('select id, name from departments where not archived order by name'),
      needsSetup: !(await one(`select 1 as x from users where role = 'HEAD'`)),
    };
  },
  async setup(b) {
    // The same lockout as login, so the code cannot be guessed by trying many times.
    const { n } = await one(`select count(*)::int as n from login_failures where email = 'setup' and at > now() - interval '15 minutes'`);
    need(n < 5, 'Too many attempts. Try again in 15 minutes.', 429);
    if (!c.sameSecret(process.env.ADMIN_SETUP_CODE, b.code)) {
      await q(`insert into login_failures(email) values ('setup')`);
      throw new c.Fail('Wrong setup code.', 403);
    }
    const values = [text(b.name, 'Full name'), email(b.email), c.hashPassword(b.password)];
    return tx(async run => { await createHead(run, values); return { ok: true }; });
  },
  async register(b) {
    const name = text(b.name, 'Full name'), mail = email(b.email), reg = regno(b.registerNumber);
    const dep = await department(b.departmentId), y = year(b.year);
    need(b.password === b.confirm, 'The two passwords do not match.');
    const hash = c.hashPassword(b.password);
    await unique(() => tx(async run => {
      const [u] = await run(`insert into users(role, name, email, password_hash) values ('STUDENT',$1,$2,$3) returning id`, [name, mail, hash]);
      await run('insert into student_profiles(user_id, register_number, department_id, year) values ($1,$2,$3,$4)', [u.id, reg, dep, y]);
    }), 'An account already exists for that email or register number.');
    return { ok: true };
  },
  async login(b) {
    const who = text(b.email, 'Email').toLowerCase();
    const { n } = await one(`select count(*)::int as n from login_failures where email = $1 and at > now() - interval '15 minutes'`, [who]);
    need(n < 5, 'Too many attempts. Try again in 15 minutes.', 429);
    const u = await one(`select u.* from users u left join student_profiles s on s.user_id = u.id
      where u.role = $2 and (u.email = $1 or lower(s.register_number) = $1)`, [who, String(b.role)]);
    if (!u || !u.active || !c.checkPassword(b.password, u.password_hash)) {
      await q('insert into login_failures(email) values ($1)', [who]);
      throw new c.Fail('Wrong email or password, or the wrong login card.', 401);
    }
    await q('delete from login_failures where email = $1', [who]);
    return { token: await c.newSession(u.id) };
  },
};

export const anyone = {
  async me(b, u) {
    const profile = u.role === 'HEAD' ? {} : await one(
      `select p.*, d.name as department from ${u.role === 'STUDENT' ? 'student_profiles' : 'mentor_profiles'} p
       join departments d on d.id = p.department_id where user_id = $1`, [u.id]);
    const mentors = u.role !== 'STUDENT' ? [] : await q(
      `select u.name, u.email, d.name as department from mentor_student_assignments a join users u on u.id = a.mentor_id
       join mentor_profiles m on m.user_id = u.id join departments d on d.id = m.department_id
       where a.student_id = $1 and a.active and u.active`, [u.id]);
    return { user: u, role: u.role, profile, mentors };
  },
  async updateProfile(b, u) {
    await unique(() => q('update users set name = $2, email = $3, updated_at = now() where id = $1',
      [u.id, text(b.name, 'Full name'), email(b.email)]), taken);
    await c.log(u.id, 'profile.update');
    return { ok: true };
  },
  async changePassword(b, u) {
    const row = await one('select password_hash from users where id = $1', [u.id]);
    need(c.checkPassword(b.current, row.password_hash), 'Your current password is wrong.');
    await q('update users set password_hash = $2, must_change = false where id = $1', [u.id, c.hashPassword(b.password)]);
    await q('delete from sessions where user_id = $1', [u.id]);
    return { token: await c.newSession(u.id) };
  },
  async notifications(b, u) {
    return { items: await q('select id, text, link, read_at, created_at from notifications where user_id = $1 order by id desc limit 50', [u.id]) };
  },
  async readNotifications(b, u) {
    await q('update notifications set read_at = now() where user_id = $1 and read_at is null', [u.id]);
    return { ok: true };
  },
};

export const headActions = {
  async addDepartment(b, u) {
    const name = text(b.name, 'Department name', { max: 80 });
    await q(`insert into departments(name) values ($1) on conflict (name) do update set archived = false`, [name]);
    await c.log(u.id, 'department.add', { name });
    return { ok: true };
  },
  async archiveDepartment(b, u) {
    await q('update departments set archived = true, updated_at = now() where id = $1', [int(b.id, 'Department')]);
    await c.log(u.id, 'department.archive', { id: b.id });
    return { ok: true };
  },
  async addMentor(b, u) {
    const values = [text(b.name, 'Full name'), email(b.email), c.hashPassword(b.password)];
    const emp = text(b.employeeId, 'Employee ID', { max: 40 }).toUpperCase(), dep = await department(b.departmentId);
    await unique(() => tx(async run => {
      const [m] = await run(`insert into users(role, name, email, password_hash, must_change) values ('MENTOR',$1,$2,$3,true) returning id`, values);
      await run('insert into mentor_profiles(user_id, employee_id, department_id) values ($1,$2,$3)', [m.id, emp, dep]);
    }), taken);
    await c.log(u.id, 'mentor.add', { employeeId: emp });
    return { ok: true };
  },
  async setActive(b, u) {
    const id = int(b.id, 'Account'), active = !!b.active;
    await q(`update users set active = $2, updated_at = now() where id = $1 and role <> 'HEAD'`, [id, active]);
    if (!active) await q('delete from sessions where user_id = $1', [id]);
    await c.log(u.id, 'account.active', { id, active });
    return { ok: true };
  },
  async resetPassword(b, u) {
    const id = int(b.id, 'Account');
    await q(`update users set password_hash = $2, must_change = true where id = $1 and role <> 'HEAD'`, [id, c.hashPassword(b.password)]);
    await q('delete from sessions where user_id = $1', [id]);
    await c.log(u.id, 'account.reset', { id });
    return { ok: true };
  },
  async editStudent(b, u) {
    const id = int(b.id, 'Student');
    const old = await one('select register_number, department_id, year from student_profiles where user_id = $1', [id]);
    need(old, 'Student not found.', 404);
    const next = { register_number: regno(b.registerNumber), department_id: await department(b.departmentId), year: year(b.year) };
    await unique(() => q('update student_profiles set register_number = $2, department_id = $3, year = $4, updated_at = now() where user_id = $1',
      [id, next.register_number, next.department_id, next.year]), taken);
    await c.log(u.id, 'student.academic_change', { id, from: old, to: next });
    await c.notify([id], 'Your academic details were updated by the Placement Head.');
    return { ok: true };
  },
  async mentors() {
    return { mentors: await q(`select u.id, u.name, u.email, u.active, m.employee_id, d.name as department from users u
      join mentor_profiles m on m.user_id = u.id join departments d on d.id = m.department_id order by u.name`) };
  },
  async students() {
    return { students: await q(`select u.id, u.name, u.email, u.active, s.register_number, s.department_id, s.year, d.name as department,
      coalesce((select array_agg(a.mentor_id) from mentor_student_assignments a where a.student_id = u.id and a.active), '{}') as mentor_ids
      from users u join student_profiles s on s.user_id = u.id join departments d on d.id = s.department_id order by s.register_number`) };
  },
  async assign(b, u) {
    const mentor = int(b.mentorId, 'Mentor'), students = ids(b.studentIds), active = b.active !== false;
    need(await one(`select 1 as x from users where id = $1 and role = 'MENTOR' and active`, [mentor]), 'Choose a mentor.');
    need(students.length, 'Choose at least one student.');
    const valid = (await q(`select id from users where role = 'STUDENT' and id = any($1)`, [students])).map(r => r.id);
    for (const s of valid) await q(`insert into mentor_student_assignments(mentor_id, student_id, active) values ($1,$2,$3)
      on conflict (mentor_id, student_id) do update set active = $3, updated_at = now()`, [mentor, s, active]);
    if (active) await c.notify(valid, 'A mentor has been assigned to you.', 'mentor');
    await c.log(u.id, active ? 'mentor.assign' : 'mentor.unassign', { mentor, students: valid });
    return { ok: true, count: valid.length };
  },
  async activity() {
    return { items: await q(`select l.action, l.detail, l.created_at, u.name from activity_logs l left join users u on u.id = l.user_id
      order by l.id desc limit 200`) };
  },
};
