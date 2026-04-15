import { enableFirebaseTelemetry } from '@genkit-ai/firebase';

enableFirebaseTelemetry();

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
import { googleAI, gemini15Flash } from '@genkit-ai/googleai';

dotenv.config();

// Initialize Genkit
const ai = genkit({
  plugins: [
    googleAI({ apiKey: process.env.GOOGLE_GENAI_API_KEY }),
  ],
});

// Define Genkit Flow
const atosGoNextFlow = ai.defineFlow(
  {
    name: 'atosGoNextFlow',
    inputSchema: z.string(),
    outputSchema: z.string(),
  },
  async (prompt) => {
    const llmResponse = await ai.generate({
      model: gemini15Flash,
      prompt: prompt,
    });
    return llmResponse.text;
  }
);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Initialize Firebase Admin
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
      // If no private key, we still want to ensure the project ID matches for token verification
      admin.initializeApp({
        projectId: projectId
      });
    }
  } catch (error) {
    console.error('Firebase Admin init error:', error);
  }
}

async function startServer() {
  const app = express();
  const PORT = process.env.PORT || 3000;

  // Trust Proxy for express-rate-limit
  app.set('trust proxy', 1);

  // Security Headers
  app.use(helmet({
    contentSecurityPolicy: false, // Disable for Vite dev
  }));

  app.use(cors());
  app.use(express.json({ limit: '50mb' })); // Increased limit for base64 docs

  // Rate Limiting
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100,
    message: 'Too many requests from this IP, please try again after 15 minutes'
  });
  app.use('/api/', limiter);

  // Authentication & RBAC Middleware
  const authenticate = async (req: any, res: any, next: any) => {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const idToken = authHeader.split('Bearer ')[1];
    if (!idToken) {
      return res.status(401).json({ error: 'Unauthorized: No token provided' });
    }

    try {
      const decodedToken = await admin.auth().verifyIdToken(idToken);
      
      // Domain Lock
      const email = decodedToken.email || '';
      if (!email.endsWith('@atos.net') && !email.endsWith('@eviden.com')) {
        return res.status(403).json({ error: 'Access restricted to Atos/Eviden domains' });
      }

      req.user = decodedToken;
      next();
    } catch (error) {
      console.error('Auth error:', error);
      res.status(401).json({ error: 'Invalid token' });
    }
  };

  // API Routes
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.post('/api/gemini', async (req, res) => {
    const { prompt } = req.body;
    if (!prompt) {
      return res.status(400).json({ error: 'Prompt is required' });
    }

    try {
      const response = await atosGoNextFlow(prompt);
      res.json({ text: response });
    } catch (error: any) {
      console.error('Genkit Flow Error:', error);
      res.status(500).json({ error: 'AI service failed to respond. Please try again.' });
    }
  });

  app.post('/api/internal/ingest', async (req, res) => {
    const authHeader = req.headers['x-worker-secret'];
    if (authHeader !== 'atos-intel-worker-2026') {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    console.log('Triggering background ingestion worker via spawn...');
    
    try {
      const { spawn } = await import('child_process');
      const worker = spawn('npx', ['tsx', 'src/scripts/ingestionWorker.ts'], {
        env: { ...process.env },
        shell: true
      });

      worker.stdout.on('data', (data) => {
        console.log(`Worker STDOUT: ${data}`);
      });

      worker.stderr.on('data', (data) => {
        console.error(`Worker STDERR: ${data}`);
      });

      worker.on('close', (code) => {
        console.log(`Worker process exited with code ${code}`);
      });

      res.json({ status: 'Ingestion started in background' });
    } catch (error: any) {
      console.error('Failed to trigger ingestion:', error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/internal/sync-docs', async (req, res) => {
    const authHeader = req.headers['x-worker-secret'];
    if (authHeader !== 'atos-intel-worker-2026') {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    console.log('Triggering background document sync worker via spawn...');
    
    try {
      const { spawn } = await import('child_process');
      const worker = spawn('npx', ['tsx', 'src/scripts/syncDocsWorker.ts'], {
        env: { ...process.env },
        shell: true
      });

      worker.stdout.on('data', (data) => {
        console.log(`Sync Worker STDOUT: ${data}`);
      });

      worker.stderr.on('data', (data) => {
        console.error(`Sync Worker STDERR: ${data}`);
      });

      worker.on('close', (code) => {
        console.log(`Sync Worker process exited with code ${code}`);
      });

      res.json({ status: 'Sync started in background' });
    } catch (error: any) {
      console.error('Failed to trigger sync:', error);
      res.status(500).json({ error: error.message });
    }
  });

  // Static files and SPA fallback
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
});
