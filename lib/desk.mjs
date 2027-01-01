// The desk. AI only reads what the customer wrote. What happens next, and every word that goes out, is decided here.
import { business, say } from './business.mjs';
import { HighLevelError } from './highlevel.mjs';

const MINUTE = 60e3, HOUR = 60 * MINUTE, DAY = 24 * HOUR, OVER = 14 * DAY; // after two quiet weeks a conversation is over and a new one starts
const YES = /^\s*(yes|yeah|yep|yup|right|correct|exactly)\b/i, NO = /^\s*(no|nope|nah)\s*[.!]*\s*$/i;
const CALLS = ['TYPE_CALL', 'TYPE_IVR_CALL'], CHANNEL = { TYPE_CALL: 'SMS', TYPE_IVR_CALL: 'SMS', TYPE_SMS: 'SMS', TYPE_LIVE_CHAT: 'Live_Chat' };
const isCall = (m) => CALLS.includes(m.messageType), callStatus = (m) => m.meta?.call?.status ?? m.status;
const missed = (m) => isCall(m) && ['no-answer', 'voicemail', 'busy', 'canceled', 'failed'].includes(callStatus(m));
const goingOn = (m) => isCall(m) && ['pending', 'initiated', 'ringing', 'in-progress'].includes(callStatus(m));
const clean = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();
// HighLevel marks a message from this desk exactly like one that a colleague typed (source "app"). So the desk remembers its own messages.
// The words are a second sign: a phone company may add a line such as "Reply STOP to opt out" to them.
const own = (m, st) => (st.sent ?? []).includes(m.id) || [...(st.said ?? []), st.unsent?.text].some((t) => t && clean(m.body).startsWith(clean(t)));
const byPerson = (m, st) => m.direction === 'outbound' && ['app', 'mobile'].includes(m.source) && !own(m, st);
const remember = (list, x) => [...(list ?? []), x].slice(-20);
const plain = (t) => t.toLowerCase().replace(/[^a-z]+/g, ' ').trim();
// A whole message that can only mean "no more texts". It needs no AI, so it also works when AI is down. "Can you stop by on Friday?" is not one.
const POLITE = '( (please|pls|now|thanks|thank you|again|anymore|any more|ever))*$', STOP = [
  '(stop|stop ?all|unsubscribe|end|quit|revoke|opt ?out)( (me|it|this|that|already|stop))*', 'leave (me|us) alone', '(stop|quit)( (all|these|the|your|sending|me))* (texts?|texting|messages?|messaging|calls?|calling|bothering|contacting|writing|sms|spam|spamming)( (to )?me)?',
  'no more (texts?|messages?|sms)', '(do not|don t|dont|never) (text|message|contact|write|write to) me', '(remove|delete) (me|my number|this number)( from (the|your|this) list)?', 'take (me|my number|this number) off( (the|your|this) list)?',
].map((p) => new RegExp(`^((please|pls) )?${p}${POLITE}`));
// "Stop. Wrong number." also counts: when the first sentence is only a stop word, that is enough.
export const isStop = (t) => STOP.some((p) => p.test(plain(t ?? ''))) || STOP[0].test(plain(String(t ?? '').split(/[.!\n]/)[0])) || /^\s*(stop|unsubscribe)\s*,\s*(wrong|not interested|i am not|i[’']m not|we found|we have)\b(?!.*\?)/i.test(t ?? '');
// A house number and a street. Everything else goes through the normal reading, so "Tuesday at 9 instead" is never taken for an address.
const STREET = 'street|st|avenue|ave|road|rd|lane|ln|drive|dr|boulevard|blvd|way|court|ct|place|pl|terrace|ter|circle|cir|pike|parkway|pkwy|highway|hwy|trail|trl|row|square|sq';
export const looksLikeAddress = (t) => new RegExp(`\\b\\d{1,6}[a-z]?\\s+(?:[nsew]\\.?\\s+)?(?:\\d{1,3}(?:st|nd|rd|th)|[a-z.'-]+)(?:\\s+[a-z.'-]+){0,3}?\\s+(?:${STREET})\\b`, 'i').test(t) && !/\?|\b(in|on|by|along) (the|my|our|your) (way|road|street|drive|court)\b/i.test(t);
const parts = (iso, options) => new Intl.DateTimeFormat('en-US', { timeZone: business.timeZone, ...options }).format(new Date(iso));
export const slotText = (iso) => parts(iso, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const dayOf = (iso) => parts(iso, { weekday: 'short', month: 'numeric', day: 'numeric' });
const weekday = (iso) => parts(iso, { weekday: 'long' }).toLowerCase();
const hour = (iso) => Number(parts(iso, { hour: 'numeric', hourCycle: 'h23' }));
const sameTime = (a, b) => Date.parse(a) === Date.parse(b);
// HighLevel lists the visits of a contact in local time without a zone: "2027-01-05 09:00:00"
export const localTime = (iso) => new Intl.DateTimeFormat('sv-SE', { timeZone: business.timeZone, dateStyle: 'short', timeStyle: 'medium' }).format(new Date(iso));

// Three times on three different days if possible, close to what the customer asked for.
export function pickSlots(free, { weekday: day, part, hour: h } = {}) {
  const near = (list) => (h == null ? list : [...list].sort((a, b) => Math.abs(hour(a) - h) - Math.abs(hour(b) - h) || Date.parse(a) - Date.parse(b)));
  const fits = free.filter((s) => (!day || weekday(s) === day) && (!part || (hour(s) < 12) === (part === 'morning')) && (h == null || hour(s) === h));
  const sameDay = free.filter((s) => !day || weekday(s) === day), from = near([fits, sameDay, free].find((l) => l.length) ?? []), days = new Set(), out = [];
  for (const s of from) if (!days.has(dayOf(s)) && out.length < 3) { days.add(dayOf(s)); out.push(s); }
  for (const s of from) if (out.length < 3 && !out.includes(s)) out.push(s);
  return { slots: out.sort((a, b) => Date.parse(a) - Date.parse(b)), fits: fits.length > 0 };
}

// "Dunmoor TX" is Dunmoor. "Tarnwik" or "Ellery" is probably one of ours, so the desk asks instead of saying no.
export function findTown(name) {
  const n = plain(name), exact = business.towns.find((t) => ` ${n} `.includes(` ${plain(t)} `)); if (exact) return { town: exact };
  const maybe = business.towns.find((t) => { const p = plain(t); return (n.length >= 4 && p.startsWith(`${n} `)) || distance(n, p) <= (p.length > 7 ? 2 : 1); }); return maybe ? { maybe } : {};
}
function distance(a, b) { let row = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] !== b[j - 1])); row = next; } return row[b.length]; }

