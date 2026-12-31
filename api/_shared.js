import { timingSafeEqual, createHash } from 'node:crypto';
import { IDS, sample } from '../lib/rules.js';
import { read } from './_store.js';

export const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
export const updatePath = id => `updates/${id}.json`;
export const STATE = 'agent/state.json';

export async function students() {
  const base = sample();
  const saved = await Promise.all(IDS.map(id => read(updatePath(id))));
  return base.map((s, i) => (saved[i] ? { history: [], ...saved[i] } : s));
}

export const state = async () => ({ drafts: {}, messages: {}, report: null, runs: [], ...(await read(STATE)) });

// Closed by default: with no passcode set, nobody is the mentor.
export function isMentor(request) {
  const want = process.env.MENTOR_PASSCODE;
  const got = request.headers.get('x-mentor-passcode');
  if (!want || !got) return false;
  const hash = v => createHash('sha256').update(v).digest();
  return timingSafeEqual(hash(want), hash(got));
}
