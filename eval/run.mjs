// Lets the real AI read every message once and compares each field with the reading that was written down before. `node eval/run.mjs` takes the first 40 messages, `node eval/run.mjs new` the 30 later ones. Needs CF_ACCOUNT and CF_TOKEN.
import { readFileSync, writeFileSync } from 'node:fs';
const NEW = process.argv[2] === 'new', { messages } = await import(NEW ? './new-messages.mjs' : './messages.mjs');
import { reader } from '../lib/read.mjs';
import { cloudflare, MODEL as DEFAULT } from '../lib/ai.mjs';
const MODEL = process.env.MODEL ?? DEFAULT, ask = cloudflare({ account: process.env.CF_ACCOUNT, token: process.env.CF_TOKEN, model: MODEL });
const MONDAY = Date.parse('2027-01-04T10:00:00-06:00'), read = reader(ask, () => MONDAY), out = [];
// Every field is compared. "wants" without a written value means "other". A chosen time may also name its day.
const grade = (got, want) => Object.keys(got).filter((k) => { const w = want[k] ?? { upset: false, question: false, wants: 'other' }[k] ?? null; return !(want.choice && ['weekday', 'part', 'hour'].includes(k)) && String(w).toLowerCase() !== String(got[k]).toLowerCase(); });
const finish = (file, model) => { console.log(`${out.filter((o) => !o.wrong.length).length} of ${out.length} read right in every field`); writeFileSync(file, JSON.stringify({ model, out }, null, 1)); };
const regrade = process.argv.find((a) => a.endsWith('.json'));
if (regrade) { // node eval/run.mjs [new] eval/result-....json compares stored readings again, without AI
  const old = JSON.parse(readFileSync(regrade, 'utf8')); for (const { text, got, wrong } of old.out) { const m = messages.find((x) => x.text === text); if (!m) throw new Error(`not in the list: ${text}`); out.push({ text, got, wrong: got ? grade(got, m.want) : wrong }); if (out.at(-1).wrong.length) console.log('WRONG', text, JSON.stringify(out.at(-1))); }
  finish(regrade, old.model); process.exit();
}
for (const { text, offered = [], stage = offered.length ? 'offer' : 'talking', want } of messages) {
  let got, error; try { const r = await read(text, { offered, stage, known: {} }); got = { work: r.work, town: r.town, choice: r.choice, weekday: r.prefer.weekday, part: r.prefer.part, hour: r.prefer.hour, wants: r.wants, upset: r.upset, question: !!r.question }; } catch (e) { error = e.message; }
  if (error && /429|401/.test(error)) { console.error(error); process.exit(1); }
  const wrong = error ? [error] : grade(got, want);
  out.push({ text, got, wrong }); console.log(wrong.length ? 'WRONG' : 'ok   ', text, wrong.length ? JSON.stringify({ wrong, got }) : '');
}
finish(new URL(`./result-${NEW ? 'new-' : ''}${new Date().toISOString().slice(0, 10)}.json`, import.meta.url), MODEL);
