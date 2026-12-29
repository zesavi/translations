# Clypp translations

The UI texts of the Angular app (`frontend`) and the React app (`fe_react`) in every language. This is the only place where texts and translations are edited. The apps keep no translation files: they load the published versions from the `clypp-translations` Google Cloud Storage bucket.

```
locales/angular/<code>.json   Angular texts (ngx-translate), keyed by the German source sentence
locales/react/<code>.json     React texts (i18next), camelCase keys
languages.json                UI languages, aliases for backend codes, optional hidden flag per language
glossary.json                 Terms that are never translated (Clypp, Clypps)
translation-state.json        English hash per key and the keys a person has reviewed
manifest.json                 Written on publish: the version and the languages the apps offer
cors.json                     Browser access rules of the bucket
```

## Adding or changing a text

1. Add or change the key in `locales/<app>/en.json` (and `de.json`, `fr.json` if you write them yourself) in a pull request, and merge it.
2. The **Translate and publish** workflow then:
   1. translates the new and changed keys into every language that already has files, with Gemini
   2. commits the translations
   3. tags a new version (`v1.0.12`), writes `manifest.json`, and uploads that version to the bucket
3. The apps pick up the new version on the next page load. No app pull request or deploy is needed.

To use a new key in app code before it is published, merge it here first. Until then the app shows the key name.

## How translating works

- Only keys that are missing or whose English changed are translated. `--force` retranslates every key that is not reviewed.
- Placeholders (`{{name}}`), HTML tags and the terms in `glossary.json` are wrapped in no-translate markers. The glossary terms are also named in the Gemini prompt.
- Texts go to Gemini in batches of 50, 4 at a time. Texts that fail are sent once more in batches of 10, so one wrong answer does not lose a whole batch.
- A translation whose placeholders differ from the English, or that comes back empty, is not saved after that retry. The apps show English for it, and it is listed in the translation report.
- Plural keys (`_one`, `_other`) get every plural form the language needs, such as `_few` and `_many` for Polish.
- If the run stops in the middle, everything translated until then is still committed, published and uploaded, including the part of the language that was in progress. The next run translates the rest.
  - A used up quota (a rate limit that lasts through every retry) stops the run with a warning.
  - A refused request, such as a wrong key or model, stops the run and marks it failed.
  - A server or network error that lasts through every retry only fails the texts of that request. The run carries on, and those texts are listed in the translation report.

## Starting a language

```
node scripts/sync-languages.mjs ../fe_react/src/core/config/language-names.json
```

This adds every language of the backend list to `languages.json`. Add new codes to the language description in `.github/workflows/translate.yml` too, so they show in the Run workflow form. A push only updates the languages that already have files. To start new languages, run the workflow by hand (Actions, **Translate and publish**, Run workflow):

- **All languages** ticked: translates into every language in `languages.json`, starting the ones that have no files yet.
- **Or only these languages**: a comma separated list such as `ja,tr,zh`.
- **Translate again**: also retranslates texts that already have a translation. Reviewed texts are never changed.

After its first run, every push keeps a language up to date.

A language appears in the apps as soon as it has files for both apps. To take a language out of the apps, add `"hidden": true` to it in `languages.json`.

## Reviewing a language

Fix the wording in `locales/<app>/<code>.json` in a pull request, and add the fixed keys to `reviewed.<code>` of that app in `translation-state.json`. Reviewed keys are never retranslated. When their English changes, the run page and the translation report list them for a new look.

## How the apps load translations

1. The app loads `https://storage.googleapis.com/clypp-translations/manifest.json`, which names the newest version and the offered languages. It is served with `no-cache`.
2. It loads the language file of that exact version, for example `https://storage.googleapis.com/clypp-translations/v1.0.12/locales/react/pl.json`. Files of a version never change and are cached for a year.
3. English, German and French are also downloaded when the app is installed (`npm ci` runs the download), for the offline player, for type checks, and as the fallback when the bucket cannot be reached. `TRANSLATIONS_VERSION=<version> npm run i18n:fetch` downloads an older version.

## Scripts

| Command | What it does |
|---|---|
| `npm run translate` | Translates missing and changed keys. Needs `GEMINI_API_KEY` when there is something to translate. Options: `--language pl,cs`, `--only-started` (languages that have a file), `--namespace react`, `--force`, `--summary file.md` |
| `npm run check` | English, German and French have every key (other languages only report how many are left), no empty values, no unknown placeholders. Warns on "clip" and on missing placeholders |
| `npm run manifest -- --version v1.0.3` | Writes `manifest.json` |
| `node scripts/report.mjs --output report.md` | Writes the translation report |
| `npm test` | Unit tests |

The repository has no dependencies, so no install is needed. Node 20 or later.

## Settings

| Setting | Kind | Used for |
|---|---|---|
| `GEMINI_API_KEY` | secret | Gemini API key of the `clypp-development` project, restricted to the Gemini API |
| `GEMINI_MODEL` | variable | Model, `gemini-2.5-flash` when empty |
| `GEMINI_THINKING_LEVEL` | variable | How much Gemini 3 and later models think before answering, billed as output. `low` when empty |
| `GEMINI_MIN_INTERVAL_MS` | variable | Spaces out requests for the free tier's per minute limit, for example `6000`. Without it, 4 requests run at once |
| `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_SERVICE_ACCOUNT` | variables | Sign in to Google Cloud for the bucket upload |
| `TRANSLATIONS_BUCKET` | variable | Bucket name, `clypp-translations` when empty |
| `TRANSLATION_REPORT_ASSIGNEES` | variable | GitHub user names, comma separated, assigned to new translation reports |

## Translation report

After every run the workflow keeps one open issue labelled `translation-report` with each text that has no translation yet, per language, with its English text, and the reviewed texts whose English changed. It comments on the issue when that list changes, so everyone watching the repository's issues gets an email, and closes it when nothing is left.

## Publishing to the bucket

The workflow uploads every new version to `gs://clypp-translations` in the `clypp-development` project. It signs in with Workload Identity, so no Google key is stored:

- service account `translations-publisher`, with Storage Object Admin on the bucket only
- Workload Identity pool `github` with provider `zesavi-translations`, which trusts only the `main` branch of `zesavi/translations`
- the bucket is publicly readable, and `cors.json` lets every app origin read it (`gcloud storage buckets update gs://clypp-translations --cors-file cors.json`)

The workflow commits and tags with `GITHUB_TOKEN`. Branch protection must let GitHub Actions push to `main` and create tags.
