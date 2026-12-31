// Asks an open model on Cloudflare Workers AI. Another provider only needs another function with the same two arguments.
export const MODEL = '@cf/google/gemma-4-26b-a4b-it';
export const cloudflare = ({ account, token, model = MODEL }) => async (system, user) => {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`, { method: 'POST', signal: AbortSignal.timeout(30000), headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ messages: [{ role: 'system', content: system }, { role: 'user', content: user }], temperature: 0, max_tokens: 800, chat_template_kwargs: { enable_thinking: false } }) });
  const d = await r.json(); if (!r.ok) throw new Error(`the AI answered ${r.status}: ${JSON.stringify(d.errors)}`);
  return d.result.response ?? d.result.choices[0].message.content;
};
