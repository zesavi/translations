import { buildRequiredKeys } from './keys.mjs';
import { comparePlaceholders } from './protect.mjs';

const CLIP_PATTERN = /\bclips?\b/i;

/** Returns the warning for a value that says clip instead of Clypp */
function describeClipUse(key) {
  return `${key}: uses "clip" instead of "Clypp"`;
}

/** Returns the errors and warnings of one present value against its source text */
function checkValue(key, value, sourceText, category) {
  if (typeof value !== 'string') return { errors: [`${key}: not a string`], warnings: [] };
  if (value.trim() === '') return { errors: [`${key}: empty`], warnings: [] };
  const { missing, unknown } = comparePlaceholders(sourceText, value, category);
  return {
    errors: unknown.length ? [`${key}: unknown placeholder ${unknown.join(', ')}`] : [],
    warnings: [
      ...(missing.length ? [`${key}: missing placeholder ${missing.join(', ')}`] : []),
      ...(CLIP_PATTERN.test(value) ? [describeClipUse(key)] : []),
    ],
  };
}

/** Returns the errors and warnings of one language file against the source messages, with missing keys as one warning when allowMissing is set */
export function validateLanguage({ namespace, language, source, messages, allowMissing = false }) {
  const required = buildRequiredKeys(namespace, source, language);
  const errors = [];
  const warnings = [];
  let missingCount = 0;
  for (const [key, { sourceKey, category }] of required) {
    if (messages[key] === undefined) {
      if (allowMissing) missingCount += 1;
      else errors.push(`${key}: missing`);
      continue;
    }
    const findings = checkValue(key, messages[key], source[sourceKey], category);
    errors.push(...findings.errors);
    warnings.push(...findings.warnings);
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
    .map(([key]) => describeClipUse(key));
}
