// Usage: DEEPL_API_KEY=... node scripts/translate-missing.mjs [--language pl,cs | --only-started] [--namespace react] [--force] [--summary file.md]
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  NAMESPACES,
  ROOT,
  SOURCE_LANGUAGE,
  getLocalePath,
  readJson,
  readLocale,
  readOption,
  readState,
  readTargetLanguages,
  writeLocale,
  writeState,
} from './lib/files.mjs';
import { buildRequiredKeys, hashText, orderMessages } from './lib/keys.mjs';
import { buildProtectPattern } from './lib/protect.mjs';
import { assignProviders, createProvidersFromEnv } from './lib/providers.mjs';
import { planLanguage, translateJobs } from './lib/translator.mjs';

/** Returns the configured languages that already have a file in at least one namespace */
function findStartedLanguages(configured) {
  return configured.filter((language) =>
    NAMESPACES.some((namespace) => existsSync(path.join(ROOT, getLocalePath(namespace, language))))
  );
}

/** Returns the languages and namespaces selected on the command line */
async function readSelection() {
  const configured = await readTargetLanguages();
  const languageOption = readOption('language');
  const namespaceOption = readOption('namespace');
  const defaultLanguages = readOption('only-started') === true ? findStartedLanguages(configured) : configured;
  const languages = typeof languageOption === 'string' ? languageOption.split(',').map((code) => code.trim()) : defaultLanguages;
  const unknown = languages.filter((language) => !configured.includes(language));
  if (unknown.length) throw new Error(`Not in languages.json: ${unknown.join(', ')}`);
  const namespaces = typeof namespaceOption === 'string' ? [namespaceOption] : NAMESPACES;
  return { languages, namespaces, force: readOption('force') === true };
}

/** Returns the providers assigned to the languages that have work, and fails when one is unsupported */
async function prepareProviders(languages) {
  if (!languages.length) return new Map();
  const providers = createProvidersFromEnv();
  if (!providers.length) throw new Error('Set DEEPL_API_KEY or GOOGLE_TRANSLATE_API_KEY');
  const { assignments, unsupported } = await assignProviders(providers, languages);
  if (unsupported.length) throw new Error(`No provider supports: ${unsupported.join(', ')}`);
  return assignments;
}

/** Plans the work of every selected language in one namespace */
async function planNamespace(namespace, selection, state) {
  const source = await readLocale(namespace, SOURCE_LANGUAGE);
  const namespaceState = state[namespace];
  const changedKeys = new Set(Object.keys(source).filter((key) => namespaceState.source[key] !== hashText(source[key])));
  const plans = [];
  for (const language of selection.languages) {
    const required = buildRequiredKeys(namespace, source, language);
    const reviewed = new Set(namespaceState.reviewed[language] ?? []);
    const messages = await readLocale(namespace, language);
    const plan = planLanguage({ required, messages, reviewed, changedKeys, force: selection.force });
    plans.push({ namespace, language, required, source, ...plan });
  }
  return plans;
}

/** Translates and writes one planned language and returns its summary row */
async function runPlan(plan, assignments, pattern, state) {
  const { namespace, language, required, source, jobs, kept } = plan;
  const assignment = assignments.get(language);
  const { results, failedKeys } = jobs.length
    ? await translateJobs(jobs, language, { source, pattern, ...assignment })
    : { results: new Map(), failedKeys: [] };
  for (const key of failedKeys) delete kept[key];
  await writeLocale(namespace, language, orderMessages(required, { ...kept, ...Object.fromEntries(results) }));
  const reviewed = state[namespace].reviewed[language];
  if (reviewed) state[namespace].reviewed[language] = reviewed.filter((key) => required.has(key));
  console.log(`${namespace}/${language}: ${results.size} translated, ${failedKeys.length} failed`);
  return { ...plan, translated: results.size, failedKeys, provider: assignment?.provider.name ?? '' };
}

/** Returns the pull request summary of a run in Markdown */
function buildSummary(rows) {
  const changed = rows.filter((row) => row.translated || row.failedKeys.length || row.flagged.length);
  if (!changed.length) return '## Machine translation\n\nNothing to translate.\n';
  const table = changed.map((row) => `| ${row.namespace} | ${row.language} | ${row.translated} | ${row.failedKeys.length} | ${row.provider} |`);
  const details = changed.flatMap((row) => [
    ...(row.failedKeys.length ? [`- **${row.namespace}/${row.language} failed:** ${row.failedKeys.slice(0, 30).join(', ')}`] : []),
    ...(row.flagged.length ? [`- **${row.namespace}/${row.language} reviewed, English changed:** ${row.flagged.slice(0, 30).join(', ')}`] : []),
  ]);
  const header = ['## Machine translation', '', '| Namespace | Language | Translated | Failed | Provider |', '|---|---|---|---|---|'];
  return [...header, ...table, '', ...(details.length ? ['### Needs a look', '', ...details, ''] : [])].join('\n');
}

/** Translates new and changed keys into every selected language and updates the state */
async function main() {
  const selection = await readSelection();
  const state = await readState();
  const glossary = await readJson('glossary.json', { doNotTranslate: [] });
  const pattern = buildProtectPattern(glossary.doNotTranslate);
  const plans = (await Promise.all(selection.namespaces.map((namespace) => planNamespace(namespace, selection, state)))).flat();
  const assignments = await prepareProviders([...new Set(plans.filter((plan) => plan.jobs.length).map((plan) => plan.language))]);
  const rows = [];
  for (const plan of plans) rows.push(await runPlan(plan, assignments, pattern, state));
  for (const namespace of selection.namespaces) {
    const source = await readLocale(namespace, SOURCE_LANGUAGE);
    state[namespace].source = Object.fromEntries(Object.entries(source).map(([key, text]) => [key, hashText(text)]));
  }
  await writeState(state);
  const summaryPath = readOption('summary');
  if (typeof summaryPath === 'string') await writeFile(summaryPath, buildSummary(rows));
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
