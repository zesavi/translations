const LANGUAGE_NAMES = new Intl.DisplayNames(['en'], { type: 'language' });
const NAME_OVERRIDES = { pt: 'European Portuguese', 'pt-BR': 'Brazilian Portuguese', zh: 'Simplified Chinese', 'zh-Hant': 'Traditional Chinese' };

/** Returns the English name of a language code as given to the model */
export function describeLanguage(code) {
  return NAME_OVERRIDES[code] ?? LANGUAGE_NAMES.of(code) ?? code;
}

/** Returns the system prompt that asks for UI translations into one language */
export function buildSystemPrompt(code) {
  return [
    `Translate user interface texts of Clypp, a web app for creating, editing and translating work instruction videos, from English into ${describeLanguage(code)}.`,
    'Keep translations short and natural for buttons, labels and messages.',
    'Copy every <span translate="no" class="notranslate">...</span> element unchanged, including its content, and keep all other HTML tags and entities.',
    'Never translate Clypp or Clypps.',
    'Answer with JSON: {"translations": [...]}, one translation per input text, in the same order and with the same number of items.',
  ].join(' ');
}

/** Returns the user message with the texts to translate */
export function buildUserMessage(texts) {
  return JSON.stringify({ texts });
}

/** Returns the translations of a model answer, or empty texts when the answer does not match the input */
export function parseTranslations(answer, expectedCount) {
  try {
    let parsed = answer.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
    for (let depth = 0; typeof parsed === 'string' && depth < 2; depth += 1) parsed = JSON.parse(parsed);
    const translations = Array.isArray(parsed) ? parsed : parsed?.translations;
    if (!Array.isArray(translations) || translations.length !== expectedCount) return Array(expectedCount).fill('');
    return translations.map((text) => (typeof text === 'string' ? text : ''));
  } catch {
    return Array(expectedCount).fill('');
  }
}

/** Returns a function that waits until at least the interval has passed since its previous call */
export function createRequestSpacer(intervalMs) {
  let nextRequestAt = 0;
  return async () => {
    const waitMs = nextRequestAt - Date.now();
    if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
    nextRequestAt = Date.now() + intervalMs;
  };
}
