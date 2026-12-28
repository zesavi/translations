// Usage: node scripts/build-manifest.mjs --version v1.0.3
import { existsSync } from 'node:fs';
import path from 'node:path';
import { BUNDLED_LANGUAGES, NAMESPACES, ROOT, getLocalePath, readLanguageConfig, readOption, writeJson } from './lib/files.mjs';

const RTL_LANGUAGES = new Set(['ar', 'he', 'fa', 'ur']);

/** Returns true when a language has a file in every namespace */
function hasLanguageFiles(code) {
  return NAMESPACES.every((namespace) => existsSync(path.join(ROOT, getLocalePath(namespace, code))));
}

/** Returns the manifest the apps read: the version and every language that has files and is not hidden */
export function buildManifest(config, version, hasFiles = hasLanguageFiles) {
  const languages = config.languages
    .filter((language) => !language.hidden && hasFiles(language.code))
    .map(({ code, name }) => ({ code, name, rtl: RTL_LANGUAGES.has(code.split('-')[0]) }));
  return { version, fallback: 'en', bundled: BUNDLED_LANGUAGES, languages, aliases: config.aliases ?? {} };
}

/** Writes manifest.json for the version given on the command line */
async function main() {
  const version = readOption('version');
  if (typeof version !== 'string') throw new Error('Pass --version <tag>');
  const manifest = buildManifest(await readLanguageConfig(), version);
  await writeJson('manifest.json', manifest);
  console.log(`manifest.json ${version}: ${manifest.languages.map((language) => language.code).join(', ')}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
