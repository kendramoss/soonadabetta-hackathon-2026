// Forge's own LLM, shared by the AI features (#106 draft, #108 translated brief).
// The SDK is loaded only when a feature asks for it: it reaches for the Forge runtime as soon as it loads.
let llmModule;
export const loadLlm = async () => (llmModule ??= await import('@forge/llm'));

let modelId;
/** The newest active Claude Sonnet model Forge offers, else any active model. */
export async function pickModel() {
  if (modelId) return modelId;
  const llm = await loadLlm();
  const { models = [] } = await llm.list();
  const active = models.filter((m) => String(m.status ?? 'active').toLowerCase() === 'active').map((m) => m.model).sort().reverse();
  if (!active.length) console.warn('Vicis AI: no active LLM model', JSON.stringify(models).slice(0, 300));
  modelId = active.find((m) => /sonnet/i.test(m)) ?? active.find((m) => /claude/i.test(m)) ?? active[0];
  return modelId;
}

export const textOf = (content) =>
  typeof content === 'string' ? content : (content ?? []).filter((p) => p.type === 'text').map((p) => p.text).join('');

/** One system + one user message; returns the reply text, or null when no model is available. */
// Newer models use part of the token budget before they write, so callers give room (see #106).
export async function chatText(system, user, { temperature = 0.2, maxTokens = 4000 } = {}) {
  const model = await pickModel();
  if (!model) return null;
  const llm = await loadLlm();
  const response = await llm.chat({
    model,
    messages: [
      { role: 'system', content: [{ type: 'text', text: system }] },
      { role: 'user', content: [{ type: 'text', text: user }] },
    ],
    temperature,
    max_completion_tokens: maxTokens,
  });
  return textOf(response?.choices?.[0]?.message?.content);
}
