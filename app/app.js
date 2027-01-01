// One small page for the three portals. Hiding a menu item is not security: the server checks every request.
const root = document.getElementById('root');
let me = null, departments = [];

// ---- safe HTML: every value is escaped unless it is already built by html`` ----
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const render = v => Array.isArray(v) ? v.map(render).join('') : v instanceof Safe ? v.s : v === false || v == null ? '' : esc(v);
const html = (s, ...v) => new Safe(s.reduce((out, part, i) => out + render(v[i - 1]) + part));
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const toast = (message, bad) => {
  const d = document.createElement('div');
  d.textContent = message; if (bad) d.className = 'bad';
  $('#toast').append(d); setTimeout(() => d.remove(), 5000);
};
async function api(action_, data = {}) {
  const r = await fetch('/api/app', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...data, action_ }) });
  const out = await r.json().catch(() => ({ error: 'The server did not answer properly.' }));
  if (!r.ok) {
    if (r.status === 401 && me) { me = null; location.hash = ''; route(); }
    throw new Error(out.error);
  }
  return out;
}
// Runs a click or submit once, shows any error, and blocks double clicks.
async function run(button, fn, done) {
  if (button) button.disabled = true;
  try { await fn(); if (done) toast(done); } catch (e) { toast(e.message, true); } finally { if (button) button.disabled = false; }
}
const onSubmit = (form, fn, done) => form?.addEventListener('submit', e => {
  e.preventDefault();
  run(e.submitter, () => fn(Object.fromEntries(new FormData(form)), e.submitter), done);
});
const onClick = (selector, fn, done) => $$(selector).forEach(el => el.addEventListener('click', () => run(el, () => fn(el), done)));

const day = v => v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const nice = v => v ? String(v).replaceAll('_', ' ').toLowerCase().replace(/^./, c => c.toUpperCase()) : '—';
const tone = v => /APPROVED|ACKNOWLEDGED|ON_TRACK|PUBLISHED|SHARED/.test(v) ? 'good' : /CRITICAL|CORRECTION|RETURNED/.test(v) ? 'bad' : /SUBMITTED|REVIEW|NEEDS|PAUSED|DRAFT/.test(v) ? 'warn' : '';
const tag = v => html`<span class="tag ${tone(v)}">${nice(v)}</span>`;
const empty = message => html`<div class="card muted">${message}</div>`;
const stats = s => html`<div class="stats">${Object.entries(s).map(([k, v]) => html`<div class="card"><b>${v}</b>${k}</div>`)}</div>`;
const option = (value, label, selected) => html`<option value="${value}" ${String(value) === String(selected ?? '') ? 'selected' : ''}>${label}</option>`;
const deptSelect = (name, selected, any) => html`<select name="${name}" ${any ? '' : 'required'}>${option('', any ?? 'Choose a department')}${departments.map(d => option(d.id, d.name, selected))}</select>`;
const yearSelect = (name, selected, any) => html`<select name="${name}" ${any ? '' : 'required'}>${option('', any ?? 'Choose a year')}${[1, 2, 3, 4].map(y => option(y, `Year ${y}`, selected))}</select>`;
const field = (label, name, type = 'text', extra = {}) => html`<div><label for="f_${name}">${label}</label>
  <input id="f_${name}" name="${name}" type="${type}" value="${extra.value ?? ''}" ${extra.optional ? '' : 'required'} autocomplete="${extra.auto ?? 'off'}"></div>`;

// ---- table with search, filters and pages ----
let tables = 0;
function table(columns, rows, { filters = [], none = 'Nothing here yet.' } = {}) {
  const id = `t${++tables}`;
  setTimeout(() => {
    const box = document.getElementById(id);
    if (!box) return;
    let page = 0;
    const draw = () => {
      const search = $('[data-search]', box).value.toLowerCase();
      const picked = $$('[data-filter]', box).map(s => [s.dataset.filter, s.value]).filter(x => x[1]);
      const list = rows.filter(r => picked.every(([k, v]) => String(r[k]) === v) && (!search || Object.values(r).join(' ').toLowerCase().includes(search)));
      const pages = Math.max(1, Math.ceil(list.length / 20));
      page = Math.min(page, pages - 1);
      $('tbody', box).innerHTML = render(list.length ? list.slice(page * 20, page * 20 + 20).map(r => html`<tr>${columns.map(c => html`<td>${c[1](r)}</td>`)}</tr>`)
        : html`<tr><td colspan="${columns.length}" class="muted">${none}</td></tr>`);
      $('[data-page]', box).textContent = `Page ${page + 1} of ${pages} · ${list.length} rows`;
    };
    box.addEventListener('input', () => { page = 0; draw(); });
    $('[data-prev]', box).onclick = () => { page = Math.max(0, page - 1); draw(); };
    $('[data-next]', box).onclick = () => { page++; draw(); };
    draw();
  });
  return html`<div id="${id}"><div class="filters"><input data-search placeholder="Search" aria-label="Search">
    ${filters.map(([key, label]) => html`<select data-filter="${key}" aria-label="${label}">${option('', `All: ${label}`)}
      ${[...new Set(rows.map(r => r[key]).filter(v => v != null))].sort().map(v => option(v, nice(v)))}</select>`)}</div>
    <div class="scroll"><table><thead><tr>${columns.map(c => html`<th>${c[0]}</th>`)}</tr></thead><tbody></tbody></table></div>
    <div class="actions"><button class="plain" data-prev>Previous</button><button class="plain" data-next>Next</button><span class="muted" data-page></span></div></div>`;
}
const subColumns = () => [
  ...(me.role === 'STUDENT' ? [] : [['Student', r => html`<a href="#student/${r.student_id}">${r.student}</a><br><span class="muted">${r.register_number} · Year ${r.year} · ${r.department}</span>`]]),
  ...(me.role === 'HEAD' ? [['Mentor', r => r.mentor]] : []),
  ['Workspace', r => html`<a href="#submission/${r.id}">${r.workspace}</a> <span class="muted">#${r.number}</span>`],
  ['Submitted', r => html`${day(r.submitted_at)} ${r.late ? html`<span class="tag bad">Late</span>` : ''}`],
  ['Status', r => tag(r.status)], ['Progress', r => r.progress || '—'], ['Updated', r => day(r.updated_at)],
];
const subTable = (items, none) => table(subColumns(), items, { filters: [['status', 'status'], ...(me.role === 'HEAD' ? [['mentor', 'mentor'], ['department', 'department'], ['year', 'year']] : [['workspace', 'workspace']])], none });
const exportBar = query => html`<div class="actions"><a class="btn" href="/api/app?export=csv${query}">Download CSV (opens in Excel)</a><button class="plain" id="print">Print or save as PDF</button></div>`;

// ---- question fields: the same code draws the student's form and the mentor's preview ----
const TYPES = { short: 'Short answer', long: 'Long answer', single: 'Single choice', multiple: 'Multiple choice', dropdown: 'Dropdown', number: 'Number',
  date: 'Date', url: 'Link (project, GitHub, website)', file: 'File upload', checkbox: 'Checkbox', rating: 'Rating (1 to 5)', percent: 'Progress percentage' };
