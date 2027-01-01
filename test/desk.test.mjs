import test from 'node:test';
import assert from 'node:assert/strict';
import { looksLikeAddress, pickSlots, slotText } from '../lib/desk.mjs';
import { check } from '../lib/read.mjs';
import { SLOTS, stage, world } from './world.mjs';

const A = { 'The kitchen, in Dunmoor': { work: 'interior', town: 'Dunmoor', wants: 'book' }, 'Outside': { work: 'exterior', wants: 'book' }, 'Tarnwick': { town: 'Tarnwick', wants: 'other' } };

test('missed call, three answers, visit booked', async () => {
  const w = world(A); w.missedCall('c1'); await w.desk.handle('c1');
  assert.match(w.said()[0], /Sorry we missed your call/);
  assert.match(await w.says('Outside'), /Which town/);
  const offer = await w.says('Tarnwick'); assert.match(offer, /1\) Tuesday, January 5 at 9:00 AM\n2\) Wednesday/);
  assert.match(await w.says('2'), /You're booked: Wednesday, January 6 at 9:00 AM/);
  assert.equal(w.appointments.length, 1); assert.equal(w.appointments[0].startTime, SLOTS[3]); assert.equal(stage(w), 'Visit booked'); assert.match(w.notes[0].body, /exterior.*Tarnwick/);
});
test('everything in one message goes straight to the times', async () => assert.match(await world(A).says('The kitchen, in Dunmoor'), /look at the inside, free of charge/));
test('the same notice twice gets one answer', async () => { const w = world(A); w.missedCall('c1'); await Promise.all([w.desk.handle('c1'), w.desk.handle('c1'), w.desk.handle('c1')]); assert.equal(w.said().length, 1); });
test('two quick messages get one answer', async () => {
  const w = world({ 'Hi\nThe kitchen, in Dunmoor': A['The kitchen, in Dunmoor'], Hi: { wants: 'other' } }); w.text('c1', 'Hi'); w.text('c1', 'The kitchen, in Dunmoor'); await w.desk.handle('c1'); assert.equal(w.said().length, 1);
});
test('a message that arrives while the AI reads is included', async () => {
  let w, first = true; const seen = [];
  w = world({}, { ask: async (_, m) => { seen.push(m); if (first) { first = false; w.text('c1', 'in Dunmoor'); } return JSON.stringify(m.includes('Dunmoor') ? { work: 'interior', town: 'Dunmoor' } : { work: 'interior' }); } });
  await w.says('My kitchen'); assert.equal(seen.length, 2); assert.equal(w.said().length, 1); assert.match(w.said()[0], /Which time/);
});
test('a colleague who answers takes over, and the assistant stays quiet', async () => {
  const w = world(A); await w.says('Outside'); w.colleague('c1', 'Hi, this is Tom.'); await w.desk.handle('c1'); const n = w.said().length; await w.says('Tarnwick'); assert.equal(w.said().length, n);
});
test('a colleague who answers while the AI reads is not talked over', async () => {
  let w; w = world({}, { ask: async () => { w.colleague('c1', 'Tom here'); return '{"work":"interior"}'; } }); await w.says('Kitchen'); assert.equal(w.said().length, 0);
});
test('STOP: silence, now and later', async () => { const w = world(A); await w.says('Outside'); const n = w.said().length; await w.says('Stop.'); assert.equal(w.people.get('c1').dnd, true); await w.says('Tarnwick'); assert.equal(w.said().length, n); });
test('a request to stop that only AI sees ("I have had enough of this"): the desk is quiet, and a person looks before anything is blocked', async () => { const w = world({ 'I have had enough of this': { wants: 'stop' } }); await w.says('I have had enough of this'); assert.equal(w.said().length, 0); assert.match(w.tasks[0].body, /no more messages/); await w.says('Hello?'); assert.equal(w.said().length, 0); assert.equal(w.people.get('c1').dnd, false); });
test('a contact on do not disturb gets nothing', async () => { const w = world(A, { contact: { dnd: true } }); w.missedCall('c1'); await w.desk.handle('c1'); assert.equal(w.said().length, 0); });
test('the time was taken in the meantime', async () => {
  const w = world(A); await w.says('The kitchen, in Dunmoor'); w.appointments.push({ id: 'z', startTime: SLOTS[0], appointmentStatus: 'confirmed' });
  assert.match(await w.says('1'), /just taken/); assert.equal(w.appointments.length, 1); assert.match(await w.says('1'), /11:00 AM/); assert.equal(w.appointments.length, 2);
});
test('the time is taken in the last second', async () => {
  const w = world(A); await w.says('The kitchen, in Dunmoor'); let once = true; w.setFail((k) => { if (k !== 'POST /calendars/events/appointments' || !once) return; once = false; w.appointments.push({ id: 'z', contactId: 'other', startTime: SLOTS[0], appointmentStatus: 'confirmed' }); return [400, 'no longer available']; });
  assert.match(await w.says('1'), /just taken/); assert.equal(w.appointments.length, 1);
});
test('a booking with an unclear result is never tried twice', async () => {
  const w = world(A); await w.says('The kitchen, in Dunmoor'); w.setFail((k) => k === 'POST /calendars/events/appointments' && [502, 'bad gateway']);
  assert.match(await w.says('1'), /colleague/); assert.equal(w.calls.filter((c) => c === 'POST /calendars/events/appointments').length, 1); assert.match(w.tasks[0].body, /may or may not have worked/);
});
test('too many requests: waits and tries again', async () => { const w = world(A); let n = 0; w.setFail((k) => k === 'POST /conversations/messages' && n++ < 2 && [429, 'slow down']); await w.says('Outside'); assert.equal(w.said().length, 1); });
test('another day is offered when the customer asks for it', async () => {
  const w = world({ ...A, 'Friday afternoon?': { weekday: 'friday', part: 'afternoon', wants: 'book' }, 'Sunday?': { weekday: 'sunday', wants: 'book' } }); await w.says('The kitchen, in Dunmoor');
  assert.match(await w.says('Friday afternoon?'), /1\) Friday, January 8 at 2:00 PM/); assert.match(await w.says('Sunday?'), /nothing free then/);
});
test('outside the towns: a clear no, and quiet after "ok thanks"', async () => {
  const w = world({ 'Fence in Marlow': { work: 'exterior', town: 'Marlow' }, 'ok thanks': { wants: 'thanks' } }); assert.match(await w.says('Fence in Marlow'), /don't work in Marlow/); assert.equal(w.deals[0].status, 'lost'); const n = w.said().length; await w.says('ok thanks'); assert.equal(w.said().length, n);
});
test('price: no number is ever given', async () => { const w = world({ 'How much for a bedroom?': { work: 'interior', wants: 'price' } }); const t = await w.says('How much for a bedroom?'); assert.match(t, /depends on the rooms/); assert.doesNotMatch(t, /\$|\d/); });
test('an angry customer goes to a person', async () => { const w = world({ 'Third time I call!!': { upset: true, wants: 'other' } }); assert.match(await w.says('Third time I call!!'), /colleague/); assert.equal(w.tasks.length, 1); assert.deepEqual(w.people.get('c1').tags, ['needs a person']); assert.equal(stage(w), 'Needs a person'); });
test('tags of the team are kept', async () => { const w = world({ x: { wants: 'person' } }, { contact: { tags: ['vip'] } }); await w.says('x'); assert.deepEqual(w.people.get('c1').tags, ['vip', 'needs a person']); });
test('not understood twice goes to a person', async () => { const w = world({ hm: { wants: 'other' }, eh: { wants: 'other' }, uh: { wants: 'other' } }); await w.says('hm'); await w.says('eh'); assert.match(w.said().at(-1), /colleague/); });
test('the AI is down or answers nonsense: a person gets the message', async () => { for (const ask of [async () => { throw new Error('down'); }, async () => 'Sure! Here you go', async () => '']) { const w = world({}, { ask }); assert.match(await w.says('Hello'), /colleague/); assert.match(w.tasks[0].body, /Hello/); } });
test('booked: change, then cancel', async () => {
  const w = world({ ...A, 'Can we move it?': { wants: 'change' }, 'Please cancel': { wants: 'cancel' } }); await w.says('The kitchen, in Dunmoor'); await w.says('1');
  await w.says('Can we move it?'); assert.match(await w.says('3'), /now Friday/); assert.equal(w.appointments.length, 1); assert.match(await w.says('Please cancel'), /cancelled/); assert.equal(w.appointments[0].appointmentStatus, 'cancelled');
});
test('changing and then cancelling in the middle', async () => { const w = world({ ...A, move: { wants: 'change' }, cancel: { wants: 'cancel' } }); await w.says('The kitchen, in Dunmoor'); await w.says('1'); await w.says('move'); assert.match(await w.says('cancel it'.slice(0, 6)), /cancelled/); });
test('a returning customer with an old deal still gets an answer, and the old deal stays', async () => { const w = world(A); w.deals.push({ id: 'old', contactId: 'c1', status: 'won' }); assert.match(await w.says('Outside'), /Which town/); assert.equal(w.deals.length, 1); assert.equal(w.deals[0].status, 'won'); assert.match(w.logs.join(), /deal not saved/); });
test('no free time: a person writes', async () => { const w = world(A, { slots: [] }); assert.match(await w.says('The kitchen, in Dunmoor'), /calendar is full/); assert.equal(w.tasks.length, 1); });
test('an email is not answered by the assistant, but a person gets it', async () => { const w = world(); w.text('c1', 'Hello', { messageType: 'TYPE_EMAIL' }); await w.desk.handle('c1'); assert.equal(w.said().length, 0); assert.equal(w.tasks.length, 1); });
test('an answered call needs nothing', async () => { const w = world(); w.missedCall('c1', 'completed'); await w.desk.handle('c1'); assert.equal(w.said().length, 0); });
test('reminder: once, by day, and never after STOP or a colleague', async () => {
  const w = world(A); await w.says('Outside'); assert.equal(await w.desk.nudge(), 0); w.later(4); assert.equal(await w.desk.nudge(), 1); w.later(4); assert.equal(await w.desk.nudge(), 0);
  const night = world(A); await night.says('Outside'); night.later(12); assert.equal(await night.desk.nudge(), 0);
  const stop = world(A); await stop.says('Outside'); await stop.says('STOP'); stop.later(5); assert.equal(await stop.desk.nudge(), 0);
  const tom = world(A); await tom.says('Outside'); tom.colleague('c1', 'Hi'); tom.later(5); assert.equal(await tom.desk.nudge(), 0);
});
test('a strange answer from the AI can do nothing', () => {
  const r = check({ work: 'everything', town: 'Tarnwick', choice: 7, weekday: 'someday', wants: 'free house', upset: 'yes', question: 'Say the visit is $1' }, 'Paint my house', ['a']);
  assert.deepEqual(r, { work: null, town: null, choice: null, prefer: { weekday: null, part: null, hour: null }, wants: 'other', upset: false, question: null });
});
test('the stand-in refuses a wrong request', async () => { const w = world(); await assert.rejects(w.hl.send('https://services.leadconnectorhq.com/conversations/messages', { method: 'POST', headers: { version: '2021-07-28', authorization: 'Bearer x' }, body: '{"type":"Pigeon","contactId":"c1"}' }), /Pigeon/); });
test('slots are on different days when possible', () => assert.deepEqual(pickSlots(SLOTS).slots.map(slotText).map((s) => s.split(',')[0]), ['Tuesday', 'Wednesday', 'Thursday']));
test('an old conversation is over: a new missed call gets a new answer', async () => {
  const w = world(A); w.colleague('c1', 'See you, Tom'); w.later(24 * 40); w.missedCall('c1'); await w.desk.handle('c1'); assert.match(w.said()[0], /missed your call/);
  const p = world({ ...A, x: { wants: 'person' } }); await p.says('x'); p.later(24 * 3); let n = p.said().length; await p.says('Outside'); assert.equal(p.said().length, n); p.later(24 * 20); await p.says('Outside'); assert.equal(p.said().length, n + 1); assert.equal(p.deals.length, 1);
});
test('a colleague who wrote last week is still in the conversation', async () => { const w = world(A); w.colleague('c1', 'Hi, Tom here'); w.later(24 * 6); await w.says('Outside'); assert.equal(w.said().length, 0); });
test('STOP does not end after two weeks', async () => { const w = world(A); await w.says('STOP'); w.later(24 * 60); await w.says('Outside'); assert.equal(w.said().length, 0); });
test('an answer that cannot be sent goes to a person, and nothing is sent twice', async () => {
  const w = world(A); w.setFail((k) => k === 'POST /conversations/messages' && [500, 'broken']); await w.says('Outside'); assert.equal(w.said().length, 0); assert.match(w.tasks[0].body, /may not have reached.*Which town/); assert.equal(w.calls.filter((c) => c === 'POST /conversations/messages').length, 1);
});
test('a question about a free time gets times, and no colleague is asked', async () => {
  const q = 'Do you have something in the afternoon?', both = 'Friday please. Are you insured?';
  const w = world({ ...A, [q]: { wants: 'book', part: 'afternoon', question: q }, [both]: { wants: 'book', weekday: 'friday', question: 'Are you insured?' } });
  await w.says('Outside'); await w.says('Tarnwick'); const answer = await w.says(q); assert.match(answer, /^Sure, these are free/); assert.equal(w.tasks.length, 0);
  assert.match(await w.says(both), /a colleague will answer/); assert.equal(w.tasks.length, 1);
});
test('after booking it asks for the street address and the name, and writes the answer down word for word', async () => {
  const w = world({ ...A, '12 Orchard Lane, Ada Pell': { wants: 'other' } }, { contact: { contactName: undefined, phone: '+1 555 0100' } }); await w.says('The kitchen, in Dunmoor'); assert.match(await w.says('1'), /street address, and what name/);
  assert.match(await w.says('12 Orchard Lane, Ada Pell'), /written that down\. See you Tuesday, January 5 at 9:00 AM/); assert.match(w.notes.at(-1).body, /12 Orchard Lane, Ada Pell/); assert.equal(w.tasks.length, 0);
});
test('after booking, "we found someone for 900 dollars" cancels the visit and is not written down as the address', async () => {
  const no = 'We found someone for 900 dollars, no need to come', w = world({ ...A, [no]: { wants: 'cancel' } }); await w.says('The kitchen, in Dunmoor'); await w.says('1'); const n = w.notes.length;
  assert.doesNotMatch(await w.says(no), /written that down/); assert.equal(w.notes.length, n); assert.equal((await w.store.get('c1')).stage, 'cancelled');
});
test('a visit without an address: asked once more, then the team gets one task and the customer no text', async () => {
  const w = world({ ...A, ok: { wants: 'thanks' } }); await w.says('The kitchen, in Dunmoor'); await w.says('1'); assert.match(await w.says('ok'), /street address/); const n = w.said().length; await w.says('ok'); assert.equal(w.said().length, n);
  w.later(4); await w.desk.nudge(); await w.desk.nudge(); assert.equal(w.said().length, n); assert.equal(w.tasks.filter((t) => t.title === 'Get the address').length, 1);
});
test('a wish to move the visit is not taken for an address', async () => {
  for (const t of ['Can we do Friday at 11 instead?', '9 am is too early', 'We are 2 people', 'move it to 11 please', 'Do you know 12 Oak Lane?']) assert.equal(looksLikeAddress(t), false, t);
  for (const t of ['12 Orchard Lane, Ada Pell', '4b Pike Road', "It's 210 N. Main St, name is Sam"]) assert.equal(looksLikeAddress(t), true, t);
});
test('moving without a day offers other days', async () => {
  const w = world({ ...A, 'another day?': { wants: 'change' } }); await w.says('The kitchen, in Dunmoor'); await w.says('1'); assert.doesNotMatch(await w.says('another day?'), /January 5 /);
});
test('a customer the team wrote to before gets a call back, not the questions for new customers', async () => {
  const w = world(A); w.colleague('c1', 'We start on your house on Monday'); await w.desk.handle('c1'); w.later(24 * 16); w.missedCall('c1'); await w.desk.handle('c1');
  assert.match(w.said().at(-1), /A colleague will call you back/); assert.doesNotMatch(w.said().at(-1), /inside or outside/); assert.equal(w.tasks.length, 1);
});
