import { reader } from "../_lib/missed-call/read.js";
import { overLimit } from "../_lib/missed-call/limit.js";
const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const PAUSED = "Free typing is paused: the free daily AI allowance is used up or the service is busy. The suggested messages still work.";
const MODEL = "@cf/google/gemma-4-26b-a4b-it";

// Reads one text message for the page. It is not connected to HighLevel, books nothing and stores nothing.
export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin");
  if (origin !== new URL(request.url).origin) return json({ error: "Use the page to send a message." }, 403);
  const raw = await request.text(); if (raw.length > 4000) return json({ error: "The message is too long." }, 413);
  let body; try { body = JSON.parse(raw); } catch { return json({ error: "Send JSON with a text." }, 400); }
  const text = String(body?.text ?? "").trim(), offered = (Array.isArray(body?.offered) ? body.offered : []).slice(0, 3).map((o) => String(o).slice(0, 60));
  if (!text || text.length > 400) return json({ error: "Write a message of up to 400 characters." }, 400);
  if (await overLimit(request, "missed-call", 8, 40)) return json({ error: "That is a lot of messages. Please wait a minute and try again." }, 429);
  if (await overLimit(request, "missed-call-all", 40, 400, "everyone")) return json({ error: PAUSED }, 503);
  if (!env.AI) return json({ error: PAUSED }, 503);
  const ask = async (system, user) => { const r = await env.AI.run(MODEL, { messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0, max_tokens: 800, chat_template_kwargs: { enable_thinking: false } }); return r.response ?? r.choices[0].message.content; };
  try { return json({ reading: await reader(ask)(text, { offered, stage: ["booked", "moving"].includes(body.stage) ? body.stage : "talking", known: {} }) }); } catch { return json({ error: PAUSED }, 503); }
}
