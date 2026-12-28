# Plan: UI in every profile language, translations kept in one shared place

## Context
- The profile lets users pick any language from `GET user/videos/languages/` (about 43 codes, about 35 base languages). Both apps still squash that choice to en, de or fr:
  - Angular: `frontend/src/app/app.component.ts:311-317` and the header switcher at `shared/header/header.component.ts:33-45`
  - React: `API_TO_I18N_LANGUAGE_MAP` in `fe_react/src/i18n/config.ts:21-33`
- Translations are hand-maintained in two places with different formats:
  - Angular: `src/assets/i18n/{en,de,fr}.json`, about 2,260 flat keys. The keys are German sentences. Edited with BabelEdit. All languages are bundled in `app.component.ts:10-12,57-59`.
  - React: `src/i18n/locales/{en,de,fr}.ts`, about 2,620 flat camelCase keys. Statically imported in `config.ts:5-7`.
- **Research result:** no library turns a UI into all languages by itself. The standard setup is:
  - one source of translation files
  - a machine translation (MT) step that fills missing languages
  - a review step
  - each app loading only the active language at runtime
- **Decisions (confirmed):**
  - A shared Git repo holds JSON per language, and a DeepL script fills gaps.
  - Humans review the output afterwards.
  - The Angular and React keys stay as they are, in separate namespaces.
  - Right-to-left layout comes in phase 2.
- **Outcome:** a user whose profile language is Polish sees the Angular and React UI in Polish. Adding or fixing a string means editing one repo, and a script translates new keys into every language.

## 1. New shared repo `translations`
```
translations/
├── locales/
│   ├── angular/{en,de,fr,pl,…}.json   // existing Angular files, keys unchanged
│   └── react/{en,de,fr,pl,…}.json     // React en.ts/de.ts/fr.ts converted to JSON
├── glossary.csv                        // DeepL glossary, Clypp never translated, never "clip"
├── languages.json                      // supported UI languages, synced from user/videos/languages/
├── translation-state.json              // per language/key: source hash, origin (mt | reviewed)
└── scripts/
    ├── translate-missing.mjs
    ├── check.mjs
    └── review-export.mjs / review-import.mjs
```
- **Consumption:** both apps depend on it through a pinned git tag (`"@clypp/translations": "github:zesavi/translations#v1.x"`). No registry is needed.
  - A `prebuild`/`prestart` copy step puts the namespace's JSON into each app's served folder: `fe_react/public/locales/` and `frontend/src/assets/i18n/`.
  - The copied files are generated, so they go in `.gitignore`.
- **`languages.json`:** reuse the existing generator `fe_react/scripts/languages/sync-language-names.mjs`. UI languages are the unique base languages, with exceptions `pt-BR` and `zh` (`cmn` maps to `zh`), the same as in `src/i18n/lean-content/index.ts:18-26`.

### Scripts
- **`translate-missing.mjs`** (DeepL API, key in env or CI secret):
  - **What it translates:**
    - For each language and namespace, it translates keys that are missing, or whose English source hash changed and whose origin is `mt`.
    - It never overwrites `reviewed` strings. A source change on a reviewed string flags it for re-review.
  - **Source text:** English is the source. German (`de`) is passed as `context`, which matters for Angular because its keys are German.
  - **Placeholders:** `{{var}}` is wrapped in `<x>` tags (`tag_handling: xml`, `ignore_tags: x`) so it survives translation unchanged.
  - **Glossary:** `glossary.csv` is applied as a DeepL glossary.
  - **Plurals:** React's i18next `_one`/`_other` keys are expanded to the forms each language needs, using `Intl.PluralRules(lang).resolvedOptions().pluralCategories` (pl/ru need `_few`/`_many`, ar needs 6).
  - **Languages DeepL lacks:** checked against `languages.json` on the first run. They fall back to Google Translate or Gemini, through the same interface.
  - **Batching:** it sends 50 texts per request and retries on 429.
- **`check.mjs`** (runs in CI on the shared repo):
  - every language has every key
  - placeholders match English
  - no empty values
  - JSON is valid
  - no "clip"/"Clip" in values (Clypp rule)
- **`review-export` / `review-import`:**
  - Export writes one XLSX per language (key, English, German, translation, status) for reviewers who do not use Git.
  - Import writes edits back and marks those keys `reviewed`.
  - Developers can still edit the JSON directly in VS Code or BabelEdit.

