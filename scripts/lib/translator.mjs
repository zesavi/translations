import { findSampleCount } from './keys.mjs';
import { QuotaExceededError } from './http.mjs';
import { listPlaceholders, protectText, restoreSampleCount, restoreText } from './protect.mjs';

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

/** Returns the text sent for a job, with the count replaced by a sample number for plural categories */
function prepareJob(job, language, sourceText, useSample) {
  const sampleCount = useSample && job.category ? findSampleCount(language, job.category) : null;
  if (sampleCount === null || !sourceText.includes('{{count}}')) return { ...job, sourceText, text: sourceText };
  return { ...job, sourceText, sampleCount, text: sourceText.replaceAll('{{count}}', String(sampleCount)) };
}

/** Returns the final translation of a job, or null when its placeholders do not match the source */
function finishJob(job, translatedHtml) {
  const restored = restoreText(translatedHtml).trim();
  const text = job.sampleCount === undefined ? restored : restoreSampleCount(restored, job.sampleCount);
  if (text === null || text === '') return null;
  const expected = listPlaceholders(job.sourceText).filter((placeholder) => !job.category || placeholder !== '{{count}}');
  const actual = new Set(listPlaceholders(text));
  const allowed = new Set(listPlaceholders(job.sourceText));
  if (expected.some((placeholder) => !actual.has(placeholder))) return null;
  if ([...actual].some((placeholder) => !allowed.has(placeholder))) return null;
  return text;
}

/** Translates prepared jobs in batches and returns the translations and the jobs that failed */
async function translateBatches(prepared, { provider, target, pattern, canFallBack = false }) {
  const results = new Map();
  const failed = [];
  for (let start = 0; start < prepared.length; start += provider.batchSize) {
    const batch = prepared.slice(start, start + provider.batchSize);
    if (provider.exhausted) {
      failed.push(...batch);
      continue;
    }
    try {
      const translated = await provider.translate(batch.map((job) => protectText(job.text, pattern)), target);
      batch.forEach((job, index) => {
        const text = finishJob(job, translated[index] ?? '');
        if (text === null) failed.push(job);
        else results.set(job.key, text);
      });
    } catch (error) {
      if (!(error instanceof QuotaExceededError) || !canFallBack) throw error;
      // Every later batch and language skips the provider once its allowance is used up
      provider.exhausted = true;
      failed.push(...batch);
    }
  }
  return { results, failed };
}

/** Translates jobs with one provider, retrying plural forms with the placeholder, and returns the translations and failed jobs */
async function translateWithProvider(jobs, language, options) {
  const prepared = jobs.map(({ sampleCount, ...job }) => prepareJob(job, language, job.sourceText, true));
  const first = await translateBatches(prepared, options);
  const retry = first.failed.filter((job) => job.sampleCount !== undefined && !options.provider.exhausted);
  const retryJobs = retry.map(({ sampleCount, ...job }) => prepareJob(job, language, job.sourceText, false));
  const second = await translateBatches(retryJobs, options);
  const failed = [...first.failed.filter((job) => !retry.includes(job)), ...second.failed];
  return { results: new Map([...first.results, ...second.results]), failed };
}

/** Translates the jobs of one language, sends failed ones to the fallback provider, and returns the translations and failed keys */
export async function translateJobs(jobs, language, { source, fallback, ...options }) {
  const withSource = jobs.map((job) => ({ ...job, sourceText: source[job.sourceKey] }));
  const primary = await translateWithProvider(withSource, language, { ...options, canFallBack: Boolean(fallback) });
  const secondary = fallback && primary.failed.length
    ? await translateWithProvider(primary.failed, language, { ...fallback, pattern: options.pattern })
    : { results: new Map(), failed: primary.failed };
  return {
    results: new Map([...primary.results, ...secondary.results]),
    failedKeys: secondary.failed.map((job) => job.key),
    fallbackCount: secondary.results.size,
  };
}
