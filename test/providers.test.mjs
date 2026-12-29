import assert from 'node:assert/strict';
import test from 'node:test';
import { createClyppAiProvider } from '../scripts/lib/clyppai.mjs';
import { createGeminiProvider } from '../scripts/lib/gemini.mjs';
import { describeLanguage, parseTranslations } from '../scripts/lib/llmPrompt.mjs';
import { assignProviders } from '../scripts/lib/providers.mjs';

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

test('sends Gemini translations with the key header and reads the JSON answer', async () => {
  const { requests, restore } = recordRequests({
    candidates: [{ content: { parts: [{ text: '{"translations": ["Zapisz"]}' }] } }],
  });
  try {
    const texts = await createGeminiProvider('key', { model: 'test-model' }).translate(['Save'], 'pl');
    assert.deepEqual(texts, ['Zapisz']);
    assert.equal(requests[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent');
    assert.equal(requests[0].init.headers['x-goog-api-key'], 'key');
    const body = JSON.parse(requests[0].init.body);
    assert.match(body.systemInstruction.parts[0].text, /into Polish/);
    assert.equal(body.generationConfig.responseMimeType, 'application/json');
  } finally {
    restore();
  }
});

test('returns empty Gemini texts when the answer has no candidates', async () => {
  const { restore } = recordRequests({ promptFeedback: { blockReason: 'OTHER' } });
  try {
    assert.deepEqual(await createGeminiProvider('key').translate(['Save', 'Cancel'], 'pl'), ['', '']);
  } finally {
    restore();
  }
});

test('asks Gemini 3 and later models to think little and skips thought parts', async () => {
  const { requests, restore } = recordRequests({
    candidates: [{ content: { parts: [{ text: 'plan', thought: true }, { text: '{"translations": ["Zapisz"]}' }] } }],
  });
  try {
    const texts = await createGeminiProvider('key', { model: 'gemini-3.5-flash' }).translate(['Save'], 'pl');
    assert.deepEqual(texts, ['Zapisz']);
    assert.deepEqual(JSON.parse(requests[0].init.body).generationConfig.thinkingConfig, { thinkingLevel: 'low' });
  } finally {
    restore();
  }
});

test('sends no thinking setting to Gemini 2 models', async () => {
  const { requests, restore } = recordRequests({ candidates: [{ content: { parts: [{ text: '{"translations": ["Zapisz"]}' }] } }] });
  try {
    await createGeminiProvider('key', { model: 'gemini-2.5-flash' }).translate(['Save'], 'pl');
    assert.equal(JSON.parse(requests[0].init.body).generationConfig.thinkingConfig, undefined);
  } finally {
    restore();
  }
});

test('names regional languages for the model', () => {
  assert.equal(describeLanguage('pt'), 'European Portuguese');
  assert.equal(describeLanguage('nl'), 'Dutch');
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
  assert.deepEqual(parseTranslations('{"translations": ["Zapisz"]}', 2), ['', '']);
  assert.deepEqual(parseTranslations(JSON.stringify('["a","b"]'), 2), ['a', 'b']);
  assert.deepEqual(parseTranslations('not json', 1), ['']);
});

test('assigns the next supporting provider as fallback', async () => {
  const mainProvider = { listTargets: async () => new Set(['PL']), resolveTarget: (language, targets) => (targets.has(language.toUpperCase()) ? language.toUpperCase() : null) };
  const clyppai = createClyppAiProvider('secret');
  const { assignments, unsupported } = await assignProviders([mainProvider, clyppai], ['pl', 'bs']);
  assert.deepEqual(unsupported, []);
  assert.equal(assignments.get('pl').target, 'PL');
  assert.equal(assignments.get('pl').fallback.provider, clyppai);
  assert.equal(assignments.get('bs').provider, clyppai);
  assert.equal(assignments.get('bs').fallback, null);
});
