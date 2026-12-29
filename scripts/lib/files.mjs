import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const NAMESPACES = ['react', 'angular'];
export const SOURCE_LANGUAGE = 'en';
export const BUNDLED_LANGUAGES = ['en', 'de', 'fr'];

/** Reads a JSON file relative to the repo root, or returns the fallback when the file is missing */
export async function readJson(relativePath, fallback) {
  const fullPath = path.resolve(ROOT, relativePath);
  if (fallback !== undefined && !existsSync(fullPath)) return fallback;
  return JSON.parse(await readFile(fullPath, 'utf8'));
}

/** Writes a value as formatted JSON to a path relative to the repo root */
export async function writeJson(relativePath, value) {
  const fullPath = path.resolve(ROOT, relativePath);
  await mkdir(path.dirname(fullPath), { recursive: true });
  await writeFile(fullPath, `${JSON.stringify(value, null, 2)}\n`);
}

/** Returns the repo path of one language file of a namespace */
export function getLocalePath(namespace, language) {
  return `locales/${namespace}/${language}.json`;
}

/** Returns whether a language has a file in a namespace */
export function localeExists(namespace, language) {
  return existsSync(path.resolve(ROOT, getLocalePath(namespace, language)));
}

/** Returns the messages of one language in a namespace, or an empty object when the file is missing */
export function readLocale(namespace, language) {
  return readJson(getLocalePath(namespace, language), {});
}

/** Writes the messages of one language in a namespace */
export function writeLocale(namespace, language, messages) {
  return writeJson(getLocalePath(namespace, language), messages);
}

/** Returns the language configuration with its languages, aliases and regional codes */
export function readLanguageConfig() {
  return readJson('languages.json');
}

/** Returns the codes of every configured language except the source language */
export async function readTargetLanguages() {
  const { languages } = await readLanguageConfig();
  return languages.map((language) => language.code).filter((code) => code !== SOURCE_LANGUAGE);
}

/** Returns the translation state with an entry for every namespace */
export async function readState() {
  const state = await readJson('translation-state.json', {});
  for (const namespace of NAMESPACES) {
    state[namespace] ??= { source: {}, reviewed: {} };
    state[namespace].source ??= {};
    state[namespace].reviewed ??= {};
  }
  return state;
}

/** Writes the translation state */
export function writeState(state) {
  return writeJson('translation-state.json', state);
}

/** Returns the value of a command line option such as --language pl, or true for a flag */
export function readOption(name, args = process.argv.slice(2)) {
  const index = args.indexOf(`--${name}`);
  if (index === -1) return undefined;
  const value = args[index + 1];
  return value === undefined || value.startsWith('--') ? true : value;
}

/** Runs the main function of a script and exits with 1 and the error message when it fails */
export function runScript(main) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
