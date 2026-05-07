/**
 * syncDocsWorker — vectorise Firestore knowledge documents and rebuild the
 * Gemini Context Cache.
 *
 * Uses the Firebase Admin SDK so writes bypass Firestore security rules
 * without needing the legacy workerSecret field.  Run this script offline
 * (e.g., as part of a Cloud Scheduler job or local admin task) whenever the
 * Next26_Knowledge collection changes.
 *
 * Usage:
 *   FIREBASE_PROJECT_ID=xxx \
 *     npx tsx src/scripts/syncDocsWorker.ts
 */

import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';
import { EMBEDDING_MODEL, EMBEDDING_DIMENSIONS } from '../lib/embeddingConfig.js';

dotenv.config();

const require = createRequire(import.meta.url);
const pdfParseModule = require('pdf-parse');
const PDFParse = pdfParseModule.PDFParse;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ---------------------------------------------------------------------------
// Firebase Admin initialisation
// Uses service account credentials when available (FIREBASE_PRIVATE_KEY +
// FIREBASE_CLIENT_EMAIL), otherwise falls back to Application Default
// Credentials (Cloud Run, GCE, etc.).
// ---------------------------------------------------------------------------

const configFilePath = path.resolve(__dirname, '../../firebase-applet-config.json');
let projectIdFromConfig: string | undefined;
let dbIdFromConfig: string | undefined;

if (fs.existsSync(configFilePath)) {
  const fileConfig = JSON.parse(fs.readFileSync(configFilePath, 'utf8'));
  projectIdFromConfig = fileConfig.projectId;
  dbIdFromConfig = fileConfig.firestoreDatabaseId;
} else if (!process.env.FIREBASE_PROJECT_ID) {
  console.error(
    '❌ firebase-applet-config.json not found and FIREBASE_PROJECT_ID env var is not set.\n' +
    'Create firebase-applet-config.json in the repo root or set FIREBASE_PROJECT_ID.',
  );
  process.exit(1);
}

const projectId = process.env.FIREBASE_PROJECT_ID || projectIdFromConfig;
const dbId = process.env.FIREBASE_DATABASE_ID || dbIdFromConfig;

if (process.env.FIREBASE_PRIVATE_KEY && process.env.FIREBASE_CLIENT_EMAIL) {
  let privateKey = process.env.FIREBASE_PRIVATE_KEY;
  if (privateKey.startsWith('"') && privateKey.endsWith('"')) {
    privateKey = privateKey.slice(1, -1);
  }
  privateKey = privateKey.replace(/\\n/g, '\n');
  initializeApp({
    credential: cert({
      projectId,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey,
    }),
  });
} else {
  initializeApp({ projectId });
}

const db = getFirestore(undefined, dbId);

// ---------------------------------------------------------------------------
// Gemini client — uses Vertex AI with Application Default Credentials (ADC).
// No API key is required; on Cloud Run the service account is used automatically.
// ---------------------------------------------------------------------------

const ai = new GoogleGenAI({
  vertexai: true,
  project: 'supple-century-492713-e9',
  location: 'us-central1',
});

// EMBEDDING_MODEL and EMBEDDING_DIMENSIONS are imported from
// src/lib/embeddingConfig.ts — single source of truth shared with server.ts.

// Maximum characters of extracted text stored back to Firestore for RAG context.
const MAX_TEXT_CHARS = 2000;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function embedText(text: string): Promise<number[]> {
  const response = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: [text],
    config: { outputDimensionality: EMBEDDING_DIMENSIONS },
  });
  return response.embeddings[0].values;
}

function chunkText(text: string, maxLength = 30_000): string[] {
  const chunks: string[] = [];
  let i = 0;
  while (i < text.length) {
    chunks.push(text.slice(i, i + maxLength));
    i += maxLength;
  }
  return chunks;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function runSync() {
  console.log('Starting document sync and vectorisation...');
  try {
    const docsSnap = await db.collection('Next26_Knowledge').get();
    let updatedCount = 0;
    const allTextContents: string[] = [];

    for (const document of docsSnap.docs) {
      const data = document.data();
      let textContent = '';

      if (data.data) {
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

      // Re-vectorise only when the embedding model changes or embeddings are missing.
      const needsVectorisation = data.embeddingModel !== EMBEDDING_MODEL || !data.vector_embedding;
      if (needsVectorisation) {
        console.log(`Vectorising document: ${data.title}`);
        try {
          const chunks = chunkText(textContent || `Title: ${data.title}\nFilename: ${data.filename}`);
          const embedding = await embedText(chunks[0]);
          const truncatedText = (textContent || '').substring(0, MAX_TEXT_CHARS);

          // Admin SDK bypasses Firestore rules — no workerSecret needed.
          await document.ref.update({
            vector_embedding: embedding,
            text: truncatedText,
            embeddingModel: EMBEDDING_MODEL,
          });
          updatedCount++;
        } catch (error) {
          console.error(`Failed to vectorise ${data.title}:`, error);
        }
      }
    }

    console.log(`Successfully vectorised ${updatedCount} documents.`);

    // ---------------------------------------------------------------------------
    // Context cache creation
    // ---------------------------------------------------------------------------
    console.log('Assembling master corpus for Context Cache...');
    const masterCorpus = allTextContents.join('\n\n');
    console.log(`Master corpus length: ${masterCorpus.length} characters`);

    console.log('Creating Gemini Context Cache...');
    try {
      const cache = await ai.caches.create({
        model: 'gemini-2.5-flash',
        config: {
          systemInstruction: {
            role: 'system',
            parts: [{ text: masterCorpus }],
          },
          contents: [],
          ttl: '604800s', // 7 days
          displayName: 'atos_master_context',
        },
      });

      console.log(`Successfully created Master Cache: ${cache.name}`);

      // Admin SDK — no workerSecret needed.
      await db.collection('System_Config').doc('gemini_cache').set({
        cacheName: cache.name,
        updatedAt: Date.now(),
      });
    } catch (cacheError) {
      console.error('Failed to create Context Cache:', cacheError);
    }

    console.log('Sync completed successfully.');
    process.exit(0);
  } catch (error: any) {
    const message = error.message || String(error);
    if (message.includes('PERMISSION_DENIED') || message.includes('credentials')) {
      console.error('CRITICAL: ADC credentials are missing or insufficient. Ensure the service account has the Vertex AI User role.');
    } else {
      console.error('Sync failed:', error);
    }
    process.exit(1);
  }
}

runSync();
