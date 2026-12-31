// Gemini, Groq and OpenRouter all accept the OpenAI-style chat request, so plain fetch is enough.
// A provider is used only if its key is set. They are tried in this order.
const PROVIDERS = [
  { name: 'Gemini', key: 'GEMINI_API_KEY', modelVar: 'GEMINI_MODEL', model: 'gemini-3.8-flash',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions' },
  // The same key on a lighter model, for when the first one is busy.
  { name: 'Gemini backup', key: 'GEMINI_API_KEY', modelVar: 'GEMINI_BACKUP_MODEL', model: 'gemini-3.5-flash-lite',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions' },
  { name: 'Groq', key: 'GROQ_API_KEY', modelVar: 'GROQ_MODEL', model: 'openai/gpt-oss-120b',
    url: 'https://api.groq.com/openai/v1/chat/completions' },
  { name: 'OpenRouter', key: 'OPENROUTER_API_KEY', modelVar: 'OPENROUTER_MODEL', model: 'openrouter/free',
    url: 'https://openrouter.ai/api/v1/chat/completions' },
];

export const providers = (env = process.env, wait = 3000) => PROVIDERS.filter(p => env[p.key]).map(p => ({
  name: p.name,
  async chat(messages, tools) {
    const send = () => fetch(p.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${env[p.key]}` },
      body: JSON.stringify({ model: env[p.modelVar] || p.model, messages, tools }),
      signal: AbortSignal.timeout(60_000),
    });
    let r = await send();
    if (r.status === 503) { // busy: wait a moment and try once more
      await new Promise(done => setTimeout(done, wait));
      r = await send();
    }
    if (!r.ok) throw new Error(`${p.name} ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const choice = (await r.json()).choices?.[0];
    if (!choice?.message) throw new Error(`${p.name} sent no reply`);
    return choice;
  },
}));
