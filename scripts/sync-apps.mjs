// Usage: node scripts/sync-apps.mjs --react ../fe_react --angular ../frontend
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { APP_FOLDERS, ROOT, getLocalePath, readLanguageConfig, readOption } from './lib/files.mjs';

const LANGUAGE_FILE = /^[a-z]{2,3}(-[A-Za-z]+)?\.json$/;
const RTL_LANGUAGES = new Set(['ar', 'he', 'fa', 'ur']);

/** Returns a short hash of the shipped language files of every namespace, used by the apps to refresh cached files */
async function hashLanguageFiles(codes) {
  const hash = createHash('sha1');
  for (const namespace of Object.keys(APP_FOLDERS)) {
    for (const code of codes) hash.update(await readFile(path.join(ROOT, getLocalePath(namespace, code))));
  }
  return hash.digest('hex').slice(0, 10);
}

/** Returns true when a language has a file in every namespace */
function hasLanguageFiles(code) {
  return Object.keys(APP_FOLDERS).every((namespace) => existsSync(path.join(ROOT, getLocalePath(namespace, code))));
}

/** Returns the language list the apps read: every language that has files and is not hidden */
async function buildAppLanguageConfig(config) {
  const languages = config.languages
    .filter((language) => !language.hidden && hasLanguageFiles(language.code))
    .map(({ code, name }) => ({ code, name, rtl: RTL_LANGUAGES.has(code.split('-')[0]) }));
  const version = await hashLanguageFiles(languages.map((language) => language.code));
  return { version, fallback: 'en', languages, aliases: config.aliases ?? {} };
}

/** Copies the shipped language files of a namespace into an app folder and removes language files no longer shipped */
async function syncNamespace(namespace, appRoot, appConfig) {
  const targetFolder = path.resolve(appRoot, APP_FOLDERS[namespace]);
  await mkdir(targetFolder, { recursive: true });
  const codes = new Set(appConfig.languages.map((language) => language.code));
  for (const code of codes) {
    await copyFile(path.join(ROOT, getLocalePath(namespace, code)), path.join(targetFolder, `${code}.json`));
  }
  const stale = (await readdir(targetFolder)).filter(
    (file) => LANGUAGE_FILE.test(file) && !codes.has(file.slice(0, -'.json'.length))
  );
  for (const file of stale) await rm(path.join(targetFolder, file));
  await writeFile(path.join(targetFolder, 'languages.json'), `${JSON.stringify(appConfig, null, 2)}\n`);
  console.log(`${namespace}: ${codes.size} languages copied, ${stale.length} removed`);
}

/** Copies the translations of each namespace into the app checkouts given on the command line */
async function main() {
  const appConfig = await buildAppLanguageConfig(await readLanguageConfig());
  const roots = { react: readOption('react'), angular: readOption('angular') };
  if (typeof roots.react !== 'string' && typeof roots.angular !== 'string') {
    throw new Error('Pass --react <path> and/or --angular <path>');
  }
  for (const [namespace, appRoot] of Object.entries(roots)) {
    if (typeof appRoot === 'string') await syncNamespace(namespace, appRoot, appConfig);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
