// Usage: GEMINI_API_KEY=... CLYPPAI_API_TOKEN=... node scripts/translate-missing.mjs [--language pl,cs | --only-started] [--namespace react] [--force] [--summary file.md]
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
import { QuotaExceededError, assignProviders, createProvidersFromEnv } from './lib/providers.mjs';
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
  if (!providers.length) throw new Error('Set GEMINI_API_KEY, GOOGLE_TRANSLATE_API_KEY or CLYPPAI_API_TOKEN');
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
  const { results, failedKeys, fallbackCount } = jobs.length
    ? await translateJobs(jobs, language, { source, pattern, ...assignment })
    : { results: new Map(), failedKeys: [], fallbackCount: 0 };
  for (const key of failedKeys) delete kept[key];
  await writeLocale(namespace, language, orderMessages(required, { ...kept, ...Object.fromEntries(results) }));
  const reviewed = state[namespace].reviewed[language];
  if (reviewed) state[namespace].reviewed[language] = reviewed.filter((key) => required.has(key));
  const fallbackNote = fallbackCount ? `, ${fallbackCount} by ${assignment.fallback.provider.name}` : '';
  console.log(`${namespace}/${language}: ${results.size} translated${fallbackNote}, ${failedKeys.length} failed`);
  return { ...plan, translated: results.size, failedKeys, provider: describeProviders(assignment, results.size, fallbackCount) };
}

/** Returns the providers that translated a language, with the number of texts the fallback translated */
function describeProviders(assignment, translated, fallbackCount) {
  if (!assignment) return '';
  const names = translated > fallbackCount ? [assignment.provider.name] : [];
  if (fallbackCount) names.push(`${assignment.fallback.provider.name} (${fallbackCount})`);
  return names.join(', ');
}

/** Returns the run summary in Markdown, with the reason when the run stopped early */
function buildSummary(rows, stopReason) {
  const stopped = stopReason ? `**Stopped early, finished languages are kept:** ${stopReason}\n\n` : '';
  const changed = rows.filter((row) => row.translated || row.failedKeys.length || row.flagged.length);
  if (!changed.length) return `## Machine translation\n\n${stopped}Nothing translated.\n`;
  const table = changed.map((row) => `| ${row.namespace} | ${row.language} | ${row.translated} | ${row.failedKeys.length} | ${row.provider} |`);
  const details = changed.flatMap((row) => [
    ...(row.failedKeys.length ? [`- **${row.namespace}/${row.language} failed:** ${row.failedKeys.slice(0, 30).join(', ')}`] : []),
    ...(row.flagged.length ? [`- **${row.namespace}/${row.language} reviewed, English changed:** ${row.flagged.slice(0, 30).join(', ')}`] : []),
  ]);
  const header = ['## Machine translation', '', '| Namespace | Language | Translated | Failed | Provider |', '|---|---|---|---|---|'];
  return [stopped + header[0], ...header.slice(1), ...table, '', ...(details.length ? ['### Needs a look', '', ...details, ''] : [])].join('\n');
}

/** Translates new and changed keys into every selected language and updates the state */
async function main() {
  const selection = await readSelection();
  const state = await readState();
  const glossary = await readJson('glossary.json', { doNotTranslate: [] });
  const pattern = buildProtectPattern(glossary.doNotTranslate);
  const plans = (await Promise.all(selection.namespaces.map((namespace) => planNamespace(namespace, selection, state))))
    .flat()
    .sort((left, right) => selection.languages.indexOf(left.language) - selection.languages.indexOf(right.language));
  const assignments = await prepareProviders([...new Set(plans.filter((plan) => plan.jobs.length).map((plan) => plan.language))]);
  const { rows, stopError } = await runPlans(plans, assignments, pattern, state);
  // Source hashes stay unchanged after an early stop, so the next run still finds the changed keys
  if (!stopError) await updateSourceHashes(selection.namespaces, state);
  await writeState(state);
  const summaryPath = readOption('summary');
  if (typeof summaryPath === 'string') await writeFile(summaryPath, buildSummary(rows, stopError?.message));
  if (stopError instanceof QuotaExceededError) console.log(`::warning title=Translation stopped::${stopError.message}`);
  else if (stopError) throw stopError;
}

/** Runs every plan in order, language by language, and stops at the first error while keeping the finished ones */
async function runPlans(plans, assignments, pattern, state) {
  const rows = [];
  for (const plan of plans) {
    try {
      rows.push(await runPlan(plan, assignments, pattern, state));
    } catch (error) {
      return { rows, stopError: error };
    }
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

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
