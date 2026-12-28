const QUOTA_STATUS = 456;
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);

export class QuotaExceededError extends Error {}
const MAX_ATTEMPTS = 6;

/** Sends a request and retries rate limited or failed responses with a growing delay */
export async function fetchWithRetry(url, init, attempt = 1) {
  const response = await fetch(url, init);
  if (response.ok) return response;
  if (response.status === QUOTA_STATUS) {
    throw new QuotaExceededError(`The ${new URL(url).host} character allowance is used up: ${await response.text()}`);
  }
  // A rate limit that outlasts every retry is treated as a used up allowance, so the fallback provider takes over
  if (response.status === 429 && attempt >= MAX_ATTEMPTS) {
    throw new QuotaExceededError(`The ${new URL(url).host} rate limit or daily quota is used up: ${await response.text()}`);
  }
  if (!RETRY_STATUSES.has(response.status) || attempt >= MAX_ATTEMPTS) {
    throw new Error(`Request to ${new URL(url).host} failed with ${response.status}: ${await response.text()}`);
  }
  const retryAfterSeconds = Number(response.headers.get('retry-after')) || 2 ** attempt;
  await new Promise((resolve) => setTimeout(resolve, retryAfterSeconds * 1000));
  return fetchWithRetry(url, init, attempt + 1);
}
