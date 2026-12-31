// Creates the calendar and the pipeline of lib/business.mjs in one sub-account. Safe to run again: what is there already stays as it is.
// GHL_TOKEN=... GHL_LOCATION=... node scripts/setup.mjs
import { business } from '../lib/business.mjs';
const { GHL_TOKEN: token, GHL_LOCATION: locationId } = process.env;
if (!token || !locationId) throw new Error('Set GHL_TOKEN and GHL_LOCATION first');
async function call(method, path, body) {
  const r = await fetch('https://services.leadconnectorhq.com' + path, { method, headers: { authorization: `Bearer ${token}`, version: '2021-07-28', accept: 'application/json', 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${path} answered ${r.status}: ${(await r.text()).slice(0, 300)}`); return r.json();
}
const { pipelines } = await call('GET', `/opportunities/pipelines?locationId=${locationId}`), { calendars } = await call('GET', `/calendars/?locationId=${locationId}`);
if (pipelines.some((p) => p.name === business.pipeline)) console.log('Pipeline is there already'); else {
  await call('POST', '/opportunities/pipelines', { locationId, name: business.pipeline, stages: Object.values(business.stages).map((name, i) => ({ name, position: i, showInFunnel: true, showInPieChart: true })) }); console.log('Pipeline created');
}
if (calendars.some((c) => c.name === business.calendar)) console.log('Calendar is there already'); else {
  await call('POST', '/calendars/', { locationId, name: business.calendar, description: 'A free visit to look at the work and give a price', calendarType: 'event', isActive: true, slotDuration: 60, slotDurationUnit: 'mins', slotInterval: 60, slotIntervalUnit: 'mins', appointmentPerSlot: 1, allowBookingAfter: 4, allowBookingAfterUnit: 'hours', allowBookingFor: 21, allowBookingForUnit: 'days', autoConfirm: true, googleInvitationEmails: false,
    // One line per day. Several days in one line, as in HighLevel's own example, was refused with a 422 on 2026-12-30.
    openHours: [1, 2, 3, 4, 5].map((d) => ({ daysOfTheWeek: [d], hours: [{ openHour: 9, openMinute: 0, closeHour: 17, closeMinute: 0 }] })) }); console.log('Calendar created');
}
