// Usage: GEMINI_API_KEY=... node scripts/translate-missing.mjs [--language pl,cs | --only-started] [--namespace react] [--force] [--summary file.md]
// Without --language or --only-started it translates every language in languages.json
import { writeFile } from 'node:fs/promises';
import {
  NAMESPACES,
  SOURCE_LANGUAGE,
  localeExists,
  readJson,
  readLocale,
  readOption,
  readState,
  readTargetLanguages,
  runScript,
  writeLocale,
  writeState,
} from './lib/files.mjs';
import { createGeminiFromEnv } from './lib/gemini.mjs';
import { QuotaExceededError } from './lib/http.mjs';
import { buildRequiredKeys, hashText, orderMessages } from './lib/keys.mjs';
import { buildProtectPattern } from './lib/protect.mjs';
import { planLanguage, translateJobs } from './lib/translator.mjs';

const MAX_KEYS_IN_SUMMARY = 30;

/** Returns the languages and namespaces selected on the command line */
async function readSelection() {
  const configured = await readTargetLanguages();
  const languageOption = readOption('language');
  const namespaceOption = readOption('namespace');
  const startedOnly = readOption('only-started') === true;
  const defaultLanguages = startedOnly
    ? configured.filter((language) => NAMESPACES.some((namespace) => localeExists(namespace, language)))
    : configured;
  const languages = typeof languageOption === 'string' ? languageOption.split(',').map((code) => code.trim()) : defaultLanguages;
  const unknown = languages.filter((language) => !configured.includes(language));
  if (unknown.length) throw new Error(`Not in languages.json: ${unknown.join(', ')}`);
  const namespaces = typeof namespaceOption === 'string' ? [namespaceOption] : NAMESPACES;
  return { languages, namespaces, force: readOption('force') === true };
}

/** Plans the work of every selected language in one namespace */
async function planNamespace(namespace, selection, state) {
  const source = await readLocale(namespace, SOURCE_LANGUAGE);
  const { source: sourceHashes, reviewed } = state[namespace];
  const changedKeys = new Set(Object.keys(source).filter((key) => sourceHashes[key] !== hashText(source[key])));
  const plans = [];
  for (const language of selection.languages) {
    const required = buildRequiredKeys(namespace, source, language);
    const messages = await readLocale(namespace, language);
    const plan = planLanguage({ required, messages, reviewed: new Set(reviewed[language] ?? []), changedKeys, force: selection.force });
    plans.push({ namespace, language, required, source, ...plan });
  }
  return plans;
}

const NOTHING_TO_TRANSLATE = { results: new Map(), failedKeys: [], stopError: null, requestErrors: [] };

/** Translates and writes one planned language, keeping what was translated before a stop, and returns its summary row */
async function runPlan(plan, translation, state) {
  const { namespace, language, required, source, jobs, kept } = plan;
  const outcome = jobs.length ? await translateJobs(jobs, language, { source, ...translation }) : NOTHING_TO_TRANSLATE;
  const { results, failedKeys, stopError, requestErrors } = outcome;
  for (const key of failedKeys) delete kept[key];
  await writeLocale(namespace, language, orderMessages(required, { ...kept, ...Object.fromEntries(results) }));
  const reviewed = state[namespace].reviewed[language];
  if (reviewed) state[namespace].reviewed[language] = reviewed.filter((key) => required.has(key));
  console.log(`${namespace}/${language}: ${results.size} translated, ${failedKeys.length} failed`);
  if (requestErrors.length) {
    console.log(`::warning title=${namespace}/${language}::${requestErrors.length} requests failed, first: ${requestErrors[0].message}`);
  }
  return { ...plan, translated: results.size, failedKeys, stopError };
}

/** Runs every plan in order and stops after the plan that hit a stop error, keeping everything translated before it */
async function runPlans(plans, translation, state) {
  const rows = [];
  for (const plan of plans) {
    const row = await runPlan(plan, translation, state);
    rows.push(row);
    if (row.stopError) return { rows, stopError: row.stopError };
  }
  return { rows, stopError: null };
}

/** Stores the hash of every English text as translated */
async function updateSourceHashes(namespaces, state) {
  for (const namespace of namespaces) {
    const source = await readLocale(namespace, SOURCE_LANGUAGE);
    state[namespace].source = Object.fromEntries(Object.entries(source).map(([key, text]) => [key, hashText(text)]));
  }
}

/** Returns the list of keys for the summary, limited in length */
function formatKeys(keys) {
  return keys.slice(0, MAX_KEYS_IN_SUMMARY).join(', ');
}

/** Returns the run summary in Markdown, with the reason when the run stopped early */
function buildSummary(rows, translatorName, stopReason) {
  const lines = ['## Machine translation', ''];
  if (stopReason) lines.push(`**Stopped early, everything translated before the stop is kept:** ${stopReason}`, '');
  const changed = rows.filter((row) => row.translated || row.failedKeys.length || row.flagged.length);
  if (!changed.length) return [...lines, 'Nothing translated.', ''].join('\n');
  lines.push(`Translated with ${translatorName}.`, '', '| Namespace | Language | Translated | Failed |', '|---|---|---|---|');
  lines.push(...changed.map((row) => `| ${row.namespace} | ${row.language} | ${row.translated} | ${row.failedKeys.length} |`), '');
  const details = changed.flatMap((row) => [
    ...(row.failedKeys.length ? [`- **${row.namespace}/${row.language} failed:** ${formatKeys(row.failedKeys)}`] : []),
    ...(row.flagged.length ? [`- **${row.namespace}/${row.language} reviewed, English changed:** ${formatKeys(row.flagged)}`] : []),
  ]);
  if (details.length) lines.push('### Needs a look', '', ...details, '');
  return lines.join('\n');
}

/** Translates new and changed keys into every selected language and updates the state */
async function main() {
  const selection = await readSelection();
  const state = await readState();
  const glossary = await readJson('glossary.json', { doNotTranslate: [] });
  const plans = (await Promise.all(selection.namespaces.map((namespace) => planNamespace(namespace, selection, state))))
    .flat()
    .sort((left, right) => selection.languages.indexOf(left.language) - selection.languages.indexOf(right.language));
  // The API key is only needed when there is something to translate
  const provider = plans.some((plan) => plan.jobs.length) ? createGeminiFromEnv(glossary.doNotTranslate) : null;
  const translation = { provider, pattern: buildProtectPattern(glossary.doNotTranslate) };
  const { rows, stopError } = await runPlans(plans, translation, state);
  // Source hashes stay unchanged after an early stop, so the next run still finds the changed keys
  if (!stopError) await updateSourceHashes(selection.namespaces, state);
  await writeState(state);
  const summaryPath = readOption('summary');
  if (typeof summaryPath === 'string') await writeFile(summaryPath, buildSummary(rows, provider?.name, stopError?.message));
  if (stopError instanceof QuotaExceededError) console.log(`::warning title=Translation stopped::${stopError.message}`);
  // A refused request, such as a wrong key or model, fails the step after the finished translations are written
  else if (stopError) throw stopError;
}

runScript(main);
