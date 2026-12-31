// GET: mentor sees drafts and report; everyone else sees only approved messages.
// POST (mentor only): run | report | approve | reject | approveReport
import { status, dateOf } from '../lib/rules.js';
import { write } from './_store.js';
import { json, students, state, isMentor, STATE } from './_shared.js';
import { runAgent } from './_agent.js';
import { providers } from './_llm.js';

const RUNS_PER_DAY = 10; // cost limit

export async function GET(request) {
  const s = await state();
  if (!request.headers.get('x-mentor-passcode')) return json({ messages: s.messages });
  if (!isMentor(request)) return json({ error: 'Wrong passcode' }, 401);
  return json(s);
}

export async function POST(request) {
  if (!isMentor(request)) return json({ error: 'Wrong or missing mentor passcode' }, 401);
  let b;
  try { b = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  const text = typeof b?.text === 'string' ? b.text.trim().slice(0, 4000) : '';
  const s = await state();

  if (b?.action === 'approve' || b?.action === 'reject') {
    const draft = Object.hasOwn(s.drafts, b.id) ? s.drafts[b.id] : null;
    if (!draft || draft.status !== 'Draft') return json({ error: 'No draft to decide on' }, 404);
    if (b.action === 'approve') {
      if (!text) return json({ error: 'The message is empty' }, 400);
      draft.status = 'Approved';
      draft.message = s.messages[b.id] = text.slice(0, 500);
    } else draft.status = 'Rejected';
  } else if (b?.action === 'approveReport') {
    if (!s.report || !text) return json({ error: 'No report to approve' }, 404);
    s.report = { text, status: 'Approved' };
  } else if (b?.action === 'run' || b?.action === 'report') {
    const llms = providers();
    if (!llms.length) return json({ error: 'No API key is set in Vercel. Add GEMINI_API_KEY, GROQ_API_KEY or OPENROUTER_API_KEY.' }, 503);
    const today = dateOf(Date.now());
    s.runs = s.runs.filter(d => d === today);
    if (s.runs.length >= RUNS_PER_DAY) return json({ error: 'Daily run limit reached' }, 429);
    s.runs.push(today);
    await write(STATE, s); // count the run even if it fails
    const list = await students();
    let result;
    for (const llm of llms) { // if one fails, start again with the next
      try {
        result = await runAgent(llm, b.action, list, s.messages);
        break;
      } catch (e) {
        console.error(llm.name, e.message);
      }
    }
    if (!result) return json({ error: 'The agent could not finish. Colours and updates are still correct.' }, 502);
    // Read again, so approvals made while the agent was working are kept.
    const now = await state();
    if (b.action === 'run') now.drafts = result.drafts;
    else {
      const counts = ['Red', 'Amber', 'Green'].map(c => `${c}: ${list.filter(x => status(x) === c).length}`).join(', ');
      now.report = { text: `Weekly placement report, ${today}\n${counts}\n\n${result.report}`, status: 'Draft' };
    }
    await write(STATE, now);
    return json(now);
  } else return json({ error: 'Unknown action' }, 400);

  await write(STATE, s);
  return json(s);
}