function input(x, v, files = []) {
  const name = `q${x.id}`, attrs = html`name="${name}" id="${name}" placeholder="${x.placeholder}"`;
  switch (x.type) {
    case 'long': return html`<textarea rows="4" ${attrs}>${v}</textarea>`;
    case 'single': return x.options.map(o => html`<label class="check"><input type="radio" name="${name}" value="${o}" ${v === o ? 'checked' : ''}>${o}</label>`);
    case 'multiple': return x.options.map(o => html`<label class="check"><input type="checkbox" name="${name}" value="${o}" ${v?.includes(o) ? 'checked' : ''}>${o}</label>`);
    case 'dropdown': return html`<select ${attrs}>${option('', 'Choose…')}${x.options.map(o => option(o, o, v))}</select>`;
    case 'checkbox': return html`<label class="check"><input type="checkbox" name="${name}" ${v ? 'checked' : ''}>Yes</label>`;
    case 'rating': return html`<select ${attrs}>${option('', 'Choose…')}${[1, 2, 3, 4, 5].map(n => option(n, n, v))}</select>`;
    case 'file': return html`<input type="file" data-upload="${x.id}" accept=".pdf,.png,.jpg,.jpeg,.docx,.pptx,.xlsx">
      <div data-files="${x.id}">${(v ?? []).map(id => fileChip(id, files.find(f => f.id === id)?.name ?? 'File'))}</div>`;
    default: return html`<input type="${{ number: 'number', percent: 'number', date: 'date', url: 'url' }[x.type] ?? 'text'}" step="any" value="${v}" ${attrs}>`;
  }
}
const fileChip = (id, name) => html`<p data-file="${id}"><a href="/api/app?file=${id}">${name}</a> <button type="button" class="danger" data-remove>Remove</button></p>`;
const formFields = (qs, values = {}, files = []) => qs.map(x => html`<div class="card"><label>${x.title || 'Untitled question'} ${x.required ? '*' : html`<span class="muted">(optional)</span>`}</label>
  ${x.description ? html`<p class="muted">${x.description}</p>` : ''}${input(x, values[x.id], files)}</div>`);
function readAnswers(form, qs) {
  const out = {};
  for (const x of qs) {
    const name = `q${x.id}`;
    if (x.type === 'multiple') out[x.id] = $$(`[name="${name}"]:checked`, form).map(e => e.value);
    else if (x.type === 'single') out[x.id] = $(`[name="${name}"]:checked`, form)?.value ?? '';
    else if (x.type === 'checkbox') out[x.id] = $(`[name="${name}"]`, form).checked;
    else if (x.type === 'file') out[x.id] = $$(`[data-files="${x.id}"] [data-file]`, form).map(e => Number(e.dataset.file));
    else out[x.id] = $(`[name="${name}"]`, form).value;
  }
  return out;
}
const answerText = (x, v, files) => v === undefined ? html`<span class="muted">No answer</span>`
  : x.type === 'file' ? v.map(id => html`<a href="/api/app?file=${id}">${files.find(f => f.id === id)?.name ?? 'File'}</a> `)
  : x.type === 'url' ? html`<a href="${/^https?:/i.test(v) ? v : '#'}" target="_blank" rel="noopener noreferrer">${v}</a>`
  : Array.isArray(v) ? v.join(', ') : x.type === 'checkbox' ? 'Yes' : x.type === 'percent' ? `${v}%` : html`<span class="pre">${v}</span>`;
const answerList = d => d.questions.map(x => html`<div class="card"><strong>${x.title}</strong><div>${answerText(x, d.answers[x.id], d.files)}</div></div>`);
const timeline = h => h.length ? html`<ul>${h.map(x => html`<li>${day(x.created_at)} — ${x.name}: ${nice(x.to_status)}</li>`)}</ul>` : empty('No history yet.');
const remarkList = list => list.length ? list.map(m => html`<div class="card"><strong>${m.name}</strong> <span class="muted">${day(m.created_at)}</span>
  ${m.internal ? html`<span class="tag warn">Internal note</span>` : ''}<div class="pre">${m.body}</div></div>`) : empty('No remarks yet.');

