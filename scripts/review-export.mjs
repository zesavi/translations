// Usage: node scripts/review-export.mjs --language pl [--only-machine]
import ExcelJS from 'exceljs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { NAMESPACES, ROOT, SOURCE_LANGUAGE, readLocale, readOption, readState } from './lib/files.mjs';
import { buildRequiredKeys } from './lib/keys.mjs';

const REVIEW_COLUMNS = [
  { header: 'Key', key: 'key', width: 40 },
  { header: 'English', key: 'english', width: 60 },
  { header: 'German', key: 'german', width: 60 },
  { header: 'Translation', key: 'translation', width: 60 },
  { header: 'Status', key: 'status', width: 12 },
  { header: 'Approved (x)', key: 'approved', width: 14 },
];

/** Adds one sheet with the keys of a namespace for a language to the workbook */
async function addNamespaceSheet(workbook, namespace, language, onlyMachine, state) {
  const source = await readLocale(namespace, SOURCE_LANGUAGE);
  const german = await readLocale(namespace, 'de');
  const messages = await readLocale(namespace, language);
  const reviewed = new Set(state[namespace].reviewed[language] ?? []);
  const sheet = workbook.addWorksheet(namespace);
  sheet.columns = REVIEW_COLUMNS;
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  for (const [key, { sourceKey }] of buildRequiredKeys(namespace, source, language)) {
    const status = reviewed.has(key) ? 'reviewed' : 'machine';
    if (onlyMachine && status === 'reviewed') continue;
    sheet.addRow({ key, english: source[sourceKey], german: german[key] ?? german[sourceKey] ?? '', translation: messages[key] ?? '', status });
  }
  sheet.getColumn('translation').alignment = { wrapText: true };
  return sheet.rowCount - 1;
}

/** Writes review/<language>.xlsx with one sheet per namespace */
async function main() {
  const language = readOption('language');
  if (typeof language !== 'string' || language === SOURCE_LANGUAGE) throw new Error('Pass --language <code>');
  const state = await readState();
  const workbook = new ExcelJS.Workbook();
  const onlyMachine = readOption('only-machine') === true;
  for (const namespace of NAMESPACES) {
    const rows = await addNamespaceSheet(workbook, namespace, language, onlyMachine, state);
    console.log(`${namespace}: ${rows} rows`);
  }
  const outputPath = path.join(ROOT, 'review', `${language}.xlsx`);
  await mkdir(path.dirname(outputPath), { recursive: true });
  await workbook.xlsx.writeFile(outputPath);
  console.log(`Saved ${path.relative(ROOT, outputPath)}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
