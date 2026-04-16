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
import { googleAI, gemini15Flash } from '@genkit-ai/googleai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 1. Initialize Genkit
const apiKey = process.env.GOOGLE_GENAI_API_KEY || process.env.GEMINI_API_KEY;
const ai = genkit({
    plugins: [googleAI({ apiKey })],
});

// 2. Initialize Firebase Admin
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
const db = admin.firestore({ databaseId: firebaseConfig.firestoreDatabaseId });

// 3. Define the AI Flow with Retrieval (RAG)
const atosGoNextFlow = ai.defineFlow(
    {
        name: 'atosGoNextFlow',
        inputSchema: z.string(),
        outputSchema: z.string(),
    },
    async (userInput) => {
        try {
            // --- THE LIBRARIAN STEP ---
            // We look for any context in the prompt.
            // If the frontend sent the whole "Strict" prompt, we extract just the question.
            const actualQuestion = userInput.includes("Question:") ? userInput.split("Question:")[1].trim() : userInput;

            // Search your Next26_Knowledge collection with vector embedding filter
            const snapshot = await db.collection('Next26_Knowledge')
                .where('vector_embedding', '!=', null)
                .limit(3)
                .get();

            let contextText = "";
            snapshot.forEach(doc => {
                const data = doc.data();
                contextText += `\nDocument: ${data.title}\nContent: ${data.text || data.summary || ''}\n`;
            });

            // --- THE BRAIN STEP ---
            const finalPrompt = `
              You are an expert Atos sales engineer. Use the following Atos Intel context to answer the user's question. If the answer isn't in the context, use your general knowledge but mention it's "based on general Atos expertise."
              CONTEXT: ${contextText || "No specific documents found in library."} USER QUESTION: ${actualQuestion}
            `;

            const llmResponse = await ai.generate({
                model: 'googleai/gemini-1.5-flash',
                prompt: finalPrompt,
                config: { temperature: 0.4 }
            });

            return llmResponse.text;
        } catch (error: any) {
            console.error('Genkit Retrieval Error:', error);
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

    // --- AUTH MIDDLEWARE ---
    const authenticate = async (req: any, res: any, next: any) => {
        const authHeader = req.headers.authorization;
        if (!authHeader?.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
        const idToken = authHeader.split('Bearer ')[1];
        try {
            const decodedToken = await admin.auth().verifyIdToken(idToken);
            const email = decodedToken.email || '';  
            if (!email.endsWith('@atos.net') && !email.endsWith('@eviden.com')) {
                return res.status(403).json({ error: 'Domain restricted' });
            }
            req.user = decodedToken;
            next();
        } catch (error) {
            res.status(401).json({ error: 'Invalid token' });
        }
    };

    // --- ROUTES ---
    app.post('/api/gemini', authenticate, limiter, async (req, res) => {
        const { prompt } = req.body;
        if (!prompt) return res.status(400).json({ error: 'Prompt required' });
        try {
            const response = await atosGoNextFlow(prompt);
            res.json({ text: response });
        } catch (error: any) {
            console.error('Gemini API Error:', error.message || error);
            res.status(500).json({ error: error.message || 'AI service failed' });
        }
    });

    // Static Fallback
    if (process.env.NODE_ENV === 'production') {
        const distPath = __dirname;
        app.use(express.static(distPath));
        app.get('*', (req, res) => res.sendFile(path.join(distPath, 'index.html')));
    }

    app.listen(Number(PORT), '0.0.0.0', () => {
        console.log(`🚀 Engine running on port ${PORT}`);
    });
}
startServer().catch(console.error);
