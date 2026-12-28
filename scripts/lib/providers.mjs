const CONTEXT =
  'User interface text of Clypp, a web app for creating, editing and translating work instruction videos. Keep translations short.';
const DEEPL_CODES = { en: 'EN-US', pt: 'PT-PT', 'pt-BR': 'PT-BR', zh: 'ZH-HANS', 'zh-Hant': 'ZH-HANT' };
const GOOGLE_CODES = { zh: 'zh-CN', 'zh-Hant': 'zh-TW', nb: 'no', pt: 'pt-PT', 'pt-BR': 'pt' };
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
const QUOTA_STATUS = 456;

export class QuotaExceededError extends Error {}
const MAX_ATTEMPTS = 6;

/** Sends a request and retries rate limited or failed responses with a growing delay */
export async function fetchWithRetry(url, init, attempt = 1) {
  const response = await fetch(url, init);
  if (response.ok) return response;
  if (response.status === QUOTA_STATUS) {
    throw new QuotaExceededError(`The ${new URL(url).host} character allowance is used up: ${await response.text()}`);
  }
  if (!RETRY_STATUSES.has(response.status) || attempt >= MAX_ATTEMPTS) {
    throw new Error(`Request to ${new URL(url).host} failed with ${response.status}: ${await response.text()}`);
  }
  const retryAfterSeconds = Number(response.headers.get('retry-after')) || 2 ** attempt;
  await new Promise((resolve) => setTimeout(resolve, retryAfterSeconds * 1000));
  return fetchWithRetry(url, init, attempt + 1);
}

/** Creates the DeepL provider for an API key, using the free API for keys ending in :fx */
export function createDeeplProvider(apiKey, apiUrl) {
  const baseUrl = apiUrl ?? (apiKey.endsWith(':fx') ? 'https://api-free.deepl.com' : 'https://api.deepl.com');
  const headers = { Authorization: `DeepL-Auth-Key ${apiKey}` };
  return {
    name: 'DeepL',
    batchSize: 50,
    async listTargets() {
      const response = await fetchWithRetry(`${baseUrl}/v2/languages?type=target`, { headers });
      return new Set((await response.json()).map((entry) => entry.language.toUpperCase()));
    },
    resolveTarget(language, targets) {
      const candidates = [DEEPL_CODES[language], language.toUpperCase(), language.split('-')[0].toUpperCase()];
      return candidates.find((candidate) => candidate && targets.has(candidate)) ?? null;
    },
    async translate(texts, target) {
      const body = { text: texts, source_lang: 'EN', target_lang: target, tag_handling: 'html', context: CONTEXT };
      const response = await fetchWithRetry(`${baseUrl}/v2/translate`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, preserve_formatting: true }),
      });
      return (await response.json()).translations.map((translation) => translation.text);
    },
  };
}

/** Creates the Google Cloud Translation provider for an API key */
export function createGoogleProvider(apiKey) {
  const baseUrl = 'https://translation.googleapis.com/language/translate/v2';
  return {
    name: 'Google',
    batchSize: 100,
    async listTargets() {
      const response = await fetchWithRetry(`${baseUrl}/languages?key=${apiKey}`, {});
      return new Set((await response.json()).data.languages.map((entry) => entry.language));
    },
    resolveTarget(language, targets) {
      const candidates = [GOOGLE_CODES[language], language, language.split('-')[0]];
      return candidates.find((candidate) => candidate && targets.has(candidate)) ?? null;
    },
    async translate(texts, target) {
      const response = await fetchWithRetry(`${baseUrl}?key=${apiKey}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: texts, source: 'en', target, format: 'html' }),
      });
      return (await response.json()).data.translations.map((translation) => translation.translatedText);
    },
  };
}

/** Returns the providers that have an API key in the environment, in order of preference */
export function createProvidersFromEnv(env = process.env) {
  const providers = [];
  if (env.DEEPL_API_KEY) providers.push(createDeeplProvider(env.DEEPL_API_KEY, env.DEEPL_API_URL));
  if (env.GOOGLE_TRANSLATE_API_KEY) providers.push(createGoogleProvider(env.GOOGLE_TRANSLATE_API_KEY));
  return providers;
}

/** Returns the first provider and target code that supports each language, and the unsupported languages */
export async function assignProviders(providers, languages) {
  const targetLists = await Promise.all(providers.map((provider) => provider.listTargets()));
  const assignments = new Map();
  const unsupported = [];
  for (const language of languages) {
    const index = providers.findIndex((provider, i) => provider.resolveTarget(language, targetLists[i]));
    if (index === -1) unsupported.push(language);
    else assignments.set(language, { provider: providers[index], target: providers[index].resolveTarget(language, targetLists[index]) });
  }
  return { assignments, unsupported };
}
