import { initializeApp, getApps, getApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { createHash } from 'crypto';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cors from 'cors';
import dotenv from 'dotenv';
import { genkit, z } from 'genkit';
import { googleAI } from '@genkit-ai/google-genai';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// --- 1. Initialize Genkit ---
// Debug: log which environment variables are present (without exposing values).
// Only runs outside of production to avoid noisy logs in deployed environments.
if (process.env.NODE_ENV !== 'production') {
    console.log('🔑 GOOGLE_GENAI_API_KEY:', process.env.GOOGLE_GENAI_API_KEY ? '✅ Set' : '❌ Missing');
    console.log('🔑 GEMINI_API_KEY:', process.env.GEMINI_API_KEY ? '✅ Set' : '❌ Missing');
}

// GOOGLE_GENAI_API_KEY is the primary key; GEMINI_API_KEY is accepted as a fallback.
const apiKey = process.env.GOOGLE_GENAI_API_KEY || process.env.GEMINI_API_KEY;
// Track which env var supplied the key so the health endpoint can report it.
const geminiKeySource = process.env.GOOGLE_GENAI_API_KEY
    ? 'GOOGLE_GENAI_API_KEY'
    : process.env.GEMINI_API_KEY
        ? 'GEMINI_API_KEY'
        : null;

// Validate that the API key exists before attempting to initialize Genkit.
// Without this check, googleAI({ apiKey: undefined }) causes the cryptic
// "Cannot convert undefined or null to object" error at runtime.
if (!apiKey) {
    throw new Error(
        '❌ Missing Gemini API key. Set GOOGLE_GENAI_API_KEY (preferred) or GEMINI_API_KEY ' +
        'in your environment variables or .env file.'
    );
}

const ai = genkit({
    plugins: [googleAI({ apiKey })],
    model: 'googleai/gemini-2.5-flash',
});

// GoogleGenAI instance for embeddings and direct generation.
// text-embedding-latest is available on the default v1beta endpoint.
const genkitAI = new GoogleGenAI({ apiKey });

// --- 2. Initialize Firebase Admin once at startup ---
const projectId = process.env.FIREBASE_PROJECT_ID || 'supple-century-492713-e9';
const DB_ID = process.env.FIREBASE_DATABASE_ID || 'ai-studio-d0b7bf10-959e-4831-849d-f5e8e98356f5';

let db: ReturnType<typeof getFirestore>;
try {
    console.log(`🚀 Initializing Firebase for Project: ${projectId}, DB: ${DB_ID}`);
    if (!getApps().length) {
        if (process.env.FIREBASE_PRIVATE_KEY && process.env.FIREBASE_CLIENT_EMAIL) {
            // Explicit service account credentials (required for local dev without ADC)
            let privateKey = process.env.FIREBASE_PRIVATE_KEY;
            if (privateKey.startsWith('"') && privateKey.endsWith('"')) {
                privateKey = privateKey.slice(1, -1);
            }
            privateKey = privateKey.replace(/\\n/g, '\n');
            initializeApp({
                credential: cert({ projectId, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey }),
            });
        } else {
            // Fall back to Application Default Credentials (Cloud Run, GCE, etc.)
            initializeApp({ projectId });
        }
    }
    const adminApp = getApp();
    db = getFirestore(adminApp, DB_ID);
} catch (error) {
    console.error('❌ Firebase Admin init error:', error);
    throw error;
}

// --- In-memory response cache (keyed by prompt hash, 5-minute TTL) ---
const CACHE_TTL_MS = 5 * 60 * 1000;
const responseCache = new Map<string, { text: string; expiresAt: number }>();

function getCacheKey(prompt: string): string {
    return createHash('sha256').update(prompt).digest('hex');
}

// --- RAG context limits to prevent token bloat ---
const MAX_CHARS_PER_CHUNK = 1500;
const MAX_CONTEXT_CHARS = 7500;

// Embedding model — must match the EMBEDDING_MODEL constant in the worker scripts.
// Use the plain model name (no 'googleai/' prefix) because we call the
// GoogleGenAI SDK directly rather than routing through Genkit.
const EMBEDDING_MODEL = 'text-embedding-latest';

// --- 3. Define AI Flow (RAG with Vector Search) ---
const atosGoNextFlow = ai.defineFlow(
    {
        name: 'atosGoNextFlow',
        inputSchema: z.string(),
        outputSchema: z.string(),
    },
    async (userInput) => {
        try {
            const actualQuestion = userInput.includes("Question:") ? userInput.split("Question:")[1].trim() : userInput;

            // Use the GoogleGenAI SDK directly for embeddings.
            console.log("🔍 Querying vector index...");
            const embedResult = await genkitAI.models.embedContent({
                model: EMBEDDING_MODEL,
                contents: [{ role: 'user', parts: [{ text: actualQuestion }] }],
            });
            const queryVector = embedResult.embeddings[0].values;
            const snapshot = await db.collection('Next26_Knowledge')
                .findNearest('vector_embedding', queryVector, 
                    {
                        limit: 5,
                        distanceMeasure: 'COSINE'
                    }
                ).get();

            let contextText = "";
            snapshot.forEach(doc => {
                const data = doc.data();
                // `text` is populated by syncDocsWorker; fall back to title for older docs.
                const chunk = (data.text || data.summary || data.title || '').substring(0, MAX_CHARS_PER_CHUNK);
                contextText += `\nSource: ${data.title}\nContent: ${chunk}\n`;
            });
            if (contextText.length > MAX_CONTEXT_CHARS) {
                contextText = contextText.substring(0, MAX_CONTEXT_CHARS);
            }

            // Using gemini-2.5-flash to avoid 404 errors on older endpoints
            const llmResponse = await ai.generate({
                model: 'googleai/gemini-2.5-flash',
                prompt: `
                  You are an Atos strategy expert. Use the following context to answer the question accurately.
                  CONTEXT: ${contextText || "No matching documents found."} 
                  QUESTION: ${actualQuestion}
                `,
                config: { temperature: 0.3 }
            });

            return llmResponse.text;
        } catch (error: any) {
            const message = error?.message || String(error);
            if (
                error?.code === 9 ||
                message.includes('FAILED_PRECONDITION') ||
                message.includes('no matching index') ||
                message.includes('vector_embedding')
            ) {
                console.error(
                    '❌ Vector index missing. Create a COSINE vector index on ' +
                    'Next26_Knowledge/vector_embedding (dimension 768) in the Firebase Console ' +
                    `for database ${DB_ID}.`
                );
                return (
                    'Librarian Error: Vector index not found. ' +
                    'Please create a COSINE index on Next26_Knowledge/vector_embedding ' +
                    `(dimension 768) in the Firebase Console for database ${DB_ID}.`
                );
            }
            console.error('❌ Librarian Error:', message, error);
            return `Librarian Error: ${message}`;
        }
    }
);

async function startServer() {
    const app = express();
    const PORT = process.env.PORT || 8080;

    app.set('trust proxy', 1);
    app.use(helmet({ contentSecurityPolicy: false }));
    app.use(cors());
    app.use(express.json({ limit: '50mb' }));

    const limiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 100,
    });

    app.get('/api/health', (req, res) => {
        const health: Record<string, unknown> = {
            status: 'ok',
            engine: 'Genkit/Atos-Go-Next',
            time: new Date().toISOString(),
            geminiKeyConfigured: !!apiKey,
        };
        // In non-production environments also reveal which env var supplied the key.
        if (process.env.NODE_ENV !== 'production') {
            health.geminiKeySource = geminiKeySource ?? 'none';
        }
        res.json(health);
    });

    // Modular Authentication Middleware
    const authenticate = async (req: any, res: any, next: any) => {
        const authHeader = req.headers.authorization;
        if (!authHeader?.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
        
        const idToken = authHeader.split('Bearer ')[1];
        try {
            const decodedToken = await getAuth().verifyIdToken(idToken);
            const email = decodedToken.email || '';  
            if (!email.endsWith('@atos.net') && !email.endsWith('@eviden.com')) {
                return res.status(403).json({ error: 'Access restricted to Atos/Eviden domains' });
            }
            req.user = decodedToken;
            next();
        } catch (error) {
            res.status(401).json({ error: 'Invalid token' });
        }
    };

    app.post('/api/gemini', authenticate, limiter, async (req, res) => {
        const { prompt } = req.body;
        if (!prompt) return res.status(400).json({ error: 'Prompt required' });

        // Return cached response if available and not expired
        const cacheKey = getCacheKey(prompt);
        const cached = responseCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            return res.json({ text: cached.text });
        }

        try {
            const response = await atosGoNextFlow(prompt);
            if (typeof response === 'string' && response.startsWith('Librarian Error:')) {
                return res.status(500).json({ error: response });
            }
            responseCache.set(cacheKey, { text: response, expiresAt: Date.now() + CACHE_TTL_MS });
            res.json({ text: response });
        } catch (error: any) {
            res.status(500).json({ error: error.message || 'AI service failed' });
        }
    });

    // Direct generation endpoint — no RAG, no vector search.
    // Used by all non-chatbot AI features (email, bingo verification, icebreakers, etc.)
    app.post('/api/generate', authenticate, limiter, async (req, res) => {
        const { prompt } = req.body;
        if (!prompt) return res.status(400).json({ error: 'Prompt required' });

        const cacheKey = getCacheKey(prompt);
        const cached = responseCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            return res.json({ text: cached.text });
        }

        try {
            const llmResponse = await ai.generate({
                model: 'googleai/gemini-2.5-flash',
                prompt,
                config: { temperature: 0.7 },
            });
            const text = llmResponse.text;
            responseCache.set(cacheKey, { text, expiresAt: Date.now() + CACHE_TTL_MS });
            res.json({ text });
        } catch (error: any) {
            res.status(500).json({ error: error.message || 'AI service failed' });
        }
    });

    app.post('/api/embed', authenticate, limiter, async (req, res) => {
        const { text } = req.body;
        if (!text) return res.status(400).json({ error: 'text required' });

        try {
            const result = await genkitAI.models.embedContent({
                model: 'text-embedding-latest',
                contents: [{ role: 'user', parts: [{ text }] }],
            });
            const embedding = result.embeddings[0].values;
            res.json({ embedding });
        } catch (error: any) {
            res.status(500).json({ error: error.message || 'Embedding failed' });
        }
    });

    if (process.env.NODE_ENV === 'production') {
        const distPath = path.resolve(__dirname); 
        app.use(express.static(distPath));
        app.get('*', (req, res) => res.sendFile(path.join(distPath, 'index.html')));
    }

    app.listen(Number(PORT), '0.0.0.0', () => {
        console.log(`🚀 Engine running on port ${PORT}`);
    });
}

startServer().catch(console.error);