# Clypp translations

The UI text of the Angular app (`frontend`) and the React app (`fe_react`) in every language lives here.

- **English, German and French are owned by the apps.** Developers edit them in the app as before. This repo imports them.
- **Every other language is owned by this repo.** It is machine translated here and reviewed here, and the apps only receive copies.

```
locales/angular/<code>.json   Angular texts (ngx-translate), keyed by the German source sentence
locales/react/<code>.json     React texts (i18next), camelCase keys
languages.json                UI languages, aliases for backend codes, optional hidden flag per language
glossary.json                 Terms that are never translated (Clypp, Clypps)
translation-state.json        English hash per key and the keys a person has reviewed
```

## Adding or changing a text

1. Add or change the key in `en.json` (and `de.json`, `fr.json`) in the app, and merge the pull request into `development`.
2. Every hour, the **Translate and sync apps** workflow here checks whether those files changed on `development` since the last import (`app-sources.json`). If they did, it:
   1. imports English, German and French from that app
   2. translates the new and changed keys with DeepL
   3. commits the result to this repo
   4. opens or updates the `🤖 Automated: update translations` pull request (label `translations`, branch `translations/sync`) in the app, with every translated language
3. Review and merge that pull request.

To skip the wait, run the workflow by hand: Actions, **Translate and sync apps**, Run workflow.

Reviewed translations are never overwritten. When their English changes, the pull request lists them under "Needs a look". German and French from the apps count as reviewed.

Editing a language file here (for example a wording fix in `pl.json`) and pushing it to `main` runs the same workflow for both apps.

### Starting a language

Automatic runs only keep languages up to date that already have a file. A new language starts with a manual run that names it, for example language `es,it,pl`. Leaving language empty in a manual run with app `both`, `react` or `angular` translates every language in `languages.json`.

App `none` only translates the files in this repo and commits them here. It reads no app and opens no pull request, so it needs only `DEEPL_API_KEY`. With language empty it fills gaps in languages that already have a file.

## Adding languages

```
node scripts/sync-languages.mjs ../fe_react/src/core/config/language-names.json
```

This adds every language of the backend list. Start the ones you need with a manual run (see Starting a language).

A language is copied into the apps as soon as it has files for both apps, so it shows up with the next sync pull request. Review happens afterwards, with the language already visible. To take a language out of the apps, add `"hidden": true` to it in `languages.json`.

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
| `node scripts/import-app.mjs --react ../fe_react --angular ../frontend` | Copies English and merges German and French from local app checkouts |
| `node scripts/sync-apps.mjs --react ../fe_react --angular ../frontend` | Copies every translated language into local app checkouts |
| `npm run translate` | Translates missing and changed keys. Needs `DEEPL_API_KEY`, and optionally `GOOGLE_TRANSLATE_API_KEY` for languages DeepL lacks. Options: `--language pl,cs`, `--only-started` (languages that have a file), `--namespace react`, `--force` |
| `npm test` | Unit tests |

## Repository secrets

All secrets live in this repo. The apps need none.

| Secret | Used for |
|---|---|
| `DEEPL_API_KEY` | Translating |
| `GOOGLE_TRANSLATE_API_KEY` | Optional, for languages DeepL does not support |
| `TRANSLATIONS_BOT_TOKEN` | Reading `fe_react` and `frontend` and opening pull requests there: a token with contents and pull request write access on both. Pull requests then show its owner as author |
| `TRANSLATIONS_APP_ID`, `TRANSLATIONS_APP_PRIVATE_KEY` | Optional, replaces `TRANSLATIONS_BOT_TOKEN`: a GitHub App of the organization installed on `fe_react` and `frontend` with contents and pull request write access. Pull requests then show the app as author |

The workflow commits to this repo with `GITHUB_TOKEN`. Branch protection on `main` must let GitHub Actions push.
