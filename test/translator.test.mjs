import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuotaExceededError } from '../scripts/lib/http.mjs';
import { buildRequiredKeys } from '../scripts/lib/keys.mjs';
import { buildProtectPattern } from '../scripts/lib/protect.mjs';
import { planLanguage, translateJobs } from '../scripts/lib/translator.mjs';

const source = {
  save: 'Save',
  files: '{{count}} file',
  files_other: '{{count}} files',
};

/** Returns a fake provider that applies a transform to each text */
function createFakeProvider(transform = (text) => text.toUpperCase()) {
  const calls = [];
  return {
    calls,
    batchSize: 2,
    async translate(texts) {
      calls.push(texts);
      return texts.map(transform);
    },
  };
}

test('plans missing keys and changed machine keys, and flags changed reviewed keys', () => {
  const required = buildRequiredKeys('react', source, 'de');
  const plan = planLanguage({
    required,
    messages: { save: 'Speichern', files: '{{count}} Datei', stale: 'x' },
    reviewed: new Set(['files']),
    changedKeys: new Set(['save', 'files']),
  });
  assert.deepEqual(plan.jobs.map((job) => job.key), ['save', 'files_other']);
  assert.deepEqual(plan.flagged, ['files']);
  assert.deepEqual(Object.keys(plan.kept), ['save', 'files']);
});

test('translates plural forms with a sample number and puts the placeholder back', async () => {
  const provider = createFakeProvider((text) => text.replace('files', 'plików'));
  const required = buildRequiredKeys('react', source, 'pl');
  const jobs = [...required].map(([key, entry]) => ({ key, ...entry })).filter((job) => job.category === 'many');
  const { results, failedKeys } = await translateJobs(jobs, 'pl', { source, provider, target: 'PL', pattern: buildProtectPattern() });
  assert.deepEqual(provider.calls[0], ['5 files']);
  assert.equal(results.get('files_many'), '{{count}} plików');
  assert.deepEqual(failedKeys, []);
});

test('retries with the placeholder when the provider writes the sample number as a word', async () => {
  const provider = createFakeProvider((text) => text.replace('5', 'pięć').replace('files', 'plików'));
  const required = buildRequiredKeys('react', source, 'pl');
  const jobs = [...required].map(([key, entry]) => ({ key, ...entry })).filter((job) => job.category === 'many');
  const { results, failedKeys } = await translateJobs(jobs, 'pl', { source, provider, target: 'PL', pattern: buildProtectPattern() });
  assert.equal(provider.calls.length, 2);
  assert.equal(results.get('files_many'), '{{count}} plików');
  assert.deepEqual(failedKeys, []);
});

test('reports a key as failed when the provider drops a placeholder', async () => {
  const provider = createFakeProvider(() => 'Speichern');
  const jobs = [{ key: 'greeting', sourceKey: 'greeting', category: null }];
  const { results, failedKeys } = await translateJobs(jobs, 'de', {
    source: { greeting: 'Hello {{name}}' },
    provider,
    target: 'DE',
    pattern: buildProtectPattern(),
  });
  assert.equal(results.size, 0);
  assert.deepEqual(failedKeys, ['greeting']);
});

test('sends texts in batches of the provider size', async () => {
  const provider = createFakeProvider();
  const messages = { first: 'One', second: 'Two', third: 'Three' };
  const jobs = Object.keys(messages).map((key) => ({ key, sourceKey: key, category: null }));
  const { results } = await translateJobs(jobs, 'de', { source: messages, provider, target: 'DE', pattern: buildProtectPattern() });
  assert.equal(provider.calls.length, 2);
  assert.equal(results.get('third'), 'THREE');
});

test('sends keys the main provider gets wrong to the fallback provider', async () => {
  const provider = createFakeProvider(() => '');
  const fallbackProvider = createFakeProvider((text) => text.replace('Save', 'Zapisz'));
  const jobs = [{ key: 'save', sourceKey: 'save' }];
  const options = { source, provider, target: 'PL', pattern: buildProtectPattern() };
  const result = await translateJobs(jobs, 'pl', { ...options, fallback: { provider: fallbackProvider, target: 'pl' } });
  assert.equal(result.results.get('save'), 'Zapisz');
  assert.equal(result.fallbackCount, 1);
  assert.deepEqual(result.failedKeys, []);
});

test('moves the remaining keys to the fallback provider once the allowance is used up', async () => {
  const provider = { batchSize: 1, calls: 0, async translate() { this.calls += 1; throw new QuotaExceededError('used up'); } };
  const fallbackProvider = createFakeProvider((text) => text.replace('Save', 'SAVE'));
  const jobs = [{ key: 'save', sourceKey: 'save' }, { key: 'files_other', sourceKey: 'files_other' }];
  const options = { source, provider, target: 'PL', pattern: buildProtectPattern() };
  const result = await translateJobs(jobs, 'pl', { ...options, fallback: { provider: fallbackProvider, target: 'pl' } });
  assert.equal(provider.calls, 1);
  assert.equal(result.results.get('save'), 'SAVE');
  assert.equal(result.fallbackCount, 2);
});

test('stops with the quota error when there is no fallback provider', async () => {
  const provider = { batchSize: 1, async translate() { throw new QuotaExceededError('used up'); } };
  const options = { source, provider, target: 'PL', pattern: buildProtectPattern() };
  await assert.rejects(translateJobs([{ key: 'save', sourceKey: 'save' }], 'pl', options), QuotaExceededError);
});
