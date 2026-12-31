// GET: latest update and history for each student. POST: save one update. DELETE: back to sample data (mentor only).
// Each student has their own file, so two students sending at once do not overwrite each other.
import { IDS } from '../lib/rules.js';
import { write, remove } from './_store.js';
import { json, updatePath, students, state, isMentor, STATE } from './_shared.js';

export async function GET() {
  return json(await students());
}

export async function POST(request) {
  let b;
  try { b = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  const text = v => (typeof v === 'string' ? v.trim().slice(0, 300) : '');
  if (!IDS.includes(b?.id) || !text(b.done)) return json({ error: 'Student code and work done are required' }, 400);
  const { history = [], id, ...previous } = (await students()).find(s => s.id === b.id);
  const update = {
    id, at: Date.now(), done: text(b.done), next: text(b.next), block: text(b.block), proof: text(b.proof),
    history: [previous, ...history].slice(0, 10),
  };
  await write(updatePath(id), update);
  return json(update, 201);
}

export async function DELETE(request) {
  if (!isMentor(request)) return json({ error: 'Mentor passcode needed' }, 401);
  await remove(IDS.map(updatePath));
  const { runs } = await state();
  await write(STATE, { runs });
  return json({ ok: true });
}
