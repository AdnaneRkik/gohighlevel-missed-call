// One customer, one desk and the stand-in for HighLevel, with a clock the tests can move.
import { createDesk, memoryStore } from '../lib/desk.mjs';
import { highLevel } from '../lib/highlevel.mjs';
import { reader } from '../lib/read.mjs';
import { standIn } from './stand-in.mjs';

export const START = Date.parse('2027-01-04T10:00:00-06:00'); // a Monday
export const SLOTS = [5, 6, 7, 8, 11, 12, 13].flatMap((d) => ['09:00', '11:00', '14:00'].map((h) => `2027-01-${String(d).padStart(2, '0')}T${h}:00-06:00`));

// `answers` holds what the AI said about each message, so these tests need no AI.
export function world(answers = {}, { contact = {}, slots = SLOTS, ask } = {}) {
  let time = START; const logs = [];
  const hl = standIn({ now: () => time, contacts: [{ id: 'c1', contactName: 'Ada Pell', phone: '+15550100', ...contact }], slots });
  const api = highLevel({ token: 'x', locationId: 'loc', fetch: hl.send, wait: async () => {} }), store = memoryStore();
  const desk = createDesk({ api, store, now: () => time, log: (_, t) => logs.push(t), read: reader(ask ?? (async (_, m) => { const text = m.match(/"""([\s\S]*)"""/)[1]; if (!(text in answers)) throw new Error(`no recorded answer for "${text}"`); return JSON.stringify(answers[text]); }), () => time) });
  const said = () => hl.messages.filter((m) => hl.mine.has(m.id)).map((m) => m.body);
  return { ...hl, hl, desk, store, logs, said, now: () => time, later: (h) => { time += h * 3600e3; }, run: async () => { time += 60e3; return desk.handle('c1'); }, says: async (t) => { hl.text('c1', t); time += 60e3; await desk.handle('c1'); return said().at(-1); } };
}
export const stage = (w) => w.deals[0]?.pipelineStageId;
