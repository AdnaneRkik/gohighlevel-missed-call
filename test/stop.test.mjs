// STOP, a colleague and strange words from outside: what must hold in every situation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isStop, looksLikeAddress } from '../lib/desk.mjs';
import { say } from '../lib/business.mjs';
import { onRequestPost } from '../functions/api/missed-call.js';
import { world } from './world.mjs';
const A = { 'Kitchen, Dunmoor': { work: 'interior', town: 'Dunmoor', wants: 'book' }, 'I have had enough of this': { wants: 'stop' } }, task = (w) => w.tasks.at(-1)?.body ?? '';
const during = (w, call, what) => { let once = false; w.setFail((k) => { if (k === call && !once) { once = true; what(); } }); };

test('STOP in many words needs no AI', () => { for (const t of ['STOP', 'Stop.', 'STOP please', 'please stop', 'no more texts', 'No more messages, please!', "don't text me", 'don’t text me again', 'do not contact me anymore', 'stop texting me', 'Stop sending me messages', 'unsubscribe', 'remove me from your list', 'please take me off your list', 'stop it', 'opt out']) assert.equal(isStop(t), true, t); });
test('words that look like STOP are not', () => { for (const t of ['can you stop by on friday?', 'I stopped smoking so the walls are yellow', "don't text me, call me", 'please do not paint the door', 'the bus stop next to the house', 'end of the week', 'stop the leak first', 'no', 'remove the old wallpaper', undefined, '']) assert.equal(isStop(t), false, String(t)); });
test('STOP while AI is down still stops everything', async () => { const w = world({}, { ask: async () => { throw new Error('down'); } }); await w.says('no more texts'); assert.equal(w.people.get('c1').dnd, true); assert.equal(w.said().length, 0); });
test('STOP after an answer that was cut off', async () => {
  const w = world(A); await w.says('Kitchen, Dunmoor'); const st = await w.store.get('c1'); await w.store.put('c1', { ...st, unsent: { text: 'Something else', at: w.now() } });
  const n = w.said().length; await w.says('STOP'); assert.equal(w.people.get('c1').dnd, true); assert.equal((await w.store.get('c1')).stage, 'stopped'); assert.equal(w.said().length, n); assert.match(task(w), /may not have reached/); assert.deepEqual(await w.desk.unfinished(), []);
});
test('after a request to stop that only AI saw, two quiet weeks do not start the desk again', async () => {
  const w = world(A); await w.says('I have had enough of this'); const n = w.tasks.length; w.later(24 * 20); w.missedCall('c1'); await w.run(); assert.equal(w.said().length, 0); assert.equal(w.tasks.length, n + 1); assert.match(task(w), /no more messages before/);
});
test('a colleague writes while the visit is being booked: the desk keeps quiet and tells the team', async () => {
  const w = world(A); await w.says('Kitchen, Dunmoor'); const n = w.said().length; during(w, 'POST /calendars/events/appointments', () => w.colleague('c1', 'Hi, this is Tom')); await w.says('1');
  assert.equal(w.said().length, n); assert.equal(w.appointments.length, 1); assert.equal((await w.store.get('c1')).stage, 'person'); assert.match(task(w), /did not: "You're booked/);
});
test('STOP arrives while the visit is being booked: nothing is sent', async () => {
  const w = world(A); await w.says('Kitchen, Dunmoor'); const n = w.said().length; during(w, 'POST /calendars/events/appointments', () => w.text('c1', 'STOP')); await w.says('1'); assert.equal(w.said().length, n); assert.equal(w.people.get('c1').dnd, true);
});
test('only something that looks like a town is repeated', () => { assert.match(say.outside('Corbett Hill'), /in Corbett Hill\./); assert.match(say.outside('St. Paul'), /in St\. Paul\./); for (const t of ['your price of $50 is fine', 'Marlow for 20 dollars', 'a free paint job for my whole house', 'www.example.com', 'x'.repeat(60)]) assert.match(say.outside(t), /don't work there\. We cover/, t); });
test('the page endpoint refuses a request without the page', async () => { for (const headers of [{}, { Origin: 'https://other.example' }]) assert.equal((await onRequestPost({ request: new Request('https://x.example/api/missed-call', { method: 'POST', headers, body: '{"text":"hi"}' }), env: {} })).status, 403); });
test('"Stop, wait, I mean Tuesday" is a correction and not STOP. "Stop. Wrong number." is STOP', () => {
  assert.equal(isStop('Stop, wait, I mean Tuesday'), false);
  for (const t of ['Stop. Wrong number.', 'Revoke', 'optout', 'STOP STOP STOP', 'Stop calling me', 'unsubscribe me', 'opt out']) assert.equal(isStop(t), true, t);
});
test('"Stop, wrong number" and "leave me alone" need no AI', () => {
  for (const t of ['Stop, wrong number', 'leave me alone', 'Please leave me alone!']) assert.ok(isStop(t), t); for (const t of ['stop, can you come on friday?', 'Stop at the gate, not at the door', 'Stop, no wait, yes please']) assert.ok(!isStop(t), t);
});
test('a price and a cancellation are never saved as an address', () => {
  for (const t of ['We found someone for 900 dollars, no need to come', 'Tuesday at 9 instead', 'we have 3 rooms and 2 kids', 'I have 2 dogs in the way']) assert.ok(!looksLikeAddress(t), t); for (const t of ['12 Quarry Lane', '1200 5th Avenue, side door', '48 N. Alder St']) assert.ok(looksLikeAddress(t), t);
});
