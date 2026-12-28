import assert from 'node:assert/strict';
import test from 'node:test';
import { parseClyppAiTranslations, createClyppAiProvider } from '../scripts/lib/clyppai.mjs';
import { assignProviders, createDeeplProvider } from '../scripts/lib/providers.mjs';

/** Replaces fetch with a recorder that answers every request with the given JSON */
function recordRequests(answer) {
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url, init });
    return new Response(JSON.stringify(answer), { status: 200 });
  };
  return { requests, restore: () => (globalThis.fetch = originalFetch) };
}

test('lists DeepL targets without a request body type', async () => {
  const { requests, restore } = recordRequests([{ language: 'PL' }]);
  try {
    const targets = await createDeeplProvider('key:fx').listTargets();
    assert.ok(targets.has('PL'));
    assert.equal(requests[0].init.headers['Content-Type'], undefined);
    assert.ok(requests[0].url.startsWith('https://api-free.deepl.com/'));
  } finally {
    restore();
  }
});

test('sends DeepL translations as JSON', async () => {
  const { requests, restore } = recordRequests({ translations: [{ text: 'Zapisz' }] });
  try {
    const texts = await createDeeplProvider('key').translate(['Save'], 'PL');
    assert.deepEqual(texts, ['Zapisz']);
    assert.equal(requests[0].init.headers['Content-Type'], 'application/json');
    assert.equal(JSON.parse(requests[0].init.body).target_lang, 'PL');
  } finally {
    restore();
  }
});

test('sends ClyppAI lite translations as a PATCH with the token and reads the JSON answer', async () => {
  const answer = '```json\n{"translations": ["Zapisz", "Anuluj"]}\n```';
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    requests.push({ url, init });
    return new Response(answer, { status: 200 });
  };
  try {
    const texts = await createClyppAiProvider('secret', 'https://example.test/api/').translate(['Save', 'Cancel'], 'pl');
    assert.deepEqual(texts, ['Zapisz', 'Anuluj']);
    assert.equal(requests[0].url, 'https://example.test/api/user/clyppai/?lite');
    assert.equal(requests[0].init.method, 'PATCH');
    assert.equal(requests[0].init.headers.Authorization, 'Token secret');
    assert.match(JSON.parse(requests[0].init.body).system, /into Polish/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('returns empty ClyppAI texts when the answer has a different number of items', () => {
  assert.deepEqual(parseClyppAiTranslations('{"translations": ["Zapisz"]}', 2), ['', '']);
  assert.deepEqual(parseClyppAiTranslations(JSON.stringify('["a","b"]'), 2), ['a', 'b']);
});

test('assigns the next supporting provider as fallback', async () => {
  const deepl = { listTargets: async () => new Set(['PL']), resolveTarget: (language, targets) => (targets.has(language.toUpperCase()) ? language.toUpperCase() : null) };
  const clyppai = createClyppAiProvider('secret');
  const { assignments, unsupported } = await assignProviders([deepl, clyppai], ['pl', 'bs']);
  assert.deepEqual(unsupported, []);
  assert.equal(assignments.get('pl').target, 'PL');
  assert.equal(assignments.get('pl').fallback.provider, clyppai);
  assert.equal(assignments.get('bs').provider, clyppai);
  assert.equal(assignments.get('bs').fallback, null);
});
