# 🚀 Atos-Go-Next

> A full-stack conference intelligence platform for **Google Next** — powered by AI, real-time data, and interactive maps.

Atos-Go-Next is an enterprise-grade web application built for Atos strategy experts attending Google Next conferences. It combines Retrieval-Augmented Generation (RAG), Firestore Vector Search, interactive Google Maps, and a modern React dashboard to deliver real-time insights, networking tools, and document analysis.

---

## 📋 Table of Contents

- [Key Features](#-key-features)
- [Tech Stack](#-tech-stack)
- [Getting Started](#-getting-started)
- [Available Scripts](#-available-scripts)
- [Project Structure](#-project-structure)
- [Environment Variables](#-environment-variables)
- [Deployment](#-deployment)
- [Contributing](#-contributing)
- [License](#-license)

---

## ✨ Key Features

- 🗺️ **Interactive Maps** — Google Maps integration for venue navigation and session locations
- 🤖 **AI Strategy Insights** — Gemini 2.5 Flash via Genkit 1.x for document Q&A and real-time summaries
- 🔥 **Real-time Updates** — Live data powered by Firebase Firestore
- 📄 **Document Processing** — Upload and analyze PDF and Word documents through the Admin Dashboard
- 🔐 **Secure Authentication** — Domain-restricted Google OAuth for corporate accounts
- 🎯 **Team Networking** — Attendee profiles, team gallery, and radar views
- 📊 **Analytics Dashboard** — Recharts-powered data visualizations
- 🎲 **Conference Bingo** — Interactive engagement feature for attendees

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
| Framer Motion | ^12.0.0 | Animations |
| Recharts | ^2.12.7 | Data visualization |

### Backend
| Technology | Version | Purpose |
|---|---|---|
| Node.js | 20.x | Runtime |
| Express | ^4.19.2 | HTTP server |
| esbuild | ^0.20.2 | Server bundler |
| Helmet | ^7.1.0 | Security headers |
| express-rate-limit | ^7.2.0 | Rate limiting |

### 🤖 AI & ML
| Technology | Version | Purpose |
|---|---|---|
| Genkit | ^1.31.0 | AI orchestration framework |
| @genkit-ai/google-genai | ^1.30.1 | Gemini API plugin |
| @genkit-ai/firebase | ^1.30.1 | Firebase Genkit plugin |
| Gemini 2.5 Flash | latest | Large language model |

### ☁️ Infrastructure
| Technology | Purpose |
|---|---|
| Google Cloud Run | Containerized backend hosting |
| Firebase Hosting | Frontend static site hosting |
| Firestore (Vector Search) | Database & semantic search |
| Firebase Authentication | User identity management |
| GitHub Actions | CI/CD pipeline |

### 📚 Libraries
| Library | Purpose |
|---|---|
| @react-google-maps/api | Interactive maps |
| pdfjs-dist | PDF document rendering |
| mammoth | Word document processing |
| react-hot-toast | Toast notifications |
| react-markdown | Markdown rendering |
| lucide-react | Icon library |
| zod | Schema validation |

---

## 🏁 Getting Started

### Prerequisites

- **Node.js** v20 or higher
- **npm** v9 or higher
- A **Google Cloud** project with the following APIs enabled:
  - Gemini API
  - Maps JavaScript API
  - Firebase / Firestore

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/Rob-Atos/Atos-Go-Next.git
   cd Atos-Go-Next
   ```

2. **Install dependencies** (the `--legacy-peer-deps` flag is required due to React ecosystem version constraints)
   ```bash
   npm install --legacy-peer-deps
   ```

3. **Set up environment variables**
   ```bash
   cp .env.example .env
   # Edit .env with your credentials (see Environment Variables section)
   ```

4. **Start the development server**
   ```bash
   npm run dev
   ```

5. Open your browser at `http://localhost:5173`

---

## 📜 Available Scripts

| Script | Command | Description |
|---|---|---|
| **dev** | `npm run dev` | Start the Vite development server with hot reload |
| **build** | `npm run build` | Build frontend (Vite) and bundle backend (esbuild) into `dist/` |
| **start** | `npm start` | Run the production server from `dist/server.js` |
| **preview** | `npm run preview` | Preview the production build locally |

---

## 📁 Project Structure

```
Atos-Go-Next/
├── src/
│   ├── components/         # React UI components
│   │   ├── AdminDashboard.tsx
│   │   ├── AtosIntel.tsx   # AI-powered insights
│   │   ├── Bingo.tsx       # Conference bingo game
│   │   ├── HomeDashboard.tsx
│   │   ├── Networker.tsx   # Attendee networking
│   │   ├── TeamGallery.tsx
│   │   ├── TeamRadar.tsx
│   │   └── ...
│   ├── contexts/           # React context providers
│   ├── lib/                # Shared utilities & Firebase config
│   ├── services/           # API and external service calls
│   ├── scripts/            # Utility scripts
│   ├── types.ts            # Shared TypeScript types
│   ├── App.tsx             # Root application component
│   └── main.tsx            # Application entry point
├── functions/              # Firebase Cloud Functions
├── public/                 # Static assets
├── server.ts               # Express backend entry point
├── Dockerfile              # Multi-stage Docker build
├── firebase.json           # Firebase project configuration
├── vite.config.ts          # Vite build configuration
├── tsconfig.json           # TypeScript configuration
└── .env.example            # Environment variable template
```

---

## 🔑 Environment Variables

Copy `.env.example` to `.env` and fill in your credentials:

```env
# Firebase Admin SDK (Backend)
FIREBASE_PROJECT_ID=your-firebase-project-id
FIREBASE_CLIENT_EMAIL=your-service-account@project.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"

# AI
GOOGLE_GENAI_API_KEY=your-gemini-api-key

# Maps (Frontend)
VITE_GOOGLE_MAPS_API_KEY=your-google-maps-api-key

# App
NODE_ENV=development
PORT=3000
```

> ⚠️ **Security**: Never commit your `.env` file. Backend secrets should be managed via **Google Cloud Secret Manager** in production.

---

## ☁️ Deployment

### Bootstrap a new Google Cloud project

The fastest way to deploy Atos-Go-Next into a **blank Google Cloud project** is
to use the included IaC installer:

```bash
# 1. Fill in your project details
cp install.config.json.example install.config.json
# edit install.config.json — set bootstrap_admin_email, gcp_project_id, etc.

# 2. Run the one-shot setup script
bash scripts/setup-gcp-infra.sh
```

The script handles every step: enabling APIs, creating the Firestore database,
storing secrets, deploying rules, seeding demo data, and deploying to Cloud Run
and Firebase Hosting.

👉 **See [INSTALL.md](./INSTALL.md) for the complete step-by-step guide**,
including prerequisites, what data is cleared vs. preserved, manual steps that
cannot be automated, CI/CD wiring, and troubleshooting.

> **Bootstrap admin** — the admin email is no longer hardcoded in the source
> code.  Set `bootstrap_admin_email` in `install.config.json` (or the
> `BOOTSTRAP_ADMIN_EMAIL` environment variable) to configure which Google
> account receives the initial admin role.

---

### Manual / advanced deployment

<details>
<summary>Cloud Run (Backend) — manual commands</summary>

The application uses a **multi-stage Docker build** for an optimized production image:

```bash
# Build and push the Docker image
docker build -t gcr.io/YOUR_PROJECT_ID/atos-go-next .
docker push gcr.io/YOUR_PROJECT_ID/atos-go-next

# Deploy to Cloud Run
gcloud run deploy atos-go-next \
  --image gcr.io/YOUR_PROJECT_ID/atos-go-next \
  --platform managed \
  --port 8080 \
  --region us-central1 \
  --set-env-vars="BOOTSTRAP_ADMIN_EMAIL=admin@your-domain.com"
```

Deployment is also automated via **GitHub Actions** using the `.github/workflows/deploy.yml` workflow on every push to `main`.

</details>

<details>
<summary>Firebase Hosting (Frontend) — manual commands</summary>

```bash
# Build the frontend
npm run build

# Deploy to Firebase
firebase deploy --only hosting
```

</details>

---

## 🤝 Contributing

Contributions are welcome! Please follow these steps:

1. **Fork** the repository
2. **Create** a feature branch: `git checkout -b feature/your-feature-name`
3. **Commit** your changes: `git commit -m 'Add some feature'`
4. **Push** to the branch: `git push origin feature/your-feature-name`
5. **Open** a Pull Request

> 💡 Always use `npm install --legacy-peer-deps` when installing dependencies to avoid peer dependency conflicts.

---

## 📄 License

Internal Atos Strategic Tool. Unauthorized distribution is prohibited.

---

<div align="center">
  Built with ❤️ for <strong>Google Next</strong> by the Atos team
</div>
