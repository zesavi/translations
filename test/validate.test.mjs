import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateLanguage } from '../scripts/lib/validate.mjs';

const source = { save: 'Save', greet: 'Hello {{name}}', files: '{{count}} file', files_other: '{{count}} files' };

test('passes a complete language file', () => {
  const messages = { save: 'Speichern', greet: 'Hallo {{name}}', files: '{{count}} Datei', files_other: '{{count}} Dateien' };
  assert.deepEqual(validateLanguage({ namespace: 'react', language: 'de', source, messages }), { errors: [], warnings: [] });
});

test('reports missing, empty, stale and unknown placeholder entries', () => {
  const messages = { save: '', greet: 'Hallo {{user}}', files: '{{count}} Datei', stale: 'x' };
  const { errors, warnings } = validateLanguage({ namespace: 'react', language: 'de', source, messages });
  assert.deepEqual(errors, [
    'save: empty',
    'greet: unknown placeholder {{user}}',
    'files_other: missing',
    'stale: not in the source language',
  ]);
  assert.deepEqual(warnings, ['greet: missing placeholder {{name}}']);
});

test('warns when a value uses clip instead of Clypp', () => {
  const messages = { save: 'Clip speichern', greet: 'Hallo {{name}}', files: '{{count}} Datei', files_other: '{{count}} Dateien' };
  const { warnings } = validateLanguage({ namespace: 'react', language: 'de', source, messages });
  assert.deepEqual(warnings, ['save: uses "clip" instead of "Clypp"']);
});

test('counts missing keys as one warning when missing keys are allowed', () => {
  const messages = { save: 'Speichern', greet: 'Hallo {{user}}' };
  const { errors, warnings } = validateLanguage({ namespace: 'react', language: 'de', source, messages, allowMissing: true });
  assert.deepEqual(errors, ['greet: unknown placeholder {{user}}']);
  assert.deepEqual(warnings, ['2 of 4 keys not translated yet', 'greet: missing placeholder {{name}}']);
});
