import { fetchWithRetry } from './http.mjs';
import { buildSystemPrompt, buildUserMessage, createRequestSpacer, parseTranslations } from './llmPrompt.mjs';

const DEFAULT_API_URL = 'https://clypp.app/api';
const MIN_REQUEST_INTERVAL_MS = 1600;
const ALL_LANGUAGES = { has: () => true };
const RESPONSE_SCHEMA = {
  type: 'object',
  properties: { translations: { type: 'array', items: { type: 'string' } } },
  required: ['translations'],
};

/** Creates the ClyppAI lite provider, which supports every language and keeps to the backend rate limit */
export function createClyppAiProvider(token, apiUrl = DEFAULT_API_URL) {
  const endpoint = `${apiUrl.replace(/\/+$/, '')}/user/clyppai/?lite`;
  const waitForTurn = createRequestSpacer(MIN_REQUEST_INTERVAL_MS);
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
      await waitForTurn();
      const response = await fetchWithRetry(endpoint, {
        method: 'PATCH',
        headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ system: buildSystemPrompt(target), user: buildUserMessage(texts), schema: RESPONSE_SCHEMA }),
      });
      return parseTranslations(await response.text(), texts.length);
    },
  };
}
