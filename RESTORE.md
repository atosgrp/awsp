# ↩️ Restore / Rollback Plan

This document is the authoritative rollback guide for the **Atos Go-Next** production deployment. It is pinned to the commit that was stable when this guide was written. Follow these steps if a future change breaks the application and you need to return to a known-good state.

---

## 📌 Production Snapshot (Restore Target)

| Property | Value |
|---|---|
| **Git Commit SHA** | `b1b8134ccc81c0eccc21f3d181a79bca44884606` |
| **Branch** | `main` |
| **Cloud Run Service** | `atos-go-next` |
| **Cloud Run Region** | `us-west1` |
| **GCP Project** | `supple-century-492713-e9` |
| **Firebase Hosting Project** | `supple-century-492713-e9` |
| **Firestore Database ID** | `ai-studio-d0b7bf10-959e-4831-849d-f5e8e98356f5` |

---

## 🛑 Before You Roll Back — Diagnosis Checklist

Before reverting, confirm the type and scope of the break:

- [ ] **Is it a frontend-only issue?** (blank page, missing UI, JavaScript errors in browser console)
- [ ] **Is it a backend/API issue?** (`/api/*` returns errors, Firestore reads fail, Gemini calls fail)
- [ ] **Is it a Firestore rules issue?** (`permission-denied` errors in browser console or server logs)
- [ ] **Is it a Storage rules issue?** (photo uploads or knowledge-base uploads failing)
- [ ] **Is it a configuration/environment variable issue?** (missing API keys, wrong DB ID)
- [ ] **Did the issue start immediately after a deploy?** (if yes, rollback; if no, investigate data/config first)

Check Cloud Run logs first — many issues can be fixed with a config change rather than a full rollback:

```bash
gcloud run services logs read atos-go-next --region us-west1 --limit 50
```

---

## 🔄 Rollback Options

There are three levels of rollback. Use the most targeted one that fixes the problem.

---

### Option A — Roll Back Cloud Run Only (Fastest, < 2 minutes)

Use this when only the backend is broken and the issue was introduced in the last deploy.

Cloud Run keeps a revision history. You can redirect traffic to any previous revision without touching the code.

**Step 1 — List recent revisions:**
```bash
gcloud run revisions list \
  --service atos-go-next \
  --region us-west1 \
  --project supple-century-492713-e9
```

Look for the revision that was serving traffic before the broken deploy. Revision names follow the pattern `atos-go-next-XXXXX`.

**Step 2 — Migrate traffic back to the previous revision:**
```bash
gcloud run services update-traffic atos-go-next \
  --region us-west1 \
  --project supple-century-492713-e9 \
  --to-revisions PREVIOUS_REVISION_NAME=100
```

Replace `PREVIOUS_REVISION_NAME` with the revision name from Step 1.

**Step 3 — Verify:**
```bash
gcloud run services describe atos-go-next \
  --region us-west1 \
  --project supple-century-492713-e9 \
  --format="value(status.traffic)"
```

Confirm 100% traffic is on the previous revision.

---

### Option B — Roll Back Firebase Hosting Only

Use this when only the frontend (React SPA) is broken.

Firebase Hosting keeps a full release history. You can revert to any previous deploy in seconds from the Firebase console or CLI.

**Via Firebase Console (easiest):**

