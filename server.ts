import { getFirestore } from 'firebase-admin/firestore';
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
import { googleAI } from '@genkit-ai/google-genai';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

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
const initializeFirebase = () => {
    // Check if an app is already initialized
    if (getApps().length > 0) return getApp();

<<<<<<< HEAD
=======
    // Prioritize Environment Variables from Cloud Run
>>>>>>> 408f1580f3d5be1296ec6055245b879d7b96f6a2
    const projectId = process.env.FIREBASE_PROJECT_ID || 'supple-century-492713-e9';
    const databaseId = process.env.FIREBASE_DATABASE_ID || 'ai-studio-d0b7bf10-959e-4831-849d-f5e8e98356f5';
    
    try {
<<<<<<< HEAD
        console.log(`Initializing Firebase for Project: ${projectId}, DB: ${databaseId}`);
        return initializeApp({ 
=======
        // This is the standard initialization for Cloud Run
        return admin.initializeApp({ 
>>>>>>> 408f1580f3d5be1296ec6055245b879d7b96f6a2
            projectId, 
            databaseId 
        });
    } catch (error) {
        console.error('Firebase Admin init error:', error);
        return null;
    }
};

// --- 4. Define AI Flow ---
const atosGoNextFlow = ai.defineFlow(
    {
        name: 'atosGoNextFlow',
        inputSchema: z.string(),
        outputSchema: z.string(),
    },
    async (userInput) => {
        try {
            // Ensure app is initialized
            initializeFirebase(); 
            
            const dbId = 'ai-studio-d0b7bf10-959e-4831-849d-f5e8e98356f5';
            const db = getFirestore(dbId); // This now has a clear app reference
            
            const actualQuestion = userInput.includes("Question:") ? userInput.split("Question:")[1].trim() : userInput;

            // 2. Perform the Vector Search 
            // This is what the new index enables! It finds the MOST RELEVANT snippets.
            console.log("Querying vector index...");
            const snapshot = await db.collection('Next26_Knowledge')
                .findNearest('vector_embedding', 
                    // This generates the "math" for the user's question to compare against the index
                    await ai.embed({ model: 'googleai/text-embedding-004', content: actualQuestion }), 
                    {
                        limit: 5,
                        distanceMeasure: 'COSINE'
                    }
                ).get();

            let contextText = "";
            snapshot.forEach(doc => {
                const data = doc.data();
                contextText += `\nSource: ${data.title}\nContent: ${data.text || data.summary || ''}\n`;
            });

            // 3. Send the relevant data to Gemini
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
            console.error('Librarian Error:', error);
            return `Librarian Error: ${error.message}`;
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
