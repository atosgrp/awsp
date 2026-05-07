#!/usr/bin/env bash
# =============================================================================
# setup-gcp-infra.sh
#
# One-shot bootstrap script for deploying Atos-Go-Next into a blank Google
# Cloud project.  See INSTALL.md for the full step-by-step guide.
#
# Prerequisites (all must be in $PATH):
#   gcloud   — Google Cloud SDK (authenticated, target project set)
#   firebase — Firebase CLI  (npm install -g firebase-tools)
#   node     — Node.js 20+
#   npx      — bundled with npm
#
# Usage:
#   1. Copy install.config.json.example → install.config.json and fill it in.
#   2. Run:  bash scripts/setup-gcp-infra.sh
# =============================================================================

set -euo pipefail

# ---------------------------------------------------------------------------
# Colour helpers
# ---------------------------------------------------------------------------
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'
BOLD='\033[1m'; RESET='\033[0m'
info()    { echo -e "${CYAN}[INFO]${RESET} $*"; }
success() { echo -e "${GREEN}[OK]${RESET}   $*"; }
warn()    { echo -e "${YELLOW}[WARN]${RESET}  $*"; }
error()   { echo -e "${RED}[ERROR]${RESET} $*" >&2; }
step()    { echo -e "\n${BOLD}==> $*${RESET}"; }

# ---------------------------------------------------------------------------
# Locate repository root (the directory containing this script's parent)
# ---------------------------------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

# ---------------------------------------------------------------------------
# Read install.config.json
# ---------------------------------------------------------------------------
CONFIG="${ROOT}/install.config.json"
if [[ ! -f "${CONFIG}" ]]; then
  error "install.config.json not found at ${CONFIG}"
  error "Copy install.config.json.example to install.config.json and fill in your values."
  exit 1
fi

# Parse with Python (always available, no jq required)
read_config() {
  python3 -c "import json,sys; d=json.load(open('${CONFIG}')); print(d.get('$1',''))"
}

ADMIN_EMAIL="$(read_config bootstrap_admin_email)"
PROJECT_ID="$(read_config gcp_project_id)"
REGION="$(read_config gcp_region)"
FIREBASE_DB_ID="$(read_config firebase_database_id)"
ALLOWED_DOMAIN="$(read_config allowed_domain)"
SERVICE_NAME="$(read_config cloud_run_service_name)"

# Apply defaults
REGION="${REGION:-us-central1}"
SERVICE_NAME="${SERVICE_NAME:-atos-go-next}"

# Validate required fields
if [[ -z "${ADMIN_EMAIL}" || -z "${PROJECT_ID}" || -z "${FIREBASE_DB_ID}" ]]; then
  error "install.config.json must set bootstrap_admin_email, gcp_project_id, and firebase_database_id."
  exit 1
fi

echo ""
echo -e "${BOLD}Atos-Go-Next Bootstrap Installer${RESET}"
echo "  Project     : ${PROJECT_ID}"
echo "  Region      : ${REGION}"
echo "  Database    : ${FIREBASE_DB_ID}"
echo "  Service     : ${SERVICE_NAME}"
echo "  Admin email : ${ADMIN_EMAIL}"
[[ -n "${ALLOWED_DOMAIN}" ]] && echo "  Domain      : ${ALLOWED_DOMAIN}"
echo ""
read -rp "Press Enter to continue or Ctrl-C to abort..."

# ---------------------------------------------------------------------------
# Step 1 — Set gcloud project
# ---------------------------------------------------------------------------
step "1/10 — Configuring gcloud project"
gcloud config set project "${PROJECT_ID}"
success "Active project: ${PROJECT_ID}"

# ---------------------------------------------------------------------------
# Step 2 — Enable required APIs
# ---------------------------------------------------------------------------
step "2/10 — Enabling required GCP APIs (this may take a minute)"
APIS=(
  firestore.googleapis.com
  run.googleapis.com
  secretmanager.googleapis.com
  aiplatform.googleapis.com
  maps-backend.googleapis.com
  artifactregistry.googleapis.com
  cloudbuild.googleapis.com
  iam.googleapis.com
  firebase.googleapis.com
)
gcloud services enable "${APIS[@]}"
success "All APIs enabled."

# ---------------------------------------------------------------------------
# Step 3 — Create Firestore named database
# ---------------------------------------------------------------------------
step "3/10 — Creating Firestore named database: ${FIREBASE_DB_ID}"
if gcloud firestore databases describe --database="${FIREBASE_DB_ID}" &>/dev/null; then
  warn "Database '${FIREBASE_DB_ID}' already exists — skipping creation."
