import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sample, status, dateOf } from '../lib/rules.js';
import { runAgent } from '../api/_agent.js';
import { providers } from '../api/_llm.js';

// A stand-in for the API that replays fixed replies and records what it was sent.
const fake = (...replies) => {
  const sent = [];
  return { sent, chat: async (messages, tools) => { sent.push(structuredClone({ messages, tools })); return replies.shift(); } };
};
const call = (name, input) => ({ id: name, type: 'function', function: { name, arguments: JSON.stringify(input) } });
const uses = (...tool_calls) => ({ finish_reason: 'tool_calls', message: { role: 'assistant', tool_calls } });
const done = { finish_reason: 'stop', message: { role: 'assistant', content: 'ok' } };
const draft = (students, date) => call('save_draft',
  { id: 'S04', reason: 'Blocker', dates: [date ?? dateOf(students[3].at)], message: 'Can we talk?' });

test('the five sample students get the planned colours', () => {
  assert.deepEqual(sample().map(status), ['Green', 'Amber', 'Amber', 'Red', 'Red']);
});

test('a draft is saved, and a made-up date is rejected', async () => {
  const students = sample();
  const llm = fake(uses(draft(students, '2000-01-01')), uses(draft(students)), done);
  const out = await runAgent(llm, 'run', students, {});
  assert.match(llm.sent[1].messages.at(-1).content, /error/);
  assert.equal(out.drafts.S04.status, 'Draft');
});

test('the run agent has no tool that sends or changes colours', async () => {
  const students = sample();
  const llm = fake(uses(draft(students)), done);
  await runAgent(llm, 'run', students, {});
  assert.deepEqual(llm.sent[0].tools.map(t => t.function.name), ['list_students', 'get_history', 'save_draft']);
});

test('a cut-off reply, or an answer without tools, is an error', async () => {
  await assert.rejects(runAgent(fake({ ...done, finish_reason: 'length' }), 'run', sample(), {}), /length/);
  await assert.rejects(runAgent(fake(done), 'run', sample(), {}), /no drafts/);
});

test('a busy reply is tried once more', async t => {
  const replies = [new Response('busy', { status: 503 }), Response.json({ choices: [done] })];
  t.mock.method(globalThis, 'fetch', async () => replies.shift());
  assert.deepEqual(await providers({ GEMINI_API_KEY: 'x' }, 0)[0].chat([], []), done);
});

test('only providers with a key are used', () => {
  assert.deepEqual(providers({ GROQ_API_KEY: 'x' }).map(p => p.name), ['Groq']);
});