// ---- pages ----
const pages = {
  async dashboard() {
    const d = await api('dashboard');
    const bars = (title, list) => html`<div><h2>${title}</h2>${list.length ? list.map(g => html`<div class="card">${title.includes('year') ? `Year ${g.name.replace(/\D/g, '')}` : g.name}
      <span class="muted">${g.approved} of ${g.assigned} approved (${g.percent}%)</span><div class="bar"><i style="width:${g.percent}%"></i></div></div>`) : empty('No published workspaces yet.')}</div>`;
    const p = me.profile;
    return [html`<h1>Welcome, ${me.user.name}</h1>
      ${me.role === 'STUDENT' ? html`<div class="card">${p.register_number} · ${p.department} · Year ${p.year}<br>Mentor: ${me.mentors.map(m => m.name).join(', ') || 'not assigned yet'}</div>` : ''}
      ${stats(d.stats)}
      ${d.byDepartment ? html`<div class="split">${bars('Department progress', d.byDepartment)}${bars('Academic year progress', d.byYear)}</div>` : ''}
      ${d.feedback ? html`<h2>Latest feedback</h2>${d.feedback.length ? d.feedback.map(f => html`<div class="card"><a href="#submission/${f.submission_id}">${f.name}</a><div class="pre">${f.body}</div></div>`) : empty('No feedback yet.')}` : ''}
      ${d.attention ? html`<h2>Students requiring attention</h2>${attentionTable(d.attention)}` : ''}
      <h2>Recent activity</h2>${subTable(d.recent, 'No submissions yet.')}`, null, d.unread];
  },
  async profile() {
    const u = me.user, p = me.profile;
    return [html`<h1>My profile</h1><form class="card narrow" id="profile">${field('Full name', 'name', 'text', { value: u.name })}${field('Email', 'email', 'email', { value: u.email })}
      ${me.role === 'STUDENT' ? html`<p>Register number: <b>${p.register_number}</b><br>Department: <b>${p.department}</b><br>Year: <b>${p.year}</b><br><span class="muted">Only the Placement Head can change these. Changes are recorded.</span></p>` : ''}
      ${me.role === 'MENTOR' ? html`<p>Employee ID: <b>${p.employee_id}</b><br>Department: <b>${p.department}</b></p>` : ''}
      <div class="actions"><button>Save</button></div></form>${passwordForm()}`, () => {
      onSubmit($('#profile'), async v => { await api('updateProfile', v); me = await api('me'); route(); }, 'Profile saved');
      bindPassword();
    }];
  },
  async mentor() {
    return [html`<h1>Mentor details</h1>${me.mentors.length ? me.mentors.map(m => html`<div class="card"><strong>${m.name}</strong><br>${m.department}<br><a href="mailto:${m.email}">${m.email}</a></div>`) : empty('No mentor is assigned to you yet.')}`];
  },
  async assignments() {
    const { items } = await api('myAssignments');
    return [html`<h1>My assignments</h1>${items.length ? items.map(a => html`<div class="card"><strong>${a.title}</strong> <span class="muted">Due ${day(a.deadline)}</span><div class="pre">${a.description}</div></div>`) : empty('No college assignments for you.')}`];
  },
  async workspaces() {
    if (me.role === 'STUDENT') {
      const { items } = await api('myWorkspaces');
      return [html`<h1>My tracking workspaces</h1>${items.length ? items.map(w => html`<div class="card"><strong>${w.name}</strong> ${w.pending ? html`<span class="tag warn">Update due</span>` : html`<span class="tag good">Up to date</span>`}
        <p class="pre">${w.description}</p><p class="muted">Mentor: ${w.mentor} · ${nice(w.frequency)}${w.custom_days ? ` (${w.custom_days} days)` : ''} · Deadline: ${day(w.deadline)} · ${nice(w.status)}<br>
        Last submitted: ${day(w.last?.submitted_at)} ${w.last ? tag(w.last.status) : ''}</p><a class="btn" href="#open/${w.id}">Open</a></div>`) : empty('Your mentor has not assigned a workspace yet.')}`];
    }
    const { items } = await api('workspaces');
    return [html`<h1>My workspaces</h1><div class="actions"><a class="btn" href="#edit">Create workspace</a></div><br>
      ${table([['Name', w => html`<a href="#edit/${w.id}">${w.name}</a>`], ['Status', w => tag(w.status)], ['Students', w => w.students], ['To review', w => w.to_review], ['Deadline', w => day(w.deadline)],
        ['Actions', w => html`${['PUBLISHED', 'PAUSED', 'CLOSED', 'ARCHIVED'].filter(s => s !== w.status && w.status !== 'DRAFT').map(s => html`<button class="plain" data-status="${s}" data-id="${w.id}">${{ PUBLISHED: 'Reopen', PAUSED: 'Pause', CLOSED: 'Close', ARCHIVED: 'Archive' }[s]}</button> `)}`]],
      items, { filters: [['status', 'status']], none: 'You have not created a workspace yet.' })}`, () => {
      $('main').addEventListener('click', e => {
        const b = e.target.closest('[data-status]');
        if (b && confirm(`${b.textContent} this workspace?`)) run(b, async () => { await api('setWorkspaceStatus', { id: b.dataset.id, status: b.dataset.status }); route(); });
      });
    }];
  },
  async open(id) {
    const d = await api('openWorkspace', { id }), w = d.workspace;
    return [html`<h1>${w.name}</h1><div class="card"><p class="muted">Mentor: ${w.mentor} · Deadline: ${day(w.deadline)}</p><div class="pre">${w.instructions || w.description}</div></div>
      ${d.canSubmit ? html`<form id="answers" novalidate>${formFields(d.questions, d.prefill, d.files)}<div class="actions"><button class="plain" name="draft" value="1">Save draft</button><button>Submit</button></div></form>`
        : empty('You cannot submit here now. See your history for what you sent.')}`, () => {
      const form = $('#answers');
      if (!form) return;
      form.addEventListener('click', e => { if (e.target.matches('[data-remove]')) e.target.closest('[data-file]').remove(); });
      $$('[data-upload]', form).forEach(el => el.addEventListener('change', () => run(el, async () => {
        const f = el.files[0];
        if (!f) return;
        if (f.size > 4 * 1024 * 1024) throw new Error('The file must be under 4 MB.');
        const r = await fetch(`/api/app?upload=${encodeURIComponent(f.name)}&workspace=${id}`, { method: 'POST', body: f });
        const out = await r.json().catch(() => ({ error: 'Upload failed.' }));
        if (!r.ok) throw new Error(out.error);
        $(`[data-files="${el.dataset.upload}"]`, form).insertAdjacentHTML('beforeend', render(fileChip(out.id, out.name)));
        el.value = '';
      })));
      onSubmit(form, async (_, button) => {
        const draft = button?.name === 'draft';
        if (!draft && !confirm('Submit this to your mentor?')) return;
        await api('submit', { id, versionId: d.versionId, answers: readAnswers(form, d.questions), draft });
        toast(draft ? 'Draft saved' : 'Submitted to your mentor');
        if (!draft) location.hash = 'history';
      });
    }];
  },
  async history() {
    const { items } = await api('submissions');
    return [html`<h1>Submission history</h1>${subTable(items, 'You have not submitted anything yet.')}`];
  },
  async projects() {
    const { links } = await api('myExtras');
    return [html`<h1>My projects</h1><p class="muted">Links you have submitted.</p>${table([['Workspace', r => r.workspace], ['Question', r => r.title],
      ['Link', r => html`<a href="${/^https?:/i.test(r.url) ? r.url : '#'}" target="_blank" rel="noopener noreferrer">${r.url}</a>`]], links, { none: 'No links yet.' })}`];
  },
  async feedback() {
    const { feedback } = await api('myExtras');
    return [html`<h1>Mentor feedback</h1>${feedback.length ? feedback.map(f => html`<div class="card"><a href="#submission/${f.id}">${f.workspace}</a> · ${f.name} <span class="muted">${day(f.created_at)}</span><div class="pre">${f.body}</div></div>`) : empty('No feedback yet.')}`];
  },
  async notifications() {
    const { items } = await api('notifications');
    await api('readNotifications');
    const where = link => link.startsWith('workspace:') ? (me.role === 'STUDENT' ? `open/${link.slice(10)}` : 'workspaces') : link.startsWith('submission:') ? `submission/${link.slice(11)}`
      : link === 'reports' ? 'shared' : link === 'college' ? (me.role === 'STUDENT' ? 'assignments' : me.role === 'MENTOR' ? 'edit' : 'college') : link === 'mentor' ? 'mentor' : '';
    return [html`<h1>Notifications</h1>${items.length ? items.map(n => html`<div class="card">${n.read_at ? '' : html`<span class="tag warn">New</span> `}${where(n.link) ? html`<a href="#${where(n.link)}">${n.text}</a>` : n.text}<br><span class="muted">${day(n.created_at)}</span></div>`) : empty('No notifications.')}`];
  },

  // mentor
  async students() {
    if (me.role === 'HEAD') return manageStudents();
    const [{ students }, { items }, { students: flags }] = await Promise.all([api('myStudents'), api('submissions'), api('attentionList')]);
    const rows = students.map(s => {
      const last = items.find(x => x.student_id === s.id), flag = flags.find(x => x.id === s.id);
      return { ...s, level: flag?.level, workspace: last?.workspace, status: last?.status, progress: last?.progress, at: last?.submitted_at };
    });
    return [html`<h1>My students</h1>${table([['Student', r => html`<a href="#student/${r.id}">${r.name}</a>`], ['Register no.', r => r.register_number], ['Department', r => r.department], ['Year', r => r.year],
      ['Workspace', r => r.workspace ?? '—'], ['Latest', r => day(r.at)], ['Progress', r => r.progress || '—'], ['Review', r => r.status ? tag(r.status) : '—'], ['Attention', r => tag(r.level)]],
    rows, { filters: [['department', 'department'], ['year', 'year'], ['level', 'attention']], none: 'No students are assigned to you yet.' })}`];
  },
  async edit(id) { return editor(id); },
  async submissions() {
    const { items } = await api('submissions');
    return [html`<h1>Student submissions</h1>${subTable(items, 'No submissions yet.')}${exportBar('')}`, bindPrint];
  },
  async review() {
    const { items } = await api('submissions');
    return [html`<h1>Review and approvals</h1>${subTable(items.filter(s => ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'].includes(s.status)), 'Nothing is waiting for you.')}`];
  },
  async progress() {
    const { students } = await api('attentionList');
    return [html`<h1>${me.role === 'HEAD' ? 'Student attention' : 'Progress reports'}</h1><p class="muted">Suggested from deadlines, submissions, corrections and mentor notes. It is not a judgement of ability.</p>
      ${attentionTable(students)}${exportBar('')}`, bindPrint];
  },
  async shared() {
    const { items } = await api('reports');
    return [html`<h1>${me.role === 'HEAD' ? 'Shared reports' : 'Shared with Placement'}</h1>${table([['Student', r => html`<a href="#report/${r.id}">${r.student}</a><br><span class="muted">${r.register_number} · Year ${r.year} · ${r.department}</span>`],
      ['Mentor', r => r.mentor], ['Workspace', r => `${r.workspace} (v${r.version})`], ['Approved', r => day(r.approved_at)], ['Shared', r => day(r.shared_at)], ['Status', r => tag(r.status)]],
    items, { filters: [['status', 'status'], ['mentor', 'mentor'], ['department', 'department'], ['year', 'year']], none: 'No reports have been shared yet.' })}${exportBar('&status=approved')}`, bindPrint];
  },

  // detail pages
  async submission(id) {
    const d = await api('submission', { id }), s = d.submission;
    const student = me.role === 'STUDENT' ? null : await api('student', { id: s.studentId });
    const canReview = me.role === 'MENTOR' && ['SUBMITTED', 'UNDER_REVIEW'].includes(s.status);
    return [html`<h1>${s.workspace} <span class="muted">#${s.number}</span></h1><p>${tag(s.status)} ${s.progress} · Submitted ${day(s.submittedAt)} ${s.late ? html`<span class="tag bad">Late</span>` : ''}</p>
      ${student ? html`<div class="card"><a href="#student/${s.studentId}">${student.profile.name}</a> · ${student.profile.register_number} · ${student.profile.department} · Year ${student.profile.year}</div>` : ''}
      <h2>Student's answers</h2>${answerList(d)}<h2>Mentor remarks</h2>${remarkList(d.remarks)}
      ${me.role === 'MENTOR' && s.status !== 'DRAFT' ? html`<form class="card" id="review"><h2>Your review</h2><label for="remark">Remarks the student will see</label><textarea id="remark" name="remark" rows="3"></textarea>
        <label for="note">Internal note (only you)</label><textarea id="note" name="note" rows="2"></textarea>
        <label for="progress">Progress status</label><select id="progress" name="progress">${option('', 'No change')}${['On track', 'Slow progress', 'Blocked', 'Completed'].map(v => option(v, v))}</select>
        <div class="actions"><button class="plain" value="comment">Save remarks</button>${s.status === 'SUBMITTED' ? html`<button class="plain" value="start">Start review</button>` : ''}
        ${canReview ? html`<button class="danger" value="correction">Request correction</button><button value="approve">Approve</button>` : ''}
        ${s.status === 'APPROVED' ? html`<button type="button" id="share">Share with Placement Head</button>` : ''}</div></form>` : ''}
      ${s.status === 'NEEDS_CORRECTION' && me.role === 'STUDENT' ? html`<div class="actions"><a class="btn" href="#open/${s.workspaceId}">Correct and resubmit</a></div>` : ''}
      ${student ? html`<h2>Other submissions</h2>${subTable(student.submissions.filter(x => x.id !== s.id && x.workspace_id === s.workspaceId), 'None.')}` : ''}
      <h2>History</h2>${timeline(d.history)}`, () => {
      onSubmit($('#review'), async (v, button) => {
        if (['approve', 'correction'].includes(button.value) && !confirm(`${button.textContent}?`)) return;
        await api('review', { ...v, id, action: button.value }); toast('Saved'); route();
      });
      onClick('#share', async () => { if (confirm('Share this report with the Placement Head?')) { await api('share', { id }); toast('Shared'); route(); } });
    }];
  },
  async report(id) {
    const r = await api('report', { id });
    return [html`<h1>${r.submission.workspace} — report version ${r.version}</h1><p>${tag(r.status)} Shared ${day(r.sharedAt)}</p>
      <div class="card"><a href="#student/${r.submission.studentId}">Student profile and full history</a></div>
      <h2>Student's original answers</h2>${answerList(r)}<h2>Mentor's review</h2><p>Progress: ${r.submission.progress || '—'}</p>${remarkList(r.remarks)}
      <h2>Approval history</h2>${timeline(r.history)}<h2>Placement Head comments</h2>${r.comments.length ? remarkList(r.comments) : empty('No comments.')}
      ${me.role === 'HEAD' ? html`<form class="card" id="decide"><label for="comment">Official comment</label><textarea id="comment" name="comment" rows="3"></textarea><div class="actions">
        <button class="plain" value="comment">Add comment</button>${r.status === 'SHARED' ? html`<button class="danger" value="return">Return for clarification</button><button value="acknowledge">Acknowledge</button>` : ''}</div></form>` : ''}
      <div class="actions"><button class="plain" id="print">Print or save as PDF</button></div>`, () => {
      bindPrint();
      onSubmit($('#decide'), async (v, button) => {
        if (button.value !== 'comment' && !confirm(`${button.textContent}?`)) return;
        await api('decide', { ...v, id, action: button.value }); toast('Saved'); route();
      });
    }];
  },
  async student(id) {
    const d = await api('student', { id }), p = d.profile, a = d.attention;
    return [html`<h1>${p.name}</h1><div class="card">${p.register_number} · ${p.department} · Year ${p.year} · ${p.email}<br>Mentor: ${d.mentors.map(m => m.name).join(', ') || 'none'}<br>
      Attention: ${tag(a?.level)} ${a?.reasons.join('; ')}<br>Approved submissions: ${d.submissions.filter(s => ['APPROVED', 'SHARED_WITH_PLACEMENT', 'ACKNOWLEDGED'].includes(s.status)).length} of ${d.submissions.length}</div>
      <h2>Submissions</h2>${subTable(d.submissions, 'Nothing submitted yet.')}
      <h2>Shared reports</h2>${table([['Workspace', r => html`<a href="#report/${r.id}">${r.workspace} (v${r.version})</a>`], ['Shared', r => day(r.created_at)], ['Status', r => tag(r.status)]], d.reports, { none: 'No reports shared.' })}
      <h2>Mentor observations</h2>${d.observations.length ? d.observations.map(m => html`<div class="card">${m.concern ? html`<span class="tag bad">Concern</span> ` : ''}${m.name} <span class="muted">${day(m.created_at)}</span><div class="pre">${m.body}</div></div>`) : empty('None.')}
      ${me.role === 'MENTOR' ? html`<form class="card" id="observe"><label for="body">Add an intervention note</label><textarea id="body" name="body" rows="3" required></textarea>
        <label class="check"><input type="checkbox" name="concern">Mark as a concern</label><div class="actions"><button>Save note</button></div></form>` : ''}`, () => {
      onSubmit($('#observe'), async v => { await api('addObservation', { ...v, concern: !!v.concern, studentId: id }); route(); }, 'Note saved');
    }];
  },

  // placement head
  async mentors() {
    const { mentors } = await api('mentors');
    return [html`<h1>Manage mentors</h1><form class="card" id="add"><div class="grid">${field('Full name', 'name')}${field('Employee ID', 'employeeId')}<div><label>Department</label>${deptSelect('departmentId')}</div>
      ${field('Official email', 'email', 'email')}${field('Temporary password (8+ characters)', 'password', 'password', { auto: 'new-password' })}</div>
      <div class="actions"><button>Create mentor account</button><span class="muted">The mentor must change the password at first login.</span></div></form>
      ${table([['Name', m => m.name], ['Employee ID', m => m.employee_id], ['Department', m => m.department], ['Email', m => m.email], ['Active', m => m.active ? 'Yes' : 'No'], ['Actions', m => accountActions(m)]], mentors, { none: 'No mentors yet.' })}`, () => {
      onSubmit($('#add'), async v => { await api('addMentor', v); route(); }, 'Mentor created');
      bindAccounts();
    }];
  },
  async departments() {
    await loadDepartments();
    return [html`<h1>Departments and academic years</h1><form class="card narrow" id="add">${field('New department', 'name')}<div class="actions"><button>Add department</button></div></form>
      ${departments.length ? departments.map(d => html`<div class="card">${d.name} <button class="danger" data-archive="${d.id}">Archive</button></div>`) : empty('Add a department so that students can register.')}
      <div class="card"><strong>Academic years</strong><br>1st Year, 2nd Year, 3rd Year, 4th Year</div>`, () => {
      onSubmit($('#add'), async v => { await api('addDepartment', v); route(); }, 'Department added');
      onClick('[data-archive]', async el => { if (confirm('Archive this department? Existing records keep it.')) { await api('archiveDepartment', { id: el.dataset.archive }); route(); } });
    }];
  },
  async college() {
    const [{ items }, { mentors }, { students }] = await Promise.all([api('collegeAssignmentList'), api('mentors'), api('students')]);
    return [html`<h1>College assignments</h1><form class="card" id="add"><div class="grid">${field('Title', 'title')}<div><label>Department</label>${deptSelect('departmentId', '', 'All departments')}</div>
      <div><label>Year</label>${yearSelect('year', '', 'All years')}</div>${field('Deadline', 'deadline', 'date', { optional: true })}
      <div><label>Only these mentors (optional)</label><select name="mentorIds" multiple>${mentors.map(m => option(m.id, m.name))}</select></div>
      <div><label>Only these students (optional)</label><select name="studentIds" multiple>${students.map(s => option(s.id, `${s.register_number} ${s.name}`))}</select></div></div>
      <label for="d">Description</label><textarea id="d" name="description" rows="3"></textarea><div class="actions"><button>Create assignment</button></div></form>
      ${items.length ? items.map(a => html`<div class="card"><strong>${a.title}</strong> <span class="muted">${a.department ?? 'All departments'} · ${a.year ? `Year ${a.year}` : 'All years'} · Due ${day(a.deadline)}</span>
        <div class="pre">${a.description}</div><button class="danger" data-archive="${a.id}">Archive</button></div>`) : empty('No college assignments.')}`, () => {
      onSubmit($('#add'), async v => {
        const pick = n => [...$(`[name=${n}]`).selectedOptions].map(o => Number(o.value));
        await api('addCollegeAssignment', { ...v, mentorIds: pick('mentorIds'), studentIds: pick('studentIds') }); route();
      }, 'Assignment created');
      onClick('[data-archive]', async el => { if (confirm('Archive this assignment?')) { await api('archiveCollegeAssignment', { id: el.dataset.archive }); route(); } });
    }];
  },
  async tracking(id) {
    const { mentors } = await api('monitoring');
    if (!id) return [html`<h1>Mentor-wise tracking</h1>${mentors.length ? mentors.map(m => html`<div class="card"><a href="#tracking/${m.id}"><strong>${m.name}</strong></a> <span class="muted">${m.employee_id} · ${m.department}</span>
      ${stats({ 'Students': m.students, 'Active workspaces': m.workspaces, 'Students updated': m.updated, 'Students not yet updated': Math.max(0, m.students - m.updated),
        'Approved': m.approved, 'Pending reviews': m.pending_reviews, 'Reports shared': m.shared })}<span class="muted">Latest sharing: ${day(m.last_shared)}</span></div>`) : empty('Create mentor accounts first.')}`];
    const mentor = mentors.find(m => m.id === Number(id));
    const { students } = await api('mentorStudents', { id });
    const rows = students.flatMap(s => (s.work.length ? s.work : [{}]).map(w => ({ sid: s.id, name: s.name, register_number: s.register_number, department: s.department, year: s.year, level: s.level,
      workspace: w.workspace, sub: w.id, at: w.submitted_at, status: w.status, remark: w.remark, shared: w.shared })));
    return [html`<h1>Students under ${mentor?.name}</h1>${table([['Student', r => html`<a href="#student/${r.sid}">${r.name}</a><br><span class="muted">${r.register_number}</span>`], ['Department', r => r.department], ['Year', r => r.year],
      ['Workspace', r => r.sub ? html`<a href="#submission/${r.sub}">${r.workspace}</a>` : '—'], ['Latest', r => day(r.at)], ['Status', r => r.status ? tag(r.status) : html`<span class="tag warn">Not submitted</span>`],
      ['Mentor remarks', r => r.remark ?? '—'], ['Shared', r => r.shared ? tag(r.shared) : 'No'], ['Attention', r => tag(r.level)]],
    rows, { filters: [['department', 'department'], ['year', 'year'], ['status', 'status'], ['level', 'attention']], none: 'No students are assigned to this mentor.' })}${exportBar(`&mentor=${Number(id)}`)}`, bindPrint];
  },
  async pending() {
    const { items } = await api('submissions');
    return [html`<h1>Pending reports</h1><p class="muted">Submitted, but not yet approved by the mentor.</p>${subTable(items.filter(s => ['SUBMITTED', 'UNDER_REVIEW', 'NEEDS_CORRECTION'].includes(s.status)), 'Nothing is pending.')}${exportBar('&status=pending')}`, bindPrint];
  },
  async activity() {
    const { items } = await api('activity');
    return [html`<h1>Activity logs</h1>${table([['When', r => new Date(r.created_at).toLocaleString('en-IN')], ['Who', r => r.name ?? '—'], ['Action', r => r.action], ['Detail', r => JSON.stringify(r.detail)]], items, { filters: [['action', 'action']] })}`];
  },
  async settings() {
    if (me.role !== 'HEAD') return [html`<h1>Settings</h1>${passwordForm()}`, bindPassword];
    const demo = await api('demoStatus');
    return [html`<h1>Settings</h1>${passwordForm()}<div class="card" id="demo"><h2>Demo data</h2>
      ${demo.allowed ? html`<p>Loads a fictional college: 9 departments, 9 mentors and 45 students with sample work, all marked as demo. Running it again adds nothing twice and issues new demo passwords.</p>
        <div class="actions"><button id="load">${demo.loaded ? 'Issue new demo passwords' : 'Load demo data'}</button></div>` : html`<p class="muted">${demo.reason}</p>`}<div id="loaded"></div></div>`, () => {
      bindPassword();
      onClick('#load', el => {
        if (!confirm('Load demo data into this Preview database? Passwords are shown only once.')) return;
        run(el, async () => showDemo(await api('loadDemo', { confirm: 'DEMO' })), 'Demo data is ready');
      });
    }];
  },
  async ai(id) {
    const [{ items }, conv] = await Promise.all([api('conversations'), id ? api('conversation', { id }) : { messages: [] }]);
    const ideas = { STUDENT: ['What is pending for me?', "Explain my mentor's feedback.", 'Help me prepare my weekly progress report.'],
      MENTOR: ['Which students have not submitted this week?', 'Which submissions need review?', 'Draft a reminder for students who have not updated.'],
      HEAD: ['Show students grouped by mentor.', 'Which mentors have pending reviews?', 'Compare progress across academic years.'] }[me.role];
    return [html`<h1>MentorTrack AI</h1><p class="muted">It reads only what you can see, and cannot change anything. Check its answers before using them. Text you type and submitted answers are sent to the AI service.</p>
      <div class="actions"><a class="btn plain" href="#ai">New chat</a>${items.slice(0, 6).map(c => html`<a href="#ai/${c.id}">${c.title}</a>`)}</div>
      <div id="chat">${conv.messages.map(m => html`<div class="card"><strong>${m.role === 'user' ? 'You' : 'MentorTrack AI'}</strong><div class="pre">${m.content}</div></div>`)}</div>
      <form class="card" id="ask"><label for="question">Your question</label><textarea id="question" name="question" rows="3" required maxlength="1500"></textarea>
      <div class="actions"><button>Ask</button>${ideas.map(i => html`<button type="button" class="plain" data-idea="${i}">${i}</button>`)}</div></form>`, () => {
      onClick('[data-idea]', el => { $('#question').value = el.dataset.idea; });
      onSubmit($('#ask'), async v => {
        const out = await api('ask', { ...v, conversationId: id });
        if (String(id) === String(out.conversationId)) route(); else location.hash = `ai/${out.conversationId}`;
      });
    }];
  },
};

