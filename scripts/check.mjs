// Usage: node scripts/check.mjs [--summary file.md]
import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { NAMESPACES, ROOT, SOURCE_LANGUAGE, readLanguageConfig, readLocale, readOption, readTargetLanguages } from './lib/files.mjs';
import { validateLanguage, validateSource } from './lib/validate.mjs';

const MAX_LINES_PER_FILE = 20;

/** Returns the language files of a namespace that are not in languages.json */
async function findUnlistedFiles(namespace, languages) {
  const files = await readdir(path.join(ROOT, 'locales', namespace)).catch(() => []);
  const listed = new Set([SOURCE_LANGUAGE, ...languages]);
  return files.filter((file) => file.endsWith('.json') && !listed.has(file.slice(0, -'.json'.length)));
}

/** Returns the error and warning sections of one namespace, where only enabled languages fail on missing keys */
async function checkNamespace(namespace, languages, enabledLanguages) {
  const source = await readLocale(namespace, SOURCE_LANGUAGE);
  const sections = [];
  const sourceWarnings = validateSource(source);
  if (sourceWarnings.length) sections.push({ title: `${namespace}/${SOURCE_LANGUAGE}`, errors: [], warnings: sourceWarnings });
  for (const language of languages) {
    const messages = await readLocale(namespace, language);
    const allowMissing = !enabledLanguages.has(language);
    const { errors, warnings } = validateLanguage({ namespace, language, source, messages, allowMissing });
    if (errors.length || warnings.length) sections.push({ title: `${namespace}/${language}`, errors, warnings });
  }
  const unlisted = await findUnlistedFiles(namespace, languages);
  if (unlisted.length) sections.push({ title: namespace, errors: unlisted.map((file) => `${file}: not in languages.json`), warnings: [] });
  return sections;
}

/** Returns the lines of one section, limited per file */
function formatSection({ title, errors, warnings }) {
  const lines = [...errors.map((line) => `  error   ${line}`), ...warnings.map((line) => `  warning ${line}`)];
  const hidden = lines.length - MAX_LINES_PER_FILE;
  const shown = lines.slice(0, MAX_LINES_PER_FILE);
  return [`${title}: ${errors.length} errors, ${warnings.length} warnings`, ...shown, ...(hidden > 0 ? [`  ... ${hidden} more`] : [])];
}

/** Checks every language file against the source language and exits with 1 when there are errors */
async function main() {
  const languages = await readTargetLanguages();
  const { languages: configured } = await readLanguageConfig();
  const enabledLanguages = new Set(configured.filter((language) => language.enabled).map((language) => language.code));
  const sections = (
    await Promise.all(NAMESPACES.map((namespace) => checkNamespace(namespace, languages, enabledLanguages)))
  ).flat();
  const errorCount = sections.reduce((total, section) => total + section.errors.length, 0);
  const output = sections.flatMap(formatSection);
  const result = errorCount ? `Check failed with ${errorCount} errors` : 'Check passed';
  console.log([...output, result].join('\n'));
  const summaryPath = readOption('summary');
  if (typeof summaryPath === 'string') {
    await writeFile(summaryPath, `## Check\n\n${result}\n\n\`\`\`\n${output.join('\n') || 'No findings'}\n\`\`\`\n`);
  }
  if (errorCount) process.exit(1);
}

main();