else
  gcloud firestore databases create \
    --database="${FIREBASE_DB_ID}" \
    --location="${REGION}" \
    --type=firestore-native
  success "Database '${FIREBASE_DB_ID}' created."
fi

# ---------------------------------------------------------------------------
# Step 4 — Create service account and grant roles
# ---------------------------------------------------------------------------
step "4/10 — Creating service account: ${SERVICE_NAME}-sa"
SA_EMAIL="${SERVICE_NAME}-sa@${PROJECT_ID}.iam.gserviceaccount.com"

if gcloud iam service-accounts describe "${SA_EMAIL}" &>/dev/null; then
  warn "Service account ${SA_EMAIL} already exists — skipping creation."
else
  gcloud iam service-accounts create "${SERVICE_NAME}-sa" \
    --display-name="Atos Go Next Service Account"
  success "Service account ${SA_EMAIL} created."
fi

ROLES=(
  roles/datastore.user
  roles/storage.admin
  roles/secretmanager.secretAccessor
  roles/run.invoker
  roles/firebase.sdkAdminServiceAgent
)
for ROLE in "${ROLES[@]}"; do
  gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
    --member="serviceAccount:${SA_EMAIL}" \
    --role="${ROLE}" \
    --condition=None \
    --quiet
done
success "Roles granted to ${SA_EMAIL}."

# ---------------------------------------------------------------------------
# Step 5 — Store secrets in Secret Manager
# ---------------------------------------------------------------------------
step "5/10 — Creating secrets in Secret Manager"

create_secret() {
  local NAME="$1"
  local PROMPT="$2"

  if gcloud secrets describe "${NAME}" &>/dev/null; then
    warn "Secret '${NAME}' already exists.  To rotate it run:"
    warn "  printf 'NEW_VALUE' | gcloud secrets versions add ${NAME} --data-file=-"
  else
    echo ""
    echo -e "${YELLOW}Paste your ${PROMPT} (input is hidden):${RESET}"
    read -rs SECRET_VALUE
    if [[ -z "${SECRET_VALUE}" ]]; then
      warn "Empty value provided — skipping secret '${NAME}'.  Set it manually before deploying."
    else
      printf '%s' "${SECRET_VALUE}" | \
        gcloud secrets create "${NAME}" \
          --replication-policy=automatic \
          --data-file=-
      success "Secret '${NAME}' created."
    fi
  fi
}

create_secret "GEMINI_API_KEY"       "Gemini / Google AI Studio API key"
create_secret "MAPS_API_KEY"         "Google Maps JavaScript API key"
create_secret "FIREBASE_WEB_CONFIG"  "Firebase Web SDK config JSON (from Firebase console → Project Settings → Web app → Config)"

# ---------------------------------------------------------------------------
# Step 6 — Set Firebase CLI project and deploy rules
# ---------------------------------------------------------------------------
step "6/10 — Deploying Firestore and Storage security rules"
cd "${ROOT}"

# Write a temporary .firebaserc so `firebase deploy` targets the right project.
cat > "${ROOT}/.firebaserc" <<EOF
{
  "projects": {
    "default": "${PROJECT_ID}"
  }
}
EOF

firebase deploy --only firestore:rules,storage --project "${PROJECT_ID}"
success "Security rules deployed."

# ---------------------------------------------------------------------------
# Step 7 — Seed Firestore with demo data and bootstrap user
# ---------------------------------------------------------------------------
step "7/10 — Seeding Firestore (demo data + bootstrap admin)"
FIREBASE_PROJECT_ID="${PROJECT_ID}" \
  FIREBASE_DATABASE_ID="${FIREBASE_DB_ID}" \
  npx tsx scripts/seed-demo-data.ts
success "Firestore seed complete."

# ---------------------------------------------------------------------------
# Step 8 — Build and deploy to Cloud Run
# ---------------------------------------------------------------------------
step "8/10 — Deploying backend to Cloud Run (${SERVICE_NAME} in ${REGION})"

# Retrieve Firebase Web SDK config secret for the env vars
FIREBASE_WEB_CONFIG_JSON="$(gcloud secrets versions access latest --secret="FIREBASE_WEB_CONFIG" 2>/dev/null || true)"

if [[ -z "${FIREBASE_WEB_CONFIG_JSON}" ]]; then
  warn "FIREBASE_WEB_CONFIG secret not found or empty.  You must set VITE_FIREBASE_* env vars on the Cloud Run service manually."
  FIREBASE_ENV_ARGS=""
