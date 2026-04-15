import { readFileSync } from 'fs';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cors from 'cors';
import dotenv from 'dotenv';
import admin from 'firebase-admin';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import { genkit, z } from 'genkit';
import { googleAI } from '@genkit-ai/googleai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// This finds the config file exactly where the server.js is sitting
const configPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(readFileSync(configPath, 'utf-8'));

// 2. Initialize Genkit
const apiKey = process.env.GOOGLE_GENAI_API_KEY || process.env.GEMINI_API_KEY;
console.log('Genkit Initialization:', {
  hasApiKey: !!apiKey,
  keyPrefix: apiKey ? apiKey.substring(0, 8) + '...' : 'none'
});

const ai = genkit({
  plugins: [
    googleAI({ apiKey }),
  ],
});

// Define the core AI Flow
const atosGoNextFlow = ai.defineFlow(
  {
    name: 'atosGoNextFlow',
    inputSchema: z.string(),
    outputSchema: z.string(),
  },
  async (prompt) => {
    try {
      const llmResponse = await ai.generate({
        model: 'googleai/gemini-1.5-flash-latest', // Using string ID for maximum compatibility
        prompt: prompt,
        config: {
          temperature: 0.7,
        }
      });
      return llmResponse.text;
    } catch (error: any) {
      console.error('Detailed Genkit Error:', {
        message: error.message,
        stack: error.stack,
        details: error.details,
        status: error.status
      });
      throw error;
    }
  }
);

// 3. Initialize Firebase Admin
if (!admin.apps.length) {
  try {
    const projectId = process.env.FIREBASE_PROJECT_ID || firebaseConfig.projectId;
    if (process.env.FIREBASE_PRIVATE_KEY) {
      admin.initializeApp({
        credential: admin.credential.cert({
          projectId: projectId,
          clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
          privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
        }),
      });
    } else {
      admin.initializeApp({ projectId });
    }
  } catch (error) {
    console.error('Firebase Admin init error:', error);
  }
}

async function startServer() {
  const app = express();
  const PORT = process.env.PORT || 8080;

  try {
    // USE THIS PATH LOGIC: It's the most robust for Docker
    const configPath = path.join(__dirname, 'firebase-applet-config.json');
    const firebaseConfig = JSON.parse(readFileSync(configPath, 'utf-8'));
    
    // ... initialize Firebase with firebaseConfig ...
  } catch (err) {
    console.error("FATAL: Could not load config file!", err);
    // If this fails, we still want to try to start the server 
    // so Cloud Run doesn't enter a crash loop immediately.
  }

  app.set('trust proxy', 1);

  // Security & Middleware
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors());
  app.use(express.json({ limit: '50mb' }));

  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    message: 'Too many requests, please try again later.'
  });

  // --- AUTH MIDDLEWARE ---
  const authenticate = async (req: any, res: any, next: any) => {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });

    const idToken = authHeader.split('Bearer ')[1];
    try {
      const decodedToken = await admin.auth().verifyIdToken(idToken);
      const email = decodedToken.email || '';
      
      // Domain Lock Implementation
      if (!email.endsWith('@atos.net') && !email.endsWith('@eviden.com')) {
        return res.status(403).json({ error: 'Access restricted to Atos/Eviden domains' });
      }

      req.user = decodedToken;
      next();
    } catch (error) {
      res.status(401).json({ error: 'Invalid token' });
    }
  };

  // --- API ROUTES (PRIORITY) ---
  
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', engine: 'Genkit 1.x', region: process.env.K_SERVICE ? 'Cloud Run' : 'Local' });
  });

  // Verification Route: Visit this in browser to test if backend is "winning" over frontend
  app.get('/api/gemini', (req, res) => {
    res.send("Atos Intel AI Backend is Online. Awaiting POST requests.");
  });

  app.post('/api/gemini', authenticate, limiter, async (req, res) => {
    const { prompt } = req.body;
    if (!prompt) return res.status(400).json({ error: 'Prompt is required' });

    try {
      const response = await atosGoNextFlow(prompt);
      res.json({ text: response });
    } catch (error: any) {
      console.error('Genkit Flow Error:', error);
      res.status(500).json({ error: 'AI service failed. Check Cloud Run logs for details.' });
    }
  });

  // Internal Worker Routes
  const triggerWorker = async (req: any, res: any, script: string) => {
    const authHeader = req.headers['x-worker-secret'];
    if (authHeader !== 'atos-intel-worker-2026') {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    try {
      const { spawn } = await import('child_process');
      spawn('npx', ['tsx', `src/scripts/${script}`], {
        env: { ...process.env },
        shell: true,
        detached: true
      });
      res.json({ status: `${script} triggered in background` });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  };

  app.post('/api/internal/ingest', (req, res) => triggerWorker(req, res, 'ingestionWorker.ts'));
  app.post('/api/internal/sync-docs', (req, res) => triggerWorker(req, res, 'syncDocsWorker.ts'));

  // --- STATIC FILES & SPA FALLBACK (LAST) ---
  
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // In your build, server.js is at dist/server.js. Static files are in the same folder.
    const distPath = __dirname; 
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }
// THE BINDING (Keep this at the very bottom of the function)
  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`🚀 Atos Go Next Engine running on port ${PORT}`);
  });
}

// 2. CRITICAL: Make sure you are calling the function!
startServer().catch(err => {
  console.error("Server failed to start:", err);
});