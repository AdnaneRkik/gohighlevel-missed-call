// Asks the real AI to read every suggested message and writes the answers down for the page. Needs CF_ACCOUNT and CF_TOKEN.
import { writeFileSync } from 'node:fs';
import { suggestions } from './suggestions.mjs';
import { reader } from '../lib/read.mjs';
import { cloudflare, MODEL } from '../lib/ai.mjs';
const ask = cloudflare({ account: process.env.CF_ACCOUNT, token: process.env.CF_TOKEN }), T = ['Tuesday, January 5 at 9:00 AM', 'Wednesday, January 6 at 9:00 AM', 'Thursday, January 7 at 9:00 AM'];
const out = {};
for (const [moment, list] of Object.entries(suggestions)) for (const text of list) out[text] = await reader(ask)(text, { offered: moment === 'offer' ? T : [], stage: moment === 'booked' ? 'booked' : 'talking', known: {} });
writeFileSync(new URL('../public/readings.json', import.meta.url), JSON.stringify({ model: MODEL, date: new Date().toISOString().slice(0, 10), readings: out }, null, 1)); console.log(JSON.stringify(out, null, 1));
