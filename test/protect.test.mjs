import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildProtectPattern, protectText, restoreSampleCount, restoreText } from '../scripts/lib/protect.mjs';

const pattern = buildProtectPattern(['Clypp', 'Clypps']);

test('wraps placeholders, glossary terms and tags in no-translate spans', () => {
  const protectedText = protectText('Delete {{count}} Clypps & <b>keep</b>', pattern);
  assert.equal(
    protectedText,
    'Delete <span translate="no" class="notranslate">{{count}}</span> ' +
      '<span translate="no" class="notranslate">Clypps</span> &amp; ' +
      '<span translate="no" class="notranslate">&lt;b&gt;</span>keep' +
      '<span translate="no" class="notranslate">&lt;/b&gt;</span>'
  );
});

test('restores the original text after a round trip', () => {
  const original = 'Save {{name}} in Clypp <i>now</i> & a < b';
  assert.equal(restoreText(protectText(original, pattern)), original);
});

test('restores spans that the provider returns with changed attributes', () => {
  assert.equal(restoreText('Löschen <span class="notranslate" translate="no">{{count}}</span> Clypps'), 'Löschen {{count}} Clypps');
});

test('puts the count placeholder back in place of the sample number', () => {
  assert.equal(restoreSampleCount('Usunięto 5 plików', 5), 'Usunięto {{count}} plików');
  assert.equal(restoreSampleCount('1 000 000 fichiers', 1000000), '{{count}} fichiers');
  assert.equal(restoreSampleCount('5 von 5', 5), null);
  assert.equal(restoreSampleCount('fünf Dateien', 5), null);
});
