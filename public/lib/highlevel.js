// Talks to one HighLevel sub-account with a private integration token. Only the calls this project needs.
export class HighLevelError extends Error { constructor(status, text, call) { super(`${call} answered ${status}: ${text}`); this.status = status; } }

export function highLevel({ token, locationId, fetch: send = fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)), base = 'https://services.leadconnectorhq.com' }) {
  async function call(method, path, { query, body } = {}) {
    const url = new URL(base + path);
    for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
    for (let turn = 0; ; turn++) {
      const answer = await send(url, { method, headers: { authorization: `Bearer ${token}`, version: '2021-07-28', accept: 'application/json', ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) });
      if (answer.ok) return answer.json();
      // 429 means the request was not carried out. After any other error it may have been, so only reading is tried again.
      if (turn < 3 && (answer.status === 429 || (method === 'GET' && answer.status >= 500))) { await wait(1000 * 2 ** turn); continue; }
      throw new HighLevelError(answer.status, (await answer.text()).slice(0, 200), `${method} ${path}`);
    }
  }
  return {
    contact: async (id) => (await call('GET', `/contacts/${id}`)).contact,
    silence: (id) => call('PUT', `/contacts/${id}`, { body: { dnd: true } }),
    // Adding tags one by one keeps the tags the team has set. Writing the contact with a list would replace them all.
    tag: (id, ...tags) => call('POST', `/contacts/${id}/tags`, { body: { tags } }),
    note: (id, body) => call('POST', `/contacts/${id}/notes`, { body: { body } }),
    task: (id, title, body, dueDate) => call('POST', `/contacts/${id}/tasks`, { body: { title, body, dueDate, completed: false } }),
    async messages(contactId) {
      const { conversations: [conversation] = [] } = await call('GET', '/conversations/search', { query: { locationId, contactId, limit: 1 } });
      if (!conversation) return [];
      const { messages } = await call('GET', `/conversations/${conversation.id}/messages`, { query: { limit: 50 } });
      // HighLevel also lists its own activity lines ("Opportunity created") and team comments here. Nobody said those to the customer.
      return messages.messages.filter((m) => !/ACTIVITY|INTERNAL_COMMENT|INFO_MESSAGE/.test(m.messageType)).sort((a, b) => Date.parse(a.dateAdded) - Date.parse(b.dateAdded));
    },
    // Everybody with something new. Not only customers who wrote last: HighLevel's own lines can hide them.
    recent: async (since) => (await call('GET', '/conversations/search', { query: { locationId, lastMessageDateStart: since, sortBy: 'last_message_date', sort: 'desc', limit: 100 } })).conversations.map((c) => ({ contactId: c.contactId, at: c.lastMessageDate })),
    send: (contactId, type, message) => call('POST', '/conversations/messages', { body: { type, contactId, message } }),
    async setup(names) {
      const { calendars } = await call('GET', '/calendars/', { query: { locationId } });
      const { pipelines } = await call('GET', '/opportunities/pipelines', { query: { locationId } });
      const calendar = calendars.find((c) => c.name === names.calendar), pipeline = pipelines.find((p) => p.name === names.pipeline);
      if (!calendar || !pipeline) throw new Error(`Create the calendar "${names.calendar}" and the pipeline "${names.pipeline}" first`);
      return { calendarId: calendar.id, pipelineId: pipeline.id, stages: Object.fromEntries(Object.entries(names.stages).map(([k, name]) => [k, pipeline.stages.find((s) => s.name === name)?.id])) };
    },
    async freeSlots(calendarId, from, to, timezone) {
      const days = await call('GET', `/calendars/${calendarId}/free-slots`, { query: { startDate: from, endDate: to, timezone } });
      return Object.entries(days).filter(([day]) => /^\d{4}-/.test(day)).flatMap(([, d]) => d.slots).sort((a, b) => Date.parse(a) - Date.parse(b));
    },
    book: (calendarId, contactId, startTime, title) => call('POST', '/calendars/events/appointments', { body: { calendarId, locationId, contactId, startTime, title, appointmentStatus: 'confirmed' } }),
    move: (id, calendarId, startTime) => call('PUT', `/calendars/events/appointments/${id}`, { body: { calendarId, startTime } }),
    cancel: (id) => call('PUT', `/calendars/events/appointments/${id}`, { body: { appointmentStatus: 'cancelled' } }),
    visits: async (contactId) => (await call('GET', `/contacts/${contactId}/appointments`)).events,
    deal: async (id) => (await call('GET', `/opportunities/${id}`)).opportunity,
    lastDeal: async (pipelineId, contactId) => (await call('GET', '/opportunities/search', { query: { location_id: locationId, pipeline_id: pipelineId, contact_id: contactId, limit: 10 } })).opportunities.sort((a, b) => (b.status === 'open') - (a.status === 'open'))[0],
    openDeal: async (pipelineId, pipelineStageId, contactId, name) => (await call('POST', '/opportunities/', { body: { pipelineId, pipelineStageId, locationId, contactId, name, status: 'open' } })).opportunity.id,
    moveDeal: (id, pipelineId, pipelineStageId, status) => call('PUT', `/opportunities/${id}`, { body: { pipelineId, pipelineStageId, ...(status && { status }) } }),
  };
}
