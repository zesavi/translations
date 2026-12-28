// Usage: node scripts/sync-languages.mjs <language-names.json>
//    or: CLYPP_API_URL=https://clypp.app/api CLYPP_TOKEN=<token> node scripts/sync-languages.mjs
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, readLanguageConfig } from './lib/files.mjs';

/** Returns the backend language codes from a file or from the languages endpoint */
async function loadBackendCodes(filePath) {
  if (filePath) return Object.keys(JSON.parse(await readFile(filePath, 'utf8')));
  const { CLYPP_API_URL: apiUrl, CLYPP_TOKEN: token } = process.env;
  if (!apiUrl || !token) throw new Error('Pass a language-names.json path or set CLYPP_API_URL and CLYPP_TOKEN');
  const response = await fetch(`${apiUrl.replace(/\/$/, '')}/user/videos/languages/`, {
    headers: { Authorization: `Token ${token}` },
  });
  if (!response.ok) throw new Error(`Request failed with status ${response.status}`);
  return (await response.json()).map(([code]) => code);
}

/** Returns the UI language a backend code maps to: alias, then regional code, then base language */
export function deriveUiLanguage(code, config) {
  const base = code.split('-')[0];
  if (config.aliases?.[code]) return config.aliases[code];
  if (config.aliases?.[base]) return config.aliases[base];
  if (config.regional?.includes(code)) return code;
  return base;
}

/** Returns languages.json as text with one line per language */
export function formatLanguageConfig(config) {
  const languageLines = config.languages.map((language) => {
    const fields = Object.entries(language).map(([field, value]) => `${JSON.stringify(field)}: ${JSON.stringify(value)}`);
    return `    { ${fields.join(', ')} }`;
  });
  const rest = JSON.stringify({ ...config, languages: undefined }, null, 2)
    .slice(1)
    .replace(/\[\n\s*("[^"\n]*"(?:,\n\s*"[^"\n]*")*)\n\s*\]/g, (_, items) => `[${items.replace(/,\n\s*/g, ', ')}]`);
  return `{\n  "languages": [\n${languageLines.join(',\n')}\n  ],${rest}\n`;
}

/** Adds every UI language of the backend list that languages.json lacks, disabled until reviewed */
async function main() {
  const config = await readLanguageConfig();
  const codes = await loadBackendCodes(process.argv[2]);
  const known = new Set(config.languages.map((language) => language.code));
  const added = [...new Set(codes.map((code) => deriveUiLanguage(code, config)))].filter((code) => !known.has(code));
  for (const code of added.sort()) {
    const name = new Intl.DisplayNames([code], { type: 'language' }).of(code);
    config.languages.push({ code, name: name.charAt(0).toLocaleUpperCase(code) + name.slice(1), enabled: false });
  }
  await writeFile(path.join(ROOT, 'languages.json'), formatLanguageConfig(config));
  console.log(added.length ? `Added ${added.join(', ')}` : 'No new languages');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
