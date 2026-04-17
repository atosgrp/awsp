import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, setDoc, doc, query, where, getDoc } from 'firebase/firestore';
import { GoogleGenAI } from '@google/genai';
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

// text-embedding-004 is only reliably available on the stable v1 endpoint;
// the default v1beta endpoint returns 404 for this model, so we pin to v1.
const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY, httpOptions: { apiVersion: 'v1' } });

// Embedding model — must match the model used in server.ts (text-embedding-latest).
const EMBEDDING_MODEL = 'text-embedding-latest';

const DEFAULT_SEARCH_QUERY = '"Google Cloud Next 2026" AND (announcements OR keynote OR launch)';

async function embedText(text: string): Promise<number[]> {
  const response = await ai.models.embedContent({
    model: EMBEDDING_MODEL,
    contents: [{ role: 'user', parts: [{ text }] }]
  });
  return response.embeddings[0].values;
}

async function runIngestion() {
  console.log('Starting RSS ingestion worker...');

  try {
    // 1. Read admin-defined search query from Firestore (fall back to default)
    let searchQuery = DEFAULT_SEARCH_QUERY;
    try {
      const configSnap = await getDoc(doc(db, 'System_Config', 'intel_feed_config'));
      if (configSnap.exists()) {
        const saved = configSnap.data()?.searchQuery;
        if (typeof saved === 'string' && saved.trim()) {
          searchQuery = saved.trim();
        }
      }
    } catch (e: any) {
      console.warn('Could not read intel_feed_config (using default):', e.message);
    }

    // 2. Fetch Google News RSS feed
    const rssUrl =
      `https://news.google.com/rss/search?q=${encodeURIComponent(searchQuery)}&hl=en-US&gl=US&ceid=US:en`;
    console.log(`Fetching RSS: ${rssUrl}`);

    const rssRes = await fetch(rssUrl, { headers: { 'User-Agent': 'Atos-Go-Next-Intel/1.0' } });
    if (!rssRes.ok) throw new Error(`RSS fetch failed: ${rssRes.status} ${rssRes.statusText}`);
    const rssXml = await rssRes.text();

    // 3. Parse <item> blocks from XML (no external parser needed)
    const items: { title: string; url: string; pubDate: string }[] = [];
    const itemMatches = rssXml.matchAll(/<item>([\s\S]*?)<\/item>/g);
    for (const m of itemMatches) {
      const block = m[1];
      const titleMatch = block.match(/<title><!\[CDATA\[([\s\S]*?)\]\]><\/title>|<title>([\s\S]*?)<\/title>/);
      const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/);
      const pubDateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
      const title = (titleMatch?.[1] ?? titleMatch?.[2] ?? '').trim();
      const url = (linkMatch?.[1] ?? '').trim();
      const pubDate = (pubDateMatch?.[1] ?? '').trim();
      if (title && url) items.push({ title, url, pubDate });
    }
    console.log(`Found ${items.length} RSS articles.`);

    // 4. Fetch doc titles for enrichment context (non-fatal)
    let docContext: { id: string; title: string }[] = [];
    try {
      const docsSnap = await getDocs(collection(db, 'Next26_Knowledge'));
      docContext = docsSnap.docs.map(d => ({ id: d.id, title: d.data().title }));
    } catch (contextErr) {
      console.warn('Could not read Next26_Knowledge (non-fatal — check Firestore permissions):', contextErr);
    }

    // 5. Process each article
    for (const item of items.slice(0, 10)) {
      const urlHash = crypto.createHash('md5').update(item.url).digest('hex');

      // Deduplication check
      const q = query(collection(db, 'Live_Briefing_Feed'), where('urlHash', '==', urlHash));
      const existing = await getDocs(q);
      if (!existing.empty) {
        console.log(`Skipping duplicate: ${item.title}`);
        continue;
      }

      console.log(`Enriching: ${item.title}`);

      // Enrich with Gemini — text-only, no grounding tools, no responseMimeType
      let enriched: { summary: string; atos_strategic_value: string; outreach_icebreaker_text: string };
      try {
        const enrichPrompt = [
          `You are an Atos strategy expert. Enrich the following news article for the Atos Go-Next app.`,
          `Article title: "${item.title}"`,
          `Article URL: ${item.url}`,
          `Atos document titles for context: ${docContext.map(d => d.title).join(', ')}`,
          ``,
          `Return ONLY a JSON object (no markdown fences) with these exact keys:`,
          `- summary: A 1-2 sentence plain-English summary.`,
          `- atos_strategic_value: 2-3 sentences on the direct value-add for Atos clients (Data Analytics, Cloud Infrastructure, Cybersecurity, GenAI).`,
          `- outreach_icebreaker_text: One professional sentence usable as a follow-up email opener. Use the placeholder [Area of Interest].`,
        ].join('\n');

        const enrichResult = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: [{ role: 'user', parts: [{ text: enrichPrompt }] }],
        });

        const raw = (enrichResult.text || '').replace(/^```[a-z]*\n?/i, '').replace(/```$/i, '').trim();
        enriched = JSON.parse(raw);
      } catch (e: any) {
        console.warn(`Enrichment failed for "${item.title}", using defaults:`, e.message);
        enriched = {
          summary: item.title,
          atos_strategic_value: 'Pending enrichment.',
          outreach_icebreaker_text: 'I noticed this news and thought it might interest you.',
        };
      }

      // Vectorize
      let embedding: number[] = [];
      try {
        const fullText = `${item.title} ${enriched.summary} ${enriched.atos_strategic_value}`;
        embedding = await embedText(fullText);
      } catch (e: any) {
        console.warn('Embedding failed:', e.message);
      }

      const now = Date.now();
      const docId = `update-${now}-${urlHash.substring(0, 8)}`;
      const newBriefing = {
        title: item.title.substring(0, 199),
        summary: enriched.summary.substring(0, 999),
        atos_strategic_value: enriched.atos_strategic_value.substring(0, 1999),
        outreach_icebreaker_text: enriched.outreach_icebreaker_text.substring(0, 999),
        url: item.url.substring(0, 499),
        urlHash: urlHash.substring(0, 99),
        timestamp: now,
        sort_key: now,
        published_at: item.pubDate || new Date().toISOString(),
        status: 'active',
        isVerified: false,
        workerSecret: WORKER_SECRET,
        ...(embedding.length > 0 ? { embedding } : {}),
      };

      await setDoc(doc(db, 'Live_Briefing_Feed', docId), newBriefing);
      console.log(`Saved: ${item.title}`);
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
