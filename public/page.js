import { business } from './lib/business.js';
import { createDesk, isStop, memoryStore, slotText } from './lib/desk.js';
import { highLevel } from './lib/highlevel.js';
import { pickNumber } from './lib/read.js';
import { createOffice, officeFetch } from './lib/office.js';

const $ = (id) => document.getElementById(id), el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const [suggestions, recorded, tests] = await Promise.all(['suggestions.json', 'readings.json', 'tests.json'].map((f) => fetch(f).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
const ME = 'c1'; let office, desk, store, busy = false;

// Working days, without the big holidays, at 9, 11 and 2 o'clock, in the time of the company
function slots() {
  const out = [], f = new Intl.DateTimeFormat('en-US', { timeZone: business.timeZone, weekday: 'short', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' });
  for (let t = Math.ceil(Date.now() / 3600e3) * 3600e3, end = t + 15 * 864e5; t < end; t += 3600e3) { const p = Object.fromEntries(f.formatToParts(t).map((x) => [x.type, x.value])); if (!/Sat|Sun/.test(p.weekday) && !['1/1', '7/4', '12/25'].includes(`${p.month}/${p.day}`) && ['09', '9', '11', '14'].includes(p.hour)) out.push(new Date(t).toISOString()); }
  return out;
}
const log = (title, text) => { const li = el('li'); li.append(el('b', title), ` ${text}`); $('log').prepend(li); while ($('log').children.length > 8) $('log').lastChild.remove(); };
const words = (r) => [r.work && { interior: 'inside', exterior: 'outside', both: 'inside and outside' }[r.work], r.town && `town: ${r.town}`, ...(r.choice ? [`picks time ${r.choice}`] : [r.prefer.weekday, r.prefer.part, r.prefer.hour != null && `at ${r.prefer.hour}:00`]), r.wants !== 'other' && r.wants !== 'book' && `wants: ${r.wants}`, r.upset && 'upset', r.question && 'has a question'].filter(Boolean).join(', ') || 'nothing it can use';

// Free typing asks the live AI first. If that is not possible, nothing is sent, so the visitor can go on with the suggested messages.
const live = new Map();
async function prepare(text) {
  const st = (await store.get(ME)) ?? { stage: 'new' }, offered = (st.offered ?? []).map(slotText);
  if (['person', 'stopped'].includes(st.stage) || recorded?.readings[text] || pickNumber(text, offered) || isStop(text) || (st.maybeTown && /^\s*(yes|yeah|yep|no|nope)\W*$/i.test(text))) return true;
  $('hint').textContent = 'Reading…';
  const a = await fetch('/api/missed-call', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, offered, stage: st.stage }) }).catch(() => null), d = await a?.json().catch(() => null);
  if (!a?.ok || !d?.reading) { $('hint').textContent = d?.error ?? 'Free typing does not work at the moment. The suggested messages still do.'; return false; }
  $('hint').textContent = ''; live.set(text, d.reading); return true;
}
async function read(text, { offered }) {
  const number = pickNumber(text, offered); if (number) { log('A number needs no AI:', `time ${number.choice}.`); return number; }
  let r = recorded?.readings[text] ?? live.get(text); const from = recorded?.readings[text] ? 'recorded answer' : 'live';
  if (!r) throw new Error('no reading');
  if (r.choice > offered.length) r = { ...r, choice: null, prefer: { weekday: null, part: null, hour: null } };
  log('AI read:', `${words(r)} (${from})`); return r;
}
function reset() {
  store = memoryStore(); office = createOffice({ now: () => Date.now(), contacts: [{ id: ME, contactName: 'Ada Pell', phone: '+1 555 0100' }], slots: slots() });
  desk = createDesk({ api: highLevel({ token: 'demo', locationId: 'loc', fetch: officeFetch(office) }), store, read, log: (_, what) => log('Result:', `${what}.`) });
  $('log').replaceChildren(); $('hint').textContent = ''; return draw();
}
async function draw() {
  const st = (await store.get(ME)) ?? { stage: 'new' }, chat = $('chat');
  chat.replaceChildren(...office.messages.filter((m) => !/ACTIVITY/.test(m.messageType)).map((m) => { const tom = m.direction === 'outbound' && !office.mine.has(m.id); if (m.messageType === 'TYPE_CALL') return el('div', 'You called. Nobody picked up.', 'b b--call'); const b = el('div', m.body, `b b--${m.direction === 'inbound' ? 'me' : tom ? 'tom' : 'desk'}`); if (tom) b.prepend(el('small', 'Tom, a colleague')); return b; }));
  if (!office.messages.length) chat.append(el('div', 'No messages yet.', 'b b--call'));
  chat.scrollTop = chat.scrollHeight;
  const deal = office.deals[0], visit = office.appointments.find((a) => a.contactId === ME && a.appointmentStatus !== 'cancelled'), me = office.people.get(ME);
  $('lane').replaceChildren(...Object.values(business.stages).map((s) => el('div', s, deal?.pipelineStageId === s ? 'on' : '')));
  $('card').replaceChildren(...[['Contact', me.contactName], ['Visit', visit ? slotText(visit.startTime) : 'none'], ['Tags', [...me.tags, me.dnd && 'do not disturb'].filter(Boolean).join(', ') || 'none'], ['Task', office.tasks.at(-1) ? `${office.tasks.at(-1).title}: ${office.tasks.at(-1).body}` : 'none'], ['Notes', office.notes.map((n) => n.body).join(' ') || 'none']].flatMap(([k, v]) => [el('dt', k), el('dd', v)]));
  const moment = st.stage === 'new' ? null : st.stage === 'talking' ? (st.work ? 'town' : 'work') : { offer: 'offer', moving: 'offer', booked: 'booked', closed: st.town ? 'again' : 'after', cancelled: 'again' }[st.stage], pick = $('pick'); pick.replaceChildren();
  if (st.stage === 'new') { const b = el('button', 'Call, and nobody picks up', 'btn btn--main'); b.type = 'button'; b.onclick = () => act(() => office.missedCall(ME)); pick.append(b); }
  for (const text of (suggestions?.[moment] ?? []).filter((t) => !((recorded?.readings[t]?.choice ?? 0) > (st.offered?.length ?? 0)))) { const b = el('button', text, 'btn'); b.type = 'button'; b.onclick = () => say(text); pick.append(b); }
  if (st.stage === 'person') pick.append(el('span', 'A colleague has this conversation now. The assistant stays quiet.', 'muted'));
  if (st.stage === 'stopped') pick.append(el('span', 'You asked for no more texts, so none will come.', 'muted'));
  $('form').hidden = st.stage === 'new'; $('steal').disabled = !st.offered; $('tom').disabled = $('stop').disabled = st.stage === 'new';
}
async function act(change) {
  if (busy) return; busy = true; $('hint').textContent = '';
  try { change(); await draw(); await desk.handle(ME); } catch (e) { console.error(e); $('hint').textContent = 'Something went wrong. Please start over.'; } finally { busy = false; await draw(); }
}
const say = async (text) => { if (busy) return; busy = true; const ok = await prepare(text); busy = false; if (ok) await act(() => office.text(ME, text)); return ok; };
$('form').addEventListener('submit', (e) => { e.preventDefault(); const t = $('own').value.trim(); if (t && !busy) say(t).then((ok) => { if (ok) $('own').value = ''; }); });
$('tom').onclick = () => act(() => office.colleague(ME, 'Hi, this is Tom. I will take it from here.'));
$('stop').onclick = () => say('STOP');
$('steal').onclick = async () => { const st = await store.get(ME); if (!st?.offered) return; office.appointments.push({ id: `other${Date.now()}`, startTime: st.offered[0], appointmentStatus: 'confirmed', contactId: 'someone else' }); $('hint').textContent = `Someone else now has ${slotText(st.offered[0])}. Pick that time and see what happens: write 1.`; };
$('again').onclick = () => !busy && reset();
if (tests) { $('result').textContent = tests.short; $('tests').replaceChildren(...tests.list.map((t) => el('li', t))); }
reset();
