import assert from 'node:assert/strict';
import test from 'node:test';
import { buildManifest } from '../scripts/build-manifest.mjs';

const config = {
  languages: [
    { code: 'en', name: 'English' },
    { code: 'pl', name: 'Polski' },
    { code: 'ar', name: 'العربية' },
    { code: 'es', name: 'Español' },
    { code: 'it', name: 'Italiano', hidden: true },
  ],
  aliases: { cmn: 'zh' },
};

test('lists languages that have files and are not hidden', () => {
  const withFiles = new Set(['en', 'pl', 'ar', 'it']);
  const manifest = buildManifest(config, 'v1.0.3', (code) => withFiles.has(code));
  assert.equal(manifest.version, 'v1.0.3');
  assert.deepEqual(manifest.bundled, ['en', 'de', 'fr']);
  assert.deepEqual(manifest.languages, [
    { code: 'en', name: 'English', rtl: false },
    { code: 'pl', name: 'Polski', rtl: false },
    { code: 'ar', name: 'العربية', rtl: true },
  ]);
  assert.deepEqual(manifest.aliases, { cmn: 'zh' });
});
