import { findSampleCount } from './keys.mjs';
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
async function translateBatches(prepared, { provider, target, pattern }) {
  const results = new Map();
  const failed = [];
  for (let start = 0; start < prepared.length; start += provider.batchSize) {
    const batch = prepared.slice(start, start + provider.batchSize);
    const translated = await provider.translate(batch.map((job) => protectText(job.text, pattern)), target);
    batch.forEach((job, index) => {
      const text = finishJob(job, translated[index]);
      if (text === null) failed.push(job);
      else results.set(job.key, text);
    });
  }
  return { results, failed };
}

/** Translates the jobs of one language and returns the translations by key and the keys that failed */
export async function translateJobs(jobs, language, { source, ...options }) {
  const prepared = jobs.map((job) => prepareJob(job, language, source[job.sourceKey], true));
  const first = await translateBatches(prepared, options);
  const retry = first.failed.filter((job) => job.sampleCount !== undefined);
  const retryJobs = retry.map(({ sampleCount, ...job }) => prepareJob(job, language, job.sourceText, false));
  const second = await translateBatches(retryJobs, options);
  const results = new Map([...first.results, ...second.results]);
  const failedKeys = [...first.failed.filter((job) => job.sampleCount === undefined), ...second.failed].map(
    (job) => job.key
  );
  return { results, failedKeys };
}
