// Usage: node scripts/import-app.mjs --react ../fe_react --angular ../frontend
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  APP_FOLDERS,
  APP_LANGUAGES,
  SOURCE_LANGUAGE,
  readLocale,
  readOption,
  readState,
  writeLocale,
  writeState,
} from './lib/files.mjs';
import { mergeAppLanguage } from './lib/appImport.mjs';
import { buildRequiredKeys } from './lib/keys.mjs';

/** Reads one language file of an app checkout, or an empty object when the app has none */
async function readAppLanguage(appRoot, namespace, language) {
  const filePath = path.resolve(appRoot, APP_FOLDERS[namespace], `${language}.json`);
  return existsSync(filePath) ? JSON.parse(await readFile(filePath, 'utf8')) : {};
}

/** Copies English from an app and merges its German and French over the stored files, marking them as reviewed */
async function importNamespace(namespace, appRoot, state) {
  const source = await readAppLanguage(appRoot, namespace, SOURCE_LANGUAGE);
  if (!Object.keys(source).length) throw new Error(`${namespace}: no ${SOURCE_LANGUAGE}.json in ${appRoot}`);
  await writeLocale(namespace, SOURCE_LANGUAGE, source);
  for (const language of APP_LANGUAGES.filter((code) => code !== SOURCE_LANGUAGE)) {
    const { messages, reviewed } = mergeAppLanguage({
      required: buildRequiredKeys(namespace, source, language),
      stored: await readLocale(namespace, language),
      app: await readAppLanguage(appRoot, namespace, language),
      reviewed: state[namespace].reviewed[language],
    });
    await writeLocale(namespace, language, messages);
    state[namespace].reviewed[language] = reviewed;
  }
  console.log(`${namespace}: imported ${Object.keys(source).length} keys from ${appRoot}`);
}

/** Imports the app owned languages of each app checkout given on the command line */
async function main() {
  const roots = { react: readOption('react'), angular: readOption('angular') };
  if (typeof roots.react !== 'string' && typeof roots.angular !== 'string') {
    throw new Error('Pass --react <path> and/or --angular <path>');
  }
  const state = await readState();
  for (const [namespace, appRoot] of Object.entries(roots)) {
    if (typeof appRoot === 'string') await importNamespace(namespace, appRoot, state);
  }
  await writeState(state);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
