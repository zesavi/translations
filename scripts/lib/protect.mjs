const NO_TRANSLATE_OPEN = '<span translate="no" class="notranslate">';
const NO_TRANSLATE_SPAN = /<span[^>]*translate="no"[^>]*>(.*?)<\/span>/gs;
const ENTITIES = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#x27;': "'", '&nbsp;': ' ' };
const SEPARATORS = "[.,\\s\\u00a0\\u202f']?";

/** Returns the pattern that matches placeholders, HTML tags, line breaks and the glossary terms */
export function buildProtectPattern(terms = []) {
  const escapedTerms = [...terms]
    .sort((first, second) => second.length - first.length)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const termPattern = escapedTerms.length ? `|\\b(?:${escapedTerms.join('|')})\\b` : '';
  return new RegExp(`\\{\\{[^}]+\\}\\}|<\\/?[a-zA-Z][^>]*>|\\n${termPattern}`, 'g');
}

/** Returns a text with HTML special characters escaped */
function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Returns a text with HTML entities decoded */
function unescapeHtml(text) {
  return text
    .replace(/&lt;|&gt;|&quot;|&#39;|&#x27;|&nbsp;/g, (entity) => ENTITIES[entity])
    .replace(/&amp;/g, '&');
}

/** Wraps the protected parts of a text in no-translate spans and escapes the rest as HTML */
export function protectText(text, pattern) {
  let protectedText = '';
  let lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    protectedText += escapeHtml(text.slice(lastIndex, match.index));
    protectedText += `${NO_TRANSLATE_OPEN}${escapeHtml(match[0])}</span>`;
    lastIndex = match.index + match[0].length;
  }
  return protectedText + escapeHtml(text.slice(lastIndex));
}

/** Removes the no-translate spans from a translated text and decodes its HTML entities */
export function restoreText(translatedHtml) {
  return unescapeHtml(translatedHtml.replace(NO_TRANSLATE_SPAN, '$1'));
}

/** Returns the placeholders of a text */
function listPlaceholders(text) {
  return new Set(text.match(/\{\{[^}]+\}\}/g) ?? []);
}

/** Returns the source placeholders a translation lacks and the placeholders it adds, where plural forms may leave out the count */
export function comparePlaceholders(sourceText, translation, category = null) {
  const allowed = listPlaceholders(sourceText);
  const actual = listPlaceholders(translation);
  const missing = [...allowed].filter((placeholder) => !actual.has(placeholder) && !(category && placeholder === '{{count}}'));
  const unknown = [...actual].filter((placeholder) => !allowed.has(placeholder));
  return { missing, unknown };
}

/** Replaces the single occurrence of the sample count with the count placeholder, or returns null */
export function restoreSampleCount(text, sampleCount) {
  const digits = String(sampleCount).replace(/\B(?=(\d{3})+(?!\d))/g, '|').split('|');
  const pattern = new RegExp(`(?<![\\d.,])${digits.join(SEPARATORS)}(?![.,]?\\d)`, 'g');
  const matches = text.match(pattern) ?? [];
  if (matches.length !== 1) return null;
  return text.replace(pattern, '{{count}}');
}