1. Go to [Firebase Console](https://console.firebase.google.com/project/supple-century-492713-e9/hosting/sites) → Hosting
2. Click on the current site
3. Find the release history and click the three-dot menu on the last known good release
4. Click **Rollback**

**Via CLI:**

```bash
# List recent hosting releases
firebase hosting:releases:list --project supple-century-492713-e9

# Roll back to a specific version (copy the version ID from the list above)
firebase hosting:rollback --project supple-century-492713-e9
```

---

### Option C — Full Code + Infrastructure Rollback (Complete Reset)

Use this when both frontend and backend are broken, or when you need to guarantee the exact state of the restore target commit.

#### Step 1 — Reset the Code

```bash
# On your local machine, in the repo directory:
git fetch origin
git checkout main
git reset --hard b1b8134ccc81c0eccc21f3d181a79bca44884606
```

> ⚠️ This is a destructive local operation. It does not affect remote history.

If you need to push this state to `main` (to trigger CI/CD):

```bash
# This force-pushes the restore target commit to main, triggering a fresh deploy.
# Coordinate with the team before doing this — it overwrites recent commits.
git push origin main --force
```

The GitHub Actions `deploy.yml` workflow will automatically trigger and redeploy both Cloud Run and Firebase Hosting from the restore target commit.

#### Step 2 — Manually Trigger Deployment (if not using force-push)

If you prefer to deploy without rewriting git history, build and deploy directly from the checked-out commit:

```bash
# Install dependencies
npm install --legacy-peer-deps

# Build
npm run build

# Deploy to Cloud Run from source
gcloud run deploy atos-go-next \
  --source . \
  --platform managed \
  --region us-west1 \
  --project supple-century-492713-e9 \
  --allow-unauthenticated

# Deploy frontend to Firebase Hosting
firebase deploy --only hosting --project supple-century-492713-e9
```

#### Step 3 — Restore Firestore Security Rules

If the Firestore rules were changed and need to be reverted:

```bash
# The rules at the restore target commit are in firestore.rules
# Deploy them:
firebase deploy --only firestore:rules --project supple-century-492713-e9
```

#### Step 4 — Restore Storage Security Rules

```bash
firebase deploy --only storage --project supple-century-492713-e9
```

---

## 🔧 Environment Variable Restore

If the Cloud Run service environment variables were accidentally changed, restore them:

```bash
gcloud run services update atos-go-next \
  --region us-west1 \
  --project supple-century-492713-e9 \
  --set-env-vars "NODE_ENV=production,FIREBASE_PROJECT_ID=supple-century-492713-e9,FIREBASE_DATABASE_ID=ai-studio-d0b7bf10-959e-4831-849d-f5e8e98356f5" \
  --set-env-vars "VITE_FIREBASE_API_KEY=<value>,VITE_FIREBASE_AUTH_DOMAIN=<value>,VITE_FIREBASE_PROJECT_ID=supple-century-492713-e9,VITE_FIREBASE_STORAGE_BUCKET=<value>,VITE_FIREBASE_MESSAGING_SENDER_ID=<value>,VITE_FIREBASE_APP_ID=<value>" \
  --update-secrets "GOOGLE_GENAI_API_KEY=GEMINI_API_KEY:latest"
```

> Replace `<value>` placeholders with the actual values from your Firebase project console or your securely stored credentials record.

To verify current environment variable settings without exposing values:

```bash
gcloud run services describe atos-go-next \
  --region us-west1 \
  --project supple-century-492713-e9 \
  --format="yaml(spec.template.spec.containers[0].env)"
```

---

## ✅ Post-Rollback Verification Checklist

After any rollback, run through these checks to confirm the application is healthy:

- [ ] Open the application URL in an incognito browser window (find it with `gcloud run services describe atos-go-next --region us-west1 --format="value(status.url)"` or via Firebase Hosting in the console)
- [ ] The landing page / sign-in screen loads without errors
- [ ] Sign in with a known-good Google account — you reach the Home Dashboard
- [ ] Navigate to **The Pulse** (`/pulse`) — briefing cards load
- [ ] Navigate to **Atos Intel** — type a test question (e.g. "What is Atos?") — Gemini responds
- [ ] Navigate to **Team Radar** (`/radar`) — the Google Maps view loads
- [ ] Navigate to **Networker** (`/networker`) — the lead list loads
- [ ] If you are an admin: navigate to **Admin** (`/admin`) — the user table loads
- [ ] Check Cloud Run logs for any `ERROR` or `❌` entries: `gcloud run services logs read atos-go-next --region us-west1 --limit 20`

---

## 📦 Creating a New Restore Point

Whenever the application reaches a new known-good stable state, update this file:

1. Get the latest commit SHA:
   ```bash
   git rev-parse HEAD
   ```
2. Update the **Production Snapshot** table at the top of this file with the new SHA.
3. Commit and push the update:
   ```bash
   git add RESTORE.md
   git commit -m "docs: update restore point to <new-sha>"
   git push origin main
   ```

---

## 📞 Key Resources

| Resource | Link / Command |
|---|---|
| Firebase Console | https://console.firebase.google.com/project/supple-century-492713-e9 |
| Cloud Run Console | https://console.cloud.google.com/run?project=supple-century-492713-e9 |
| GCP Secret Manager | https://console.cloud.google.com/security/secret-manager?project=supple-century-492713-e9 |
| GitHub Actions | https://github.com/Rob-Atos/Atos-Go-Next/actions |
| GitHub Repository | https://github.com/Rob-Atos/Atos-Go-Next |
| View Cloud Run logs | `gcloud run services logs read atos-go-next --region us-west1 --limit 50` |
| List Cloud Run revisions | `gcloud run revisions list --service atos-go-next --region us-west1` |
