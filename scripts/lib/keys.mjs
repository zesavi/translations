import { createHash } from 'node:crypto';

const CATEGORY_ORDER = ['zero', 'one', 'two', 'few', 'many', 'other'];
const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;
const SAMPLE_COUNTS = [...Array.from({ length: 199 }, (_, index) => index + 2), 1, 0, 1000000];
const pluralRulesCache = new Map();
const oneOnlyCache = new Map();

/** Returns a short hash of a source text */
export function hashText(text) {
  return createHash('sha1').update(text).digest('hex').slice(0, 10);
}

/** Returns the plural rules of a language, created once per language */
function getPluralRules(language) {
  if (!pluralRulesCache.has(language)) pluralRulesCache.set(language, new Intl.PluralRules(language));
  return pluralRulesCache.get(language);
}

/** Returns the plural categories of a language in i18next suffix order */
export function getPluralCategories(language) {
  const categories = getPluralRules(language).resolvedOptions().pluralCategories;
  return CATEGORY_ORDER.filter((category) => categories.includes(category));
}

/** Returns the smallest sample count that selects the plural category in a language */
export function findSampleCount(language, category) {
  const rules = getPluralRules(language);
  return SAMPLE_COUNTS.find((count) => rules.select(count) === category) ?? null;
}

/** Returns whether the one category of a language matches the count 1 only */
function isOneOnlyForSingle(language) {
  if (!oneOnlyCache.has(language)) {
    const rules = getPluralRules(language);
    oneOnlyCache.set(language, SAMPLE_COUNTS.every((count) => (rules.select(count) === 'one') === (count === 1)));
  }
  return oneOnlyCache.get(language);
}

/** Returns the base keys of the i18next plural groups in the source messages */
function findPluralBases(sourceMessages) {
  const otherKeys = Object.keys(sourceMessages).filter((key) => key.endsWith('_other'));
  return new Set(otherKeys.map((key) => key.slice(0, -'_other'.length)));
}

/** Returns the source key the text of a plural category is translated from */
function selectPluralSource(sourceMessages, base, category, language) {
  const singularKey = `${base}_one` in sourceMessages ? `${base}_one` : base;
  if (category !== 'one' || !(singularKey in sourceMessages)) return `${base}_other`;
  return isOneOnlyForSingle(language) ? singularKey : `${base}_other`;
}

/** Returns whether a plural category falls back to the bare key, which i18next uses when the suffixed key is missing */
function isCoveredByBareKey(sourceMessages, base, category, language) {
  if (category !== 'one' || !(base in sourceMessages)) return false;
  return sourceMessages[base].includes('{{count}}') || isOneOnlyForSingle(language);
}

/** Returns each key a language needs, in source order, with the source key and plural category of its text */
export function buildRequiredKeys(namespace, sourceMessages, language) {
  const required = new Map();
  const pluralBases = namespace === 'react' ? findPluralBases(sourceMessages) : new Set();
  for (const key of Object.keys(sourceMessages)) {
    const base = key.replace(PLURAL_SUFFIX, '');
    if (base === key || !pluralBases.has(base)) {
      required.set(key, { sourceKey: key, category: null });
      continue;
    }
    if (!key.endsWith('_other')) continue;
    for (const category of getPluralCategories(language)) {
      if (isCoveredByBareKey(sourceMessages, base, category, language)) continue;
      const sourceKey = selectPluralSource(sourceMessages, base, category, language);
      required.set(`${base}_${category}`, { sourceKey, category });
    }
  }
  return required;
}

/** Returns the messages in the order of the required keys, without keys that are not required */
export function orderMessages(required, messages) {
  const ordered = {};
  for (const key of required.keys()) {
    if (typeof messages[key] === 'string') ordered[key] = messages[key];
  }
  return ordered;
}
