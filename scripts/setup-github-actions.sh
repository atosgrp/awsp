#!/usr/bin/env bash
# =============================================================================
# setup-github-actions.sh
#
# Optional script that wires GitHub Actions secrets and repository variables
# for the Atos-Go-Next deployment pipeline.
#
# Prerequisites:
#   gh     — GitHub CLI (authenticated: gh auth login)
#   gcloud — Google Cloud SDK (authenticated, target project set)
#
# Usage (from the repository root):
#   bash scripts/setup-github-actions.sh
# =============================================================================

set -euo pipefail

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'
BOLD='\033[1m'; RESET='\033[0m'
info()    { echo -e "${CYAN}[INFO]${RESET} $*"; }
success() { echo -e "${GREEN}[OK]${RESET}   $*"; }
warn()    { echo -e "${YELLOW}[WARN]${RESET}  $*"; }
error()   { echo -e "${RED}[ERROR]${RESET} $*" >&2; }
step()    { echo -e "\n${BOLD}==> $*${RESET}"; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

# ---------------------------------------------------------------------------
# Read install.config.json
# ---------------------------------------------------------------------------
CONFIG="${ROOT}/install.config.json"
if [[ ! -f "${CONFIG}" ]]; then
  error "install.config.json not found.  Run setup-gcp-infra.sh first."
  exit 1
fi

read_config() {
  python3 -c "import json; d=json.load(open('${CONFIG}')); print(d.get('$1',''))"
}

ADMIN_EMAIL="$(read_config bootstrap_admin_email)"
PROJECT_ID="$(read_config gcp_project_id)"
REGION="$(read_config gcp_region)"
FIREBASE_DB_ID="$(read_config firebase_database_id)"
SERVICE_NAME="$(read_config cloud_run_service_name)"
GITHUB_REPO="$(read_config github_repo)"

REGION="${REGION:-us-central1}"
SERVICE_NAME="${SERVICE_NAME:-atos-go-next}"

if [[ -z "${PROJECT_ID}" || -z "${FIREBASE_DB_ID}" ]]; then
  error "gcp_project_id and firebase_database_id must be set in install.config.json."
  exit 1
fi

if [[ -z "${GITHUB_REPO}" ]]; then
  error "github_repo must be set in install.config.json (e.g. \"your-org/your-repo\")."
  exit 1
fi

echo ""
echo -e "${BOLD}GitHub Actions Setup for Atos-Go-Next${RESET}"
echo "  GitHub repo : ${GITHUB_REPO}"
echo "  GCP project : ${PROJECT_ID}"
echo "  Region      : ${REGION}"
echo "  Database    : ${FIREBASE_DB_ID}"
echo "  Service     : ${SERVICE_NAME}"
echo ""
read -rp "Press Enter to continue or Ctrl-C to abort..."

# ---------------------------------------------------------------------------
# Step 1 — Create / download service account key for GitHub Actions
# ---------------------------------------------------------------------------
step "1/4 — Creating GitHub Actions service account key"
SA_EMAIL="${SERVICE_NAME}-sa@${PROJECT_ID}.iam.gserviceaccount.com"
KEY_FILE="/tmp/gha-sa-key-${PROJECT_ID}.json"

if [[ ! -f "${KEY_FILE}" ]]; then
  gcloud iam service-accounts keys create "${KEY_FILE}" \
    --iam-account="${SA_EMAIL}"
  success "Key saved to ${KEY_FILE}"
else
  warn "Key file already exists at ${KEY_FILE} — reusing it."
fi

# ---------------------------------------------------------------------------
# Step 2 — Read API keys from Secret Manager
# ---------------------------------------------------------------------------
step "2/4 — Reading API keys from Secret Manager"

GEMINI_KEY="$(gcloud secrets versions access latest --secret="GEMINI_API_KEY" 2>/dev/null || true)"
MAPS_KEY="$(gcloud secrets versions access latest --secret="MAPS_API_KEY" 2>/dev/null || true)"

[[ -z "${GEMINI_KEY}" ]] && warn "GEMINI_API_KEY secret not found — skipping that secret."
[[ -z "${MAPS_KEY}" ]]   && warn "MAPS_API_KEY secret not found — skipping that secret."

# Generate a random WORKER_SECRET if not already set
WORKER_SECRET="$(openssl rand -hex 32)"

# ---------------------------------------------------------------------------
# Step 3 — Set GitHub Secrets
# ---------------------------------------------------------------------------
step "3/4 — Setting GitHub repository secrets"

gh secret set GCP_SA_KEY \
  --repo="${GITHUB_REPO}" \
  --body="$(cat "${KEY_FILE}")"
success "GCP_SA_KEY set."

if [[ -n "${GEMINI_KEY}" ]]; then
  gh secret set GEMINI_API_KEY \
    --repo="${GITHUB_REPO}" \
    --body="${GEMINI_KEY}"
  success "GEMINI_API_KEY set."
fi

if [[ -n "${MAPS_KEY}" ]]; then
  gh secret set VITE_GOOGLE_MAPS_API_KEY \
    --repo="${GITHUB_REPO}" \
    --body="${MAPS_KEY}"
  success "VITE_GOOGLE_MAPS_API_KEY set."
fi

gh secret set WORKER_SECRET \
  --repo="${GITHUB_REPO}" \
  --body="${WORKER_SECRET}"
success "WORKER_SECRET set (randomly generated)."

# ---------------------------------------------------------------------------
# Step 4 — Set GitHub repository variables
# ---------------------------------------------------------------------------
step "4/4 — Setting GitHub repository variables"

set_var() {
  local NAME="$1"
  local VALUE="$2"
  gh variable set "${NAME}" --repo="${GITHUB_REPO}" --body="${VALUE}"
  success "Variable ${NAME} = ${VALUE}"
}

set_var "GCP_PROJECT_ID"        "${PROJECT_ID}"
set_var "FIREBASE_DATABASE_ID"  "${FIREBASE_DB_ID}"
set_var "GCP_REGION"            "${REGION}"
set_var "CLOUD_RUN_SERVICE_NAME" "${SERVICE_NAME}"
set_var "BOOTSTRAP_ADMIN_EMAIL" "${ADMIN_EMAIL}"

# ---------------------------------------------------------------------------
# Done
# ---------------------------------------------------------------------------
echo ""
echo -e "${BOLD}✅ GitHub Actions wiring complete.${RESET}"
echo ""
echo "The following workflows are now ready to run:"
echo "  • .github/workflows/deploy.yml   — triggered on push to main"
echo "  • .github/workflows/ingest.yml   — runs every 6 hours"
echo ""
echo "Remove the temporary key file when no longer needed:"
echo "  rm ${KEY_FILE}"
echo ""

# Security reminder
warn "The service account key at ${KEY_FILE} grants admin access to ${PROJECT_ID}."
warn "Delete it or store it securely once GitHub has been configured."
