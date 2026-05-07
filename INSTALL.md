# 🚀 Installation Guide — Atos-Go-Next

This guide explains how to deploy a fresh copy of Atos-Go-Next into a blank
Google Cloud project.  The process is almost fully automated: fill in one
config file, run one script, and you have a running deployment with all demo
content seeded and a single bootstrap admin ready to sign in.

---

## 📋 Table of Contents

1. [Prerequisites](#1-prerequisites)
2. [Quick Start](#2-quick-start)
3. [What the Setup Script Does](#3-what-the-setup-script-does)
4. [Manual Steps](#4-manual-steps-you-must-do-yourself)
5. [Wiring GitHub Actions (CI/CD)](#5-wiring-github-actions-cicd)
6. [Adding More Users](#6-adding-more-users)
7. [Troubleshooting](#7-troubleshooting)
8. [Teardown](#8-teardown)

---

## 1. Prerequisites

### Tools (must all be in `$PATH`)

| Tool | Version | Install |
|------|---------|---------|
| **gcloud** (Google Cloud SDK) | any recent | [cloud.google.com/sdk](https://cloud.google.com/sdk/docs/install) |
| **firebase-tools** | ≥ 13 | `npm install -g firebase-tools` |
| **Node.js** | 20.x | [nodejs.org](https://nodejs.org/) |
| **npm** | 9+ | bundled with Node.js |
| **gh** (GitHub CLI) | any | [cli.github.com](https://cli.github.com/) — only needed for CI/CD wiring |

### Google Cloud permissions

Your Google account (or service account) must have at minimum:
- **Editor** or **Owner** role on the target project, **or**
- The following individual roles: `roles/run.admin`, `roles/iam.serviceAccountAdmin`,
  `roles/secretmanager.admin`, `roles/datastore.owner`, `roles/firebase.admin`,
  `roles/cloudbuild.builds.editor`, `roles/artifactregistry.admin`

### Authenticate CLI tools before running the script

```bash
# Authenticate gcloud
gcloud auth login
gcloud auth application-default login

# Authenticate Firebase CLI
firebase login
```

---

## 2. Quick Start

```bash
# 1. Clone the repository
git clone https://github.com/YOUR_ORG/Atos-Go-Next.git
cd Atos-Go-Next

# 2. Install Node dependencies
npm install --legacy-peer-deps

# 3. Create your install config from the example
cp install.config.json.example install.config.json

# 4. Edit install.config.json with your values (see below)
#    Required fields:
#      bootstrap_admin_email   — the one admin user for the new deployment
#      gcp_project_id          — your blank Google Cloud project ID
#      firebase_database_id    — name for the Firestore named database
#    Optional but recommended:
#      gcp_region              — Cloud Run region  (default: us-central1)
#      allowed_domain          — restrict Google OAuth to one email domain
#      cloud_run_service_name  — Cloud Run service name (default: atos-go-next)
#      github_repo             — org/repo for CI/CD wiring (e.g. myorg/myrepo)

# 5. Run the setup script
bash scripts/setup-gcp-infra.sh
```

The script will prompt you to paste two API keys (Gemini and Maps) and will
take approximately 5–10 minutes to complete.

---

## 3. What the Setup Script Does

The script (`scripts/setup-gcp-infra.sh`) performs the following steps in
order.  If any step fails you can re-run the script — it is idempotent.

| Step | What happens |
|------|-------------|
| **1** | Sets the active `gcloud` project to `gcp_project_id` |
| **2** | Enables all required GCP APIs (Firestore, Cloud Run, Secret Manager, Vertex AI, Maps, Artifact Registry, Cloud Build, IAM, Firebase) |
| **3** | Creates a Firestore **named database** with ID `firebase_database_id` in `gcp_region` |
| **4** | Creates a dedicated service account (`<service-name>-sa@...`) and grants it the minimum-required IAM roles |
| **5** | Prompts you to paste your **Gemini API key**, **Google Maps API key**, and **Firebase Web SDK config JSON**, then stores them in Secret Manager |
| **6** | Deploys Firestore security rules (`firestore.rules`) and Firebase Storage rules (`storage.rules`) via `firebase deploy` |
| **7** | Runs `scripts/seed-demo-data.ts` — clears transient user data, seeds the bootstrap admin, and writes the `System_Config/bootstrap` document |
| **8** | Builds the application and deploys it to **Cloud Run** with all environment variables and secrets wired |
| **9** | Deploys the built frontend to **Firebase Hosting** and patches `firebase.json` if the service name or region was customised |
| **10** | Prints the live URLs and lists the manual steps still required |

### What data is preserved vs. cleared

| Collection | After bootstrap |
|-----------|----------------|
| `demos` | ✅ Preserved (demo content) |
| `Next26_Knowledge` | ✅ Preserved (knowledge documents) |
| `users` | 🗑 Cleared (only the new bootstrap admin is seeded) |
| `runs` | 🗑 Cleared |
| `Next26_Leads` | 🗑 Cleared |
| `Next26_Photos` | 🗑 Cleared |
| `Next26_BingoBoards` | 🗑 Cleared |
| `Live_Briefing_Feed` | 🗑 Cleared |
| `Audit_Logs` | 🗑 Cleared |
| `Moderation_Logs` | 🗑 Cleared |
| `team_pins` | 🗑 Cleared |
| `audio_briefs` | 🗑 Cleared |
| `Authorized_Users` | ✅ Bootstrap admin seeded |
| `System_Config/bootstrap` | ✅ Written with adminEmail + allowedDomain |

---

## 4. Manual Steps (you must do yourself)

The following cannot be fully automated — complete them before signing in for
the first time.

### 4.1 Enable billing

Cloud Run and some GCP APIs require an active billing account.

1. Go to [console.cloud.google.com/billing](https://console.cloud.google.com/billing)
2. Link your project to a billing account.

### 4.2 Accept Gemini API Terms of Service

1. Open [aistudio.google.com](https://aistudio.google.com)
2. Sign in and accept the Terms of Service for the project.

### 4.3 Configure the OAuth consent screen

Google Sign-In requires the OAuth consent screen to be configured.

1. Open [console.cloud.google.com/apis/credentials/consent](https://console.cloud.google.com/apis/credentials/consent)
2. Choose **Internal** (Workspace accounts only) or **External**.
3. Fill in the required fields (App name, support email, developer contact).
4. Add the scopes `email`, `profile`, `openid`.
5. If **External**, add your test users or publish the app.

### 4.4 Create an OAuth 2.0 Web Client ID

1. Open [console.cloud.google.com/apis/credentials](https://console.cloud.google.com/apis/credentials)
2. Click **+ Create Credentials → OAuth client ID**.
3. Choose **Web application**.
4. Add your Firebase Hosting domain (e.g. `your-project.web.app`) to
   **Authorised JavaScript origins**.
5. Add the same domain to **Authorised redirect URIs** with `/__/auth/handler`.
6. Copy the **Client ID** — paste it into your Firebase project's
   Authentication → Sign-in method → Google settings.

### 4.5 Authorise domains in Firebase Authentication

1. Open the Firebase Console → **Authentication → Settings → Authorised domains**.
2. Add your Cloud Run URL (`https://atos-go-next-xxxx-uw.a.run.app`).
3. Add your Firebase Hosting URL (`https://your-project.web.app`).

### 4.6 Enable the Maps JavaScript API for the correct project

1. Open [console.cloud.google.com/apis/library/maps-javascript-backend.googleapis.com](https://console.cloud.google.com/apis/library/maps-javascript-backend.googleapis.com)
2. Enable the API and ensure billing is active.

---

## 5. Wiring GitHub Actions (CI/CD)

This optional step configures the existing GitHub Actions workflows
(`deploy.yml` and `ingest.yml`) so that every push to `main` automatically
rebuilds and redeploys the application.

### Prerequisites

- **gh** CLI installed and authenticated (`gh auth login`).
- `github_repo` set in `install.config.json` (e.g. `"myorg/myrepo"`).
- The infrastructure setup script has already been run (service account and
  secrets exist in Secret Manager).

### Run the wiring script

```bash
bash scripts/setup-github-actions.sh
```

The script:
1. Creates a service account key JSON and uploads it as the `GCP_SA_KEY` secret.
2. Copies `GEMINI_API_KEY` and `MAPS_API_KEY` from Secret Manager to GitHub Secrets.
3. Generates a random `WORKER_SECRET` and stores it as a GitHub Secret.
4. Sets the repository variables `GCP_PROJECT_ID`, `FIREBASE_DATABASE_ID`,
   `GCP_REGION`, `CLOUD_RUN_SERVICE_NAME`, and `BOOTSTRAP_ADMIN_EMAIL`.

### Required GitHub repository variables (set automatically)

| Variable | Description |
|----------|-------------|
| `GCP_PROJECT_ID` | Your Google Cloud project ID |
| `FIREBASE_DATABASE_ID` | Firestore named database ID |
| `GCP_REGION` | Cloud Run deployment region |
| `CLOUD_RUN_SERVICE_NAME` | Cloud Run service name |
| `BOOTSTRAP_ADMIN_EMAIL` | Bootstrap admin email (used in Cloud Run env) |

### Required GitHub Secrets (set automatically)

| Secret | Description |
|--------|-------------|
| `GCP_SA_KEY` | Service account key JSON for gcloud/Firebase auth |
| `GEMINI_API_KEY` | Google AI Studio / Gemini API key |
| `VITE_GOOGLE_MAPS_API_KEY` | Google Maps JavaScript API key |
| `WORKER_SECRET` | Random secret for the ingestion worker |

---

## 6. Adding More Users

After you have signed in as the bootstrap admin:

1. Navigate to the **Admin Dashboard** (top-right menu → Admin).
2. Click **Add User**, enter the email address and desired role.
3. The user will appear in the `users` Firestore collection with
   `status: invited`.
4. When they sign in with their Google account they are automatically
   provisioned with the assigned role.

> Only Google accounts with a verified email address can sign in.
> If `allowed_domain` was set in `install.config.json`, only users from
> that domain can authenticate.

---

## 7. Troubleshooting

### `Permission denied` when running the setup script

Ensure you are authenticated and have the required roles:
```bash
gcloud auth login
gcloud auth application-default login
gcloud config set project YOUR_PROJECT_ID
```

### `API not enabled` errors

Re-run the script — step 2 enables all required APIs but propagation can take
30–60 seconds.  The script is idempotent.

### `firebase: command not found`

```bash
npm install -g firebase-tools
firebase login
```

### Cloud Run deployment fails with `Build failed`

Check the Cloud Build logs:
```bash
gcloud builds list --project YOUR_PROJECT_ID --limit=5
gcloud builds log $(gcloud builds list --project YOUR_PROJECT_ID --limit=1 --format='value(id)')
```

### `Firestore permission-denied` on first sign-in

This usually means the `System_Config/bootstrap` document was not seeded or
the Firestore rules were not deployed.  Re-run:
```bash
firebase deploy --only firestore:rules --project YOUR_PROJECT_ID
FIREBASE_PROJECT_ID=YOUR_PROJECT_ID FIREBASE_DATABASE_ID=YOUR_DB_ID \
  npx tsx scripts/seed-demo-data.ts
```

### `Missing Gemini API key` error at runtime

The `GEMINI_API_KEY` secret was not created or not linked to the Cloud Run
service.  Add/update the secret and re-deploy:
```bash
printf 'YOUR_KEY' | gcloud secrets versions add GEMINI_API_KEY --data-file=-
gcloud run services update atos-go-next \
  --region YOUR_REGION \
  --set-secrets="GOOGLE_GENAI_API_KEY=GEMINI_API_KEY:latest"
```

### The bootstrap admin cannot sign in after bootstrap

Verify the `System_Config/bootstrap` document exists:
```bash
gcloud firestore documents describe \
  "projects/YOUR_PROJECT_ID/databases/YOUR_DB_ID/documents/System_Config/bootstrap"
```
If it is missing, re-run the seed script.

---

## 8. Teardown

To completely remove the deployment:

```bash
# Delete the Cloud Run service
gcloud run services delete atos-go-next --region YOUR_REGION

# Delete Firebase Hosting site data
firebase hosting:disable --project YOUR_PROJECT_ID

# Delete Firestore database (DESTRUCTIVE — loses all data)
gcloud firestore databases delete --database YOUR_DB_ID

# Delete secrets
gcloud secrets delete GEMINI_API_KEY
gcloud secrets delete MAPS_API_KEY
gcloud secrets delete FIREBASE_WEB_CONFIG

# Delete service account
gcloud iam service-accounts delete atos-go-next-sa@YOUR_PROJECT_ID.iam.gserviceaccount.com

# Or simply delete the entire project (most thorough)
gcloud projects delete YOUR_PROJECT_ID
```

> ⚠️ Deleting the GCP project is irreversible and removes all billing,
> data, and associated resources.

---

<div align="center">
  Built with ❤️ for <strong>Google Next</strong> by the Atos team
</div>
