# 🚀 Atos Go-Next

> A full-stack conference intelligence platform for **Google Next** — powered by AI, real-time data, and interactive maps.

Atos Go-Next is an enterprise-grade web application built for Atos sales professionals attending Google Next conferences. It combines Retrieval-Augmented Generation (RAG), Firestore Vector Search, a live AI briefing feed ("The Pulse"), lead capture tools, Google Maps integration, and a modern React dashboard to deliver real-time insights, networking tools, and document analysis.

---

## 📋 Table of Contents

- [Key Features](#-key-features)
- [Application Routes](#-application-routes)
- [Tech Stack](#-tech-stack)
- [Getting Started (Local Development)](#-getting-started-local-development)
- [Available Scripts](#-available-scripts)
- [Admin Scripts](#-admin-scripts)
- [Project Structure](#-project-structure)
- [Environment Variables](#-environment-variables)
- [Architecture Overview](#-architecture-overview)
- [Deployment](#-deployment)
- [CI/CD Pipelines](#-cicd-pipelines)
- [Access Control](#-access-control)
- [Contributing](#-contributing)
- [Rollback / Restore](#-rollback--restore)
- [License](#-license)

---

## ✨ Key Features

| Feature | Description |
|---|---|
| 🏠 **Home Dashboard** | Session agenda, live stats, and quick-links |
| 🎬 **Demo Manager** | Structured playbook for running customer demos with scripts, architecture maps, and code samples |
| 🤝 **Networker** | Lead capture with badge photo scanning (Gemini Vision), voice notes, and heat-rating |
| 🗺️ **Team Radar** | Google Maps live view of where team members are pinned at the venue |
| 📸 **Team Gallery** | Shared photo wall for bingo challenge completions and general conference moments |
| 📰 **The Pulse** | Live AI briefing feed — ingests RSS/news every 6 hours via a scheduled GitHub Actions workflow, summarized by Gemini 2.5 Flash with strategic Atos context |
| 🤖 **Atos Intel** | Document Q&A and strategy insights via RAG (Firestore Vector Search + Gemini 2.5 Flash) |
| 🎲 **Conference Bingo** | Per-user bingo board with photo proof completion |
| 🔐 **Admin Dashboard** | User management, knowledge base uploads (PDF/Word), audit logs, and feed config |

---

## 🗺️ Application Routes

| Path | Component | Access |
|---|---|---|
| `/` | HomeDashboard | Authenticated users |
| `/demos` | DemoView | Authenticated users |
| `/networker` | Networker | Authenticated users |
| `/bingo` | Bingo | Authenticated users |
| `/gallery` | TeamGallery | Authenticated users |
| `/pulse` | AtosIntel (Live Feed) | Authenticated users |
| `/radar` | TeamRadar | Authenticated users |
| `/admin` | AdminDashboard | Admin role only |

---

## 🛠️ Tech Stack

### Frontend
| Technology | Version | Purpose |
|---|---|---|
| React | ^18.3.1 | UI framework |
| Vite | ^5.2.10 | Build tool & dev server |
| TypeScript | ^5.4.5 | Type safety |
| Tailwind CSS | ^4.0.0 | Utility-first styling |
| React Router DOM | ^7.0.0 | Client-side routing |
| Framer Motion (motion) | ^12.0.0 | Animations |
| Recharts | ^2.12.7 | Data visualization |
| lucide-react | ^0.470.0 | Icon library |
| react-markdown | ^9.0.1 | Markdown rendering |
| react-hot-toast | ^2.4.1 | Toast notifications |
| @react-google-maps/api | ^2.20.0 | Interactive maps |
| pdfjs-dist | ^4.0.0 | PDF rendering |
| mammoth | ^1.12.0 | Word document parsing |
| zod | ^3.23.8 | Schema validation |

### Backend
| Technology | Version | Purpose |
|---|---|---|
| Node.js | 20.x | Runtime |
| Express | ^4.19.2 | HTTP server |
| esbuild | ^0.20.2 | Server bundler |
| Helmet | ^7.1.0 | Security headers |
| express-rate-limit | ^7.2.0 | Rate limiting |
| cors | ^2.8.5 | CORS handling |
| dotenv | ^16.4.5 | Environment variable loading |

### 🤖 AI & ML
| Technology | Version | Purpose |
|---|---|---|
| Genkit | ^1.31.0 | AI orchestration framework |
| @genkit-ai/google-genai | ^1.30.1 | Gemini API plugin for Genkit |
| @genkit-ai/firebase | ^1.30.1 | Firebase Genkit plugin |
| @google/genai | ^1.50.1 | Direct Gemini SDK (embeddings + vision) |
| Gemini 2.5 Flash | — | LLM for Q&A, summarization, badge OCR |
| gemini-embedding-001 | — | 768-dimension text embeddings for RAG |

### ☁️ Infrastructure
| Technology | Purpose |
|---|---|
| Google Cloud Run (us-west1) | Containerized backend — serves `/api/*` |
| Firebase Hosting | React SPA + rewrites `/api/**` to Cloud Run |
| Firestore (named database) | Primary database with COSINE vector index for RAG |
| Firebase Authentication | Google OAuth with custom JWT claims for roles |
| Firebase Storage | Knowledge-base documents and lead badge photos |
| GitHub Actions | CI/CD — deploy on push to `main`, feed ingestion every 6 h |
| GCP Secret Manager | Stores `GEMINI_API_KEY` for Cloud Run at runtime |

---

## 🏁 Getting Started (Local Development)

> **Note:** These instructions are written for a junior developer starting from scratch. Follow each step carefully and in order.

### Step 1 — Verify Prerequisites

You need the following tools installed on your machine before you begin.

| Tool | Required Version | How to check | Install guide |
|---|---|---|---|
| Node.js | **v20 or higher** | `node --version` | https://nodejs.org/en/download |
| npm | **v9 or higher** | `npm --version` | Bundled with Node.js |
| Git | any recent version | `git --version` | https://git-scm.com/downloads |
| Google Cloud SDK (`gcloud`) | any recent version | `gcloud --version` | https://cloud.google.com/sdk/docs/install |
| Firebase CLI | any recent version | `firebase --version` | `npm install -g firebase-tools` |

> 💡 If `node --version` returns something older than `v20`, install the latest LTS release from [nodejs.org](https://nodejs.org/en/download).

---

### Step 2 — Clone the Repository

```bash
git clone https://github.com/Rob-Atos/Atos-Go-Next.git
cd Atos-Go-Next
```

---

### Step 3 — Install Dependencies

> ⚠️ The `--legacy-peer-deps` flag is **required**. Without it, npm will error out due to version constraints in the React ecosystem. Always use this flag when installing packages in this project.

```bash
npm install --legacy-peer-deps
```

This will take 1–2 minutes. You will see some `npm warn` messages — that is expected and safe to ignore.

---

### Step 4 — Set Up Environment Variables

The application requires environment variables to connect to Firebase, Gemini, and Google Maps. All required variables are documented in `.env.example`.

```bash
# Create your local .env file from the template
cp .env.example .env
```

Now open `.env` in a text editor and fill in every value. See the [Environment Variables](#-environment-variables) section below for a detailed explanation of each variable and where to find its value.

> ⛔ **Never commit your `.env` file.** It is already listed in `.gitignore`. Double-check before pushing any commits.

---

### Step 5 — Start the Development Server

The frontend Vite dev server runs on port **5173**. The Express backend reads from port **3000** by default (set by the `PORT` env var). In development, Vite proxies all `/api/*` requests to `localhost:3000` automatically.

**Terminal 1 — Start the backend:**
```bash
node --loader tsx/esm server.ts
# Or use the tsx helper:
npx tsx server.ts
```

**Terminal 2 — Start the frontend:**
```bash
npm run dev
```

Open your browser at **http://localhost:5173**

> 💡 You will see a Google sign-in screen. You must sign in with an `@atos.net` or `@eviden.com` account that has been whitelisted by an admin (or that is listed as a bootstrap admin in `server.ts`).

---

### Step 6 — Verify the Setup

After signing in, you should see the Home Dashboard. If you encounter errors:

| Error message | Likely cause | Fix |
|---|---|---|
| `Missing Gemini API key` | `GOOGLE_GENAI_API_KEY` not set | Add the key to `.env` |
| `Missing required environment variables: FIREBASE_PROJECT_ID` | Missing Firebase env vars | Fill in all `FIREBASE_*` values in `.env` |
| `Failed to fetch Firebase config from server` | Backend not running | Start the backend in Terminal 1 |
| `permission-denied` in Firestore | Your account is not whitelisted | Ask an admin to add your email via the Admin Dashboard |

---

## 📜 Available Scripts

| Script | Command | Description |
|---|---|---|
| **dev** | `npm run dev` | Start the Vite development server with hot reload on port 5173 |
| **build** | `npm run build` | Build frontend (Vite → `dist/`) and bundle backend (esbuild → `dist/server.js`) |
| **start** | `npm start` | Run the compiled production server from `dist/server.js` |
| **preview** | `npm run preview` | Preview the production frontend build locally |

---

## 🔧 Admin Scripts

These one-off scripts are run manually by admins (or via CI) using `npx tsx`:

| Script | Command | When to run |
|---|---|---|
| **syncDocsWorker** | `npx tsx src/scripts/syncDocsWorker.ts` | After uploading new documents to the knowledge base — re-vectorises all documents for RAG search |
| **ingestNewsWorker** | `npx tsx src/scripts/ingestNewsWorker.ts` | Manually trigger a news feed ingestion (also runs automatically every 6 h via GitHub Actions) |
| **reanalyzeIcebreakers** | `npx tsx src/scripts/reanalyzeIcebreakers.ts` | Re-generate icebreaker text for existing briefing entries |

All scripts require the same environment variables as the main server. Ensure your `.env` is populated before running them.

---

## 📁 Project Structure

```
Atos-Go-Next/
├── src/
│   ├── components/             # React UI components (one file per page/feature)
│   │   ├── AdminDashboard.tsx  # User management, knowledge base, audit logs
│   │   ├── AtosIntel.tsx       # The Pulse live feed + AI document Q&A
│   │   ├── Bingo.tsx           # Conference bingo board
│   │   ├── DemoView.tsx        # Customer demo playbook
│   │   ├── ErrorBoundary.tsx   # React error boundary wrapper
│   │   ├── HomeDashboard.tsx   # Landing dashboard after sign-in
│   │   ├── Networker.tsx       # Lead capture with badge scanning
│   │   ├── Onboarding.tsx      # First-login profile setup
│   │   ├── ProfileSettings.tsx # User profile editor
│   │   ├── TeamGallery.tsx     # Shared photo wall
│   │   └── TeamRadar.tsx       # Google Maps team location view
│   ├── contexts/
│   │   └── AuthContext.tsx     # Firebase Auth state + role management
│   ├── lib/
│   │   ├── aiClient.ts         # Shared Gemini AI client helper
│   │   ├── briefingSchema.ts   # Zod schema for live briefing documents
│   │   ├── embeddingConfig.ts  # Single source of truth for embedding model + dimensions
│   │   ├── firebase.ts         # Firebase Web SDK init (fetches config from /api/config at runtime)
│   │   ├── firestoreError.ts   # Firestore error helpers
│   │   ├── intelFeedConfig.ts  # Intel feed configuration helpers
│   │   └── newsFeedIngestion.ts # News feed ingestion logic (shared with server)
│   ├── scripts/
│   │   ├── ingestNewsWorker.ts  # CLI: ingest latest news into Firestore
│   │   ├── reanalyzeIcebreakers.ts # CLI: regenerate icebreaker text
│   │   └── syncDocsWorker.ts   # CLI: vectorise knowledge base docs for RAG
│   ├── services/               # All Firestore/API data-access functions
│   │   ├── audioService.ts     # Audio brief playback proxy
│   │   ├── authService.ts      # Auth provisioning and domain checks
│   │   ├── bingoService.ts     # Bingo board CRUD
│   │   ├── demoService.ts      # Demo CRUD
│   │   ├── geminiService.ts    # Gemini prompting helpers
│   │   ├── intelService.ts     # Live briefing feed read/write
│   │   ├── knowledgeService.ts # Knowledge base document management
│   │   ├── leadService.ts      # Lead (contact) capture CRUD
│   │   ├── photoService.ts     # Team gallery photo management
│   │   ├── teamRadarService.ts # Team map pin management
│   │   └── userService.ts      # User profile and role management
│   ├── types.ts                # Shared TypeScript interfaces
│   ├── App.tsx                 # Root component, routing, and nav bar
│   ├── index.css               # Global styles (Tailwind base)
│   └── main.tsx                # App entry point — awaits Firebase init before mounting
├── functions/                  # Firebase Cloud Functions (currently minimal)
├── public/                     # Static assets served by Vite
├── .github/
│   └── workflows/
│       ├── deploy.yml          # CI/CD: build + deploy on push to main
│       └── ingest.yml          # Scheduled: run news ingestion every 6 h
├── server.ts                   # Express backend — API routes, Genkit AI, Firebase Admin
├── Dockerfile                  # Multi-stage Docker build for Cloud Run
├── firebase.json               # Firebase Hosting config (rewrites /api/** to Cloud Run)
├── firestore.rules             # Firestore security rules
├── storage.rules               # Firebase Storage security rules
├── firebase-blueprint.json     # Firebase project metadata reference
├── vite.config.ts              # Vite build + dev proxy config
├── tsconfig.json               # TypeScript config
├── .env.example                # Template for all required environment variables
└── RESTORE.md                  # Rollback instructions pinned to current production commit
```

---

## 🔑 Environment Variables

Copy `.env.example` to `.env` and fill in every value. **All variables are required** unless marked optional — the server will throw an error at startup if a required value is missing.

```env
# -----------------------------------------------------------------------
# Firebase Admin SDK — server-side only (never exposed to the browser)
# -----------------------------------------------------------------------
# Find FIREBASE_PROJECT_ID in your Firebase console → Project Settings → General
FIREBASE_PROJECT_ID=supple-century-492713-e9

# The named Firestore database ID (NOT "(default)") — find it in
# Firebase console → Firestore Database → the database name in the URL
FIREBASE_DATABASE_ID=ai-studio-d0b7bf10-959e-4831-849d-f5e8e98356f5

# Service account credentials for local development.
# In Cloud Run these are not needed — Application Default Credentials are used.
# Create a service account key in GCP → IAM → Service Accounts → your SA → Keys → Add Key
FIREBASE_CLIENT_EMAIL=your-service-account@supple-century-492713-e9.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"

# -----------------------------------------------------------------------
# Firebase Web SDK — served to the browser by the /api/config endpoint.
# These are NOT baked into the frontend bundle at build time.
# Find all values in: Firebase console → Project Settings → Your apps → Web app → Config
# -----------------------------------------------------------------------
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
VITE_FIREBASE_MEASUREMENT_ID=   # Optional — only needed if you use Firebase Analytics

# -----------------------------------------------------------------------
# Gemini AI — at least one of the two keys below is required.
# GOOGLE_GENAI_API_KEY is preferred; GEMINI_API_KEY is accepted as a fallback.
# Get a key at: https://aistudio.google.com/app/apikey
# -----------------------------------------------------------------------
GOOGLE_GENAI_API_KEY=
GEMINI_API_KEY=                 # Optional fallback

# -----------------------------------------------------------------------
# Google Maps — used by the Team Radar map component.
# Create a key at: https://console.cloud.google.com/google/maps-apis
# Make sure the "Maps JavaScript API" is enabled for your project.
# -----------------------------------------------------------------------
VITE_GOOGLE_MAPS_API_KEY=

# -----------------------------------------------------------------------
# App
# -----------------------------------------------------------------------
NODE_ENV=development
PORT=3000

# CORS — comma-separated list of allowed origins for the Express API.
# In production, set this to your Cloud Run service URL.
# Leave blank in development — all origins are allowed by default.
ALLOWED_ORIGIN=
```

> ⚠️ **Security reminder:** Never commit `.env` to git. In production, all secrets are stored in **GCP Secret Manager** and injected into Cloud Run at runtime. The only secret currently stored there is `GEMINI_API_KEY`.

---

## 🏛️ Architecture Overview

```
Browser (React SPA, Firebase Hosting)
       │
       │  GET /api/*  (Firebase Hosting rewrite → Cloud Run)
       ▼
 Cloud Run Service: atos-go-next  (us-west1)
       │   Express server + Genkit AI
       │
       ├── /api/config          → returns Firebase Web SDK config to the browser
       ├── /api/auth/**         → user provisioning + custom JWT claims
       ├── /api/ask             → RAG Q&A (Firestore vector search + Gemini)
       ├── /api/summarize       → document summarisation
       ├── /api/generate-image  → Gemini image generation
       ├── /api/audio/**        → audio brief proxy
       └── /api/ingest-news     → news feed ingestion trigger
       │
       ├── Firestore (named DB) — all application data + 768-dim COSINE vector index
       ├── Firebase Storage     — knowledge-base PDFs, badge photos
       └── Google Gemini API    — 2.5 Flash (LLM) + gemini-embedding-001 (embeddings)

GitHub Actions
  ├── deploy.yml  — on push to main: build Docker → deploy Cloud Run → deploy Firebase Hosting
  └── ingest.yml  — cron every 6 h: run ingestNewsWorker → write to Firestore Live_Briefing_Feed
```

> **Key design decision:** Firebase Web SDK configuration is **not** embedded in the frontend bundle. Instead, `src/lib/firebase.ts` calls `/api/config` at runtime, which lets all Firebase and API credentials live exclusively in Cloud Run environment variables — no Docker rebuild needed when keys rotate.

---

## ☁️ Deployment

### Automated (recommended)

Push to the `main` branch. GitHub Actions will automatically:

1. Install dependencies and build the project
2. Authenticate to GCP using the `GCP_SA_KEY` repository secret
3. Build and deploy the Docker image to Cloud Run (`us-west1`, service `atos-go-next`)
4. Deploy the compiled `dist/` folder to Firebase Hosting

The deployed Cloud Run service URL is injected into Firebase Hosting rewrites via `firebase.json`, so the frontend automatically routes `/api/**` to the backend.

### Manual Cloud Run Deployment

```bash
# Authenticate to GCP (run once)
gcloud auth login
gcloud config set project supple-century-492713-e9

# Build and deploy from source (Cloud Run builds the Docker image)
gcloud run deploy atos-go-next \
  --source . \
  --platform managed \
  --region us-west1 \
  --allow-unauthenticated

# Set required environment variables on the service
gcloud run services update atos-go-next \
  --region us-west1 \
  --set-env-vars NODE_ENV=production,FIREBASE_PROJECT_ID=supple-century-492713-e9,FIREBASE_DATABASE_ID=ai-studio-d0b7bf10-959e-4831-849d-f5e8e98356f5 \
  --set-env-vars VITE_FIREBASE_API_KEY=...,VITE_FIREBASE_AUTH_DOMAIN=...,VITE_FIREBASE_PROJECT_ID=...,VITE_FIREBASE_STORAGE_BUCKET=...,VITE_FIREBASE_MESSAGING_SENDER_ID=...,VITE_FIREBASE_APP_ID=... \
  --update-secrets GOOGLE_GENAI_API_KEY=GEMINI_API_KEY:latest
```

### Manual Firebase Hosting Deployment

```bash
# Install Firebase CLI (if not already installed)
npm install -g firebase-tools

# Log in to Firebase
firebase login

# Build the frontend
npm run build

# Deploy only the hosting (not Firestore rules or Functions)
firebase deploy --only hosting --project supple-century-492713-e9
```

### Deploy Firestore / Storage Rules

```bash
# Deploy Firestore security rules
firebase deploy --only firestore:rules --project supple-century-492713-e9

# Deploy Storage security rules
firebase deploy --only storage --project supple-century-492713-e9
```

---

## 🔄 CI/CD Pipelines

| Workflow file | Trigger | What it does |
|---|---|---|
| `.github/workflows/deploy.yml` | Push to `main` | Full production deploy (Cloud Run + Firebase Hosting) |
| `.github/workflows/ingest.yml` | Cron every 6 h + manual | Runs `ingestNewsWorker.ts` to pull fresh news into Firestore |

### Required GitHub Repository Secrets

| Secret | Used by | Description |
|---|---|---|
| `GCP_SA_KEY` | deploy.yml, ingest.yml | GCP service account JSON key with Cloud Run, Firebase, and Artifact Registry permissions |
| `VITE_GOOGLE_MAPS_API_KEY` | deploy.yml | Injected into `.env` at build time for Vite |
| `GOOGLE_GENAI_API_KEY` | ingest.yml | Gemini API key for the ingestion worker |
| `GEMINI_API_KEY` | ingest.yml | Fallback Gemini API key |
| `WORKER_SECRET` | ingest.yml | Secret for securing internal worker calls |

---

## 🔐 Access Control

The application uses a **whitelist-based access control** model:

1. **Bootstrap admins** — `rob.duffy@atos.net` and `rob.duffy@eviden.com` always have full admin rights. These are hardcoded in `server.ts` and `firestore.rules`.
2. **Admin-invited users** — An admin creates a user record in Firestore via the Admin Dashboard. The invited user can then sign in with their Google account.
3. **Roles** — `admin` (full access including Admin Dashboard) or `user` (standard access).
4. **Custom JWT claims** — After first login, the server sets `verified: true` and `role: <role>` as custom JWT claims on the Firebase Auth token, which are then checked by Firestore security rules.

> Users attempting to sign in who are not in the whitelist will see an "Access Denied" screen.

---

## 🤝 Contributing

1. **Branch** from `main`: `git checkout -b feature/your-feature-name`
2. **Install** dependencies: `npm install --legacy-peer-deps`
3. **Make** your changes — keep them focused and small
4. **Build** to verify: `npm run build`
5. **Commit** with a descriptive message: `git commit -m 'feat: describe what you changed'`
6. **Push** and open a Pull Request against `main`

> 💡 Always use `npm install --legacy-peer-deps` when installing or adding packages. Never use plain `npm install` alone — it will produce peer dependency errors.

---

## ↩️ Rollback / Restore

See **[RESTORE.md](./RESTORE.md)** for the full step-by-step rollback plan pinned to the current production commit.

---

## 📄 License

Internal Atos strategic tool. Unauthorized distribution is prohibited.

---

<div align="center">
  Built with ❤️ for <strong>Google Next</strong> by the Atos team
</div>
