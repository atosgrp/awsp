import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, setDoc, doc, query, where, orderBy, limit } from 'firebase/firestore';
import { GoogleGenAI, Type } from '@google/genai';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load Firebase config — prefer env vars, fall back to local JSON file.
let firebaseConfig: Record<string, string>;
const configPath = path.resolve(__dirname, '../../firebase-applet-config.json');
if (fs.existsSync(configPath)) {
  firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
} else if (process.env.FIREBASE_PROJECT_ID) {
  firebaseConfig = {
    projectId: process.env.FIREBASE_PROJECT_ID,
    firestoreDatabaseId: process.env.FIREBASE_DATABASE_ID || '',
  };
} else {
  console.error(
    '❌ firebase-applet-config.json not found and FIREBASE_PROJECT_ID env var is not set.\n' +
    'Create firebase-applet-config.json in the repo root or set FIREBASE_PROJECT_ID.'
  );
  process.exit(1);
}

const app = initializeApp(firebaseConfig);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_API_KEY;
if (!GEMINI_API_KEY) {
  console.error('❌ Missing Gemini API key. Set GEMINI_API_KEY or GOOGLE_GENAI_API_KEY.');
  process.exit(1);
}

// Shared secret used by Firestore Security Rules to allow worker writes.
const WORKER_SECRET = process.env.WORKER_SECRET || 'atos-intel-worker-2026';

const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

// Embedding model — must match the model used in server.ts (text-embedding-latest).
const EMBEDDING_MODEL = 'text-embedding-latest';

async function embedText(text: string): Promise<number[]> {
  const response = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: [{ role: 'user', parts: [{ text }] }]
  });
  return response.embeddings[0].values;
}

async function runIngestion() {
  console.log('Starting ingestion worker (Client Mode with Secret)...');

  try {
    // 1. Fetch current docs for context (non-fatal — a permission error here
    //    must not prevent new stories from being saved to Live_Briefing_Feed).
    let docContext: { id: string; title: string }[] = [];
    try {
      const docsSnap = await getDocs(collection(db, 'Next26_Knowledge'));
      docContext = docsSnap.docs.map(d => ({ id: d.id, title: d.data().title }));
    } catch (contextErr) {
      console.warn('⚠️  Could not read Next26_Knowledge (non-fatal — check Firestore permissions or collection existence):', contextErr);
    }

    // 2. Fetch live updates using Gemini Search
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [{
        role: 'user',
        parts: [{
          text: `Search for the latest news and announcements from Google Cloud or Google Next. 
          Return a JSON array of the top 5 most important updates. 
          
          For each update, you MUST generate:
          - title: A short, catchy title
          - summary: A 1-2 sentence summary
          - url: A link to the news
          
          - atos_strategic_value: (THE "SO WHAT" LOGIC) 
            Compare the update against Atos’s core specializations: Data Analytics, Cloud Infrastructure, Cybersecurity, and GenAI.
            Write a 2-3 sentence internal brief explaining the direct value-add for Atos and its clients.
          
          - outreach_icebreaker_text: (THE "ICEBREAKER" LOGIC)
            A professional, brief, one-sentence conversation starter for a follow-up email.
            Use the placeholder [Area of Interest] which will be replaced later.

          Atos Documents for context:
          ${JSON.stringify(docContext, null, 2)}`
        }]
      }],
      config: {
        tools: [{ googleSearch: {} }],
        responseMimeType: "application/json",
      }
    });

    const updates = JSON.parse(response.text || '[]');
    console.log(`Found ${updates.length} potential updates.`);

    for (const update of updates) {
      const urlHash = crypto.createHash('md5').update(update.url).digest('hex');
      
      // 3. Deduplication check
      const q = query(collection(db, 'Live_Briefing_Feed'), where('urlHash', '==', urlHash));
      const existing = await getDocs(q);
      
      if (existing.empty) {
        console.log(`New update found: ${update.title}`);
        
        // 4. Vectorization
        const fullTextForEmbedding = `${update.title} ${update.summary} ${update.atos_strategic_value}`;
        const embedding = await embedText(fullTextForEmbedding);
        
        const newBriefing = {
          ...update,
          id: `update-${Date.now()}-${urlHash.substring(0, 8)}`,
          timestamp: Date.now(),
          urlHash,
          embedding,
          workerSecret: WORKER_SECRET
        };
        
        // 5. Save to Firestore
        await setDoc(doc(db, 'Live_Briefing_Feed', newBriefing.id), newBriefing);
        console.log(`Saved: ${update.title}`);
      } else {
        console.log(`Skipping duplicate: ${update.title}`);
      }
    }

    console.log('Ingestion completed successfully.');
  } catch (error: any) {
    let message = error.message || String(error);
    if (message.includes('API key expired')) {
      console.error('CRITICAL: Gemini API key has expired. Please update it in the AI Studio Settings.');
    } else {
      console.error('Ingestion failed:', error);
    }
  }
}

runIngestion();
