# Clypp translations

The UI text of the Angular app (`frontend`) and the React app (`fe_react`) in every language lives here.

- **English, German and French are owned by the apps.** Developers edit them in the app as before. This repo imports them.
- **Every other language is owned by this repo.** It is machine translated here and reviewed here, and the apps only receive copies.

```
locales/angular/<code>.json   Angular texts (ngx-translate), keyed by the German source sentence
locales/react/<code>.json     React texts (i18next), camelCase keys
languages.json                UI languages, aliases for backend codes, enabled flag per language
glossary.json                 Terms that are never translated (Clypp, Clypps)
translation-state.json        English hash per key and the keys a person has reviewed
```

## Adding or changing a text

1. Add or change the key in `en.json` (and `de.json`, `fr.json`) in the app, and merge the pull request into `development`.
2. The app's **Request translations** workflow notifies this repo.
3. The **Translate and sync apps** workflow here:
   1. imports English, German and French from the app's `development`
   2. translates the new and changed keys into every other language with DeepL
   3. commits the result to this repo
   4. opens or updates the `translations/sync` pull request in the app, with every enabled language
4. Review and merge that pull request.

Reviewed translations are never overwritten. When their English changes, the sync pull request lists them under "Needs a look". German and French from the apps count as reviewed.

Editing a language file here (for example a wording fix in `pl.json`) and pushing it to `main` runs the same workflow for both apps.

The first translation of all languages runs by hand: Actions, **Translate and sync apps**, Run workflow, app `both`.

## Adding languages

```
node scripts/sync-languages.mjs ../fe_react/src/core/config/language-names.json
```

This adds every language of the backend list with `"enabled": false`. Pushing the change to `main` translates them. Set `"enabled": true` once a language is reviewed. Only enabled languages are copied into the apps.

## Reviewing a language

```
npm run review:export -- --language pl [--only-machine]   # writes review/pl.xlsx
npm run review:import -- review/pl.xlsx
```

Edit the Translation column, or put `x` in Approved (x). Importing writes the edits and marks those rows as reviewed.

## Scripts

| Command | What it does |
|---|---|
| `npm run check` | Every enabled language has every key (disabled languages only report how many are left), no empty values, no unknown placeholders. Warns on "clip" and on missing placeholders |
| `node scripts/import-app.mjs --react ../fe_react --angular ../frontend` | Copies English and merges German and French from local app checkouts |
| `node scripts/sync-apps.mjs --react ../fe_react --angular ../frontend` | Copies every enabled language into local app checkouts |
| `npm run translate` | Translates missing and changed keys. Needs `DEEPL_API_KEY`, and optionally `GOOGLE_TRANSLATE_API_KEY` for languages DeepL lacks. Options: `--language pl,cs`, `--namespace react`, `--force` |
| `npm test` | Unit tests |

## Repository secrets

| Secret | Used by |
|---|---|
| `DEEPL_API_KEY` | Translate |
| `GOOGLE_TRANSLATE_API_KEY` | Translate, optional, for languages DeepL does not support |
| `TRANSLATIONS_BOT_TOKEN` | Translate and sync apps: a fine-grained token or GitHub App token with contents and pull request write access on `fe_react` and `frontend`. The apps need the same secret, with contents write access on `translations`, to start the workflow |

The workflow commits to this repo with `GITHUB_TOKEN`. Branch protection on `main` must let GitHub Actions push.