// The passwords exist only in this answer: download them now, or issue new ones later.
function showDemo({ counts, checks, logins }) {
  const csv = [['Role', 'Name', 'Email', 'Password'], ...logins.map(l => [l.role, l.name, l.email, l.password])].map(r => r.map(v => `"${v}"`).join(',')).join('\r\n');
  const link = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  $('#loaded').innerHTML = render(html`<p><a id="logins" href="${link}" download="mentortrack-demo-logins.csv">Download the ${logins.length} demo logins</a>. Keep the file private; it cannot be downloaded again after you leave this page.</p>
    <h3>Records</h3><ul>${Object.entries(counts).map(([k, v]) => html`<li>${k.replaceAll('_', ' ')}: ${typeof v === 'object' ? Object.entries(v).map(([s, n]) => `${nice(s)} ${n}`).join(', ') : v}</li>`)}</ul>
    <h3>Access checks</h3><p>${checks.mentorsChecked} mentors and ${checks.studentsChecked} students checked. ${checks.problems.length ? checks.problems.join(' ') : 'No one could see another person\'s records.'}</p>`);
}

const attentionTable = list => table([['Student', r => html`<a href="#student/${r.id}">${r.name}</a><br><span class="muted">${r.register_number}</span>`], ['Department', r => r.department], ['Year', r => r.year],
  ['Status', r => tag(r.level)], ['Why', r => r.reasons.join('; ') || '—'], ['Last submission', r => day(r.last)]], list, { filters: [['level', 'status'], ['department', 'department'], ['year', 'year']], none: 'No students to show.' });
