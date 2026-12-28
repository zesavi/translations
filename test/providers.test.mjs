import assert from 'node:assert/strict';
import test from 'node:test';
import { createDeeplProvider } from '../scripts/lib/providers.mjs';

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
