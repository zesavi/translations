const CONTEXT =
  'User interface text of Clypp, a web app for creating, editing and translating work instruction videos. Keep translations short.';
const DEEPL_CODES = { en: 'EN-US', pt: 'PT-PT', 'pt-BR': 'PT-BR', zh: 'ZH-HANS', 'zh-Hant': 'ZH-HANT' };
const GOOGLE_CODES = { zh: 'zh-CN', 'zh-Hant': 'zh-TW', nb: 'no', pt: 'pt-PT', 'pt-BR': 'pt' };
import { createClyppAiProvider } from './clyppai.mjs';
import { fetchWithRetry } from './http.mjs';

export { QuotaExceededError, fetchWithRetry } from './http.mjs';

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
  if (env.CLYPPAI_API_TOKEN) providers.push(createClyppAiProvider(env.CLYPPAI_API_TOKEN, env.CLYPPAI_API_URL || undefined));
  return providers;
}

/** Returns the first provider that supports each language with the next one as its fallback, and the unsupported languages */
export async function assignProviders(providers, languages) {
  const targetLists = await Promise.all(providers.map((provider) => provider.listTargets()));
  const assignments = new Map();
  const unsupported = [];
  for (const language of languages) {
    const supporting = providers
      .map((provider, index) => ({ provider, target: provider.resolveTarget(language, targetLists[index]) }))
      .filter((candidate) => candidate.target);
    if (!supporting.length) unsupported.push(language);
    else assignments.set(language, { ...supporting[0], fallback: supporting[1] ?? null });
  }
  return { assignments, unsupported };
}
