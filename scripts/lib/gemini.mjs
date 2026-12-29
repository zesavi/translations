import { fetchWithRetry } from './http.mjs';
import { buildSystemPrompt, buildUserMessage, createRequestSpacer, parseTranslations } from './llmPrompt.mjs';

const API_URL = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_MODEL = 'gemini-2.5-flash';
const ALL_LANGUAGES = { has: () => true };
const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: { translations: { type: 'ARRAY', items: { type: 'STRING' } } },
  required: ['translations'],
};

/** Returns the answer text of a Gemini response, or an empty text when it has none */
function readAnswerText(response) {
  const parts = response.candidates?.[0]?.content?.parts ?? [];
  return parts.filter((part) => !part.thought).map((part) => part.text ?? '').join('');
}

/** Returns the thinking setting for Gemini 3 and later models, which bill thinking as output */
function buildThinkingConfig(model, thinkingLevel) {
  if (/^gemini-[12]\./.test(model)) return undefined;
  return { thinkingLevel };
}

/** Creates the Gemini provider, which supports every language */
export function createGeminiProvider(apiKey, { model = DEFAULT_MODEL, minIntervalMs = 0, thinkingLevel = 'low', apiUrl = API_URL } = {}) {
  const endpoint = `${apiUrl}/models/${model}:generateContent`;
  const waitForTurn = createRequestSpacer(minIntervalMs);
  const thinkingConfig = buildThinkingConfig(model, thinkingLevel);
  return {
    name: `Gemini (${model})`,
    batchSize: 50,
    async listTargets() {
      return ALL_LANGUAGES;
    },
    resolveTarget(language) {
      return language;
    },
    async translate(texts, target) {
      await waitForTurn();
      const response = await fetchWithRetry(endpoint, {
        method: 'POST',
        headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: buildSystemPrompt(target) }] },
          contents: [{ role: 'user', parts: [{ text: buildUserMessage(texts) }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
            responseSchema: RESPONSE_SCHEMA,
            thinkingConfig,
          },
        }),
      });
      return parseTranslations(readAnswerText(await response.json()), texts.length);
    },
  };
}
