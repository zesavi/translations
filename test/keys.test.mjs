import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildRequiredKeys, findSampleCount, getPluralCategories, orderMessages } from '../scripts/lib/keys.mjs';

const source = {
  save: 'Save',
  resultsFound: '{{count}} result found',
  resultsFound_other: '{{count}} results found',
  filesDeleted_one: 'One file deleted',
  filesDeleted_other: '{{count}} files deleted',
};

test('lists every plural category a language needs', () => {
  assert.deepEqual(getPluralCategories('pl'), ['one', 'few', 'many', 'other']);
  assert.deepEqual(getPluralCategories('ja'), ['other']);
});

test('finds a sample count for each plural category', () => {
  assert.equal(findSampleCount('pl', 'few'), 2);
  assert.equal(findSampleCount('pl', 'many'), 5);
  assert.equal(findSampleCount('pl', 'one'), 1);
  assert.equal(findSampleCount('fr', 'many'), 1000000);
});

test('keeps plain keys and adds the plural forms of the language', () => {
  const required = buildRequiredKeys('react', source, 'pl');
  assert.deepEqual([...required.keys()], [
    'save',
    'resultsFound',
    'resultsFound_few',
    'resultsFound_many',
    'resultsFound_other',
    'filesDeleted_one',
    'filesDeleted_few',
    'filesDeleted_many',
    'filesDeleted_other',
  ]);
  assert.deepEqual(required.get('resultsFound_few'), { sourceKey: 'resultsFound_other', category: 'few' });
});

test('translates the one form of Russian from the plural text when the English singular has no count', () => {
  const required = buildRequiredKeys('react', source, 'ru');
  assert.equal(required.get('filesDeleted_one').sourceKey, 'filesDeleted_other');
  assert.equal(buildRequiredKeys('react', source, 'de').get('filesDeleted_one').sourceKey, 'filesDeleted_one');
});

test('treats suffixed keys of the angular namespace as plain keys', () => {
  const required = buildRequiredKeys('angular', source, 'pl');
  assert.deepEqual([...required.keys()], Object.keys(source));
});

test('orders messages like the required keys and drops stale keys', () => {
  const required = buildRequiredKeys('angular', { first: 'A', second: 'B' }, 'de');
  assert.deepEqual(Object.keys(orderMessages(required, { stale: 'X', second: 'b', first: 'a' })), ['first', 'second']);
});
