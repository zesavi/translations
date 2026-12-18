// Usage: node scripts/sync-apps.mjs --react ../fe_react --angular ../frontend
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, getLocalePath, readLanguageConfig, readOption } from './lib/files.mjs';

const TARGETS = {
  react: 'src/i18n/locales',
  angular: 'src/assets/i18n',
};
const LANGUAGE_FILE = /^[a-z]{2,3}(-[A-Za-z]+)?\.json$/;
const RTL_LANGUAGES = new Set(['ar', 'he', 'fa', 'ur']);

/** Returns a short hash of the enabled language files of every namespace, used by the apps to refresh cached files */
async function hashLanguageFiles(codes) {
  const hash = createHash('sha1');
  for (const namespace of Object.keys(TARGETS)) {
    for (const code of codes) hash.update(await readFile(path.join(ROOT, getLocalePath(namespace, code))));
  }
  return hash.digest('hex').slice(0, 10);
}

/** Returns the language list the apps read, with only the enabled languages */
async function buildAppLanguageConfig(config) {
  const languages = config.languages
    .filter((language) => language.enabled)
    .map(({ code, name }) => ({ code, name, rtl: RTL_LANGUAGES.has(code.split('-')[0]) }));
  const version = await hashLanguageFiles(languages.map((language) => language.code));
  return { version, fallback: 'en', languages, aliases: config.aliases ?? {} };
}

/** Copies the enabled language files of a namespace into an app folder and removes language files no longer enabled */
async function syncNamespace(namespace, appRoot, appConfig) {
  const targetFolder = path.resolve(appRoot, TARGETS[namespace]);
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
