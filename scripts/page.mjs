// Copies the code the page and the server function share. The page runs the same desk as the tests.
import { cpSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { suggestions } from './suggestions.mjs';
const root = new URL('../', import.meta.url), put = (from, to) => { mkdirSync(new URL('./', new URL(to, root)), { recursive: true }); writeFileSync(new URL(to, root), readFileSync(new URL(from, root), 'utf8').replace(/\.mjs'/g, `.js'`)); };
for (const f of ['business', 'desk', 'highlevel', 'office', 'read']) put(`lib/${f}.mjs`, `public/lib/${f}.js`);
for (const f of ['business', 'read']) put(`lib/${f}.mjs`, `functions/_lib/missed-call/${f}.js`);
writeFileSync(new URL('public/suggestions.json', root), JSON.stringify(suggestions));
if (!existsSync(new URL('public/readings.json', root))) console.log('public/readings.json is missing: run node scripts/record.mjs');
