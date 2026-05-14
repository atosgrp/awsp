import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import { runNewsFeedIngestion } from '../lib/newsFeedIngestion.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VERTEX_AI_LOCATION = process.env.VERTEX_AI_LOCATION || 'us-central1';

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

if (!projectId) {
  console.error('❌ Could not resolve FIREBASE_PROJECT_ID from env or firebase-applet-config.json.');
  process.exit(1);
}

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

// Use Vertex AI + Application Default Credentials for AI enrichment/embedding.
const ai = new GoogleGenAI({ vertexai: true, project: projectId, location: VERTEX_AI_LOCATION });

async function main() {
  try {
    await runNewsFeedIngestion({ db, ai });
    process.exit(0);
  } catch (error) {
    console.error('❌ News ingestion failed:', error);
    process.exit(1);
  }
}

main();
