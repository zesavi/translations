import { buildRequiredKeys } from './keys.mjs';
import { listPlaceholders } from './protect.mjs';

const CLIP_PATTERN = /\bclips?\b/i;

/** Returns the placeholder errors and warnings of one translated value against its source text */
function checkPlaceholders(key, value, sourceText, category) {
  const actual = new Set(listPlaceholders(value));
  const allowed = new Set(listPlaceholders(sourceText));
  const expected = [...allowed].filter((placeholder) => !category || placeholder !== '{{count}}');
  const missing = expected.filter((placeholder) => !actual.has(placeholder));
  const unknown = [...actual].filter((placeholder) => !allowed.has(placeholder));
  return {
    errors: unknown.length ? [`${key}: unknown placeholder ${unknown.join(', ')}`] : [],
    warnings: missing.length ? [`${key}: missing placeholder ${missing.join(', ')}`] : [],
  };
}

/** Returns the errors and warnings of one language file of a namespace against the source messages, with missing keys as warnings when allowMissing is set */
export function validateLanguage({ namespace, language, source, messages, allowMissing = false }) {
  const required = buildRequiredKeys(namespace, source, language);
  const errors = [];
  const warnings = [];
  let missingCount = 0;
  for (const [key, { sourceKey, category }] of required) {
    const value = messages[key];
    if (value === undefined && allowMissing) missingCount += 1;
    else if (value === undefined) errors.push(`${key}: missing`);
    else if (typeof value !== 'string') errors.push(`${key}: not a string`);
    else if (value.trim() === '') errors.push(`${key}: empty`);
    else {
      const placeholderFindings = checkPlaceholders(key, value, source[sourceKey], category);
      errors.push(...placeholderFindings.errors);
      warnings.push(...placeholderFindings.warnings);
    }
    if (typeof value === 'string' && CLIP_PATTERN.test(value)) warnings.push(`${key}: uses "clip" instead of "Clypp"`);
  }
  for (const key of Object.keys(messages)) {
    if (!required.has(key)) errors.push(`${key}: not in the source language`);
  }
  if (missingCount) warnings.unshift(`${missingCount} of ${required.size} keys not translated yet`);
  return { errors, warnings };
}

/** Returns the warnings of the source language file */
export function validateSource(source) {
  return Object.entries(source)
    .filter(([, value]) => CLIP_PATTERN.test(value))
    .map(([key]) => `${key}: uses "clip" instead of "Clypp"`);
}
