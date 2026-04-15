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

// Load config
const configPath = path.resolve(__dirname, '../../firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const app = initializeApp(firebaseConfig);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

const GEMINI_API_KEY = process.env.GOOGLE_GENAI_API_KEY;

if (!GEMINI_API_KEY) {
  console.error('GEMINI_API_KEY is missing');
  process.exit(1);
}

const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

async function embedText(text: string): Promise<number[]> {
  const response = await ai.models.embedContent({
    model: 'gemini-embedding-2-preview',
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

      if (!data.embedding && !data.vector_embedding) {
        console.log(`Vectorizing document: ${data.title}`);
        try {
          const chunks = chunkText(textContent);
          // Use gemini-embedding-2-preview or text-embedding-004
          const embedding = await embedText(chunks[0]);
          
          await updateDoc(doc(db, 'Next26_Knowledge', document.id), {
            vector_embedding: embedding,
            embedding: embedding, // Keep both for compatibility
            workerSecret: 'atos-intel-worker-2026'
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
        model: 'gemini-3.1-pro-preview',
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
        workerSecret: 'atos-intel-worker-2026'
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
