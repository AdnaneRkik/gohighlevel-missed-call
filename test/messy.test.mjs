// Things that go wrong in real life. Every test here comes from a fault that an independent reviewer found in the first version.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findTown, slotText } from '../lib/desk.mjs';
import { SLOTS, stage, world } from './world.mjs';
const KITCHEN = 'The kitchen, in Dunmoor', A = { [KITCHEN]: { work: 'interior', town: 'Dunmoor', wants: 'book' }, Outside: { work: 'exterior', wants: 'book' }, cancel: { wants: 'cancel' }, 'ok thanks': { wants: 'thanks' }, move: { wants: 'change' } };
const booked = async (more = {}, o) => { const w = world({ ...A, ...more }, o); await w.says(KITCHEN); await w.says('1'); return w; };

test('calling twice in a row keeps the assistant', async () => { const w = world(A); w.missedCall('c1'); await w.run(); w.later(1 / 60); w.missedCall('c1'); await w.run(); assert.equal(w.said().length, 1); assert.match(await w.says('Outside'), /Which town/); });
test('calling again an hour later goes to a person', async () => { const w = world(A); w.missedCall('c1'); await w.run(); w.later(1); w.missedCall('c1'); await w.run(); assert.match(w.tasks[0].body, /called again/); });
test('everything is down while sending: afterwards a person gets a task, nothing is lost', async () => {
  const w = world(A); let down = true; w.setFail((k) => down && /POST/.test(k) && [500, 'down']); w.text('c1', 'Outside'); await assert.rejects(w.run()); assert.deepEqual(await w.desk.unfinished(), ['c1']);
  down = false; await w.run(); assert.match(w.tasks[0].body, /may not have reached/); assert.equal(w.said().length, 0); assert.deepEqual(await w.desk.unfinished(), []);
});
test('the computer stops after sending: nothing is sent twice and nobody is bothered', async () => {
  const w = world(A); await w.says('Outside'); const st = await w.store.get('c1'); await w.store.put('c1', { ...st, sent: [], unsent: { text: w.said()[0], at: w.now() - 6e4 } }); await w.run(); assert.equal(w.said().length, 1); assert.equal(w.tasks.length, 0); assert.equal((await w.store.get('c1')).unsent, null);
});
test('a no is a no: cancelled, thanked, and no reminder', async () => { const w = await booked(); await w.says('cancel'); const n = w.said().length; await w.says('ok thanks'); w.later(4); await w.desk.nudge(); assert.equal(w.said().length, n); assert.equal(w.deals[0].status, 'lost'); });
test('"we found someone else" before a booking ends it politely', async () => { const w = world({ ...A, 'We found someone else': { wants: 'cancel' } }); await w.says(KITCHEN); assert.match(await w.says('We found someone else'), /No problem/); const n = w.said().length; w.later(4); await w.desk.nudge(); assert.equal(w.said().length, n); });
test('after a cancellation the customer can start again', async () => { const w = await booked({ 'Can I have a new visit?': { wants: 'book' } }); await w.says('cancel'); assert.match(await w.says('Can I have a new visit?'), /Which time is best/); assert.equal(w.deals[0].status, 'open'); });
test('STOP counts even when a person has the conversation', async () => { const w = world(A); await w.says('Outside'); w.colleague('c1', 'Tom here'); w.text('c1', 'STOP'); await w.run(); assert.equal(w.people.get('c1').dnd, true); w.later(24 * 20); w.missedCall('c1'); await w.run(); assert.equal(w.said().length, 1); });
test('STOP an hour after a colleague took over', async () => { const w = world(A); await w.says('Outside'); w.colleague('c1', 'Tom here'); await w.run(); w.later(1); w.text('c1', 'stop'); await w.run(); assert.equal(w.people.get('c1').dnd, true); });
test('a customer who opted out of texts only is left alone too', async () => { const w = world(A, { contact: { dndSettings: { SMS: { status: 'permanent' } } } }); w.missedCall('c1'); await w.run(); assert.equal(w.said().length, 0); });
test('a photo without words goes to a person', async () => { const w = world(A); w.text('c1', '', { attachments: ['https://example.com/wall.jpg'] }); await w.run(); assert.match(w.tasks[0].body, /photo/); assert.match(w.said()[0], /colleague/); });
test('a thumbs-up changes nothing', async () => { const w = world(A); await w.says(KITCHEN); w.text('c1', '👍', { messageType: 'TYPE_SMS_REACTION' }); await w.run(); assert.match(await w.says('1'), /You're booked/); });
test('a call that still rings is looked at again when it is over', async () => { const w = world(A), call = w.missedCall('c1', 'ringing'); assert.match(await w.run(), /still going on/); call.meta.call.status = 'no-answer'; await w.run(); assert.match(w.said()[0], /missed your call/); });
test('"none of these" brings other times, and then a person', async () => {
  const w = world({ ...A, none: { wants: 'book' } }); const a = await w.says(KITCHEN), b = await w.says('none'), c = await w.says('none'), times = (t) => t.match(/\d\) .*/g).map((x) => x.slice(3));
  assert.equal(new Set([...times(a), ...times(b), ...times(c)]).size, 9); assert.match(await w.says('none'), /colleague/); assert.match(w.tasks[0].body, /None of the free times/);
});
test('an hour can be asked for', async () => {
  const slots = [5, 6, 7, 8].flatMap((d) => [9, 10, 11, 12, 13, 14, 15, 16].map((h) => `2027-01-0${d}T${String(h).padStart(2, '0')}:00:00-06:00`)), w = world({ ...A, 'Friday at 3 pm?': { weekday: 'friday', hour: 15, wants: 'book' }, 'Friday at 8 pm?': { weekday: 'friday', hour: 20, wants: 'book' } }, { slots });
  await w.says(KITCHEN); assert.match(await w.says('Friday at 3 pm?'), /these are free:\n1\) Friday, January 8 at 3:00 PM$/); assert.match(await w.says('Friday at 8 pm?'), /nothing free then.*\n1\) Friday, January 8 at 2:00 PM\n2\) Friday, January 8 at 3:00 PM\n3\) Friday, January 8 at 4:00 PM/);
});
test('towns: typos are asked about, other places are not mistaken', async () => {
  for (const [t, town] of [['Dunmoor TX', 'Dunmoor'], ['near ellery falls', 'Ellery Falls']]) assert.equal(findTown(t).town, town);
  for (const [t, maybe] of [['Tarnwik', 'Tarnwick'], ['Ellery', 'Ellery Falls'], ['Elery Falls', 'Ellery Falls'], ['Cobet', 'Cobbet']]) assert.equal(findTown(t).maybe, maybe);
  for (const t of ['Marlow', 'Brackenford', 'Dunwich', 'Corbett Hill', 'El']) assert.deepEqual(findTown(t), {});
  const w = world({ ...A, Tarnwik: { town: 'Tarnwik' } }); await w.says('Outside'); assert.match(await w.says('Tarnwik'), /Do you mean Tarnwick\?/); assert.match(await w.says('Yes'), /Which time is best/);
  const no = world({ ...A, Tarnwik: { town: 'Tarnwik' } }); await no.says('Outside'); await no.says('Tarnwik'); assert.match(await no.says('No'), /Which town/);
});
test('a question after "outside our towns" goes to a person', async () => { const w = world({ 'Fence in Marlow': { work: 'exterior', town: 'Marlow' }, 'Only 1 mile, no exception?': { question: 'Only 1 mile, no exception?' } }); await w.says('Fence in Marlow'); await w.says('Only 1 mile, no exception?'); assert.equal(w.tasks.length, 1); });
test('a won deal is never touched', async () => { const w = world(A); w.deals.push({ id: 'old', contactId: 'c1', status: 'won', pipelineStageId: 'Closed' }); await w.says(KITCHEN); await w.says('1'); assert.deepEqual(w.deals, [{ id: 'old', contactId: 'c1', status: 'won', pipelineStageId: 'Closed' }]); assert.match(w.notes.map((n) => n.body).join(), /no deal on the board/); });
test('cut off right after booking: one visit, and the customer hears it', async () => {
  const w = world(A); await w.says(KITCHEN); w.setFail((k) => k === 'POST /calendars/events/appointments' && w.appointments.push({ id: 'real', contactId: 'c1', startTime: SLOTS[0], appointmentStatus: 'confirmed' }) && (() => { throw new Error('computer stopped'); })());
  w.text('c1', '1'); await assert.rejects(w.run()); w.setFail(null); await w.run(); assert.match(w.said().at(-1), /You're booked: Tuesday/); assert.equal(w.appointments.length, 1);
});
test('cut off right after booking, then the customer picks another time: still one visit', async () => {
  const w = world({ ...A, '1\nWednesday is better': { choice: 2, wants: 'book' } }); await w.says(KITCHEN); w.setFail((k) => k === 'POST /calendars/events/appointments' && w.appointments.push({ id: 'real', contactId: 'c1', startTime: SLOTS[0], appointmentStatus: 'confirmed' }) && (() => { throw new Error('computer stopped'); })());
  w.text('c1', '1'); await assert.rejects(w.run()); w.setFail(null); w.text('c1', 'Wednesday is better'); await w.run(); assert.equal(w.appointments.length, 1); assert.equal(w.appointments[0].startTime, SLOTS[3]); assert.match(w.said().at(-1), /now Wednesday/);
});
test('a note that fails does not hide the booking', async () => { const w = world(A); await w.says(KITCHEN); w.setFail((k) => /notes/.test(k) && [500, 'down']); assert.match(await w.says('1'), /You're booked/); });
test('the reminder is not taken for a colleague after two weeks', async () => { const w = world(A); await w.says('Outside'); w.later(4); assert.equal(await w.desk.nudge(), 1); w.later(24 * 14 - 2); assert.match(await w.says('Outside'), /Which town/); });
test('a line added by the phone company does not make it a colleague', async () => { const w = world(A); await w.says('Outside'); w.messages.at(-1).body += '\nReply STOP to opt out'; w.messages.at(-1).id = 'changed'; assert.match(await w.says(KITCHEN), /Which time/); });
test('a visit far away is not forgotten after two quiet weeks', async () => { const w = await booked({}, { slots: ['2027-01-15T09:00:00-06:00'].concat(SLOTS.slice(0, 1)) }); await w.says('move'); await w.says('1'); w.later(24 * 10); await w.says('cancel'); assert.ok(w.appointments.every((a) => a.appointmentStatus === 'cancelled')); });
test('a colleague keeps the conversation until the visit is over', async () => { const w = await booked({ 'Which paint?': { question: 'Which paint?' } }, { slots: ['2027-01-17T09:00:00-06:00'] }); await w.says('Which paint?'); const n = w.said().length; w.later(24 * 1); const st = await w.store.get('c1'); await w.store.put('c1', { ...st, visitAt: '2027-02-20T09:00:00-06:00' }); w.later(24 * 20); w.missedCall('c1'); await w.run(); assert.equal(w.said().length, n); });
test('"are you still coming tomorrow?" from a customer of a running job goes to a person', async () => { const w = world({ 'Are you still coming tomorrow?': { question: 'Are you still coming tomorrow?' } }); assert.match(await w.says('Are you still coming tomorrow?'), /colleague/); assert.equal(w.tasks.length, 1); });
test('no reminder when a colleague wrote and a workflow message came after', async () => { const w = world(A); await w.says('Outside'); w.colleague('c1', 'I will call you at 5'); w.text('c1', 'Confirmed', { direction: 'outbound', source: 'workflow' }); w.later(4); assert.equal(await w.desk.nudge(), 0); });
test('a reminder and an answer at the same moment do not overwrite each other', async () => { const w = world(A); await w.says(KITCHEN); w.later(4); w.text('c1', '1'); await Promise.all([w.run(), w.desk.nudge()]); assert.equal((await w.store.get('c1')).stage, 'booked'); assert.match(w.said().at(-1), /booked/); });
test('the team deleted the visit: cancel and move still work', async () => { const c = await booked(); c.appointments.length = 0; assert.match(await c.says('cancel'), /cancelled/); const m = await booked(); m.appointments.length = 0; assert.match(await m.says('move'), /1\)/); assert.match(await m.says('1'), /You're booked/); assert.equal(m.appointments.length, 1); });
test('after four failed tries a person gets it, without asking the AI again', async () => {
  let asked = 0; const w = world({}, { ask: async () => { asked++; return JSON.stringify(A[KITCHEN]); } }); w.setFail((k) => /free-slots/.test(k) && [404, 'calendar gone']); w.text('c1', KITCHEN); for (let i = 0; i < 4; i++) await assert.rejects(w.run()); await w.run(); assert.equal(asked, 4); assert.match(w.tasks.at(-1).body, /failed 4 times.*kitchen/);
});
test('a question before a booking makes a task, not only a note', async () => { const w = world({ 'Kitchen. Are you insured?': { work: 'interior', question: 'Are you insured?' } }); assert.match(await w.says('Kitchen. Are you insured?'), /assistant of Wrenhollow Painting\. Good question.*Which town/); assert.match(w.tasks[0].body, /insured/); });
test('a customer who writes first hears who answers', async () => assert.match(await world(A).says(KITCHEN), /^Hi, this is the automated assistant of Wrenhollow Painting/));
test('the board follows: new, booked, lost', async () => { const w = world(A); await w.says('Outside'); assert.equal(stage(w), 'New call'); const b = await booked(); assert.equal(stage(b), 'Visit booked'); assert.equal(b.deals[0].status, 'open'); assert.match(slotText(b.appointments[0].startTime), /Tuesday/); });
