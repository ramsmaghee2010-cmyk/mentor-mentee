import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sample, status, dateOf } from '../lib/rules.js';
import { runAgent } from '../api/_agent.js';

// A stand-in for the API that replays fixed replies and records what it was sent.
const fake = (...replies) => {
  const sent = [];
  return { sent, beta: { messages: { create: async p => { sent.push(structuredClone(p)); return replies.shift(); } } } };
};
const call = (name, input, id = name) => ({ type: 'tool_use', id, name, input });
const uses = (...content) => ({ stop_reason: 'tool_use', content });
const done = { stop_reason: 'end_turn', content: [] };

test('the five sample students get the planned colours', () => {
  assert.deepEqual(sample().map(status), ['Green', 'Amber', 'Amber', 'Red', 'Red']);
});

test('a draft is saved, and a made-up date is rejected', async () => {
  const students = sample();
  const draft = dates => call('save_draft', { id: 'S04', reason: 'Blocker', dates, message: 'Can we talk?' });
  const client = fake(uses(draft(['2000-01-01'])), uses(draft([dateOf(students[3].at)])), done);
  const out = await runAgent(client, 'run', students, {});
  assert.equal(client.sent[1].messages.at(-1).content[0].is_error, true);
  assert.equal(out.drafts.S04.status, 'Draft');
});

test('the run agent has no tool that sends or changes colours', async () => {
  const client = fake(done);
  await runAgent(client, 'run', sample(), {});
  assert.deepEqual(client.sent[0].tools.map(t => t.name), ['list_students', 'get_history', 'save_draft']);
});

test('a refusal is an error', async () => {
  await assert.rejects(runAgent(fake({ stop_reason: 'refusal', content: [] }), 'run', sample(), {}), /refusal/);
});
