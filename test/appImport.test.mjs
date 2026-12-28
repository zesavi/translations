import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeAppLanguage } from '../scripts/lib/appImport.mjs';
import { buildRequiredKeys } from '../scripts/lib/keys.mjs';

const source = { save: 'Save', files: '{{count}} file', files_other: '{{count}} files', gone: 'Gone' };

test('takes app values over stored ones and keeps stored machine translations the app lacks', () => {
  const required = buildRequiredKeys('react', source, 'fr');
  const stored = { save: 'Sauver', files_many: '{{count}} de fichiers', removed: 'Old' };
  const app = { save: 'Enregistrer', files: '{{count}} fichier', files_other: '{{count}} fichiers', gone: '' };
  const { messages, reviewed } = mergeAppLanguage({ required, stored, app });
  assert.deepEqual(messages, {
    save: 'Enregistrer',
    files: '{{count}} fichier',
    files_other: '{{count}} fichiers',
    files_many: '{{count}} de fichiers',
  });
  assert.deepEqual(reviewed, ['files', 'files_other', 'save']);
});

test('keeps earlier reviewed keys that still exist', () => {
  const required = buildRequiredKeys('react', source, 'de');
  const { reviewed } = mergeAppLanguage({ required, stored: { gone: 'Weg' }, app: {}, reviewed: ['gone', 'removed'] });
  assert.deepEqual(reviewed, ['gone']);
});
