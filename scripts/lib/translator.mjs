import { QuotaExceededError, isRefusedRequest } from './http.mjs';
import { findSampleCount } from './keys.mjs';
import { comparePlaceholders, protectText, restoreSampleCount, restoreText } from './protect.mjs';

const RETRY_BATCH_SIZE = 10;

/** Returns the keys of one language to translate, the reviewed keys whose source changed, and the messages to keep */
export function planLanguage({ required, messages, reviewed, changedKeys, force = false }) {
  const jobs = [];
  const flagged = [];
  const kept = {};
  for (const [key, entry] of required) {
    const exists = typeof messages[key] === 'string' && messages[key] !== '';
    const sourceChanged = changedKeys.has(entry.sourceKey);
    if (exists) kept[key] = messages[key];
    if (exists && reviewed.has(key)) {
      if (sourceChanged) flagged.push(key);
      continue;
    }
    if (!exists || sourceChanged || force) jobs.push({ key, ...entry });
  }
  return { jobs, flagged, kept };
}

/** Returns the job with the text to send, where plural forms use a sample number in place of the count when useSample is set */
function prepareJob(job, language, useSample) {
  const usesCount = useSample && job.category && job.sourceText.includes('{{count}}');
  const sampleCount = usesCount ? findSampleCount(language, job.category) : null;
  if (sampleCount === null) return { ...job, sampleCount: null, text: job.sourceText };
  return { ...job, sampleCount, text: job.sourceText.replaceAll('{{count}}', String(sampleCount)) };
}

/** Returns the final translation of a job, or null when it is empty or its placeholders do not match the source */
function finishJob(job, translatedHtml) {
  const restored = restoreText(translatedHtml).trim();
  const text = job.sampleCount === null ? restored : restoreSampleCount(restored, job.sampleCount);
  if (!text) return null;
  const { missing, unknown } = comparePlaceholders(job.sourceText, text, job.category);
  return missing.length || unknown.length ? null : text;
}

/** Runs the worker on every item with at most the limit in flight, and throws the first error once the running ones end */
async function runWithConcurrency(items, limit, worker) {
  let nextIndex = 0;
  let firstError = null;
  const runQueue = async () => {
    while (!firstError && nextIndex < items.length) {
      const item = items[nextIndex];
      nextIndex += 1;
      await worker(item).catch((error) => {
        firstError ??= error;
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, runQueue));
  if (firstError) throw firstError;
}

/** Returns whether an error means no further request can succeed, so the run stops after saving what is done */
function isStopError(error) {
  return error instanceof QuotaExceededError || isRefusedRequest(error);
}

/** Translates prepared jobs in batches and returns the translations, the failed jobs, the error that stopped the batches and the failed requests */
async function translateBatches(prepared, language, { provider, pattern, batchSize = provider.batchSize }) {
  const batches = [];
  for (let start = 0; start < prepared.length; start += batchSize) batches.push(prepared.slice(start, start + batchSize));
  const outcome = { results: new Map(), failed: [], stopError: null, requestErrors: [] };
  await runWithConcurrency(batches, provider.concurrency ?? 1, async (batch) => {
    if (outcome.stopError) {
      outcome.failed.push(...batch);
      return;
    }
    try {
      const translated = await provider.translate(batch.map((job) => protectText(job.text, pattern)), language);
      batch.forEach((job, index) => {
        const text = finishJob(job, translated[index] ?? '');
        if (text === null) outcome.failed.push(job);
        else outcome.results.set(job.key, text);
      });
    } catch (error) {
      if (isStopError(error)) outcome.stopError ??= error;
      else outcome.requestErrors.push(error);
      outcome.failed.push(...batch);
    }
  });
  return outcome;
}

/** Translates the jobs of one language and returns the translations, the failed keys, the error that stopped the run and the failed requests */
export async function translateJobs(jobs, language, { source, provider, pattern }) {
  const prepared = jobs.map((job) => prepareJob({ ...job, sourceText: source[job.sourceKey] }, language, true));
  const first = await translateBatches(prepared, language, { provider, pattern });
  // Failed texts are sent again in small batches, so one wrong answer loses few texts, and plural forms with the placeholder instead of a sample number
  const retries = first.stopError ? [] : first.failed.map((job) => prepareJob(job, language, false));
  const second = await translateBatches(retries, language, { provider, pattern, batchSize: RETRY_BATCH_SIZE });
  return {
    results: new Map([...first.results, ...second.results]),
    failedKeys: (first.stopError ? first.failed : second.failed).map((job) => job.key),
    stopError: first.stopError ?? second.stopError,
    requestErrors: [...first.requestErrors, ...second.requestErrors],
  };
}
