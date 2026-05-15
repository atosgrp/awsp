import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load Firebase project config — prefer env var, fall back to JSON file.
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
    'Create firebase-applet-config.json in the repo root or set FIREBASE_PROJECT_ID.'
  );
  process.exit(1);
}

const projectId = process.env.FIREBASE_PROJECT_ID || projectIdFromConfig;
const dbId = process.env.FIREBASE_DATABASE_ID || dbIdFromConfig;

if (!projectId) {
  console.error('❌ Could not resolve FIREBASE_PROJECT_ID from env or firebase-applet-config.json.');
  process.exit(1);
}

if (process.env.FIREBASE_PRIVATE_KEY) {
  let privateKey = process.env.FIREBASE_PRIVATE_KEY;
  if (privateKey.startsWith('"') && privateKey.endsWith('"')) {
    privateKey = privateKey.slice(1, -1);
  }
  privateKey = privateKey.replace(/\\n/g, '\n');
  
  initializeApp({
    credential: cert({
      projectId: projectId,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: privateKey,
    }),
  });
} else {
  initializeApp({ projectId });
}

const db = getFirestore(undefined, dbId);
const VERTEX_AI_LOCATION = process.env.VERTEX_AI_LOCATION || 'us-central1';
const ai = new GoogleGenAI({ vertexai: true, project: projectId, location: VERTEX_AI_LOCATION });

async function reanalyzeIcebreakers() {
  console.log('Fetching all Live Briefing Feed items...');
  const snapshot = await db.collection('Live_Briefing_Feed').get();
  
  console.log(`Found ${snapshot.size} items. Starting re-analysis...`);
  
  for (const doc of snapshot.docs) {
    const data = doc.data();
    if (data.outreach_icebreaker_text) {
      continue;
    }
    console.log(`Processing: ${data.title}`);
    
    const prompt = `
      ACT AS: A high-level Digital Transformation Architect and an expert in Hamilton Helmer’s 7 Powers framework.
      Generate a "Strategist Conversation Starter" meant for face-to-face networking or a "smart" casual introduction.
      
      RULES:
      - NO Greetings: Do not include "Hi," "Hope you're well," or "Nice to meet you."
      - NO Templates: Avoid phrases like "I saw this and thought of you."
      - NO Buzzwords: Strictly ban: innovative, exciting, game-changer, revolutionary, pleased.
      
      CONTENT FORMULA (Insight > News):
      - Start with a Contradiction or a Technical Friction Point found in the news.
      - Bridge it to how Atos solves the "hard part"—specifically Legacy Application Modernization or Sovereignty.
      - End with a "Hook" that invites a technical opinion.
      
      VARIATION STYLES (Pick one vibe randomly):
      - The Skeptic (Risk-Focused): "Everyone is talking about [Cloud Update], but the real issue is how it handles [X] without breaking [Legacy System Y]. At Atos, we're seeing that the 'Digital Transformation Engineer' is the only way to bridge that gap safely. How are you planning to manage that logic fidelity?"
      - The Power-Broker (Moat-Focused): "The hyperscaler’s new [Update] is great for startups, but for a Global 2000, it creates a massive 'Complexity Moat'. We’ve been using Polaris AI to turn that legacy mess into actual AI equity. Do you see your legacy estate as a burden or a training set?"
      - The Architect (Infrastructure-Focused): "The sub-1ms latency on [Ironwood TPUs/Cloud WAN] is impressive, but it’s useless if your data is still trapped in a 30-year-old COBOL silo. We’re refactoring those environments for real-time agentic action right now. Are you modernizing the apps or just the infrastructure?"
      
      Context Injection: Use the NotebookLM Strategic Blueprint (Vertical Matrix, Modernization Toolkit, and Moats) to ensure every line is uniquely "Atos".
      
      News Item:
      Title: ${data.title}
      Summary: ${data.summary}
      Atos Strategic Value: ${data.atos_strategic_value}
      
      Output ONLY the one-sentence conversation starter.
    `;
    
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt
      });
      
      const newIcebreaker = response.text?.trim() || '';
      console.log(`New Icebreaker: ${newIcebreaker}`);
      
      await doc.ref.update({ outreach_icebreaker_text: newIcebreaker });
    } catch (error) {
      console.error(`Error generating for ${doc.id}:`, error);
    }
  }
  
  console.log('Re-analysis complete.');
}

reanalyzeIcebreakers().catch(console.error);
