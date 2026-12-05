#!/usr/bin/env bash
# One-time Google Cloud setup for deploying NoticeCheck to Cloud Run from GitHub Actions.
#
#   deploy/setup.sh [project-id] [region]     # defaults: the Firebase project in .env, asia-southeast1
#
# Needs: the gcloud CLI signed in (gcloud auth login), billing linked to the project, and the keys in .env.
# Optional: the GitHub CLI signed in (gh auth login), so the repository variables are set for you.
# Safe to run again: it skips what already exists and only adds a secret version when the value changed.
# It never prints a key.
set -euo pipefail
cd "$(dirname "$0")/.."

env_get() { grep -m1 "^$1=" .env 2>/dev/null | cut -d= -f2- | sed -e 's/^["'\'']//' -e 's/["'\'']$//' || true; }
say() { printf '\n== %s\n' "$*"; }
warn() { printf '!! %s\n' "$*" >&2; }

[ -f .env ] || { warn "No .env in the repo root."; exit 1; }
PROJECT_ID=${1:-$(env_get FIREBASE_PROJECT_ID)}
REGION=${2:-asia-southeast1}
REPO=$(git remote get-url origin | sed -E 's#(git@github.com:|https://github.com/)##; s#\.git$##')
RUN_SA="noticecheck-run@$PROJECT_ID.iam.gserviceaccount.com"
DEPLOY_SA="noticecheck-deploy@$PROJECT_ID.iam.gserviceaccount.com"
[ -n "$PROJECT_ID" ] || { warn "Give a project id, or set FIREBASE_PROJECT_ID in .env."; exit 1; }
for v in GEMINI_API_KEY REDIS_URL DATABASE_URL FIREBASE_PROJECT_ID ADMIN_EMAILS VITE_FIREBASE_API_KEY; do
  [ -n "$(env_get $v)" ] || { warn "$v is empty in .env."; exit 1; }
done

say "Project $PROJECT_ID, region $REGION, GitHub repo $REPO"
gcloud config set project "$PROJECT_ID" --quiet >/dev/null
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
if [ "$(gcloud billing projects describe "$PROJECT_ID" --format='value(billingEnabled)')" != "True" ]; then
  warn "Billing is not linked to $PROJECT_ID. Link it at https://console.cloud.google.com/billing/linkedaccount?project=$PROJECT_ID and run this again."
  exit 1
fi

say "Turning on the APIs (takes a minute the first time)"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com \
  iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com cloudbilling.googleapis.com \
  billingbudgets.googleapis.com cloudresourcemanager.googleapis.com

say "Container registry, keeping only the 2 newest images (free storage is 0.5 GB)"
gcloud artifacts repositories describe noticecheck --location "$REGION" >/dev/null 2>&1 ||
  gcloud artifacts repositories create noticecheck --location "$REGION" --repository-format docker \
    --description "NoticeCheck images"
policy=$(mktemp)
cat > "$policy" <<'JSON'
[{"name": "keep-newest", "action": {"type": "Keep"}, "mostRecentVersions": {"keepCount": 2}},
 {"name": "delete-rest", "action": {"type": "Delete"}, "condition": {"tagState": "any", "olderThan": "86400s"}}]
JSON
gcloud artifacts repositories set-cleanup-policies noticecheck --location "$REGION" --policy "$policy" --no-dry-run --quiet >/dev/null
rm -f "$policy"

say "Service accounts: one the app runs as, one GitHub deploys as"
for sa in noticecheck-run noticecheck-deploy; do
  gcloud iam service-accounts describe "$sa@$PROJECT_ID.iam.gserviceaccount.com" >/dev/null 2>&1 ||
    gcloud iam service-accounts create "$sa" --display-name "$sa"
done

say "Secrets (values read from .env, never printed)"
for pair in gemini-api-key:GEMINI_API_KEY redis-url:REDIS_URL database-url:DATABASE_URL admin-emails:ADMIN_EMAILS; do
  name=${pair%%:*}; value=$(env_get "${pair#*:}")
  gcloud secrets describe "$name" >/dev/null 2>&1 || gcloud secrets create "$name" --replication-policy automatic --quiet >/dev/null
  current=$(gcloud secrets versions access latest --secret "$name" 2>/dev/null || true)
  if [ "$current" != "$value" ]; then
    printf '%s' "$value" | gcloud secrets versions add "$name" --data-file=- --quiet >/dev/null
    echo "  $name: new version added"
  else
    echo "  $name: unchanged"
  fi
  gcloud secrets add-iam-policy-binding "$name" --member "serviceAccount:$RUN_SA" \
    --role roles/secretmanager.secretAccessor --quiet >/dev/null
