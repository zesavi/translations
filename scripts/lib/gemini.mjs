import { fetchWithRetry, sleep } from './http.mjs';
import { buildSystemPrompt, buildUserMessage, parseTranslations } from './prompt.mjs';

const API_URL = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_MODEL = 'gemini-2.5-flash';
const CONCURRENT_REQUESTS = 4;
const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: { translations: { type: 'ARRAY', items: { type: 'STRING' } } },
  required: ['translations'],
};

/** Returns a function that waits for the next free request slot, keeping requests at least the interval apart */
export function createRequestSpacer(intervalMs) {
  let nextSlotAt = 0;
  return async () => {
    const slotAt = Math.max(Date.now(), nextSlotAt);
    nextSlotAt = slotAt + intervalMs;
    await sleep(slotAt - Date.now());
  };
}

/** Returns the answer text of a Gemini response without thought parts, or an empty text when it has none */
function readAnswerText(response) {
  const parts = response.candidates?.[0]?.content?.parts ?? [];
  return parts.filter((part) => !part.thought).map((part) => part.text ?? '').join('');
}

/** Returns the thinking setting for Gemini 3 and later models, which bill thinking as output */
function buildThinkingConfig(model, thinkingLevel) {
  return /^gemini-[12]\./.test(model) ? undefined : { thinkingLevel };
}

/** Creates the Gemini translator, which supports every language */
export function createGeminiProvider(
  apiKey,
  { model = DEFAULT_MODEL, minIntervalMs = 0, thinkingLevel = 'low', doNotTranslate = [], apiUrl = API_URL } = {}
) {
  const endpoint = `${apiUrl}/models/${model}:generateContent`;
  const waitForTurn = createRequestSpacer(minIntervalMs);
  const generationConfig = {
    temperature: 0.2,
    responseMimeType: 'application/json',
    responseSchema: RESPONSE_SCHEMA,
    thinkingConfig: buildThinkingConfig(model, thinkingLevel),
  };
  return {
    name: `Gemini (${model})`,
    batchSize: 50,
    // Spaced out requests for free tier keys gain nothing from running in parallel
    concurrency: minIntervalMs ? 1 : CONCURRENT_REQUESTS,
    async translate(texts, language) {
      await waitForTurn();
      const response = await fetchWithRetry(endpoint, {
        method: 'POST',
        headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: buildSystemPrompt(language, doNotTranslate) }] },
          contents: [{ role: 'user', parts: [{ text: buildUserMessage(texts) }] }],
          generationConfig,
        }),
      });
      return parseTranslations(readAnswerText(await response.json()), texts.length);
    },
  };
}

/** Returns the Gemini translator configured by the environment, or throws when there is no API key */
export function createGeminiFromEnv(doNotTranslate, env = process.env) {
  if (!env.GEMINI_API_KEY) throw new Error('Set GEMINI_API_KEY');
  return createGeminiProvider(env.GEMINI_API_KEY, {
    model: env.GEMINI_MODEL || undefined,
    minIntervalMs: Number(env.GEMINI_MIN_INTERVAL_MS) || 0,
    thinkingLevel: env.GEMINI_THINKING_LEVEL || undefined,
    doNotTranslate,
  });
}