## 2. React (fe_react)
- **`src/i18n/config.ts`:**
  - Remove the static locale imports and the fixed map.
  - Load only en as the bundled fallback.
  - Add `i18next-resources-to-backend` with `import(\`../../public/locales/${lng}.json\`)` (a webpack chunk per language, which resolves through the Module Federation publicPath). Alternatively use `i18next-http-backend` against `<remote>/locales/{lng}.json`, whichever works under the federated remote.
  - Set `supportedLngs` from `languages.json`, with `fallbackLng: { 'de-AT': ['de'], default: ['en'] }`-style base fallback.
- **New `resolveUiLanguage(profileCode)`:** exact code, then base language, then en. Reuse the `getContentText` fallback idea in `src/i18n/contentTexts.ts:47-50`. Use it in `I18nProvider.tsx:11-28` and `VideoEmbedPage.tsx:38`.
- **`src/i18n/types.ts`:** derive the key types from the en JSON (`resolveJsonModule`) instead of `en.ts`, so typed `t()` keys keep working.
- **Dates:** fix the two `Intl` calls that ignore the UI language: `AuthorSection.tsx:11` (hardcoded `de-DE`) and `ExpiryDatePicker.tsx:40`.
- **Out of scope:** `contentTexts.ts` and `lean-content/` (video-content language, a separate purpose).

## 3. Angular (frontend)
- **`app.module.ts:547`:** `TranslateModule.forRoot` with `TranslateHttpLoader` (already installed, `@ngx-translate/http-loader`) reading `assets/i18n/{lang}.json`.
- **`app.component.ts`:**
  - Remove the bundled JSON imports and `setTranslation` (lines 10-12, 57-59).
  - Keep the fallback language.
  - Replace the en/de/fr squash (311-317) with the same `resolveUiLanguage` rule, against the supported list.
- **Header switcher (`header.component.ts:33-45`):** build `langItems` from the supported list with names from `AuthService.getLanguageName()`, instead of three hardcoded items.
- **Date pipes:** register locale data on demand when the language changes (dynamic `import('@angular/common/locales/<lang>')` plus `registerLocaleData`). Today only `de` is registered (`app.module.ts:335`). Fix `public-video-view.component.ts:106` `date_locale`.
- **React bridge (`react-bridge/react-bridge.component.ts:248-266`):** pass `uiLanguage: translateService.currentLang` and update on `onLangChange`. React's `I18nProvider` prefers it over `email_language`, so a header switch reaches the React pages too.
- **Extraction:** keep `ngx-translate-extract`, but point the output at the shared repo's `locales/angular/en.json` (and `de.json`).
- **Leave for later:** the `=== 'de'` label checks in `tours-activity`/`activities-table`.

## 4. Rollout order
1. Create the shared repo with today's en/de/fr only. Wire both apps to consume it. No visible change, so this is safe to ship alone.
2. React and Angular: on-demand loading and base-language resolution. Still only 3 languages, so the risk stays low.
3. Add the GitHub Actions (section 5), then run `translate.yml` by hand for all languages in `languages.json`. Review the main customer languages first (es, it, nl, pl, pt) through the XLSX round-trip, then ship.
4. Phase 2: right-to-left. Set `<html dir>` from the language, move CSS to logical properties, and use Angular CDK `Directionality`. Until then, ar/he/fa/ur show translated text in the left-to-right layout.

## 5. GitHub Actions in the shared repo (runs on every push)
Developers only edit `en`/`de` in the shared repo. Everything after that is automatic, apart from merging the PRs.

**`.github/workflows/check.yml`** runs on every PR. It executes `check.mjs`, so a broken key or placeholder never reaches main.

**`.github/workflows/translate.yml`**
- **Triggers:**
  - `push` to `main`, with `paths: [locales/*/en.json, locales/*/de.json, glossary.csv, languages.json]`
  - `workflow_dispatch` with optional inputs `language` and `force`, to fill a newly added language or to retranslate
- **Steps:**
  1. Checkout and `npm ci`.
  2. `node scripts/translate-missing.mjs` with secret `DEEPL_API_KEY`. It only translates new keys and keys whose English changed.
  3. `node scripts/check.mjs`.
  4. `peter-evans/create-pull-request` opens or updates the PR on branch `bot/translations`. While that PR is open, later pushes add to the same PR, so there is never a pile of PRs.
- **PR body:** the number of keys translated per language, plus the list of `reviewed` keys whose English changed and need a human look.
- **No loops:** the bot only changes other languages and `translation-state.json`, which are not in the trigger paths.
- `concurrency: translate` prevents two runs from racing.

