const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 6;

export class QuotaExceededError extends Error {}

export class RequestError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** Returns whether the server refused a request outright, such as for a wrong key or model, so retrying other texts cannot help */
export function isRefusedRequest(error) {
  return error instanceof RequestError && error.status >= 400 && error.status < 500;
}

/** Waits for the given number of milliseconds */
export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Sends a request and retries network errors, rate limits and server errors with a growing delay */
export async function fetchWithRetry(url, init, attempt = 1) {
  const host = new URL(url).host;
  const isLastAttempt = attempt >= MAX_ATTEMPTS;
  const response = await fetch(url, init).catch((error) => {
    if (isLastAttempt) throw new RequestError(`Request to ${host} failed: ${error.message}`, 0);
    return null;
  });
  if (response?.ok) return response;
  // A rate limit that outlasts every retry counts as a used up quota, which stops the run
  if (response?.status === 429 && isLastAttempt) {
    throw new QuotaExceededError(`The ${host} rate limit or daily quota is used up: ${await response.text()}`);
  }
  if (response && (!RETRY_STATUSES.has(response.status) || isLastAttempt)) {
    throw new RequestError(`Request to ${host} failed with ${response.status}: ${await response.text()}`, response.status);
  }
  const retryAfterSeconds = Number(response?.headers.get('retry-after')) || 2 ** attempt;
  await sleep(retryAfterSeconds * 1000);
  return fetchWithRetry(url, init, attempt + 1);
}
