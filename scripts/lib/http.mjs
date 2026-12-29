const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 6;

export class QuotaExceededError extends Error {}

/** Waits for the given number of milliseconds */
export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Sends a request and retries rate limited or failed responses with a growing delay */
export async function fetchWithRetry(url, init, attempt = 1) {
  const response = await fetch(url, init);
  if (response.ok) return response;
  const host = new URL(url).host;
  // A rate limit that outlasts every retry counts as a used up quota, which stops the run
  if (response.status === 429 && attempt >= MAX_ATTEMPTS) {
    throw new QuotaExceededError(`The ${host} rate limit or daily quota is used up: ${await response.text()}`);
  }
  if (!RETRY_STATUSES.has(response.status) || attempt >= MAX_ATTEMPTS) {
    throw new Error(`Request to ${host} failed with ${response.status}: ${await response.text()}`);
  }
  const retryAfterSeconds = Number(response.headers.get('retry-after')) || 2 ** attempt;
  await sleep(retryAfterSeconds * 1000);
  return fetchWithRetry(url, init, attempt + 1);
}