const bindPrint = () => $('#print')?.addEventListener('click', () => print());
const passwordForm = () => html`<form class="card narrow" id="password"><h2>Change password</h2>${field('Current password', 'current', 'password', { auto: 'current-password' })}${field('New password (8+ characters)', 'password', 'password', { auto: 'new-password' })}<div class="actions"><button>Change password</button></div></form>`;
const bindPassword = () => onSubmit($('#password'), async v => { await api('changePassword', v); me = await api('me'); location.hash = 'dashboard'; route(); }, 'Password changed');
const accountActions = m => html`<button class="plain" data-active="${m.id}" data-to="${m.active ? '' : '1'}">${m.active ? 'Deactivate' : 'Activate'}</button> <button class="plain" data-reset="${m.id}">Reset password</button>`;
function bindAccounts() {
  // Delegated, because table rows are redrawn when searching or changing page.
  $('main').addEventListener('click', e => {
    const b = e.target.closest('[data-active],[data-reset]');
    if (!b) return;
    run(b, async () => {
      if (b.dataset.reset) {
        const password = prompt('New temporary password (8+ characters)');
        if (!password) return;
        await api('resetPassword', { id: b.dataset.reset, password }); toast('Password reset');
      } else if (confirm(`${b.textContent} this account?`)) { await api('setActive', { id: b.dataset.active, active: !!b.dataset.to }); route(); }
    });
  });
}

