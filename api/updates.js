// GET: latest update for each student. POST: save one update. DELETE: back to sample data.
// Each student has their own file, so two students sending at once do not overwrite each other.
import { get, put, del } from '@vercel/blob';

const IDS = ['S01', 'S02', 'S03', 'S04', 'S05'];
const path = id => `updates/${id}.json`;
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

async function read(id) {
  const r = await get(path(id), { access: 'private', useCache: false });
  return r ? JSON.parse(await new Response(r.stream).text()) : null;
}

export async function GET() {
  const all = await Promise.all(IDS.map(read));
  return json(all.filter(Boolean));
}

export async function POST(request) {
  let b;
  try { b = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  const text = v => (typeof v === 'string' ? v.trim().slice(0, 300) : '');
  if (!IDS.includes(b?.id) || !text(b.done)) return json({ error: 'Student code and work done are required' }, 400);
  const update = { id: b.id, at: Date.now(), done: text(b.done), next: text(b.next), block: text(b.block), proof: text(b.proof) };
  await put(path(b.id), JSON.stringify(update), { access: 'private', allowOverwrite: true, contentType: 'application/json' });
  return json(update, 201);
}

export async function DELETE() {
  await del(IDS.map(path));
  return json({ ok: true });
}
