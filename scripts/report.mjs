// Usage: node scripts/report.mjs --output report.md [--run-summary translation-summary.md] [--run-url https://...]
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { NAMESPACES, SOURCE_LANGUAGE, localeExists, readLocale, readOption, readTargetLanguages, runScript } from './lib/files.mjs';
import { buildRequiredKeys, hashText } from './lib/keys.mjs';

const MAX_KEYS_PER_LANGUAGE = 40;
const MAX_TEXT_LENGTH = 120;
// GitHub refuses issue bodies over 65536 characters
const MAX_REPORT_LENGTH = 60000;

/** Returns a text shortened and escaped for a Markdown table cell */
function formatCell(text) {
  const shortened = text.length > MAX_TEXT_LENGTH ? `${text.slice(0, MAX_TEXT_LENGTH)}…` : text;
  return shortened.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

/** Returns the missing or empty keys of every started language in one namespace, with their English text */
async function findMissingKeys(namespace, languages) {
  const source = await readLocale(namespace, SOURCE_LANGUAGE);
  const groups = [];
  for (const language of languages) {
    if (!localeExists(namespace, language)) continue;
    const messages = await readLocale(namespace, language);
    const missing = [...buildRequiredKeys(namespace, source, language)]
      .filter(([key]) => typeof messages[key] !== 'string' || messages[key] === '')
      .map(([key, entry]) => ({ key, english: source[entry.sourceKey] ?? '' }));
    if (missing.length) groups.push({ namespace, language, missing });
  }
  return groups;
}

/** Returns the Markdown section of one language, limited to the first keys */
function formatGroup({ namespace, language, missing }) {
  const rows = missing.slice(0, MAX_KEYS_PER_LANGUAGE).map(({ key, english }) => `| \`${formatCell(key)}\` | ${formatCell(english)} |`);
  const hidden = missing.length - rows.length;
  return [
    `### ${namespace} / ${language}: ${missing.length} missing`,
    '',
    '| Key | English |',
    '|---|---|',
    ...rows,
    ...(hidden > 0 ? [`| … | ${hidden} more |`] : []),
    '',
  ];
}

/** Returns the report cut at a line break when it is too long for a GitHub issue */
function limitLength(content) {
  if (content.length <= MAX_REPORT_LENGTH) return content;
  const cut = content.slice(0, content.lastIndexOf('\n', MAX_REPORT_LENGTH));
  return `${cut}\n\n_The report is too long for one issue, so the rest is left out. \`npm run check\` shows how many texts are missing per language._\n`;
}

/** Returns the reviewed keys whose English changed, taken from the run summary */
async function readNeedsReviewLines(summaryPath) {
  if (typeof summaryPath !== 'string' || !existsSync(summaryPath)) return [];
  const summary = await readFile(summaryPath, 'utf8');
  return summary.split('\n').filter((line) => line.includes('reviewed, English changed'));
}

/** Writes the translation report, or an empty file when nothing needs a look */
async function main() {
  const languages = await readTargetLanguages();
  const groups = (await Promise.all(NAMESPACES.map((namespace) => findMissingKeys(namespace, languages)))).flat();
  const reviewLines = await readNeedsReviewLines(readOption('run-summary'));
  const outputPath = readOption('output');
  if (!groups.length && !reviewLines.length) {
    await writeFile(outputPath, '');
    console.log('Nothing needs a look');
    return;
  }
  const total = groups.reduce((sum, group) => sum + group.missing.length, 0);
  const runUrl = readOption('run-url');
  const body = [
    `${total} texts have no translation. The apps show the English text for them until they are filled in, either by a reviewer in \`locales/<namespace>/<language>.json\` or by the next workflow run.`,
    '',
    ...(typeof runUrl === 'string' ? [`Last updated by ${runUrl}`, ''] : []),
    ...(reviewLines.length ? ['## Reviewed texts whose English changed', '', ...reviewLines, ''] : []),
    ...(groups.length ? ['## Missing translations', '', ...groups.flatMap(formatGroup)] : []),
  ];
  const content = body.join('\n');
  // The hash leaves out the run link, so the workflow comments only when the findings change. It covers the full report, also the part that is cut
  const findingsHash = hashText(content.replace(/^Last updated by .*$/m, ''));
  await writeFile(outputPath, `${limitLength(content)}\n<!-- report-hash: ${findingsHash} -->\n`);
  console.log(`${total} missing texts in ${groups.length} files`);
}

runScript(main);