done

say "Permissions for the deploy account"
gcloud projects add-iam-policy-binding "$PROJECT_ID" --member "serviceAccount:$DEPLOY_SA" \
  --role roles/run.admin --condition None --quiet >/dev/null
gcloud artifacts repositories add-iam-policy-binding noticecheck --location "$REGION" \
  --member "serviceAccount:$DEPLOY_SA" --role roles/artifactregistry.writer --quiet >/dev/null
gcloud iam service-accounts add-iam-policy-binding "$RUN_SA" --member "serviceAccount:$DEPLOY_SA" \
  --role roles/iam.serviceAccountUser --quiet >/dev/null

say "Workload Identity Federation: GitHub Actions in $REPO may act as the deploy account, with no stored key"
gcloud iam workload-identity-pools describe github --location global >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools create github --location global --display-name "GitHub Actions"
gcloud iam workload-identity-pools providers describe github-repo --location global --workload-identity-pool github >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools providers create-oidc github-repo --location global --workload-identity-pool github \
    --display-name "noticecheck-app repo" --issuer-uri "https://token.actions.githubusercontent.com" \
    --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository" \
    --attribute-condition "assertion.repository == '$REPO'"
POOL="projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github"
gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/$POOL/attribute.repository/$REPO" --quiet >/dev/null
WIF_PROVIDER="$POOL/providers/github-repo"

say "Budget alert (an email, not a hard cap: the hard caps are max 1 instance and the app's daily limits)"
BILLING=$(gcloud billing projects describe "$PROJECT_ID" --format='value(billingAccountName)' | sed 's#billingAccounts/##')
if gcloud billing budgets list --billing-account "$BILLING" --format='value(displayName)' 2>/dev/null | grep -qx noticecheck; then
  echo "  already set"
else
  CURRENCY=$(gcloud billing accounts describe "$BILLING" --format='value(currencyCode)' 2>/dev/null || true)
  case "$CURRENCY" in INR) AMOUNT=100INR ;; ""|USD) AMOUNT=1USD ;; *) AMOUNT=1$CURRENCY ;; esac
  gcloud billing budgets create --billing-account "$BILLING" --display-name noticecheck --budget-amount "$AMOUNT" \
    --filter-projects "projects/$PROJECT_ID" --threshold-rule percent=0.5 --threshold-rule percent=0.9 \
    --threshold-rule percent=1.0 >/dev/null && echo "  $AMOUNT a month, emails at 50%, 90% and 100%" ||
    warn "Could not create the budget; add one at https://console.cloud.google.com/billing/$BILLING/budgets"
fi

say "GitHub repository variables"
VARS=(
  "GCP_PROJECT_ID=$PROJECT_ID" "GCP_REGION=$REGION" "WIF_PROVIDER=$WIF_PROVIDER" "DEPLOY_SA=$DEPLOY_SA" "RUN_SA=$RUN_SA"
  "FIREBASE_PROJECT_ID=$(env_get FIREBASE_PROJECT_ID)" "VITE_FIREBASE_API_KEY=$(env_get VITE_FIREBASE_API_KEY)"
  "VITE_FIREBASE_AUTH_DOMAIN=$(env_get VITE_FIREBASE_AUTH_DOMAIN)" "VITE_FIREBASE_PROJECT_ID=$(env_get VITE_FIREBASE_PROJECT_ID)"
  "VITE_FIREBASE_APP_ID=$(env_get VITE_FIREBASE_APP_ID)"
)
if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
  for kv in "${VARS[@]}"; do
    [ -n "${kv#*=}" ] && gh variable set "${kv%%=*}" --body "${kv#*=}" -R "$REPO" >/dev/null && echo "  ${kv%%=*}"
  done
  env_get GEMINI_API_KEY | tr -d '\n' | gh secret set GEMINI_API_KEY -R "$REPO" >/dev/null && echo "  GEMINI_API_KEY (secret)"
else
  echo "  GitHub CLI not signed in. Add these at https://github.com/$REPO/settings/variables/actions"
  echo "  (Variables tab; they are not secret: the Firebase web config ships inside the site anyway):"
  for kv in "${VARS[@]}"; do [ -n "${kv#*=}" ] && echo "    $kv"; done
  echo "  and add GEMINI_API_KEY from .env on the Secrets tab."
fi

say "Done. Push to main and GitHub Actions will test, run the eval gate, and deploy."
echo "After the first deploy, add the site's address (https://noticecheck-....run.app, without https://) to"
echo "Firebase console > Authentication > Settings > Authorized domains, or Google sign-in will refuse it."