async function manageStudents() {
  const [{ students }, { mentors }] = await Promise.all([api('students'), api('mentors'), loadDepartments()]);
  const names = s => s.mentor_ids.map(id => mentors.find(m => m.id === id)?.name).join(', ');
  const rows = students.map(s => ({ ...s, mentor: names(s) || 'Not assigned' }));
  return [html`<h1>Manage students</h1><form class="card" id="assign"><div class="grid"><div><label>Students (hold Ctrl or ⌘ for several)</label><select name="studentIds" multiple size="8" required>${students.map(s => option(s.id, `${s.register_number} ${s.name} (Y${s.year})`))}</select></div>
    <div><label>Mentor</label><select name="mentorId" required>${option('', 'Choose a mentor')}${mentors.filter(m => m.active).map(m => option(m.id, m.name))}</select></div></div>
    <div class="actions"><button value="add">Assign to mentor</button><button class="danger" value="remove">Remove from mentor</button></div></form>
    ${table([['Student', r => html`<a href="#student/${r.id}">${r.name}</a>`], ['Register no.', r => r.register_number], ['Department', r => r.department], ['Year', r => r.year], ['Mentor', r => r.mentor],
      ['Actions', r => html`<button class="plain" data-edit="${r.id}">Edit academics</button> ${accountActions(r)}`]], rows, { filters: [['department', 'department'], ['year', 'year'], ['mentor', 'mentor']], none: 'No students have registered yet.' })}
    <dialog id="edit"><form class="narrow" id="academic"><input type="hidden" name="id">${field('Register number', 'registerNumber')}<label>Department</label>${deptSelect('departmentId')}<label>Year</label>${yearSelect('year')}
    <div class="actions"><button>Save</button><button type="button" class="plain" id="cancel">Cancel</button></div></form></dialog>`, () => {
    onSubmit($('#assign'), async (v, button) => {
      const studentIds = [...$('[name=studentIds]').selectedOptions].map(o => Number(o.value));
      await api('assign', { mentorId: v.mentorId, studentIds, active: button.value === 'add' }); route();
    }, 'Saved');
    bindAccounts();
    $('main').addEventListener('click', e => {
      const b = e.target.closest('[data-edit]');
      if (!b) return;
      const s = students.find(x => x.id === Number(b.dataset.edit)), f = $('#academic');
      f.elements.id.value = s.id; f.registerNumber.value = s.register_number; f.departmentId.value = s.department_id; f.year.value = s.year;
      $('#edit').showModal();
    });
    $('#cancel').onclick = () => $('#edit').close();
    onSubmit($('#academic'), async v => { await api('editStudent', v); route(); }, 'Student updated');
  }];
}