export function createDesk({ api, read, store, now = () => Date.now(), log = () => {} }) {
  let setup; const waiting = new Map(), fresh = () => ({ stage: 'new', misses: 0 });
  const ids = () => (setup ??= api.setup(business).catch((e) => { setup = null; throw e; }));

  // One thing at a time for each customer: a second message, or the reminder, waits until the first is done.
  function queue(contactId, work) {
    const turn = (waiting.get(contactId) ?? Promise.resolve()).catch(() => {}).then(work);
    waiting.set(contactId, turn); turn.finally(() => waiting.get(contactId) === turn && waiting.delete(contactId)).catch(() => {});
    return turn;
  }
  const handle = (contactId) => queue(contactId, async () => {
    try { return await answer(contactId); } catch (e) { const st = (await store.get(contactId)) ?? fresh(); await store.put(contactId, { ...st, tries: (st.tries ?? 0) + 1 }); throw e; }
  });
  // Customers where something was cut off in the middle, for example by a restart
  const unfinished = async () => (await store.all()).filter(([, st]) => st.unsent || st.booking || st.tries).map(([id]) => id);

  async function answer(contactId, round = 0) {
    let st = (await store.get(contactId)) ?? fresh();
    const all = await api.messages(contactId), save = () => store.put(contactId, st);
    if (st.unsent && all.some((m) => m.direction === 'outbound' && own(m, { said: [st.unsent.text] }) && Date.parse(m.dateAdded) >= st.unsent.at - MINUTE)) { st.unsent = null; await save(); }

    const at = all.findIndex((m) => m.id === st.lastId); let news = st.lastId && at === -1 ? all.filter((m) => m.dateAdded > st.lastAt) : all.slice(at + 1);
    if (['talking', 'offer', 'person', 'closed'].includes(st.stage) && !st.mayStop && now() - Date.parse(st.lastAt) > OVER && !(st.visitAt && Date.parse(st.visitAt) > now())) st = { ...fresh(), dealId: st.dealId, lastId: st.lastId, lastAt: st.lastAt, said: st.said, sent: st.sent, tries: st.tries };
    if (st.stage === 'new') news = news.filter((m) => now() - Date.parse(m.dateAdded) < OVER);
    if (news.some(goingOn)) return 'the call is still going on';
    const last = news.at(-1), done = async (what) => { if (last) Object.assign(st, { lastId: last.id, lastAt: last.dateAdded }); st.tries = 0; await save(); log(contactId, what); return what; };
    const inbound = news.filter((m) => m.direction === 'inbound' && m.messageType !== 'TYPE_SMS_REACTION'), written = inbound.filter((m) => !isCall(m)), texts = written.filter((m) => m.body?.trim()), files = written.filter((m) => !m.body?.trim() && m.attachments?.length), calls = inbound.filter(missed);
    const work = { st, save, contactId, channel: CHANNEL[(written.at(-1) ?? calls.at(-1))?.messageType], say: [], steps: [] }, text = texts.map((m) => m.body.trim()).join('\n');

    // STOP comes before everything else, also before an answer that was cut off.
    if (texts.some((m) => isStop(m.body))) {
      await api.silence(contactId); st.stage = 'stopped'; if (st.appointmentId) await api.task(contactId, 'Call about the visit', `The customer asked for no more messages. The visit is still in the calendar: ${slotText(st.visitAt)}. Call to ask if it stays.`, new Date(now() + HOUR).toISOString());
      else if (st.dealId) await deal(work, 'closed', 'lost');
      if (st.unsent) { await api.task(contactId, 'Look at this customer', `The customer asked for no more messages. This answer may not have reached them: "${st.unsent.text}"`, new Date(now() + HOUR).toISOString()); st.unsent = null; }
      return done('asked to stop');
    }
    if (st.unsent) { work.contact = await api.contact(contactId); await toPerson(work, `This answer may not have reached the customer: "${st.unsent.text}"`, true); st.unsent = null; return done('passed to a person'); }
    if (!news.length) { if (st.tries) { st.tries = 0; await save(); } return 'nothing new'; }
    if (news.some((m) => byPerson(m, st))) { st.stage = 'person'; return done('a person took over'); }
    if (st.mayStop && st.stage === 'person' && (written.length || calls.length) && now() - Date.parse(st.lastAt) > OVER) { await api.task(contactId, 'Answer this customer', `This customer may have asked for no more messages before, and now ${text ? `wrote: "${text}"` : 'called or wrote again'}. The assistant stays quiet.`, new Date(now() + HOUR).toISOString()); return done('passed to a person'); }
    if (st.stage === 'person' || st.stage === 'stopped') return done('quiet');
    if (!written.length && !calls.length) return done('nothing to answer');
    if (!texts.length && !files.length && !calls.length) return done('nothing to answer');
    work.contact = await api.contact(contactId);
    if (work.contact.dnd || ['active', 'permanent'].includes(work.contact.dndSettings?.[work.channel === 'SMS' ? 'SMS' : 'none']?.status)) { st.stage = 'stopped'; return done('do not disturb'); }

    if (st.tries >= 4) await toPerson(work, `The assistant failed ${st.tries} times here. The customer wrote: "${text || 'a missed call'}"`, true);
    else if (!work.channel) await toPerson(work, 'This came in on a channel the assistant does not answer.', true);
    else if (files.length) { if (st.stage === 'new') work.say.push(say.intro()); await toPerson(work, `The customer sent ${files.length > 1 ? 'files' : 'a photo or file'}.${text ? ` And wrote: "${text}"` : ''}`); }
    else if (!texts.length) {
      if (st.stage === 'new' && await isCustomer(contactId, all, news, st)) { work.say.push(say.intro(), say.known()); await toPerson(work, 'A customer you already know called and nobody picked up. Please call back.', true); }
      else if (st.stage === 'new') { work.say.push(say.intro(), say.greet()); st.stage = 'talking'; await deal(work, 'new'); }
      else if (['talking', 'offer'].includes(st.stage) && Date.parse(calls.at(-1).dateAdded) - Date.parse(st.lastAt) < 15 * MINUTE) work.steps.push('called again, already answered');
      else await toPerson(work, 'The customer called again.');
    } else {
      let reading;
      if (st.maybeTown && YES.test(text)) reading = { town: st.maybeTown, prefer: {}, wants: 'book' };
      else if (st.maybeTown && NO.test(text)) { st.maybeTown = null; work.say.push(say.town()); }
      else {
        try { reading = await read(text, { stage: st.stage, offered: (st.offered ?? []).map(slotText), known: { work: st.work, town: st.town } }); } catch (e) { reading = null; log(contactId, `reading failed: ${e.message}`); }
        // While the AI was reading, the customer may have written more, or a colleague may have answered.
        const later = await api.messages(contactId);
        if (later.at(-1)?.id !== all.at(-1)?.id && round < 3) return answer(contactId, round + 1);
        if (!reading && st.stage === 'new') work.say.push(say.intro());
        if (!reading) await toPerson(work, `The assistant could not read this: "${text}"`);
      }
      if (reading) await step(work, reading, text);
    }
    const words = work.say.join(' ').trim(); if (!words) return done(work.steps.join(', ') || 'answered');
    // The state is saved first, together with the unsent words. If sending fails, or the computer stops here, a person gets a task.
    st.unsent = { text: words, at: now() }; st.said = remember(st.said, clean(words));
    const result = await done(work.steps.join(', ') || 'answered');
    try {
      // Booking takes a moment. If a colleague wrote in the meantime, or the customer said STOP, nothing is sent.
      const now2 = await api.messages(contactId), after = now2.slice(now2.findIndex((m) => m.id === all.at(-1).id) + 1);
      if (after.some((m) => m.direction === 'inbound' && isStop(m.body))) { st.unsent = null; await save(); return answer(contactId); }
      if (after.some((m) => byPerson(m, st))) {
        if (st.stage !== 'person') await api.task(contactId, 'You took over', `The assistant was about to send this and did not: "${words}"`, new Date(now() + HOUR).toISOString());
        Object.assign(st, { unsent: null, stage: 'person' }); await save(); return 'a person took over';
      }
      st.sent = remember(st.sent, (await api.send(contactId, work.channel, words)).messageId); } catch (e) { log(contactId, `not sent: ${e.message}`); await toPerson(work, `This answer may not have reached the customer: "${words}"`, true); st.unsent = null; return done('passed to a person'); }
    st.unsent = null; await save(); return result;
  }

  async function step(w, r, text) {
    const { st } = w, first = st.stage === 'new', ended = ['closed', 'cancelled'].includes(st.stage), quiet = () => w.steps.push('nothing to do');
    // "Stop" as a word is handled above. When only the AI thinks so, it may be a mistake, so nothing is blocked and a person looks. The desk itself never writes to this customer again.
    if (r.wants === 'stop') { st.mayStop = true; await toPerson(w, `The customer may want no more messages: "${text}". If so, switch on "do not disturb".`, true); return; }
    if (first && r.wants === 'thanks' && !r.work && !r.town) { st.stage = 'closed'; return quiet(); }
    if (first) w.say.push(say.intro());
    if (r.wants === 'person' || r.upset) return toPerson(w, `${r.upset ? 'The customer is not happy' : 'The customer asks for a person'}: "${text}"`);
    if (first && r.question && !r.work && !r.town && !['book', 'price'].includes(r.wants)) return toPerson(w, `Question: "${text}"`);
    if (ended && r.wants === 'thanks') return quiet();

    if (st.appointmentId && ['change', 'cancel'].includes(r.wants)) {
      const visit = await findVisit(w, (v) => v.id === st.appointmentId);
      if (r.wants === 'cancel') { if (visit) await api.cancel(st.appointmentId); Object.assign(st, { stage: 'cancelled', appointmentId: null, visitAt: null, askAddress: 0, offered: null, shown: [], lists: 0 }); w.say.push(say.cancelled()); w.steps.push('visit cancelled'); await deal(w, 'closed', 'lost'); return; }
      if (!visit) Object.assign(st, { stage: 'talking', appointmentId: null, visitAt: null }); // the team deleted it: a new visit is needed
      else st.stage = 'moving'; Object.assign(st, { offered: null, shown: [], lists: 0 }); return offer(w, r.prefer);
    }
    if (st.stage === 'booked') {
      // Only after the checks above: an unhappy customer or a "please cancel" is never answered with "thank you, I have written that down"
      if (st.askAddress && looksLikeAddress(text)) { st.askAddress = 0; await note(w, `Address, as the customer wrote it: ${clean(text)}`); w.say.push(say.thanksAddress(slotText(st.visitAt))); w.steps.push('address saved'); return; }
      if (r.wants !== 'thanks') return toPerson(w, `Message about a booked visit: "${text}"${st.askAddress ? ' The address is still missing.' : ''}`);
      if (st.askAddress !== 1) return quiet();
      st.askAddress = 2; w.say.push(say.address(hasName(w))); w.steps.push('asked for the address again'); return;
    }
    if (r.wants === 'cancel') { st.stage = 'closed'; w.say.push(say.notNeeded()); w.steps.push('not needed'); await deal(w, 'closed', 'lost'); return; }
    if (r.wants === 'thanks' && !r.work && !r.town && !r.choice) return quiet();
    if (ended) { if (!r.work && !r.town && !['book', 'price', 'change'].includes(r.wants)) return toPerson(w, `The conversation was over, then the customer wrote: "${text}"`); if (st.stage === 'closed') st.town = r.town ? null : st.town; }

    const known = [st.work, st.town]; if (r.work) st.work = r.work;
    if (r.town) {
      const { town, maybe } = findTown(r.town);
      if (town) { st.town = town; st.maybeTown = null; }
      else if (maybe && st.maybeTown === maybe) return toPerson(w, `Is this ${maybe}? "${text}"`);
      else if (maybe) { st.maybeTown = maybe; st.stage = 'talking'; w.say.push(say.maybeTown(maybe)); w.steps.push('asked about the town'); if (first) await deal(w, 'new'); return; }
      else { st.stage = 'closed'; w.say.push(say.outside(r.town)); w.steps.push('outside our towns'); await api.tag(w.contactId, 'outside area'); return deal(w, 'closed', 'lost'); }
    }
    if (first || ended) { st.stage = 'talking'; await deal(w, 'new'); }
    if (r.wants === 'price') w.say.push(say.price());
    else if (r.question) { w.say.push(say.passOn()); await api.task(w.contactId, 'Answer a question', `"${text}"`, new Date(now() + HOUR).toISOString()); }

    if (st.offered && r.choice) { const slot = st.offered[r.choice - 1]; if (slot) return book(w, slot); }
    if (st.offered && wish(r.prefer)) return offer(w, r.prefer);
    const understood = st.work !== known[0] || st.town !== known[1] || w.say.length > (first ? 1 : 0) || r.wants !== 'other';
    st.misses = understood ? 0 : st.misses + 1;
    if (st.misses >= 2) return toPerson(w, `The assistant did not understand twice: "${text}"`);
    if (!st.work) { w.say.push(say.work()); return; }
    if (!st.town) { w.say.push(say.town()); return; }
    if (st.offered && r.wants !== 'book' && r.wants !== 'change') { w.say.push(say.which()); return; } // the list is still on their screen
    return offer(w, r.prefer);
  }

  const wish = (p) => p && (p.weekday || p.part || p.hour != null);
  async function offer(w, prefer, taken = false) {
    const { st } = w, { calendarId } = await ids(), start = now() + 12 * HOUR, asked = wish(prefer);
    if (!taken && (st.lists = (st.lists ?? 0) + 1) > 3) return toPerson(w, 'None of the free times suits the customer.');
    const all = await api.freeSlots(calendarId, start, start + 14 * DAY, business.timeZone), unseen = asked || taken ? all : all.filter((s) => !(st.shown ?? []).includes(s));
    // Moving a visit without naming a day means another day.
    const elsewhere = st.stage === 'moving' && !asked && st.visitAt ? unseen.filter((s) => dayOf(s) !== dayOf(st.visitAt)) : [], free = elsewhere.length ? elsewhere : unseen;
    const { slots, fits } = pickSlots(free, prefer ?? {});
    if (!slots.length) return toPerson(w, 'No other free time in the calendar for the next two weeks.', false, say.noSlots());
    const again = Boolean(st.offered), moving = st.stage === 'moving'; st.offered = slots; st.shown = [...new Set([...(st.shown ?? []), ...slots])]; if (!moving) st.stage = 'offer';
    const lines = slots.map(slotText);
    w.say.push(taken ? say.taken(lines) : !fits ? say.noSuchTime(lines) : again ? say.others(lines) : moving ? say.move(lines) : say.offer(st.work, lines)); w.steps.push('times offered');
  }
  const findVisit = async (w, fits) => (await api.visits(w.contactId)).find((v) => v.appointmentStatus !== 'cancelled' && fits(v));

  async function book(w, slot) {
    const { st } = w, { calendarId } = await ids(); let moving = st.stage === 'moving' && st.appointmentId;
    // If the desk was cut off while booking this time, it first looks whether the visit is there.
    let visit = st.booking ? await findVisit(w, (v) => v.startTime === localTime(st.booking)) : null;
    if (visit && st.booking !== slot) { st.appointmentId = visit.id; moving = true; visit = null; }
    if (!visit) {
      const isFree = async () => (await api.freeSlots(calendarId, Date.parse(slot) - HOUR, Date.parse(slot) + DAY, business.timeZone)).some((s) => sameTime(s, slot));
      if (!(await isFree())) { st.booking = null; return offer(w, null, true); }
      const before = await store.get(w.contactId); await store.put(w.contactId, { ...before, booking: slot });
      try { visit = moving ? ((await api.move(st.appointmentId, calendarId, slot)), { id: st.appointmentId }) : await api.book(calendarId, w.contactId, slot, `Estimate visit: ${name(w)}, ${st.town}`); } catch (e) {
        st.booking = null; if (!(e instanceof HighLevelError)) throw e;
        if (e.status === 400 && !(await isFree())) return offer(w, null, true); // somebody was faster
        return toPerson(w, `The booking for ${slotText(slot)} may or may not have worked. Look in the calendar first. (${e.message})`);
      }
    }
    Object.assign(st, { stage: 'booked', appointmentId: visit.id, visitAt: slot, booking: null, offered: null, shown: [], lists: 0 });
    w.say.push(moving ? say.moved(slotText(slot)) : say.booked(slotText(slot))); w.steps.push(moving ? 'visit moved' : 'visit booked');
    if (!moving) { st.askAddress = 1; w.say.push(say.address(hasName(w))); }
    await note(w, `Booked by the assistant: ${slotText(slot)}. Work: ${st.work}. Town: ${st.town}.`);
    await deal(w, 'booked');
  }

  async function toPerson(w, why, silent = false, words = say.person()) {
    w.st.stage = 'person'; if (!silent) w.say.push(words);
    await api.tag(w.contactId, 'needs a person');
    await api.task(w.contactId, 'Answer this customer', why, new Date(now() + HOUR).toISOString());
    await deal(w, 'person'); w.steps.push('passed to a person');
  }
  const name = (w) => w.contact?.contactName ?? ([w.contact?.firstName, w.contact?.lastName].filter(Boolean).join(' ') || w.contact?.phone || 'new caller');

  const hasName = (w) => Boolean([w.contact?.firstName, w.contact?.lastName].filter(Boolean).join('') || /\p{L}{2}/u.test(w.contact?.contactName ?? ''));
  // Somebody a colleague wrote to before, or who has a finished job. They get a call back, not the questions for new customers.
  async function isCustomer(contactId, all, news, st) {
    if (all.some((m) => !news.includes(m) && byPerson(m, st))) return true;
    try { return (await api.lastDeal((await ids()).pipelineId, contactId))?.status === 'won'; } catch (e) { log(contactId, `deals not read: ${e.message}`); return false; }
  }

  // Notes and deals are only for the team. If one fails, the customer still gets the answer.
  async function note(w, text) { try { await api.note(w.contactId, text); } catch (e) { log(w.contactId, `note not saved: ${e.message}`); } }
  async function deal(w, stage, status) {
    const { st, contactId } = w;
    try {
      const { pipelineId, stages } = await ids(); let old = st.dealId ? await api.deal(st.dealId) : await api.lastDeal(pipelineId, contactId);
      if (old?.status === 'won') old = null; // a won deal belongs to the past and stays as it is
      if (!old) { st.dealId = null; st.dealId = await api.openDeal(pipelineId, stages.new, contactId, `Painting: ${name(w)}`); if (stage === 'new') return; }
      else st.dealId = old.id;
      await api.moveDeal(st.dealId, pipelineId, stages[stage], status ?? (old && old.status !== 'open' ? 'open' : undefined));
    } catch (e) { log(contactId, `deal not saved: ${e.message}`); if (stage === 'booked') await note(w, 'This visit has no deal on the board: HighLevel allows one deal per customer here, and the old one is won.'); }
  }

  // One friendly reminder, once, and only during the day.
  async function nudge() {
    const due = (st) => ['talking', 'offer'].includes(st.stage) && !st.nudged && !st.unsent && now() - Date.parse(st.lastAt) >= business.nudgeAfterHours * HOUR && now() - Date.parse(st.lastAt) < 2 * DAY;
    const h = hour(now()); if (h < business.dayStart || h >= business.dayEnd) return 0;
    let sent = 0;
    // A visit without an address: no second text, the team gets a task.
    const noAddress = (st) => st.stage === 'booked' && st.askAddress > 0 && now() - Date.parse(st.lastAt) >= business.nudgeAfterHours * HOUR;
    for (const [contactId, seen] of await store.all()) if (noAddress(seen)) await queue(contactId, async () => {
      const st = await store.get(contactId); if (!noAddress(st)) return;
      await api.task(contactId, 'Get the address', `The visit ${slotText(st.visitAt)} has no street address yet. Ask before you drive.`, new Date(now() + HOUR).toISOString());
      st.askAddress = 0; await store.put(contactId, st);
    }).catch((e) => log(contactId, `address task: ${e.message}`));
    for (const [contactId, seen] of await store.all()) if (due(seen)) await queue(contactId, async () => {
      const st = await store.get(contactId); if (!due(st)) return;
      const all = await api.messages(contactId), news = all.slice(all.findIndex((m) => m.id === st.lastId) + 1);
      if (news.some((m) => m.direction === 'inbound' || byPerson(m, st)) || (await api.contact(contactId)).dnd) return;
      const channel = CHANNEL[all.findLast((m) => m.direction === 'inbound')?.messageType]; if (!channel) return;
      st.nudged = true; st.said = remember(st.said, clean(say.nudge())); await store.put(contactId, st);
      st.sent = remember(st.sent, (await api.send(contactId, channel, say.nudge())).messageId); await store.put(contactId, st); sent++;
    }).catch((e) => log(contactId, `reminder: ${e.message}`));
    return sent;
  }
  return { handle, nudge, unfinished };
}
export const memoryStore = () => { const m = new Map(); return { get: async (k) => structuredClone(m.get(k)), put: async (k, v) => void m.set(k, structuredClone(v)), all: async () => [...m].map(([k, v]) => [k, structuredClone(v)]) }; };