**`.github/workflows/release.yml`**
- **Trigger:** `push` to `main` touching `locales/**`, which includes merging the bot PR.
- **Steps:**
  1. Run `check.mjs`.
  2. Create the next patch tag (`v1.4.3`).
  3. Open a bump PR in `fe_react` and `frontend` that updates the `@clypp/translations` tag in `package.json`. This needs a GitHub App or fine-grained token secret with contents and pull-request write access on those two repos.

**End-to-end flow:**
1. A developer merges a PR to the shared repo that adds `exportStarted` to `react/en.json` and `de.json`.
2. `translate.yml` runs, and the bot PR adds `exportStarted` in 33 languages.
3. A reviewer merges the bot PR.
4. `release.yml` tags `v1.4.3` and opens the bump PRs in both apps.
5. Merging a bump PR ships the new languages with the next app deploy.

- **During development:** an app branch that needs a new key before the tag exists can point the dependency at the shared repo's branch (`#feature-x`).
- **A reviewer fixes wording:** edit via XLSX or JSON in a PR to the shared repo. The key is marked `reviewed` and the script never overwrites it.

## Verification
- **Shared repo:** `check.mjs` passes for every language. A unit test for placeholder protection and plural expansion runs against the DeepL API mocked.
- **Workflows:** push a test key to `en.json` on main. Check that `translate.yml` opens a single bot PR with that key in every language and `check.yml` passes on it. Merge it, then check that `release.yml` tags a version and opens bump PRs in both apps. Push a second key while the bot PR is open and check that the same PR is updated.
- **React:**
  - Vitest for `resolveUiLanguage`: `de-AT`→de, `pt-BR`→pt-BR, `cmn`→zh, unknown→en.
  - `npx vitest run --dir src`.
  - Bundle check: only en is in the main chunk, and the other languages are separate chunks.
- **Angular:** set the profile `email_language` to `pl-PL`, reload, and check that the network shows only `assets/i18n/pl.json`. The UI and paginator are in Polish and dates are in Polish format. Switch the header to French and check that the embedded React page follows.
- **E2E:** `E2E_PORT=3102 npx playwright test --project=editor` still passes. Add one spec that mocks the user with `email_language: 'pl-PL'` and checks a known Polish label.
- Update `docs/testing/PLAYER_TIMELINE_TESTING.md` session log, as CLAUDE.md requires.

## Update (2026-12-28): the apps own English, German and French

The flow in section 5 changed after the POC:
- Developers keep adding strings to `en`/`de`/`fr` in the app repos. They do not edit this repo for that.
- A push to `development` in an app that changes those files sends a `repository_dispatch` (`app-strings-changed`) to this repo.
- One workflow, `translate.yml`, imports en/de/fr from that app's `development`, translates the missing languages, commits here, and opens the `translations/sync` pull request in the app. `release.yml` and the version tags were removed.
- The review point is the sync pull request in the app. Wording fixes for other languages are made here and synced the same way.

## Update (2026-12-28): hourly check instead of a trigger from the apps

The apps no longer send `repository_dispatch`, because only organization owners can add secrets to them. `translate.yml` checks both apps' `development` every hour through the GitHub API and runs only when en/de/fr changed (`app-sources.json` stores the last imported file versions). All secrets live in this repo. Automatic runs translate only languages that already have a file; a manual run with a language list starts new ones.

## Update (2026-12-28): translated languages ship without a manual switch

The `enabled` flag is gone. Every language with files for both apps is copied into the apps by the next sync pull request, so a newly translated language becomes visible without anyone switching it on. Review happens afterwards. `"hidden": true` in `languages.json` takes a language out of the apps. Missing keys only fail the check for en/de/fr; other languages show English for keys they lack.

## Update (2026-12-28): the apps load translations from jsDelivr

- The repo is public. The apps keep no translation files.
- At runtime they load `manifest.json` from the newest tag through jsDelivr, then the language file of that exact version.
- Installing or building an app downloads en/de/fr. Those copies serve the offline player, type checks, and the fallback when jsDelivr is unreachable.
- All languages, English included, are edited only here.
- A push or manual run translates, commits, tags the next `v1.0.N`, writes `manifest.json` and purges the jsDelivr cache.
- The app import, sync pull requests, hourly check and bot token were removed.

## Update (2026-12-28): the apps load translations from the clypp-translations bucket

- jsDelivr is no longer used. The workflow uploads each published version to `gs://clypp-translations` (project `clypp-development`), signed in with Workload Identity.
- The apps read `https://storage.googleapis.com/clypp-translations/manifest.json` and then `<version>/locales/<namespace>/<code>.json`.
- The root manifest is served with `no-cache`, version files with a one year immutable cache. Setup: `docs/BUCKET_SETUP.md`.
