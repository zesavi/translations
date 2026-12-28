# Translations bucket setup

The workflow uploads every published version to `gs://clypp-translations` in the `clypp-development` project. The apps read:

- `https://storage.googleapis.com/clypp-translations/manifest.json`: the newest version, served with `no-cache`
- `https://storage.googleapis.com/clypp-translations/<version>/locales/<react|angular>/<code>.json`: the files of one version, never changed after upload and cached for a year
- `https://storage.googleapis.com/clypp-translations/<version>/manifest.json`: the manifest of one version, for `TRANSLATIONS_VERSION=<version> npm run i18n:fetch`

GitHub Actions signs in with Workload Identity, so no key is stored. Someone with IAM rights in `clypp-development` runs these commands once.

```bash
PROJECT=clypp-development
BUCKET=clypp-translations
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
SERVICE_ACCOUNT="translations-publisher@$PROJECT.iam.gserviceaccount.com"

# 1. Service account that may write objects in the bucket, and nothing else
gcloud iam service-accounts create translations-publisher --project "$PROJECT" --display-name 'Translations publisher (GitHub Actions)'
gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" --member "serviceAccount:$SERVICE_ACCOUNT" --role roles/storage.objectAdmin

# 2. Workload Identity pool and provider that trust only the main branch of zesavi/translations
gcloud iam workload-identity-pools create github --project "$PROJECT" --location global --display-name 'GitHub Actions'
gcloud iam workload-identity-pools providers create-oidc zesavi-translations \
  --project "$PROJECT" --location global --workload-identity-pool github \
  --issuer-uri 'https://token.actions.githubusercontent.com' \
  --attribute-mapping 'google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref' \
  --attribute-condition "assertion.repository == 'zesavi/translations' && assertion.ref == 'refs/heads/main'"

# 3. Let runs of that repository act as the service account
gcloud iam service-accounts add-iam-policy-binding "$SERVICE_ACCOUNT" --project "$PROJECT" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/zesavi/translations"

# 4. Public reading and browser access from every app origin
gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" --member allUsers --role roles/storage.objectViewer
gcloud storage buckets update "gs://$BUCKET" --cors-file cors.json

# 5. Values for the repository variables
echo "GCP_WORKLOAD_IDENTITY_PROVIDER=projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/zesavi-translations"
echo "GCP_SERVICE_ACCOUNT=$SERVICE_ACCOUNT"
```

Then add both printed values as repository variables (Settings, Secrets and variables, Actions, Variables), or with `gh variable set GCP_WORKLOAD_IDENTITY_PROVIDER --repo zesavi/translations` and `gh variable set GCP_SERVICE_ACCOUNT --repo zesavi/translations`. `TRANSLATIONS_BUCKET` is optional and defaults to `clypp-translations`.

The next workflow run uploads the newest version. Check it with:

```bash
curl -sI https://storage.googleapis.com/clypp-translations/manifest.json | grep -i 'cache-control\|access-control'
curl -s https://storage.googleapis.com/clypp-translations/manifest.json | head
```
