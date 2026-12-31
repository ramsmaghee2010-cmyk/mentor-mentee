// Colour rules and sample data, shared by the page and the server. No AI here.
export const IDS = ['S01', 'S02', 'S03', 'S04', 'S05'];

// Calendar days in India, so the server and the phone agree.
export const dateOf = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
export const age = u => Math.round((Date.parse(dateOf(Date.now())) - Date.parse(dateOf(u.at))) / 864e5);
export const status = u => u.block || age(u) >= 4 ? 'Red' : age(u) >= 2 || !u.proof ? 'Amber' : 'Green';

// Five made-up students: Green, Amber (no proof), Amber (repeated update), Red (blocker), Red (silent).
export function sample() {
  const u = (days, done, proof = 'https://example.com/proof', block = '') =>
    ({ at: Date.now() - days * 864e5, done, next: '', block, proof });
  const s = (id, latest, ...history) => ({ id, ...latest, history });
  return [
    s('S01', u(0, 'Login page done'), u(1, 'Designed the login page'), u(3, 'Set up the project')),
    s('S02', u(1, 'Report draft written', ''), u(2, 'Collected references')),
    s('S03', u(2, 'Testing in progress'), u(3, 'Testing in progress'), u(4, 'Testing in progress'), u(5, 'Testing in progress')),
    s('S04', u(0, 'Built the form', undefined, 'Database will not connect'), u(1, 'Started the database setup')),
    s('S05', u(5, 'Topic selected')),
  ];
}
