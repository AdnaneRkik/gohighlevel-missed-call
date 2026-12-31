// A small HighLevel sub-account in memory: contacts, messages, calendar, deals and tasks. The page and the tests use the same one.
export function createOffice({ now, contacts, slots }) {
  let n = 0; const id = (p) => `${p}${++n}`, messages = [], appointments = [], deals = [], notes = [], tasks = [];
  const mine = new Set(), people = new Map(contacts.map((c) => [c.id, { tags: [], dnd: false, ...c }]));
  const local = (iso) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Chicago', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(iso)); // HighLevel shows a visit without a time zone
  const taken = (s) => appointments.some((a) => a.appointmentStatus !== 'cancelled' && Date.parse(a.startTime) === Date.parse(s));
  const free = () => slots.filter((s) => !taken(s));
  const add = (m) => { const x = { id: id('m'), locationId: 'loc', conversationId: `conv-${m.contactId}`, dateAdded: new Date(now() + n).toISOString(), contentType: 'text/plain', type: 1, ...m }; messages.push(x); return x; };
  const book = { 'GET /contacts/{contactId}': ({ contactId }) => ({ contact: people.get(contactId) }),
    'PUT /contacts/{contactId}': ({ contactId }, b) => ({ succeded: true, contact: Object.assign(people.get(contactId), b) }),
    'POST /contacts/{contactId}/tags': ({ contactId }, b) => { const c = people.get(contactId); c.tags = [...new Set([...c.tags, ...b.tags.map((t) => t.trim().toLowerCase())])]; return { tags: c.tags }; },
    'POST /contacts/{contactId}/notes': ({ contactId }, b) => (notes.push({ contactId, ...b }), { note: { id: id('n'), ...b } }),
    'POST /contacts/{contactId}/tasks': ({ contactId }, b) => (tasks.push({ contactId, ...b }), { task: { id: id('t'), ...b } }),
    'GET /contacts/{contactId}/appointments': ({ contactId }) => ({ events: appointments.filter((a) => a.contactId === contactId).map((a) => ({ ...a, startTime: local(a.startTime) })) }),
    'GET /opportunities/search': (_, __, q) => ({ opportunities: deals.filter((d) => d.contactId === q.contact_id), meta: {} }),
    'GET /opportunities/{id}': ({ id: i }) => { const d = deals.find((x) => x.id === i); return d ? { opportunity: { ...d } } : [404, 'not found']; },
    'GET /conversations/search': (_, __, q) => { const list = [...people.keys()].filter((c) => { const last = messages.findLast((m) => m.contactId === c); return last && (!q.contactId || c === q.contactId) && (!q.lastMessageDirection || last.direction === q.lastMessageDirection) && !(Date.parse(last.dateAdded) < Number(q.lastMessageDateStart)); }); return { conversations: list.map((c) => ({ id: `conv-${c}`, contactId: c, lastMessageDate: Date.parse(messages.findLast((m) => m.contactId === c).dateAdded) })), total: list.length }; },
    'GET /conversations/{conversationId}/messages': ({ conversationId }, _, q) => { const all = messages.filter((m) => m.conversationId === conversationId); return { messages: { lastMessageId: '', nextPage: false, messages: all.slice(-Number(q.limit ?? 20)).reverse() } }; },
    'POST /conversations/messages': (_, b) => { const m = add({ contactId: b.contactId, direction: 'outbound', source: 'app', messageType: b.type === 'SMS' ? 'TYPE_SMS' : 'TYPE_LIVE_CHAT', body: b.message }); mine.add(m.id); return { conversationId: m.conversationId, messageId: m.id }; },
    'GET /calendars/': () => ({ calendars: [{ id: 'cal', name: 'Estimate visits' }] }),
    'GET /calendars/{calendarId}/free-slots': (_, __, q) => { if (Number(q.endDate) - Number(q.startDate) > 31 * 864e5) return [400, 'Date range cannot be more than 31 days']; const out = { traceId: 'x' }; for (const s of free()) if (Date.parse(s) >= Number(q.startDate) && Date.parse(s) < Number(q.endDate)) (out[s.slice(0, 10)] ??= { slots: [] }).slots.push(s); return out; },
    'POST /calendars/events/appointments': (_, b) => { if (!free().some((s) => Date.parse(s) === Date.parse(b.startTime))) return [400, 'The slot you have selected is no longer available.']; const a = { id: id('a'), ...b }; appointments.push(a); return a; },
    'PUT /calendars/events/appointments/{eventId}': ({ eventId }, b) => { const a = appointments.find((x) => x.id === eventId); if (!a) return [400, 'not found']; if (b.startTime && !free().some((s) => Date.parse(s) === Date.parse(b.startTime))) return [400, 'The slot you have selected is no longer available.']; return Object.assign(a, b); },
    'GET /opportunities/pipelines': () => ({ pipelines: [{ id: 'pipe', name: 'Painting jobs', stages: ['New call', 'Visit booked', 'Needs a person', 'Closed'].map((name) => ({ id: name, name })) }] }),
    'POST /opportunities/': (_, b) => { if (deals.some((d) => d.contactId === b.contactId)) return [400, 'OPPORTUNITY_NO_DUPLICATE']; const d = { id: id('d'), ...b }; deals.push(d); add({ contactId: b.contactId, direction: 'outbound', source: 'app', messageType: 'TYPE_ACTIVITY_OPPORTUNITY', body: 'Opportunity created' }); return { opportunity: d }; },
    'PUT /opportunities/{id}': ({ id: i }, b) => ({ opportunity: Object.assign(deals.find((d) => d.id === i), b) }) };
  return { answers: book, messages, mine, appointments, deals, notes, tasks, people,
    text: (contactId, body, more) => add({ contactId, direction: 'inbound', messageType: 'TYPE_SMS', body, ...more }), missedCall: (contactId, status = 'no-answer') => add({ contactId, direction: 'inbound', messageType: 'TYPE_CALL', meta: { call: { status } } }),
    colleague: (contactId, body) => add({ contactId, direction: 'outbound', source: 'app', userId: 'u1', messageType: 'TYPE_SMS', body }) };
}

// Finds the right answer for a request, the way a server does.
export function router(keys) {
  const routes = keys.map((key) => { const [method, path] = key.split(' '); return { key, method, names: [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]), re: new RegExp(`^${path.replace(/\{\w+\}/g, '([^/]+)')}$`) }; }).sort((a, b) => a.names.length - b.names.length);
  return (method, path) => { const r = routes.find((x) => x.method === method && x.re.test(path)); if (!r) throw new Error(`No such call in the API: ${method} ${path}`); const found = path.match(r.re).slice(1); return { key: r.key, ids: Object.fromEntries(r.names.map((k, i) => [k, found[i]])) }; };
}
export const reply = (result) => (Array.isArray(result) ? new Response(result[1], { status: result[0] }) : new Response(JSON.stringify(result)));
export function officeFetch(office) {
  const find = router(Object.keys(office.answers));
  return async (url, { method, body }) => { const u = new URL(url), { key, ids } = find(method, u.pathname); return reply(office.answers[key](ids, body && JSON.parse(body), Object.fromEntries(u.searchParams))); };
}
