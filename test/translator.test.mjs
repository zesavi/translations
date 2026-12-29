import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuotaExceededError, RequestError } from '../scripts/lib/http.mjs';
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
  const { results, failedKeys } = await translateJobs(jobs, 'pl', { source, provider, pattern: buildProtectPattern() });
  assert.deepEqual(provider.calls[0], ['5 files']);
  assert.equal(results.get('files_many'), '{{count}} plików');
  assert.deepEqual(failedKeys, []);
});

test('retries with the placeholder when the provider writes the sample number as a word', async () => {
  const provider = createFakeProvider((text) => text.replace('5', 'pięć').replace('files', 'plików'));
  const required = buildRequiredKeys('react', source, 'pl');
  const jobs = [...required].map(([key, entry]) => ({ key, ...entry })).filter((job) => job.category === 'many');
  const { results, failedKeys } = await translateJobs(jobs, 'pl', { source, provider, pattern: buildProtectPattern() });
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
    pattern: buildProtectPattern(),
  });
  assert.equal(results.size, 0);
  assert.deepEqual(failedKeys, ['greeting']);
});

test('reports a key as failed when the provider translates a placeholder name', async () => {
  const provider = createFakeProvider(() => 'Witaj {{imie}}, masz {{count}} pliki');
  const jobs = [{ key: 'greeting', sourceKey: 'greeting', category: null }];
  const { results, failedKeys } = await translateJobs(jobs, 'pl', {
    source: { greeting: 'Hello {{name}}, you have {{count}} files' },
    provider,
    pattern: buildProtectPattern(),
  });
  assert.equal(results.size, 0);
  assert.deepEqual(failedKeys, ['greeting']);
});

test('keeps a translation whose placeholders are unchanged', async () => {
  const provider = createFakeProvider(() => 'Witaj <span translate="no" class="notranslate">{{name}}</span>');
  const jobs = [{ key: 'greeting', sourceKey: 'greeting', category: null }];
  const { results } = await translateJobs(jobs, 'pl', {
    source: { greeting: 'Hello {{name}}' },
    provider,
    pattern: buildProtectPattern(),
  });
  assert.equal(results.get('greeting'), 'Witaj {{name}}');
});

test('sends texts in batches of the provider size', async () => {
  const provider = createFakeProvider();
  const messages = { first: 'One', second: 'Two', third: 'Three' };
  const jobs = Object.keys(messages).map((key) => ({ key, sourceKey: key, category: null }));
  const { results } = await translateJobs(jobs, 'de', { source: messages, provider, pattern: buildProtectPattern() });
  assert.equal(provider.calls.length, 2);
  assert.equal(results.get('third'), 'THREE');
});

/** Returns a provider that translates one text per request and throws the error for the texts listed */
function createFailingProvider(errorsByText) {
  return {
    batchSize: 1,
    calls: [],
    async translate([text]) {
      this.calls.push(text);
      if (errorsByText[text]) throw errorsByText[text];
      return [text.toUpperCase()];
    },
  };
}

const threeTexts = { first: 'One', second: 'Two', third: 'Three' };
const threeJobs = Object.keys(threeTexts).map((key) => ({ key, sourceKey: key, category: null }));

test('keeps the texts translated before the quota ran out and sends nothing after it', async () => {
  const provider = createFailingProvider({ Two: new QuotaExceededError('used up') });
  const outcome = await translateJobs(threeJobs, 'de', { source: threeTexts, provider, pattern: buildProtectPattern() });
  assert.equal(outcome.results.get('first'), 'ONE');
  assert.deepEqual(outcome.failedKeys, ['second', 'third']);
  assert.ok(outcome.stopError instanceof QuotaExceededError);
  assert.deepEqual(provider.calls, ['One', 'Two']);
});

test('keeps the texts translated before a refused request and stops', async () => {
  const provider = createFailingProvider({ Two: new RequestError('bad key', 403) });
  const outcome = await translateJobs(threeJobs, 'de', { source: threeTexts, provider, pattern: buildProtectPattern() });
  assert.equal(outcome.results.get('first'), 'ONE');
  assert.equal(outcome.stopError.status, 403);
  assert.deepEqual(outcome.failedKeys, ['second', 'third']);
});

test('carries on after a server error and reports the texts of that request as failed', async () => {
  const provider = createFailingProvider({ Two: new RequestError('unavailable', 503) });
  const outcome = await translateJobs(threeJobs, 'de', { source: threeTexts, provider, pattern: buildProtectPattern() });
  assert.equal(outcome.results.get('third'), 'THREE');
  assert.deepEqual(outcome.failedKeys, ['second']);
  assert.equal(outcome.stopError, null);
  assert.equal(outcome.requestErrors.length, 2);
});

test('sends at most the provider concurrency of batches at once', async () => {
  let running = 0;
  let mostRunning = 0;
  const provider = {
    batchSize: 1,
    concurrency: 2,
    async translate(texts) {
      running += 1;
      mostRunning = Math.max(mostRunning, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      return texts;
    },
  };
  const messages = { first: 'One', second: 'Two', third: 'Three', fourth: 'Four' };
  const jobs = Object.keys(messages).map((key) => ({ key, sourceKey: key, category: null }));
  const { results } = await translateJobs(jobs, 'de', { source: messages, provider, pattern: buildProtectPattern() });
  assert.equal(mostRunning, 2);
  assert.equal(results.size, 4);
});

test('sends the texts of a batch with a wrong answer again in small batches', async () => {
  const provider = {
    batchSize: 50,
    calls: [],
    async translate(texts) {
      this.calls.push(texts.length);
      return texts.length > 10 ? texts.map(() => '') : texts;
    },
  };
  const messages = Object.fromEntries(Array.from({ length: 25 }, (_, index) => [`key${index}`, `Text ${index}`]));
  const jobs = Object.keys(messages).map((key) => ({ key, sourceKey: key, category: null }));
  const { results, failedKeys } = await translateJobs(jobs, 'de', { source: messages, provider, pattern: buildProtectPattern() });
  assert.deepEqual(provider.calls, [25, 10, 10, 5]);
  assert.equal(results.size, 25);
  assert.deepEqual(failedKeys, []);
});
