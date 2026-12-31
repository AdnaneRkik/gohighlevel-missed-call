import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from '../server.mjs';
import { createDesk } from '../lib/desk.mjs';
import { highLevel } from '../lib/highlevel.mjs';
import { fileStore } from '../lib/store.mjs';
import { check } from '../lib/read.mjs';
import { standIn } from './stand-in.mjs';

const ID = 'contact0001';
async function start(t, more = {}) {
  const hl = standIn({ now: () => Date.now(), contacts: [{ id: ID, contactName: 'Ada Pell' }], slots: [] }), path = `${mkdtempSync(`${tmpdir()}/desk-`)}/state.json`, api = highLevel({ token: 'x', locationId: 'loc', fetch: hl.send, wait: async () => {} });
  const desk = createDesk({ api, store: fileStore(path), read: async (text, o) => check({ work: 'exterior' }, text, o.offered) }), s = createServer({ api, desk, secret: 'right', since: Date.now() - 1000, log: () => {}, ...more });
  await new Promise((r) => s.server.listen(0, r)); t.after(() => s.server.close());
  const post = (body, key = 'right') => fetch(`http://localhost:${s.server.address().port}/hook`, { method: 'POST', headers: { 'x-desk-key': key }, body }).then((r) => r.status);
  return { hl, s, post, path, api, idle: () => new Promise((r) => setTimeout(r, 60)) };
}
test('a notice starts the desk', async (t) => { const w = await start(t); w.hl.missedCall(ID); assert.equal(await w.post(JSON.stringify({ contactId: ID })), 200); await w.idle(); assert.match(w.hl.messages.at(-1).body, /missed your call/); });
test('a wrong key, bad JSON or a strange contact starts nothing', async (t) => { const w = await start(t); w.hl.missedCall(ID); assert.deepEqual([await w.post(JSON.stringify({ contactId: ID }), 'wrong'), await w.post('{'), await w.post('{"contactId":"../x"}'), await w.post('null')], [401, 400, 400, 400]); await w.idle(); assert.equal(w.hl.messages.length, 1); });
test('the notice comes before the message can be read', async (t) => { const w = await start(t, { again: 20 }); await w.post(JSON.stringify({ contactId: ID })); await new Promise((r) => setTimeout(r, 8)); w.hl.missedCall(ID); await w.idle(); assert.equal(w.hl.mine.size, 1); });
test('a lost notice: the check every minute finds the customer once', async (t) => { const w = await start(t); w.hl.missedCall(ID); await w.s.sweep(); await w.s.sweep(); assert.equal(w.hl.mine.size, 1); });
test('nothing from before the first start is answered', async (t) => { const w = await start(t, { since: Date.now() + 5000 }); w.hl.missedCall(ID); await w.s.sweep(); assert.equal(w.hl.mine.size, 0); });
test('HighLevel is down for a moment: the next check answers', async (t) => { const w = await start(t); w.hl.missedCall(ID); let down = true; w.hl.setFail((k) => down && k.startsWith('GET /contacts') && [503, 'down']); await w.post(JSON.stringify({ contactId: ID })); await w.idle(); assert.equal(w.hl.mine.size, 0); down = false; await w.s.sweep(); assert.equal(w.hl.mine.size, 1); });
test('a quiet conversation is looked at once, not every minute', async (t) => { const w = await start(t); w.hl.missedCall(ID, 'completed'); await w.s.sweep(); const n = w.hl.calls.length; await w.s.sweep(); assert.equal(w.hl.calls.length, n + 1); });
test('the first start is remembered', async () => { const p = `${mkdtempSync(`${tmpdir()}/desk-`)}/s.json`, first = fileStore(p).started; await new Promise((r) => setTimeout(r, 5)); assert.equal(fileStore(p).started, first); });
test('after a restart nobody gets the same answer again', async (t) => { const w = await start(t); w.hl.missedCall(ID); await w.s.sweep(); assert.equal((await fileStore(w.path).get(ID)).stage, 'talking'); });
test('a damaged memory file stops the start instead of forgetting everybody', () => { const p = `${mkdtempSync(`${tmpdir()}/desk-`)}/s.json`; writeFileSync(p, '{"a":'); assert.throws(() => fileStore(p)); });
