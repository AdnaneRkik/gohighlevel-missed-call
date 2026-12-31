// A stand-in for HighLevel. It refuses every request that does not fit HighLevel's own API description (highlevel-api.json).
import { readFileSync } from 'node:fs';
import { createOffice, router, reply } from '../lib/office.mjs';
const api = JSON.parse(readFileSync(new URL('./highlevel-api.json', import.meta.url), 'utf8'));
const find = router(Object.keys(api.paths));

export function fits(schema, value, at = 'body') {
  if (schema.$ref) return fits(api.schemas[schema.$ref.split('/').pop()], value, at);
  const any = schema.anyOf ?? schema.oneOf; if (any) return any.some((s) => !fits(s, value, at).length) ? [] : [`${at} fits none of the allowed forms`];
  if (schema.allOf) return schema.allOf.flatMap((s) => fits(s, value, at));
  const kind = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
  if (schema.type && schema.type !== kind) return [`${at} is ${kind}, not ${schema.type}`];
  if (schema.enum && !schema.enum.includes(value)) return [`${at} "${value}" is not allowed`];
  if (kind === 'array') return value.flatMap((v, i) => fits(schema.items ?? {}, v, `${at}[${i}]`));
  if (kind !== 'object') return [];
  return [...(schema.required ?? []).filter((k) => value[k] === undefined).map((k) => `${at}.${k} is missing`), ...Object.entries(value).flatMap(([k, v]) => (v === undefined ? [] : schema.properties?.[k] ? fits(schema.properties[k], v, `${at}.${k}`) : [`${at}.${k} is unknown`]))];
}

export function standIn(options) {
  const office = createOffice(options), calls = []; let fail = null;
  async function send(url, { method, headers, body }) {
    const u = new URL(url), { key, ids } = find(method, u.pathname), spec = api.paths[key], query = Object.fromEntries(u.searchParams), data = body && JSON.parse(body), wrong = [];
    if (headers.version !== spec.version) wrong.push('Version header'); if (!/^Bearer ./.test(headers.authorization)) wrong.push('token');
    for (const [k, s] of Object.entries(spec.query)) if (s.required && query[k] === undefined) wrong.push(`query ${k} is missing`);
    for (const k of Object.keys(query)) if (!spec.query[k]) wrong.push(`query ${k} is unknown`);
    if (spec.body) wrong.push(...fits(spec.body, data)); else if (data) wrong.push('no body expected');
    if (wrong.length) throw new Error(`${key}: ${wrong.join('; ')}`);
    calls.push(key); return reply(fail?.(key, data) || office.answers[key](ids, data, query));
  }
  return { ...office, send, calls, setFail: (f) => { fail = f; } };
}
