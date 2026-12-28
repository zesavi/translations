import { fetchWithRetry } from './http.mjs';

const DEFAULT_API_URL = 'https://clypp.app/api';
const MIN_REQUEST_INTERVAL_MS = 1600;
const LANGUAGE_NAMES = new Intl.DisplayNames(['en'], { type: 'language' });
const ALL_LANGUAGES = { has: () => true };
const RESPONSE_SCHEMA = {
  type: 'object',
  properties: { translations: { type: 'array', items: { type: 'string' } } },
  required: ['translations'],
};

/** Returns the system prompt that asks for UI translations into one language */
function buildSystemPrompt(languageName) {
  return [
    `Translate user interface texts of Clypp, a web app for creating, editing and translating work instruction videos, from English into ${languageName}.`,
    'Keep translations short and natural for buttons, labels and messages.',
    'Copy every <span translate="no" class="notranslate">...</span> element unchanged, including its content, and keep all other HTML tags and entities.',
    'Never translate Clypp or Clypps.',
    'Answer with JSON: {"translations": [...]}, one translation per input text, in the same order and with the same number of items.',
  ].join(' ');
}

/** Returns the translations of a ClyppAI answer, or empty texts when the answer does not match the input */
export function parseClyppAiTranslations(answer, expectedCount) {
  let parsed = answer.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  for (let depth = 0; typeof parsed === 'string' && depth < 2; depth += 1) parsed = JSON.parse(parsed);
  const translations = Array.isArray(parsed) ? parsed : parsed?.translations;
  if (!Array.isArray(translations) || translations.length !== expectedCount) return Array(expectedCount).fill('');
  return translations.map((text) => (typeof text === 'string' ? text : ''));
}

/** Creates the ClyppAI lite provider, which supports every language and keeps to the backend rate limit */
export function createClyppAiProvider(token, apiUrl = DEFAULT_API_URL) {
  const endpoint = `${apiUrl.replace(/\/+$/, '')}/user/clyppai/?lite`;
  let nextRequestAt = 0;
  return {
    name: 'ClyppAI lite',
    batchSize: 40,
    async listTargets() {
      return ALL_LANGUAGES;
    },
    resolveTarget(language) {
      return language;
    },
    async translate(texts, target) {
      const waitMs = nextRequestAt - Date.now();
      if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
      nextRequestAt = Date.now() + MIN_REQUEST_INTERVAL_MS;
      const response = await fetchWithRetry(endpoint, {
        method: 'PATCH',
        headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system: buildSystemPrompt(LANGUAGE_NAMES.of(target) ?? target),
          user: JSON.stringify({ texts }),
          schema: RESPONSE_SCHEMA,
        }),
      });
      return parseClyppAiTranslations(await response.text(), texts.length);
    },
  };
}