// ---- workspace editor and form builder ----
async function editor(id) {
  const [d, { students }, college] = await Promise.all([id ? api('workspace', { id }) : { workspace: {}, questions: [], studentIds: [] }, api('myStudents'), api('collegeAssignments'), loadDepartments()]);
  const w = d.workspace, chosen = new Set(d.studentIds);
  let qs = d.questions.map(x => ({ ...x }));
  const blank = () => ({ key: crypto.randomUUID(), type: 'short', title: '', description: '', placeholder: '', required: false, options: [], min: null, max: null });
  return [html`<h1>${id ? w.name : 'Create workspace'}</h1>${id ? html`<p>${tag(w.status)} ${d.unpublished ? html`<span class="tag warn">Unpublished form changes</span>` : ''}</p>` : ''}
    <form class="card" id="settings"><div class="grid">${field('Workspace name', 'name', 'text', { value: w.name })}
      <div><label>College assignment (optional)</label><select name="collegeAssignmentId">${option('', 'None — my own workspace')}${college.items.map(a => option(a.id, a.title, w.college_assignment_id))}</select></div>
      <div><label>Department</label>${deptSelect('departmentId', w.department_id, 'Any')}</div><div><label>Year</label>${yearSelect('year', w.year, 'Any')}</div>
      ${field('Start date', 'startDate', 'date', { value: w.start_date ?? new Date().toLocaleDateString('en-CA') })}${field('Deadline', 'deadline', 'date', { value: w.deadline, optional: true })}
      <div><label>Students submit</label><select name="frequency">${[['ONCE', 'Once'], ['DAILY', 'Daily'], ['WEEKLY', 'Weekly'], ['MONTHLY', 'Monthly'], ['CUSTOM', 'Every few days']].map(([v, l]) => option(v, l, w.frequency ?? 'WEEKLY'))}</select></div>
      ${field('Days, if "every few days"', 'customDays', 'number', { value: w.custom_days, optional: true })}${field('Remind this many days before the deadline', 'reminderDays', 'number', { value: w.reminder_days ?? 1 })}</div>
      <label>Description</label><textarea name="description" rows="2">${w.description}</textarea><label>Instructions for students</label><textarea name="instructions" rows="3">${w.instructions}</textarea>
      <h2>Students</h2><div class="filters"><input id="find" placeholder="Search name or register number"><select id="fd">${option('', 'All departments')}${departments.map(x => option(x.id, x.name))}</select><select id="fy">${option('', 'All years')}${[1, 2, 3, 4].map(y => option(y, `Year ${y}`))}</select>
      <button type="button" class="plain" id="all">Select all shown</button></div>
      ${students.length ? students.map(s => html`<label class="check" data-s="${`${s.name} ${s.register_number}`.toLowerCase()}" data-d="${s.department_id}" data-y="${s.year}"><input type="checkbox" name="student" value="${s.id}" ${chosen.has(s.id) ? 'checked' : ''}>${s.register_number} — ${s.name} (${s.department}, Y${s.year})</label>`) : html`<p class="muted">No students are assigned to you yet.</p>`}
      <div class="actions"><button>${id ? 'Save settings' : 'Create and add questions'}</button></div></form>
    ${id ? html`<div class="split"><div><h2>Questions</h2><div id="builder"></div><div class="actions"><button class="plain" id="addq">Add question</button><button class="plain" id="savef">Save draft</button><button id="publish">Publish form</button></div></div>
      <div><h2>Preview: what students see</h2><div id="preview"></div></div></div>` : ''}`, () => {
    const filter = () => {
      const s = $('#find').value.toLowerCase(), dep = $('#fd').value, y = $('#fy').value;
      $$('[data-s]').forEach(l => { l.hidden = !(l.dataset.s.includes(s) && (!dep || l.dataset.d === dep) && (!y || l.dataset.y === y)); });
    };
    ['#find', '#fd', '#fy'].forEach(s => $(s).addEventListener('input', filter));
    onClick('#all', () => $$('[data-s]:not([hidden]) input').forEach(i => { i.checked = true; }));
    onSubmit($('#settings'), async v => {
      const out = await api('saveWorkspace', { ...v, id, studentIds: $$('[name=student]:checked').map(e => Number(e.value)) });
      toast('Saved');
      if (!id) location.hash = `edit/${out.id}`;
    });
    if (!id) return;

    const preview = () => { $('#preview').innerHTML = render(qs.length ? formFields(qs.map((x, i) => ({ ...x, id: `p${i}` }))) : empty('Add a question to see it here.')); };
    const draw = () => {
      $('#builder').innerHTML = render(qs.map((x, i) => html`<div class="card" data-i="${i}"><label>Question ${i + 1}</label><input data-k="title" value="${x.title}" placeholder="Question title">
        <label>Description</label><input data-k="description" value="${x.description}"><div class="grid"><div><label>Type</label><select data-k="type">${Object.entries(TYPES).map(([k, v]) => option(k, v, x.type))}</select></div>
        <div><label>Placeholder</label><input data-k="placeholder" value="${x.placeholder}"></div>
        ${['short', 'long', 'number'].includes(x.type) ? html`<div><label>Minimum ${x.type === 'number' ? 'value' : 'length'}</label><input type="number" data-k="min" value="${x.min}"></div><div><label>Maximum</label><input type="number" data-k="max" value="${x.max}"></div>` : ''}</div>
        ${['single', 'multiple', 'dropdown'].includes(x.type) ? html`<label>Options</label>${x.options.map((o, j) => html`<div class="actions" data-j="${j}"><input data-option value="${o}" style="flex:1"><button class="plain" data-do="oup" aria-label="Move option up">↑</button><button class="danger" data-do="odel" aria-label="Delete option">✕</button></div>`)}<div class="actions"><button class="plain" data-do="oadd">Add option</button></div>` : ''}
        <label class="check"><input type="checkbox" data-k="required" ${x.required ? 'checked' : ''}>Required</label>
        <div class="actions"><button class="plain" data-do="up">Move up</button><button class="plain" data-do="down">Move down</button><button class="plain" data-do="copy">Duplicate</button><button class="danger" data-do="del">Delete</button></div></div>`));
      preview();
    };
    const builder = $('#builder');
    builder.addEventListener('input', e => {
      const card = e.target.closest('[data-i]'), x = qs[card.dataset.i], k = e.target.dataset.k;
      if (e.target.matches('[data-option]')) x.options[e.target.closest('[data-j]').dataset.j] = e.target.value;
      else if (k) x[k] = k === 'required' ? e.target.checked : ['min', 'max'].includes(k) ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value;
      if (k === 'type') { if (['single', 'multiple', 'dropdown'].includes(x.type) && !x.options.length) x.options = ['', '']; draw(); } else preview();
    });
    const swap = (list, a, b) => { if (a >= 0 && b < list.length) [list[a], list[b]] = [list[b], list[a]]; };
    builder.addEventListener('click', e => {
      const b = e.target.closest('[data-do]');
      if (!b) return;
      const i = Number(b.closest('[data-i]').dataset.i), j = Number(b.closest('[data-j]')?.dataset.j), x = qs[i], what = b.dataset.do;
      if (what === 'up') swap(qs, i - 1, i); if (what === 'down') swap(qs, i, i + 1);
      if (what === 'copy') qs.splice(i + 1, 0, { ...structuredClone(x), key: crypto.randomUUID() });
      if (what === 'del' && confirm('Delete this question?')) qs.splice(i, 1);
      if (what === 'oadd') x.options.push(''); if (what === 'oup') swap(x.options, j - 1, j); if (what === 'odel') x.options.splice(j, 1);
      draw();
    });
    onClick('#addq', () => { qs.push(blank()); draw(); });
    onClick('#savef', () => api('saveForm', { id, questions: qs }), 'Draft saved. Students still see the published form.');
    onClick('#publish', async () => {
      if (!confirm('Publish this form to the selected students?')) return;
      await api('saveWorkspace', { ...Object.fromEntries(new FormData($('#settings'))), id, studentIds: $$('[name=student]:checked').map(e => Number(e.value)) });
      await api('saveForm', { id, questions: qs }); await api('publish', { id }); toast('Published'); route();
    });
    draw();
  }];
}

