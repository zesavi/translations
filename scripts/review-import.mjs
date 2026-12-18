// Usage: node scripts/review-import.mjs review/pl.xlsx
import ExcelJS from 'exceljs';
import path from 'node:path';
import { NAMESPACES, readLocale, readState, writeLocale, writeState } from './lib/files.mjs';

/** Returns the plain text of a cell, including rich text cells */
function readCellText(cell) {
  const value = cell.value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'object' && Array.isArray(value.richText)) return value.richText.map((part) => part.text).join('');
  return String(value);
}

/** Applies the edited or approved rows of one sheet and returns how many keys were marked reviewed */
async function importSheet(sheet, namespace, language, state) {
  const messages = await readLocale(namespace, language);
  const reviewed = new Set(state[namespace].reviewed[language] ?? []);
  let count = 0;
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const key = readCellText(row.getCell(1)).trim();
    const translation = readCellText(row.getCell(4)).trim();
    const approved = readCellText(row.getCell(6)).trim().toLowerCase() === 'x';
    if (!key || !(key in messages) || !translation) return;
    if (translation === messages[key] && !approved) return;
    messages[key] = translation;
    reviewed.add(key);
    count += 1;
  });
  await writeLocale(namespace, language, messages);
  state[namespace].reviewed[language] = [...reviewed].sort();
  return count;
}

/** Writes the edited and approved translations of a review workbook back and marks them reviewed */
async function main() {
  const filePath = process.argv[2];
  if (!filePath) throw new Error('Pass the path of a review workbook');
  const language = path.basename(filePath, '.xlsx');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  const state = await readState();
  for (const namespace of NAMESPACES) {
    const sheet = workbook.getWorksheet(namespace);
    if (!sheet) continue;
    console.log(`${namespace}/${language}: ${await importSheet(sheet, namespace, language, state)} keys reviewed`);
  }
  await writeState(state);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
