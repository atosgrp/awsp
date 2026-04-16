import { readFileSync, existsSync } from 'fs';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cors from 'cors';
import dotenv from 'dotenv';
import admin from 'firebase-admin';
import { genkit, z } from 'genkit';
import { googleAI } from '@genkit-ai/googleai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// --- 1. Robust Config Loading (No 'import with' to avoid build errors) ---
const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
let firebaseConfig: any = {};
if (existsSync(configPath)) {
    try {
        firebaseConfig = JSON.parse(readFileSync(configPath, 'utf-8'));
    } catch (err) {
        console.error("Config Parse Error:", err);
    }
}

// --- 2. Initialize Genkit ---
const apiKey = process.env.GOOGLE_GENAI_API_KEY || process.env.GEMINI_API_KEY;
const ai = genkit({
    plugins: [googleAI({ apiKey })],
});

// --- 3. Initialize Firebase Admin (Safe Order) ---
const initializeApp = () => {
    if (admin.apps.length > 0) return admin.app();

    const projectId = process.env.FIREBASE_PROJECT_ID || firebaseConfig.projectId || 'supple-century-492713-e9';
    
    try {
        if (process.env.FIREBASE_PRIVATE_KEY && process.env.FIREBASE_CLIENT_EMAIL) {
            return admin.initializeApp({
                credential: admin.credential.cert({
                    projectId,
                    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
                    privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
                }),
                databaseId: firebaseConfig.firestoreDatabaseId || '(default)'
            });
        }
        // Fallback for Cloud Run (Uses built-in Service Account)
        return admin.initializeApp({ projectId, databaseId: firebaseConfig.firestoreDatabaseId || '(default)' });
    } catch (error) {
        console.error('Firebase Admin init error:', error);
        return null;
    }
};

// --- 4. Define AI Flow (RAG) ---
// Note: We don't call 'db' here; we wait until the flow RUNS.
const atosGoNextFlow = ai.defineFlow(
    {
        name: 'atosGoNextFlow',
        inputSchema: z.string(),
        outputSchema: z.string(),
    },
    async (userInput) => {
        try {
            // Ensure Firebase is ready at runtime
            initializeApp();
            const db = admin.firestore();
            
            const actualQuestion = userInput.includes("Question:") ? userInput.split("Question:")[1].trim() : userInput;

            // Search Next26_Knowledge
            const snapshot = await db.collection('Next26_Knowledge')
                .limit(3)
                .get();

            let contextText = "";
            snapshot.forEach(doc => {
                const data = doc.data();
                contextText += `\nDocument: ${data.title}\nContent: ${data.text || data.summary || ''}\n`;
            });

            const finalPrompt = `
              You are an expert Atos sales engineer. Use the following Atos Intel context to answer the user's question. 
              If the answer isn't in the context, use your general knowledge but mention it's "based on general Atos expertise."
              
              CONTEXT: ${contextText || "No specific documents found in library."} 
              USER QUESTION: ${actualQuestion}
            `;

            const llmResponse = await ai.generate({
                model: 'googleai/gemini-1.5-flash',
                prompt: finalPrompt,
                config: { temperature: 0.4 }
            });

            return llmResponse.text;
        } catch (error: any) {
            console.error('Genkit Flow Error:', error);
            return "I encountered an error accessing the knowledge base.";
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

    // --- Verification Routes ---
    app.get('/api/health', (req, res) => {
        res.json({ status: 'ok', engine: 'Genkit/Atos-Go-Next', time: new Date().toISOString() });
    });

    // --- AUTH MIDDLEWARE ---
    const authenticate = async (req: any, res: any, next: any) => {
        const authHeader = req.headers.authorization;
        if (!authHeader?.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
        
        const idToken = authHeader.split('Bearer ')[1];
        try {
            initializeApp(); // Ensure admin is ready
            const decodedToken = await admin.auth().verifyIdToken(idToken);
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

    // --- MAIN API ROUTE ---
    app.post('/api/gemini', authenticate, limiter, async (req, res) => {
        const { prompt } = req.body;
        if (!prompt) return res.status(400).json({ error: 'Prompt required' });
        try {
            const response = await atosGoNextFlow(prompt);
            res.json({ text: response });
        } catch (error: any) {
            res.status(500).json({ error: error.message || 'AI service failed' });
        }
    });

    // --- STATIC FILES ---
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
