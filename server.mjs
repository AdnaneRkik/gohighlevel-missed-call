// Receives a notice from HighLevel for every customer message or missed call and starts the desk.
// Once a minute it also looks for customers without an answer, so a lost notice does not lose a customer.
import http from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createDesk } from './lib/desk.mjs';
import { highLevel } from './lib/highlevel.mjs';
import { reader } from './lib/read.mjs';
import { cloudflare } from './lib/ai.mjs';
import { fileStore } from './lib/store.mjs';

const hash = (t) => createHash('sha256').update(String(t ?? '')).digest(), DAY = 864e5;

export function createServer({ api, desk, secret, since, log = console.log, again = 3000 }) {
  const checked = new Map(), start = (id) => desk.handle(id)
    .then((what) => (/still going on/.test(what) ? false : what), (e) => { log(id, `failed, next try within a minute: ${e.message}`); return false; });
  const server = http.createServer(async (request, response) => {
    const answer = (status, text) => response.writeHead(status, { 'content-type': 'text/plain' }).end(text);
    if (request.method === 'GET' && request.url === '/health') return answer(200, 'ok');
    if (request.method !== 'POST' || request.url !== '/hook') return answer(404, 'not found');
    if (!timingSafeEqual(hash(request.headers['x-desk-key']), hash(secret))) return answer(401, 'wrong key');
    let raw = ''; for await (const part of request) { raw += part; if (raw.length > 1e5) return answer(413, 'too long'); }
    let id; try { id = JSON.parse(raw).contactId; } catch { /* answered below */ }
    if (!/^[A-Za-z0-9]{8,40}$/.test(id ?? '')) return answer(400, 'send {"contactId":"..."}');
    answer(200, 'ok'); // HighLevel gets its answer first, the work follows
    // HighLevel sometimes sends the notice before the message itself can be read. Then the desk looks once more.
    if (await start(id) === 'nothing new') setTimeout(() => start(id), again);
  });
  // Never looks further back than the first start, so nobody gets an answer to something from last month.
  // One after the other, and only once per message, to stay far below HighLevel's limit of requests.
  let sweeping = false;
  async function sweep() {
    if (sweeping) return; sweeping = true;
    try {
      for (const id of await desk.unfinished()) await start(id);
      for (const { contactId, at } of await api.recent(Math.max(since, Date.now() - DAY))) if (checked.get(contactId) !== at && await start(contactId)) checked.set(contactId, at);
    } catch (e) { log('check', e.message); } finally { sweeping = false; }
  }
  return { server, sweep };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const need = (name) => process.env[name] || (console.error(`${name} is missing`), process.exit(1));
  const api = highLevel({ token: need('GHL_TOKEN'), locationId: need('GHL_LOCATION') }), log = (id, what) => console.log(new Date().toISOString(), id, what);
  const store = fileStore(process.env.STATE_FILE ?? 'state.json'), desk = createDesk({ api, log, store, read: reader(cloudflare({ account: need('CF_ACCOUNT'), token: need('CF_TOKEN') })) });
  const { server, sweep } = createServer({ api, desk, secret: need('DESK_KEY'), since: store.started, log }), port = Number(process.env.PORT ?? 8787);
  setInterval(sweep, 60e3); setInterval(() => desk.nudge().catch((e) => log('reminder', e.message)), 15 * 60e3);
  server.listen(port, () => console.log(`Desk listens on port ${port}`)); sweep();
}
