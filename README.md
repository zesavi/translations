# Clypp translations

The UI text of the Angular app (`frontend`) and the React app (`fe_react`) in every language. This is the only place where texts and translations are edited. The apps keep no translation files: they load the published versions from the `clypp-translations` Google Cloud Storage bucket.

```
locales/angular/<code>.json   Angular texts (ngx-translate), keyed by the German source sentence
locales/react/<code>.json     React texts (i18next), camelCase keys
languages.json                UI languages, aliases for backend codes, optional hidden flag per language
manifest.json                 Written on publish: the version and the languages the apps offer
glossary.json                 Terms that are never translated (Clypp, Clypps)
translation-state.json        English hash per key and the keys a person has reviewed
```

## Adding or changing a text

1. Add or change the key in `locales/<app>/en.json` (and `de.json`, `fr.json` if you write them yourself) in a pull request, and merge it.
2. The **Translate and publish** workflow:
   1. translates the new and changed keys into every language that already has files, with Gemini
   2. commits the translations
   3. tags a new version (`v1.0.12`), writes `manifest.json`, and uploads that version to the `clypp-translations` bucket
3. The apps pick up the new version on the next page load, usually within minutes. No app pull request or deploy is needed.

Reviewed translations are never overwritten. When their English changes, the run page lists them under "Needs a look".

To use a new key in app code before it is published, merge it here first. Until then the app shows the key name.

## How the apps load translations

1. The app loads `https://storage.googleapis.com/clypp-translations/manifest.json`, which names the newest version and the offered languages.
2. It loads the language file of that exact version, for example `https://storage.googleapis.com/clypp-translations/v1.0.12/locales/react/pl.json`. Files of a version never change, so browsers cache them.
3. English, German and French are also downloaded when the app is installed or built (`npm ci` runs the download), for the offline player, for type checks, and as the fallback when the bucket cannot be reached.

## Starting a language

```
node scripts/sync-languages.mjs ../fe_react/src/core/config/language-names.json
```

This adds every language of the backend list to `languages.json`. Add new codes to the language description in `.github/workflows/translate.yml` too, so they show in the Run workflow form. A language is translated once a manual run names it: Actions, **Translate and publish**, Run workflow, language `es,it,pl`. After that, every run keeps it up to date.

A language appears in the apps as soon as it has files for both apps. Review happens afterwards, with the language already visible. To take a language out of the apps, add `"hidden": true` to it in `languages.json`.

## Reviewing a language

```
npm run review:export -- --language pl [--only-machine]   # writes review/pl.xlsx
npm run review:import -- review/pl.xlsx
```

Edit the Translation column, or put `x` in Approved (x). Importing writes the edits and marks those rows as reviewed.

## Scripts

| Command | What it does |
|---|---|
| `npm run check` | English, German and French have every key (other languages only report how many are left, the apps show English for those), no empty values, no unknown placeholders. Warns on "clip" and on missing placeholders |
| `npm run translate` | Translates missing and changed keys. Needs `GEMINI_API_KEY` or `GOOGLE_TRANSLATE_API_KEY`, and optionally `CLYPPAI_API_TOKEN` as fallback. Options: `--language pl,cs`, `--only-started` (languages that have a file), `--namespace react`, `--force` |
| `npm run manifest -- --version v1.0.3` | Writes `manifest.json` |
| `npm test` | Unit tests |

## Repository secrets

| Secret | Used for |
|---|---|
| `GEMINI_API_KEY` | Translating. A Gemini API key from Google AI Studio, from the company Google Cloud project |
| `GOOGLE_TRANSLATE_API_KEY` | Translating with Google Cloud Translation, used when there is no Gemini key or as Gemini's fallback |
| `CLYPPAI_API_TOKEN` | Optional. Token of the Clypp account whose ClyppAI lite translates what Gemini gets wrong and what is left once the Gemini quota is used up |

Repository variables: `GEMINI_MODEL` picks the model (`gemini-2.5-flash` when empty), `GEMINI_THINKING_LEVEL` sets how much Gemini 3 and later models think before answering (`low` when empty, billed as output), `GEMINI_MIN_INTERVAL_MS` spaces out requests for the free tier's per minute limit (for example `6000`), and `CLYPPAI_API_URL` sets the Clypp backend (`https://clypp.app/api` when empty). Providers are tried in the order Gemini, Google Cloud Translation, ClyppAI lite: each language uses the first one that has a key and the next one as its fallback. A rate limit that lasts through every retry counts as a used up quota, so the fallback takes over or the run stops and keeps the finished languages. The run summary shows how many texts the fallback translated.

## Translation report

After every run the workflow keeps one open issue labelled `translation-report` with each text that has no translation yet, per language, with its English text, and the reviewed texts whose English changed. It comments on the issue when that list changes, so everyone watching the repository's issues gets an email, and closes it when nothing is left. Set the repository variable `TRANSLATION_REPORT_ASSIGNEES` (GitHub user names, comma separated) to assign new reports. `node scripts/report.mjs --output report.md` writes the same report locally.

The workflow commits and tags with `GITHUB_TOKEN`, and uploads to the bucket with Workload Identity (repository variables `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_SERVICE_ACCOUNT`, see [docs/BUCKET_SETUP.md](docs/BUCKET_SETUP.md)). Branch protection must let GitHub Actions push to the branch and create tags.