else
  # Write JSON to a temp file so Python reads it safely without any
  # risk of shell injection from special characters in the JSON values.
  _WEB_CFG_TMP="$(mktemp /tmp/firebase-web-cfg-XXXXXX.json)"
  printf '%s' "${FIREBASE_WEB_CONFIG_JSON}" > "${_WEB_CFG_TMP}"

  # Parse individual fields from the JSON config object
  parse_web_cfg() {
    python3 -c "import json,sys; d=json.load(open('${_WEB_CFG_TMP}')); print(d.get('$1',''))"
  }
  FIREBASE_ENV_ARGS="\
VITE_FIREBASE_API_KEY=$(parse_web_cfg apiKey),\
VITE_FIREBASE_AUTH_DOMAIN=$(parse_web_cfg authDomain),\
VITE_FIREBASE_PROJECT_ID=$(parse_web_cfg projectId),\
VITE_FIREBASE_STORAGE_BUCKET=$(parse_web_cfg storageBucket),\
VITE_FIREBASE_MESSAGING_SENDER_ID=$(parse_web_cfg messagingSenderId),\
VITE_FIREBASE_APP_ID=$(parse_web_cfg appId)"

  rm -f "${_WEB_CFG_TMP}"
fi

# Build the frontend first (Vite embeds nothing secret — all config fetched at runtime via /api/config)
npm install --legacy-peer-deps
npm run build

gcloud run deploy "${SERVICE_NAME}" \
  --source="${ROOT}" \
  --region="${REGION}" \
  --service-account="${SA_EMAIL}" \
  --allow-unauthenticated \
  --set-env-vars="\
NODE_ENV=production,\
FIREBASE_PROJECT_ID=${PROJECT_ID},\
FIREBASE_DATABASE_ID=${FIREBASE_DB_ID},\
BOOTSTRAP_ADMIN_EMAIL=${ADMIN_EMAIL}${FIREBASE_ENV_ARGS:+,${FIREBASE_ENV_ARGS}}" \
  --set-secrets="GOOGLE_GENAI_API_KEY=GEMINI_API_KEY:latest" \
  --port=8080

SERVICE_URL="$(gcloud run services describe "${SERVICE_NAME}" \
  --region="${REGION}" \
  --format='value(status.url)')"
success "Cloud Run deployed: ${SERVICE_URL}"

# ---------------------------------------------------------------------------
# Step 9 — Update firebase.json rewrite to point at the new Cloud Run URL
#           and deploy Firebase Hosting
# ---------------------------------------------------------------------------
step "9/10 — Deploying frontend to Firebase Hosting"

# Patch the Cloud Run service ID in firebase.json in case it differs from default
python3 - <<PYEOF
import json, pathlib
p = pathlib.Path('${ROOT}/firebase.json')
cfg = json.loads(p.read_text())
for rw in cfg.get('hosting', {}).get('rewrites', []):
    if 'run' in rw:
        rw['run']['serviceId'] = '${SERVICE_NAME}'
        rw['run']['region'] = '${REGION}'
p.write_text(json.dumps(cfg, indent=2) + '\n')
print("firebase.json updated.")
PYEOF

firebase deploy --only hosting --project "${PROJECT_ID}"
success "Firebase Hosting deployed."

# ---------------------------------------------------------------------------
# Step 10 — Print summary
# ---------------------------------------------------------------------------
step "10/10 — Installation complete!"

# Derive the Firebase Hosting URL from the project ID (standard pattern)
HOSTING_URL="https://${PROJECT_ID}.web.app"

echo ""
echo -e "${BOLD}🎉 Atos-Go-Next is live!${RESET}"
echo ""
echo "  Backend (Cloud Run): ${SERVICE_URL}"
[[ -n "${HOSTING_URL}" ]] && echo "  Frontend (Hosting) : ${HOSTING_URL}"
echo ""
echo -e "${BOLD}Manual steps still required:${RESET}"
echo "  1. Enable billing on the project (required for Cloud Run + Maps API)."
echo "  2. Accept Gemini API Terms of Service in Google AI Studio."
echo "  3. Configure the OAuth consent screen in the Google Cloud Console:"
echo "     APIs & Services → OAuth consent screen"
echo "  4. Authorise your app's Firebase Hosting domain in Firebase Console:"
echo "     Authentication → Settings → Authorised domains → Add domain"
echo "  5. (Optional) Wire GitHub Actions — run:  bash scripts/setup-github-actions.sh"
echo ""
echo "  Sign in with ${ADMIN_EMAIL} to access the Admin Dashboard."
echo ""