// ---- shell, sign in and routing ----
const NAV = {
  STUDENT: [['dashboard', 'Dashboard'], ['profile', 'My Profile'], ['assignments', 'My Assignments'], ['workspaces', 'My Tracking Workspaces', 'Submit Progress'], ['projects', 'My Projects'], ['history', 'Submission History'], ['feedback', 'Mentor Feedback'], ['notifications', 'Notifications'], ['mentor', 'Mentor Details'], ['ai', 'MentorTrack AI']],
  MENTOR: [['dashboard', 'Dashboard'], ['profile', 'My Profile'], ['students', 'My Students'], ['edit', 'Create Workspace'], ['workspaces', 'My Workspaces'], ['submissions', 'Student Submissions'], ['review', 'Review & Approvals'], ['progress', 'Progress Reports'], ['shared', 'Shared with Placement'], ['notifications', 'Notifications'], ['ai', 'MentorTrack AI']],
  HEAD: [['dashboard', 'Dashboard'], ['mentors', 'Manage Mentors'], ['students', 'Manage Students'], ['departments', 'Departments & Years'], ['college', 'College Assignments'], ['tracking', 'Mentor-wise Tracking'], ['submissions', 'Student Reports'], ['shared', 'Shared Reports'], ['pending', 'Pending Reports'], ['progress', 'Student Attention'], ['notifications', 'Notifications'], ['ai', 'AI Assistant'], ['activity', 'Activity Logs'], ['settings', 'Settings']],
};
const loadDepartments = async () => { departments = (await api('info')).departments; };

async function signIn(page) {
  const info = await api('info');
  departments = info.departments;
  const roles = { student: ['STUDENT', 'Student Login', 'Submit your progress and see feedback.'], mentor: ['MENTOR', 'Mentor Login', 'Track and review your students.'], head: ['HEAD', 'Placement Head Login', 'Monitor the whole college.'] };
  let body;
  if (info.needsSetup && page === 'setup') body = html`<form class="card narrow" id="setup"><h1>First-time setup</h1>${field('Setup code (ADMIN_SETUP_CODE in Vercel)', 'code', 'password')}${field('Full name', 'name')}${field('Official email', 'email', 'email')}${field('Password (8+ characters)', 'password', 'password', { auto: 'new-password' })}<div class="actions"><button>Create Placement Head account</button><a href="#">Back</a></div></form>`;
  else if (page === 'register') body = html`<form class="card" id="register"><h1>Student registration</h1>${departments.length ? '' : html`<p class="tag bad">No departments yet. Ask your Placement Head to add them first.</p>`}<div class="grid">
    ${field('Full name', 'name')}${field('Register number', 'registerNumber')}<div><label>Department</label>${deptSelect('departmentId')}</div><div><label>Academic year</label>${yearSelect('year')}</div>
    ${field('Email address', 'email', 'email', { auto: 'email' })}${field('Password (8+ characters)', 'password', 'password', { auto: 'new-password' })}${field('Confirm password', 'confirm', 'password', { auto: 'new-password' })}</div>
    <div class="actions"><button>Register</button><a href="#">Back</a></div></form>`;
  else if (roles[page]) body = html`<form class="card narrow" id="login" data-role="${roles[page][0]}"><h1>${roles[page][1]}</h1>${field(page === 'student' ? 'Email or register number' : 'Official email', 'email', 'text', { auto: 'username' })}${field('Password', 'password', 'password', { auto: 'current-password' })}
    <div class="actions"><button>Sign in</button><a href="#">Back</a>${page === 'student' ? html`<a href="#register">New student? Register</a>` : ''}</div></form>`;
  else body = html`<h1>MentorTrack</h1><p class="muted">College mentoring, student tracking and placement</p><div class="roles">${Object.entries(roles).map(([k, r]) => html`<div class="card"><h2>${r[1]}</h2><p class="muted">${r[2]}</p><a class="btn" href="#${k}">Continue</a></div>`)}</div>
    ${info.needsSetup ? html`<p><a href="#setup">First-time setup for the Placement Head</a></p>` : ''}`;
  root.innerHTML = render(html`<div class="center">${body}</div>`);
  onSubmit($('#setup'), async v => { await api('setup', v); location.hash = 'head'; }, 'Account created. Sign in.');
  onSubmit($('#register'), async v => { await api('register', v); location.hash = 'student'; }, 'Registered. You can sign in now.');
  onSubmit($('#login'), async v => { await api('login', { ...v, role: $('#login').dataset.role }); me = await api('me'); location.hash = 'dashboard'; route(); });
}

let turn = 0;
async function route() {
  const mine = ++turn;
  const [page, id] = location.hash.slice(1).split('/');
  try {
    if (!me) return await signIn(page);
    const name = me.user.must_change ? (me.role === 'HEAD' ? 'settings' : 'profile') : Object.hasOwn(pages, page) ? page : 'dashboard';
    const [body, bind, unread] = await pages[name](id);
    if (mine !== turn) return;
    root.innerHTML = render(html`<div class="shell"><aside><strong>MentorTrack</strong><small>${me.user.name} · ${nice(me.role === 'HEAD' ? 'Placement Head' : me.role)}</small>
      <nav style="display:contents">${NAV[me.role].map(([k, label]) => html`<a href="#${k}" ${k === name ? 'aria-current="page"' : ''}>${label}${k === 'notifications' && unread ? html` <span class="tag bad">${unread}</span>` : ''}</a>`)}</nav>
      <button class="link" id="logout">Sign out</button></aside><main>${me.user.must_change ? html`<div class="card warn">Change your temporary password to continue.</div>` : ''}${body}</main></div>`);
    bind?.();
    onClick('#logout', async () => { await api('logout'); me = null; location.hash = ''; route(); });
    if (unread === undefined) api('notifications').then(({ items }) => {
      const n = items.filter(x => !x.read_at).length, a = $('aside a[href="#notifications"]');
      if (n && a && name !== 'notifications') a.insertAdjacentHTML('beforeend', render(html` <span class="tag bad">${n}</span>`));
    }).catch(() => {});
  } catch (e) {
    if (mine !== turn) return;
    const main = $('main');
    const view = render(html`<div class="card"><p class="tag bad">${e.message}</p><div class="actions"><a href="#">Back to start</a></div></div>`);
    if (main) main.innerHTML = view; else root.innerHTML = `<div class="center">${view}</div>`;
  }
}
addEventListener('hashchange', route);
me = await api('me').catch(() => null);
route();
