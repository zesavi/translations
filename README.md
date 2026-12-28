# Clypp translations

The UI text of the Angular app (`frontend`) and the React app (`fe_react`) lives here. Both apps get copies of these files, so this is the only place to edit translations.

```
locales/angular/<code>.json   Angular texts (ngx-translate), keyed by the German source sentence
locales/react/<code>.json     React texts (i18next), camelCase keys
languages.json                UI languages, aliases for backend codes, enabled flag per language
glossary.json                 Terms that are never translated (Clypp, Clypps)
translation-state.json        English hash per key and the keys a person has reviewed
```

## Adding or changing a text

1. Edit `en.json` (and `de.json`) of the namespace in a pull request and merge it to `main`.
2. The **Translate** workflow translates the new and changed keys into every other language with DeepL. It then opens or updates the pull request `bot/translations`.
3. Review the wording and merge that pull request.
4. The **Release** workflow tags a version and opens `translations/sync` pull requests in `fe_react` and `frontend` (base `development`).

Reviewed translations are never overwritten. When their English changes, the bot pull request lists them under "Needs a look".

To use a new key on an app branch before the sync pull request exists, copy the files locally:

```
node scripts/sync-apps.mjs --react ../fe_react --angular ../frontend
```

## Adding languages

```
node scripts/sync-languages.mjs ../fe_react/src/core/config/language-names.json
```

This adds every language of the backend list with `"enabled": false`. Merging the change translates them. Set `"enabled": true` once a language is reviewed. Only enabled languages are copied into the apps.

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
| `npm run translate` | Translates missing and changed keys. Needs `DEEPL_API_KEY`, and optionally `GOOGLE_TRANSLATE_API_KEY` for languages DeepL lacks. Options: `--language pl,cs`, `--namespace react`, `--force` |
| `npm test` | Unit tests |

## Repository secrets

| Secret | Used by |
|---|---|
| `DEEPL_API_KEY` | Translate |
| `GOOGLE_TRANSLATE_API_KEY` | Translate, optional, for languages DeepL does not support |
| `TRANSLATIONS_BOT_TOKEN` | Translate and Release: a fine-grained token or GitHub App token with contents and pull request write access on `translations`, `fe_react` and `frontend` |
