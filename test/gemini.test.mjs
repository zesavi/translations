import assert from 'node:assert/strict';
import test from 'node:test';
import { createGeminiFromEnv, createGeminiProvider, createRequestSpacer } from '../scripts/lib/gemini.mjs';
import { buildSystemPrompt, describeLanguage, parseTranslations } from '../scripts/lib/prompt.mjs';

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

test('returns empty texts when the answer has a different number of items or is not JSON', () => {
  assert.deepEqual(parseTranslations('{"translations": ["Zapisz"]}', 2), ['', '']);
  assert.deepEqual(parseTranslations(JSON.stringify('["a","b"]'), 2), ['a', 'b']);
  assert.deepEqual(parseTranslations('```json\n{"translations": ["a"]}\n```', 1), ['a']);
  assert.deepEqual(parseTranslations('not json', 1), ['']);
});

test('names the glossary terms in the prompt', () => {
  assert.match(buildSystemPrompt('pl', ['Clypp', 'Clypps']), /Never translate these terms: Clypp, Clypps\./);
  assert.doesNotMatch(buildSystemPrompt('pl'), /Never translate/);
});

test('sends the glossary terms of the environment translator to Gemini', async () => {
  const { requests, restore } = recordRequests({ candidates: [{ content: { parts: [{ text: '{"translations": ["Zapisz"]}' }] } }] });
  try {
    const provider = createGeminiFromEnv(['Clypp'], { GEMINI_API_KEY: 'key', GEMINI_MODEL: 'gemini-3.5-flash' });
    await provider.translate(['Save'], 'pl');
    assert.equal(provider.name, 'Gemini (gemini-3.5-flash)');
    assert.match(JSON.parse(requests[0].init.body).systemInstruction.parts[0].text, /Never translate these terms: Clypp\./);
  } finally {
    restore();
  }
});

test('fails without a Gemini API key', () => {
  assert.throws(() => createGeminiFromEnv([], {}), /GEMINI_API_KEY/);
});

test('keeps parallel requests at least the interval apart', async () => {
  const waitForTurn = createRequestSpacer(30);
  const started = [];
  await Promise.all([1, 2, 3].map(async () => {
    await waitForTurn();
    started.push(Date.now());
  }));
  assert.ok(started[1] - started[0] >= 25);
  assert.ok(started[2] - started[1] >= 25);
});
