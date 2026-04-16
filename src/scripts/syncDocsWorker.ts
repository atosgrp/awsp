import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, setDoc, updateDoc, doc } from 'firebase/firestore';
import { GoogleGenAI } from '@google/genai';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const pdfParseModule = require('pdf-parse');
const PDFParse = pdfParseModule.PDFParse;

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
    firestoreDatabaseId: process.env.FIREBASE_DATABASE_ID || 'ai-studio-d0b7bf10-959e-4831-849d-f5e8e98356f5',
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

const GEMINI_API_KEY = process.env.GOOGLE_GENAI_API_KEY || process.env.GEMINI_API_KEY;

if (!GEMINI_API_KEY) {
  console.error('❌ Missing Gemini API key. Set GOOGLE_GENAI_API_KEY (preferred) or GEMINI_API_KEY.');
  process.exit(1);
}

// Shared secret used by Firestore Security Rules to allow worker writes.
const WORKER_SECRET = process.env.WORKER_SECRET || 'atos-intel-worker-2026';

// Pin the SDK to the stable v1 endpoint: text-embedding-004 is not
// available on the default v1beta endpoint and will return a 404.
const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY, httpOptions: { apiVersion: 'v1' } });

// Embedding model used both here and in server.ts — they MUST match.
const EMBEDDING_MODEL = 'text-embedding-004';

async function embedText(text: string): Promise<number[]> {
  const response = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: [{ role: 'user', parts: [{ text }] }]
  });
  return response.embeddings[0].values;
}

function chunkText(text: string, maxLength: number = 30000): string[] {
  const chunks = [];
  let i = 0;
  while (i < text.length) {
    chunks.push(text.slice(i, i + maxLength));
    i += maxLength;
  }
  return chunks;
}

// Maximum characters of extracted text stored back to Firestore for RAG context.
const MAX_TEXT_CHARS = 2000;

async function runSync() {
  console.log('Starting document sync and vectorization...');
  try {
    const docsSnap = await getDocs(collection(db, 'Next26_Knowledge'));
    let updatedCount = 0;
    const allTextContents: string[] = [];

    for (const document of docsSnap.docs) {
      const data = document.data();
      let textContent = '';

      // Extract text content based on mimeType
      if (data.data) {
        // Decode base64 if it's text
        if (data.mimeType.startsWith('text/')) {
          textContent = Buffer.from(data.data, 'base64').toString('utf-8');
        } else if (data.mimeType === 'application/pdf') {
          try {
            const buffer = Buffer.from(data.data, 'base64');
            const pdf = new PDFParse({ data: buffer });
            const textResult = await pdf.getText();
            textContent = textResult.text;
          } catch (e) {
            console.error(`Failed to parse PDF data for ${document.id}:`, e);
            textContent = `Title: ${data.title}\nFilename: ${data.filename}`;
          }
        } else {
          textContent = `Title: ${data.title}\nFilename: ${data.filename}`;
        }
      } else if (data.url) {
        // Fetch from URL
        try {
          const response = await fetch(data.url);
          if (data.mimeType.startsWith('text/')) {
            textContent = await response.text();
          } else if (data.mimeType === 'application/pdf') {
            const arrayBuffer = await response.arrayBuffer();
            const buffer = Buffer.from(arrayBuffer);
            const pdf = new PDFParse({ data: buffer });
            const textResult = await pdf.getText();
            textContent = textResult.text;
          } else {
             textContent = `Title: ${data.title}\nFilename: ${data.filename}`;
          }
        } catch (e) {
          console.error(`Failed to fetch/parse content for ${document.id}:`, e);
          textContent = `Title: ${data.title}\nFilename: ${data.filename}`;
        }
      }

      if (textContent) {
        allTextContents.push(`--- Document: ${data.title} ---\n${textContent}`);
      }

      // Re-vectorize only when the embedding model has changed or embeddings are missing.
      // This avoids expensive re-embedding on every sync run for large document sets.
      const needsVectorization = data.embeddingModel !== EMBEDDING_MODEL || !data.vector_embedding;
      if (needsVectorization) {
        console.log(`Vectorizing document: ${data.title}`);
        try {
          const chunks = chunkText(textContent || `Title: ${data.title}\nFilename: ${data.filename}`);
          const embedding = await embedText(chunks[0]);
          const truncatedText = (textContent || '').substring(0, MAX_TEXT_CHARS);

          await updateDoc(doc(db, 'Next26_Knowledge', document.id), {
            vector_embedding: embedding,
            embedding: embedding, // Kept in sync during migration period
            text: truncatedText,  // Store for RAG context retrieval in server.ts
            embeddingModel: EMBEDDING_MODEL,
            workerSecret: WORKER_SECRET
          });
          updatedCount++;
        } catch (error) {
          console.error(`Failed to vectorize ${data.title}:`, error);
        }
      }
    }

    console.log(`Successfully vectorized ${updatedCount} legacy documents.`);

    // 2. CACHE INITIALIZATION (The "Master" Load)
    console.log('Assembling master corpus for Context Cache...');
    let masterCorpus = allTextContents.join('\n\n');
    
    console.log(`Master corpus length: ${masterCorpus.length} characters`);

    // Create/Refresh Cache
    console.log('Creating Gemini Context Cache...');
    try {
      const cache = await ai.caches.create({
        model: 'gemini-2.5-flash',
        config: {
          systemInstruction: {
            role: 'system',
            parts: [{ text: masterCorpus }]
          },
          contents: [],
          ttl: '604800s', // 7 days
          displayName: 'atos_master_context'
        }
      });
      
      console.log(`Successfully created Master Cache with name: ${cache.name}`);
      
      // Save cache info to Firestore for the app to use
      await setDoc(doc(db, 'System_Config', 'gemini_cache'), {
        cacheName: cache.name,
        updatedAt: Date.now(),
        workerSecret: WORKER_SECRET
      });

    } catch (cacheError) {
      console.error('Failed to create Context Cache:', cacheError);
    }

    console.log('Sync completed successfully.');
    process.exit(0);
  } catch (error: any) {
    let message = error.message || String(error);
    if (message.includes('API key expired')) {
      console.error('CRITICAL: Gemini API key has expired. Please update it in the AI Studio Settings.');
    } else {
      console.error('Sync failed:', error);
    }
    process.exit(1);
  }
}

runSync();
