import { initializeApp, getApps, getApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';
import { createHash } from 'crypto';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cors from 'cors';
import dotenv from 'dotenv';
import { genkit, z } from 'genkit';
import { googleAI } from '@genkit-ai/google-genai';
import { GoogleGenAI, Modality } from '@google/genai';
import { XMLParser } from 'fast-xml-parser';
import { EMBEDDING_MODEL, EMBEDDING_DIMENSIONS } from './src/lib/embeddingConfig.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// --- 1. Initialize Genkit ---
// Debug: log which environment variables are present (without exposing values).
// Only runs outside of production to avoid noisy logs in deployed environments.
if (process.env.NODE_ENV !== 'production') {
    console.log('🔑 GOOGLE_GENAI_API_KEY:', process.env.GOOGLE_GENAI_API_KEY ? '✅ Set' : '❌ Missing');
    console.log('🔑 GEMINI_API_KEY:', process.env.GEMINI_API_KEY ? '✅ Set' : '❌ Missing');
}

// GOOGLE_GENAI_API_KEY is the primary key; GEMINI_API_KEY is accepted as a fallback.
const apiKey = process.env.GOOGLE_GENAI_API_KEY || process.env.GEMINI_API_KEY;
// Track which env var supplied the key so the health endpoint can report it.
const geminiKeySource = process.env.GOOGLE_GENAI_API_KEY
    ? 'GOOGLE_GENAI_API_KEY'
    : process.env.GEMINI_API_KEY
        ? 'GEMINI_API_KEY'
        : null;

// Validate that the API key exists before attempting to initialize Genkit.
// Without this check, googleAI({ apiKey: undefined }) causes the cryptic
// "Cannot convert undefined or null to object" error at runtime.
if (!apiKey) {
    throw new Error(
        '❌ Missing Gemini API key. Set GOOGLE_GENAI_API_KEY (preferred) or GEMINI_API_KEY ' +
        'in your environment variables or .env file.'
    );
}

const ai = genkit({
    plugins: [googleAI({ apiKey })],
    model: 'googleai/gemini-2.5-flash',
});

// GoogleGenAI instance for embeddings and direct generation.
// gemini-embedding-001 is available on the default v1beta endpoint.
const genkitAI = new GoogleGenAI({ apiKey });

// --- 2. Initialize Firebase Admin once at startup ---
// FIREBASE_PROJECT_ID and FIREBASE_DATABASE_ID are required — no hardcoded fallbacks.
const projectId = process.env.FIREBASE_PROJECT_ID;
const DB_ID = process.env.FIREBASE_DATABASE_ID;

if (!projectId || !DB_ID) {
    throw new Error(
        '❌ Missing required environment variables: FIREBASE_PROJECT_ID and/or FIREBASE_DATABASE_ID. ' +
        'Set them in your environment or .env file (see .env.example).',
    );
}

let db: ReturnType<typeof getFirestore>;
try {
    console.log(`🚀 Initializing Firebase for Project: ${projectId}, DB: ${DB_ID}`);
    if (!getApps().length) {
        if (process.env.FIREBASE_PRIVATE_KEY && process.env.FIREBASE_CLIENT_EMAIL) {
            // Explicit service account credentials (required for local dev without ADC)
            let privateKey = process.env.FIREBASE_PRIVATE_KEY;
            if (privateKey.startsWith('"') && privateKey.endsWith('"')) {
                privateKey = privateKey.slice(1, -1);
            }
            privateKey = privateKey.replace(/\\n/g, '\n');
            initializeApp({
                credential: cert({ projectId, clientEmail: process.env.FIREBASE_CLIENT_EMAIL, privateKey }),
            });
        } else {
            // Fall back to Application Default Credentials (Cloud Run, GCE, etc.)
            initializeApp({ projectId });
        }
    }
    const adminApp = getApp();
    db = getFirestore(adminApp, DB_ID);
} catch (error) {
    console.error('❌ Firebase Admin init error:', error);
    throw error;
}

// Bootstrap admins always have the admin role regardless of Firestore.
// Must match the list in userService.ts and firestore.rules (isBootstrapAdmin).
const BOOTSTRAP_ADMIN_EMAILS = ['rob.duffy@atos.net', 'rob.duffy@eviden.com'];

// --- In-memory response cache (keyed by prompt hash, 5-minute TTL) ---
const CACHE_TTL_MS = 5 * 60 * 1000;
const responseCache = new Map<string, { text: string; expiresAt: number }>();

function getCacheKey(prompt: string): string {
    return createHash('sha256').update(prompt).digest('hex');
}

// --- RAG context limits to prevent token bloat ---
const MAX_CHARS_PER_CHUNK = 1500;
const MAX_CONTEXT_CHARS = 7500;

// EMBEDDING_MODEL and EMBEDDING_DIMENSIONS are imported from
// src/lib/embeddingConfig.ts — single source of truth shared with
// syncDocsWorker.ts. Use the plain model name (no 'googleai/' prefix) because
// we call the GoogleGenAI SDK directly rather than routing through Genkit.

// --- 3. Define AI Flow (RAG with Vector Search) ---
const atosGoNextFlow = ai.defineFlow(
    {
        name: 'atosGoNextFlow',
        inputSchema: z.string(),
        outputSchema: z.string(),
    },
    async (userInput) => {
        try {
            const actualQuestion = userInput.includes("Question:") ? userInput.split("Question:")[1].trim() : userInput;

            // Use the GoogleGenAI SDK directly for embeddings.
            console.log("🔍 Querying vector index...");
            const embedResult = await genkitAI.models.embedContent({
                model: EMBEDDING_MODEL,
                contents: [actualQuestion],
                config: { outputDimensionality: EMBEDDING_DIMENSIONS },
            });
            const queryVector = embedResult.embeddings[0].values;
            const snapshot = await db.collection('Next26_Knowledge')
                .findNearest('vector_embedding', queryVector, 
                    {
                        limit: 5,
                        distanceMeasure: 'COSINE'
                    }
                ).get();

            let contextText = "";
            snapshot.forEach(doc => {
                const data = doc.data();
                // `text` is populated by syncDocsWorker; fall back to title for older docs.
                const chunk = (data.text || data.summary || data.title || '').substring(0, MAX_CHARS_PER_CHUNK);
                contextText += `\nSource: ${data.title}\nContent: ${chunk}\n`;
            });
            if (contextText.length > MAX_CONTEXT_CHARS) {
                contextText = contextText.substring(0, MAX_CONTEXT_CHARS);
            }

            // Using gemini-2.5-flash to avoid 404 errors on older endpoints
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
            const message = error?.message || String(error);
            if (
                error?.code === 9 ||
                message.includes('FAILED_PRECONDITION') ||
                message.includes('no matching index') ||
                message.includes('vector_embedding')
            ) {
                console.error(
                    '❌ Vector index missing. Create a COSINE vector index on ' +
                    'Next26_Knowledge/vector_embedding (dimension 768) in the Firebase Console ' +
                    `for database ${DB_ID}.`
                );
                return (
                    'Librarian Error: Vector index not found. ' +
                    'Please create a COSINE index on Next26_Knowledge/vector_embedding ' +
                    `(dimension 768) in the Firebase Console for database ${DB_ID}.`
                );
            }
            console.error('❌ Librarian Error:', message, error);
            return `Librarian Error: ${message}`;
        }
    }
);

// --- RSS-based Ingestion (runs in-process, called by /api/internal/trigger-ingest) ---
const DEFAULT_SEARCH_QUERY = '"Google Cloud Next 2026" AND (announcements OR keynote OR launch)';

// Field-length limits — match the Firestore security rules and briefingSchema.ts.
const FIELD_LIMITS: Record<string, number> = {
    title: 199,
    summary: 999,
    atos_strategic_value: 1999,
    outreach_icebreaker_text: 999,
    url: 499,
    urlHash: 99,
};

function sanitiseBriefing(raw: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = { ...raw };
    // Strip the legacy workerSecret — Admin SDK bypasses Firestore rules entirely.
    delete out['workerSecret'];
    for (const [field, max] of Object.entries(FIELD_LIMITS)) {
        if (typeof out[field] === 'string') {
            out[field] = (out[field] as string).substring(0, max);
        }
    }
    if (Array.isArray(out['embedding']) && (out['embedding'] as number[]).length === 0) {
        delete out['embedding'];
    }
    return out;
}

// XML parser for RSS feeds — handles CDATA, nested elements, and encoding edge cases
// that the previous regex-based approach could silently misparse.
const xmlParser = new XMLParser({
    ignoreAttributes: false,
    cdataPropName: '__cdata',
    parseTagValue: false,
});

async function runIngestion(): Promise<void> {
    console.log('🔄 Starting RSS ingestion...');

    // 1. Read admin-defined search query from Firestore (fall back to default)
    let searchQuery = DEFAULT_SEARCH_QUERY;
    try {
        const configDoc = await db.collection('System_Config').doc('intel_feed_config').get();
        if (configDoc.exists) {
            const saved = configDoc.data()?.searchQuery;
            if (typeof saved === 'string' && saved.trim()) {
                searchQuery = saved.trim();
            }
        }
    } catch (e: any) {
        console.warn('⚠️  Could not read intel_feed_config (using default):', e.message);
    }

    // 2. Build RSS URL and fetch feed
    const rssUrl =
        `https://news.google.com/rss/search?q=${encodeURIComponent(searchQuery)}&hl=en-US&gl=US&ceid=US:en`;
    console.log(`📡 Fetching RSS: ${rssUrl}`);

    let rssXml = '';
    try {
        const rssRes = await fetch(rssUrl, {
            headers: { 'User-Agent': 'Atos-Go-Next-Intel/1.0' },
        });
        if (!rssRes.ok) throw new Error(`RSS fetch failed: ${rssRes.status} ${rssRes.statusText}`);
        rssXml = await rssRes.text();
    } catch (e: any) {
        console.error('❌ RSS fetch error:', e.message);
        return;
    }

    // 3. Parse RSS items using fast-xml-parser
    const items: { title: string; url: string; pubDate: string }[] = [];
    try {
        const parsed = xmlParser.parse(rssXml);
        const rawItems: any[] = parsed?.rss?.channel?.item ?? [];
        const itemArray = Array.isArray(rawItems) ? rawItems : [rawItems];
        for (const entry of itemArray) {
            const title = (entry.title?.__cdata ?? entry.title ?? '').trim();
            // Google News RSS puts the article URL in the <link> tag (text node after <guid>).
            const url = (entry.link ?? entry.guid?.['#text'] ?? '').trim();
            const pubDate = (entry.pubDate ?? '').trim();
            if (title && url) items.push({ title, url, pubDate });
        }
    } catch (e: any) {
        console.error('❌ RSS XML parsing error:', e.message);
        return;
    }
    console.log(`📰 Found ${items.length} RSS articles.`);

    // 4. Load doc titles for enrichment context (non-fatal)
    let docContext: { id: string; title: string }[] = [];
    try {
        const docsSnap = await db.collection('Next26_Knowledge').get();
        docContext = docsSnap.docs.map(d => ({ id: d.id, title: d.data().title }));
    } catch (e: any) {
        console.warn('⚠️  Could not read Next26_Knowledge for context:', e.message);
    }

    // 5. Process each article
    for (const item of items.slice(0, 10)) {
        const urlHash = createHash('md5').update(item.url).digest('hex');

        // Deduplication check
        const existing = await db.collection('Live_Briefing_Feed')
            .where('urlHash', '==', urlHash)
            .limit(1)
            .get();
        if (!existing.empty) {
            console.log(`⏭️  Skipping duplicate: ${item.title}`);
            continue;
        }

        // Enrich with Gemini (text-only, no grounding)
        console.log(`✨ Enriching: ${item.title}`);
        let enriched: {
            summary: string;
            atos_strategic_value: string;
            outreach_icebreaker_text: string;
        };
        try {
            const enrichPrompt = [
                `You are an Atos strategy expert. Enrich the following news article for the Atos Go-Next app.`,
                `Article title: "${item.title}"`,
                `Article URL: ${item.url}`,
                `Atos document titles for context: ${docContext.map(d => d.title).join(', ')}`,
                ``,
                `Return ONLY a JSON object (no markdown) with these exact keys:`,
                `- summary: A 1-2 sentence plain-English summary of the article.`,
                `- atos_strategic_value: 2-3 sentences on the direct value-add for Atos and its clients (Data Analytics, Cloud Infrastructure, Cybersecurity, GenAI).`,
                `- outreach_icebreaker_text: One professional sentence usable as a follow-up email opener. Use the placeholder [Area of Interest].`,
            ].join('\n');

            const enrichResult = await genkitAI.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: [{ role: 'user', parts: [{ text: enrichPrompt }] }],
                config: { responseMimeType: 'application/json' },
            });

            enriched = JSON.parse(enrichResult.text || '{}');
        } catch (e: any) {
            console.warn(`⚠️  Enrichment failed for "${item.title}", using defaults:`, e.message);
            enriched = {
                summary: item.title,
                atos_strategic_value: 'Pending enrichment.',
                outreach_icebreaker_text: 'I noticed this news and thought it might interest you.',
            };
        }

        // Embed for vector search
        let embedding: number[] = [];
        try {
            const fullText = `${item.title} ${enriched.summary} ${enriched.atos_strategic_value}`;
            const embedResult = await genkitAI.models.embedContent({
                model: EMBEDDING_MODEL,
                contents: [fullText],
                config: { outputDimensionality: EMBEDDING_DIMENSIONS },
            });
            embedding = embedResult.embeddings[0].values;
        } catch (e: any) {
            console.warn('⚠️  Embedding failed:', e.message);
        }

        const now = Date.now();
        const docId = `update-${now}-${urlHash.substring(0, 8)}`;
        const briefing = sanitiseBriefing({
            title: item.title,
            summary: enriched.summary,
            atos_strategic_value: enriched.atos_strategic_value,
            outreach_icebreaker_text: enriched.outreach_icebreaker_text,
            url: item.url,
            urlHash,
            timestamp: now,
            sort_key: now,
            published_at: item.pubDate || new Date().toISOString(),
            status: 'active',
            isVerified: false,
            ...(embedding.length > 0 ? { embedding } : {}),
        });

        await db.collection('Live_Briefing_Feed').doc(docId).set(briefing);
        console.log(`✅ Saved: ${item.title}`);
    }

    console.log('✅ Ingestion complete.');
}

// -----------------------------------------------------------------------
// Audio Brief Generation (4-hourly pre-recorded briefings)
// -----------------------------------------------------------------------

const AUDIO_BRIEFS_COLLECTION = 'audio_briefs';
const AUDIO_BRIEF_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours

/**
 * Wrap raw L16 PCM bytes (24 kHz, 16-bit, mono) in a WAV container so that
 * the browser's Web Audio API can decode it with decodeAudioData().
 */
function createWavBuffer(pcmData: Buffer, sampleRate = 24000): Buffer {
    const numChannels = 1;
    const bitsPerSample = 16;
    const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
    const blockAlign = numChannels * (bitsPerSample / 8);
    const dataSize = pcmData.length;
    const wavBuffer = Buffer.alloc(44 + dataSize);

    wavBuffer.write('RIFF', 0, 'ascii');
    wavBuffer.writeUInt32LE(36 + dataSize, 4);
    wavBuffer.write('WAVE', 8, 'ascii');
    wavBuffer.write('fmt ', 12, 'ascii');
    wavBuffer.writeUInt32LE(16, 16);
    wavBuffer.writeUInt16LE(1, 20);       // PCM
    wavBuffer.writeUInt16LE(numChannels, 22);
    wavBuffer.writeUInt32LE(sampleRate, 24);
    wavBuffer.writeUInt32LE(byteRate, 28);
    wavBuffer.writeUInt16LE(blockAlign, 32);
    wavBuffer.writeUInt16LE(bitsPerSample, 34);
    wavBuffer.write('data', 36, 'ascii');
    wavBuffer.writeUInt32LE(dataSize, 40);
    pcmData.copy(wavBuffer, 44);
    return wavBuffer;
}

/**
 * Generate an audio brief from the latest live updates, store the WAV file in
 * Firebase Storage, and record the metadata in the audio_briefs Firestore
 * collection.  Skips generation if a brief with identical content already exists.
 */
async function generateAudioBrief(): Promise<string> {
    console.log('🎙️  Starting audio brief generation...');

    const storageBucketName = process.env.VITE_FIREBASE_STORAGE_BUCKET;
    if (!storageBucketName) {
        throw new Error('VITE_FIREBASE_STORAGE_BUCKET is not configured — cannot store audio brief.');
    }

    // 1. Fetch the latest active live updates
    const updatesSnap = await db.collection('Live_Briefing_Feed')
        .where('status', '==', 'active')
        .orderBy('sort_key', 'desc')
        .limit(10)
        .get();

    const updates = updatesSnap.docs.map(d => ({ id: d.id, ...d.data() })) as Array<Record<string, unknown> & { id: string }>;
    const updateIds = updates.map(u => u.id);

    // 2. Compute content hash — skip if content is unchanged
    const contentHash = createHash('md5').update(JSON.stringify(updateIds)).digest('hex');
    const existingSnap = await db.collection(AUDIO_BRIEFS_COLLECTION)
        .where('contentHash', '==', contentHash)
        .where('status', '==', 'active')
        .limit(1)
        .get();
    if (!existingSnap.empty) {
        const existingId = existingSnap.docs[0].id;
        console.log(`ℹ️  Audio brief already exists for this content set (${existingId}).`);
        return existingId;
    }

    // 3. Generate SSML podcast script
    const liveUpdatesText = updates.length > 0
        ? `\n\nLive Google Updates:\n${JSON.stringify(updates.map(u => ({
            title: u['title'],
            summary: u['summary'],
            atos_strategic_value: u['atos_strategic_value'],
        })))}`
        : '';

    const scriptPrompt =
        `When I click 'Audio Brief,' do not just summarize the text. Write a spoken-word script. ` +
        `Use SSML to ensure the voice emphasizes the 'Atos So-What' and pauses naturally between news items. ` +
        `Ensure the output is a clean audio-ready stream, free of any visible markdown symbols.\n\n` +
        `CRITICAL RULES:\n` +
        `1. Strip Markdown: Never include **, *, #, or - in the final text passed to the audio engine.\n` +
        `2. SSML Conversion: Wrap important Atos messaging in <emphasis level="moderate"> or <emphasis level="strong"> tags.\n` +
        `3. Pauses: Insert <break time="500ms"/> between distinct topics and <break time="200ms"/> after commas.\n` +
        `4. Sentence Variation: Use <prosody rate="medium" pitch="default"> for general news.\n` +
        `5. The Intro: Start with a 1-second silence (<break time="1s"/>), then: "Welcome back, Atos Team. ` +
        `Here is your Google Next briefing for ${new Date().toLocaleDateString('en-US')}."\n` +
        `6. The Bridge: Use transition phrases like "Moving on to..." or "Interestingly, Google also announced..."\n` +
        `7. Do NOT read out any metadata, file names, upload dates, JSON keys, or raw data structures.\n` +
        `8. Weave in the "Live Google Updates" seamlessly as breaking news or fresh context.\n` +
        `9. Wrap the entire output in <speak> tags.\n` +
        `10. Keep the total script under 600 words to ensure a concise brief.\n` +
        liveUpdatesText;

    const scriptResult = await genkitAI.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [{ role: 'user', parts: [{ text: scriptPrompt }] }],
    });

    let script = scriptResult.text || '';
    script = script.replace(/\*\*/g, '').replace(/\*/g, '').replace(/#/g, '').replace(/`/g, '');
    // Ensure the script is properly wrapped in <speak>...</speak> tags
    if (!script.includes('<speak>')) {
        script = `<speak>${script}</speak>`;
    } else if (!script.includes('</speak>')) {
        script = `${script}</speak>`;
    }
    console.log(`📝 Script generated (${script.length} chars).`);

    // 4. Convert script to speech via Gemini TTS
    const ttsResult = await genkitAI.models.generateContent({
        model: 'gemini-2.5-flash-preview-tts',
        contents: [{ parts: [{ text: script }] }],
        config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
                voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: 'Aoede' },
                },
            },
        } as Record<string, unknown>,
    });

    const base64Audio = ttsResult.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    const mimeType: string = ttsResult.candidates?.[0]?.content?.parts?.[0]?.inlineData?.mimeType ?? 'audio/pcm';
    if (!base64Audio) {
        throw new Error('No audio data returned from Gemini TTS API.');
    }
    console.log(`🔊 TTS audio received (${base64Audio.length} base64 chars, mime: ${mimeType}).`);

    // 5. Wrap raw PCM in a WAV container so the browser can decode it
    const pcmBuffer = Buffer.from(base64Audio, 'base64');
    // Extract sample rate from mime type if present (e.g. "audio/pcm;rate=24000")
    const rateMatch = mimeType.match(/rate=(\d+)/);
    const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
    const wavBuffer = mimeType.includes('pcm') ? createWavBuffer(pcmBuffer, sampleRate) : pcmBuffer;

    // 6. Upload WAV to Firebase Storage
    const now = Date.now();
    const docId = `brief-${now}`;
    const storagePath = `audio_briefs/${docId}.wav`;
    const bucket = getStorage().bucket(storageBucketName);
    await bucket.file(storagePath).save(wavBuffer, {
        metadata: { contentType: 'audio/wav' },
    });
    console.log(`☁️  Audio uploaded to gs://${storageBucketName}/${storagePath}`);

    // 7. Archive any existing active briefs
    const activeSnap = await db.collection(AUDIO_BRIEFS_COLLECTION)
        .where('status', '==', 'active')
        .get();
    if (!activeSnap.empty) {
        const archiveBatch = db.batch();
        activeSnap.docs.forEach(d => archiveBatch.update(d.ref, { status: 'archived' }));
        await archiveBatch.commit();
        console.log(`📦 Archived ${activeSnap.size} previous brief(s).`);
    }

    // 8. Save metadata to Firestore
    const expiresAt = now + 24 * 60 * 60 * 1000; // 24-hour TTL
    await db.collection(AUDIO_BRIEFS_COLLECTION).doc(docId).set({
        storagePath,
        generatedAt: now,
        updatesIncluded: updateIds,
        expiresAt,
        contentHash,
        status: 'active',
        mimeType: 'audio/wav',
    });

    console.log(`✅ Audio brief saved: ${docId}`);
    return docId;
}

/**
 * Only generate a new brief if there is no active brief younger than
 * AUDIO_BRIEF_INTERVAL_MS.  This prevents duplicate generation when
 * multiple server instances are running (e.g. Cloud Run auto-scaling).
 */
async function maybeGenerateAudioBrief(): Promise<void> {
    try {
        const cutoff = Date.now() - AUDIO_BRIEF_INTERVAL_MS;
        const recentSnap = await db.collection(AUDIO_BRIEFS_COLLECTION)
            .where('status', '==', 'active')
            .where('generatedAt', '>', cutoff)
            .limit(1)
            .get();
        if (!recentSnap.empty) {
            console.log('ℹ️  Recent audio brief found — skipping scheduled generation.');
            return;
        }
        await generateAudioBrief();
    } catch (err: any) {
        console.error('❌ Scheduled audio brief generation failed:', err.message);
    }
}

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

    // Returns Firebase Web SDK configuration from server-side environment variables.
    // No authentication required — Firebase Web SDK config is public-facing by design.
    // This endpoint allows the client to fetch config at runtime instead of requiring
    // build-time injection via VITE_* variables embedded in the bundle.
    app.get('/api/config', (req, res) => {
        const requiredVars = [
            'VITE_FIREBASE_API_KEY',
            'VITE_FIREBASE_AUTH_DOMAIN',
            'VITE_FIREBASE_PROJECT_ID',
            'VITE_FIREBASE_STORAGE_BUCKET',
            'VITE_FIREBASE_MESSAGING_SENDER_ID',
            'VITE_FIREBASE_APP_ID',
        ];
        const missing = requiredVars.filter((v) => !process.env[v]);
        if (missing.length > 0 || !process.env.FIREBASE_DATABASE_ID) {
            const missingList = [
                ...missing,
                ...(!process.env.FIREBASE_DATABASE_ID ? ['FIREBASE_DATABASE_ID'] : []),
            ];
            console.error('❌ /api/config: missing environment variables:', missingList.join(', '));
            return res.status(500).json({
                error: 'Server configuration incomplete. Missing environment variables: ' + missingList.join(', '),
            });
        }
        res.json({
            firebaseConfig: {
                apiKey: process.env.VITE_FIREBASE_API_KEY,
                authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN,
                projectId: process.env.VITE_FIREBASE_PROJECT_ID,
                storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET,
                messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
                appId: process.env.VITE_FIREBASE_APP_ID,
                measurementId: process.env.VITE_FIREBASE_MEASUREMENT_ID, // optional
            },
            firestoreDatabaseId: process.env.FIREBASE_DATABASE_ID,
        });
    });

    app.get('/api/health', (req, res) => {
        const health: Record<string, unknown> = {
            status: 'ok',
            engine: 'Genkit/Atos-Go-Next',
            time: new Date().toISOString(),
            geminiKeyConfigured: !!apiKey,
        };
        // In non-production environments also reveal which env var supplied the key.
        if (process.env.NODE_ENV !== 'production') {
            health.geminiKeySource = geminiKeySource ?? 'none';
        }
        res.json(health);
    });

    // Modular Authentication Middleware
    const authenticate = async (req: any, res: any, next: any) => {
        const authHeader = req.headers.authorization;
        if (!authHeader?.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
        
        const idToken = authHeader.split('Bearer ')[1];
        try {
            const decodedToken = await getAuth().verifyIdToken(idToken);
            req.user = decodedToken;
            next();
        } catch (error) {
            res.status(401).json({ error: 'Invalid token' });
        }
    };

    app.post('/api/gemini', authenticate, limiter, async (req, res) => {
        const { prompt } = req.body;
        if (!prompt) return res.status(400).json({ error: 'Prompt required' });

        // Return cached response if available and not expired
        const cacheKey = getCacheKey(prompt);
        const cached = responseCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            return res.json({ text: cached.text });
        }

        try {
            const response = await atosGoNextFlow(prompt);
            if (typeof response === 'string' && response.startsWith('Librarian Error:')) {
                return res.status(500).json({ error: response });
            }
            responseCache.set(cacheKey, { text: response, expiresAt: Date.now() + CACHE_TTL_MS });
            res.json({ text: response });
        } catch (error: any) {
            res.status(500).json({ error: error.message || 'AI service failed' });
        }
    });

    // Direct generation endpoint — no RAG, no vector search.
    // Used by all non-chatbot AI features (email, bingo verification, icebreakers, etc.)
    app.post('/api/generate', authenticate, limiter, async (req, res) => {
        const { prompt } = req.body;
        if (!prompt) return res.status(400).json({ error: 'Prompt required' });

        const cacheKey = getCacheKey(prompt);
        const cached = responseCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            return res.json({ text: cached.text });
        }

        try {
            const llmResponse = await ai.generate({
                model: 'googleai/gemini-2.5-flash',
                prompt,
                config: { temperature: 0.7 },
            });
            const text = llmResponse.text;
            responseCache.set(cacheKey, { text, expiresAt: Date.now() + CACHE_TTL_MS });
            res.json({ text });
        } catch (error: any) {
            res.status(500).json({ error: error.message || 'AI service failed' });
        }
    });

    /**
     * Unified AI endpoint — consolidates /api/gemini (RAG) and /api/generate (direct).
     *
     * Body: { prompt: string, useRag?: boolean, json?: boolean }
     *   useRag  — when true, runs the RAG / vector-search flow; default: false.
     *   json    — when true, instructs Gemini to return raw JSON (no markdown fences)
     *             using responseMimeType: 'application/json'.
     *
     * Google best-practice note: using responseMimeType eliminates the need for
     * client-side fence-stripping for endpoints that always return JSON.
     */
    app.post('/api/ai', authenticate, limiter, async (req, res) => {
        const { prompt, useRag = false, json: expectJson = false } = req.body;
        if (!prompt) return res.status(400).json({ error: 'Prompt required' });

        const cacheKey = getCacheKey(`${useRag}:${expectJson}:${prompt}`);
        const cached = responseCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            return res.json({ text: cached.text });
        }

        try {
            let text: string;

            if (useRag) {
                const response = await atosGoNextFlow(prompt);
                if (typeof response === 'string' && response.startsWith('Librarian Error:')) {
                    return res.status(500).json({ error: response });
                }
                text = response;
            } else {
                const genConfig: Record<string, unknown> = { temperature: 0.7 };
                if (expectJson) genConfig.responseMimeType = 'application/json';
                const llmResponse = await ai.generate({
                    model: 'googleai/gemini-2.5-flash',
                    prompt,
                    config: genConfig,
                });
                text = llmResponse.text;
            }

            responseCache.set(cacheKey, { text, expiresAt: Date.now() + CACHE_TTL_MS });
            res.json({ text });
        } catch (error: any) {
            res.status(500).json({ error: error.message || 'AI service failed' });
        }
    });

    // Multimodal image verification endpoint — used by the Bingo feature.
    // Accepts { base64Image: string, mimeType: string, challenge: string } and
    // returns { verified: boolean, reason: string, confidence: number }.
    app.post('/api/verify-image', authenticate, limiter, async (req, res) => {
        const { base64Image, mimeType, challenge } = req.body;
        if (!base64Image || !mimeType || !challenge) {
            return res.status(400).json({ error: 'base64Image, mimeType, and challenge are required' });
        }

        try {
            const prompt =
                `Does this image satisfy the bingo challenge: "${challenge}"? ` +
                `Respond with a JSON object containing exactly three fields: ` +
                `"verified" (boolean — true if the image clearly satisfies the challenge), ` +
                `"reason" (one sentence explaining your decision), and ` +
                `"confidence" (a float from 0 to 1 representing how certain you are about your assessment). ` +
                `Return only valid JSON, no markdown fences.`;

            const result = await genkitAI.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: [
                    {
                        role: 'user',
                        parts: [
                            { inlineData: { mimeType, data: base64Image } },
                            { text: prompt },
                        ],
                    },
                ],
            });

            const text = result.text || '';
            // Strip optional markdown code fences before parsing
            const cleaned = text.replace(/^```[a-z]*\n?/i, '').replace(/```$/i, '').trim();
            const parsed = JSON.parse(cleaned);
            res.json({
                verified: Boolean(parsed.verified),
                reason: String(parsed.reason || ''),
                confidence: typeof parsed.confidence === 'number' ? parsed.confidence : 0,
            });
        } catch (error: any) {
            console.error('❌ /api/verify-image error:', error.message);
            res.status(500).json({ error: error.message || 'Image verification failed' });
        }
    });

    app.post('/api/embed', authenticate, limiter, async (req, res) => {
        const { text } = req.body;
        if (!text) return res.status(400).json({ error: 'text required' });

        try {
            const result = await genkitAI.models.embedContent({
                model: EMBEDDING_MODEL,
                contents: [text],
                config: { outputDimensionality: EMBEDDING_DIMENSIONS },
            });
            const embedding = result.embeddings[0].values;
            res.json({ embedding });
        } catch (error: any) {
            res.status(500).json({ error: error.message || 'Embedding failed' });
        }
    });

    // -----------------------------------------------------------------------
    // /api/auth/provision-user
    //
    // Called by the client immediately after Google sign-in to complete user
    // setup entirely on the server side (Admin SDK bypasses Firestore rules and
    // is not subject to the token-propagation window that plagues client-side
    // Firestore writes during sign-in).
    //
    // Steps performed atomically from the client's perspective:
    //  1. Check the users collection for an authorised record (by email).
    //  2. Update the users document: set uid, status='active', lastActive.
    //  3. Set custom JWT claims { verified: true, role } via setCustomUserClaims.
    //  4. Return the complete user profile so the client never needs to read
    //     Firestore during sign-in.
    // -----------------------------------------------------------------------
    app.post('/api/auth/provision-user', limiter, authenticate, async (req: any, res) => {
        const { uid, email: rawEmail, name: displayName, picture: photoURL } = req.user;
        // Normalise to lowercase so the whitelist query always matches the
        // email-keyed Firestore document regardless of how Google capitalises
        // the address in the JWT (e.g. "Rob@robduffy.com" vs "rob@robduffy.com").
        const email = (rawEmail ?? '').toLowerCase();

        const isBootstrapAdmin = BOOTSTRAP_ADMIN_EMAILS.includes((email ?? '').toLowerCase());

        let resolvedRole: 'admin' | 'user' = isBootstrapAdmin ? 'admin' : 'user';
        const now = Date.now();
        let persistedData: Record<string, unknown>;
        let docId: string;

        if (isBootstrapAdmin) {
            // Bootstrap admins always have access; manage their users doc by uid
            // for backward compatibility with existing sessions.
            const userDocRef = db.collection('users').doc(uid);
            try {
                const userDoc = await userDocRef.get();
                if (!userDoc.exists) {
                    console.log(`[provision-user] Creating bootstrap admin document for ${email}`);
                    const newUser = {
                        email,
                        role: 'admin' as const,
                        uid,
                        status: 'active',
                        displayName: displayName ?? '',
                        photoURL: photoURL ?? '',
                        createdAt: now,
                        lastActive: now,
                    };
                    await userDocRef.set(newUser);
                    persistedData = newUser;
                } else {
                    await userDocRef.set({ uid, status: 'active', lastActive: now }, { merge: true });
                    persistedData = { ...userDoc.data(), uid, status: 'active', lastActive: now };
                    if (persistedData.role === 'admin' || persistedData.role === 'user') {
                        resolvedRole = persistedData.role as 'admin' | 'user';
                    }
                }
            } catch (err: any) {
                console.error('[provision-user] bootstrap admin document write failed:', err.message);
                return res.status(500).json({ error: 'Could not create user profile. Please try again.' });
            }
            docId = uid;
        } else {
            // 1. Check users collection for an authorised record using the Admin SDK.
            let usersSnap;
            try {
                usersSnap = await db.collection('users')
                    .where('email', '==', email)
                    .limit(1)
                    .get();
            } catch (err: any) {
                console.error('[provision-user] users lookup failed:', err.message);
                return res.status(500).json({ error: 'Could not verify authorization. Please try again.' });
            }

            if (usersSnap.empty) {
                console.warn(`[provision-user] ${email} not found in users collection`);
                // Log the unauthorized attempt
                db.collection('Audit_Logs').add({
                    action: 'unauthorized_access_attempt',
                    targetEmail: email,
                    timestamp: now,
                    ip: req.ip ?? 'unknown',
                }).catch((err) => console.error('[provision-user] Failed to log unauthorized attempt:', err));
                return res.status(403).json({
                    error: 'UNAUTHORIZED: Access Denied. Your account has not been authorized. Please contact an administrator.',
                });
            }

            const existingData = usersSnap.docs[0].data();
            resolvedRole = existingData?.role === 'admin' ? 'admin' : 'user';
            docId = usersSnap.docs[0].id;

            // 2. Update the user document: set uid, status active, and lastActive.
            try {
                await usersSnap.docs[0].ref.set({
                    uid,
                    status: 'active',
                    lastActive: now,
                    displayName: displayName ?? existingData.displayName ?? '',
                    photoURL: photoURL ?? existingData.photoURL ?? '',
                }, { merge: true });
                persistedData = { ...existingData, uid, status: 'active', lastActive: now };
                // Honour any role already stored in the document (an admin may
                // have promoted or demoted this user since their last login).
                if (persistedData.role === 'admin' || persistedData.role === 'user') {
                    resolvedRole = persistedData.role as 'admin' | 'user';
                }
            } catch (err: any) {
                console.error('[provision-user] users document update failed:', err.message);
                return res.status(500).json({ error: 'Could not update user profile. Please try again.' });
            }
        }

        // 3. Set custom JWT claims so Firestore rules can do pure token checks
        //    (no exists()/get() round-trips inside rule evaluation).
        try {
            await getAuth().setCustomUserClaims(uid, { verified: true, role: resolvedRole });
            console.log(`[provision-user] Custom claims set for ${email} — role: ${resolvedRole}`);
        } catch (err: any) {
            console.error('[provision-user] setCustomUserClaims failed:', err.message);
            return res.status(500).json({ error: 'Could not finalise user session. Please try again.' });
        }

        // 4. Return the full user profile to the client.
        // id is the Firestore document ID (email for new users, uid for legacy).
        res.json({
            id: docId,
            email,
            role: resolvedRole,
            status: 'active',
            lastActive: persistedData.lastActive ?? now,
            firstName: persistedData.firstName,
            lastName: persistedData.lastName,
            preferredName: persistedData.preferredName,
            displayName: persistedData.displayName ?? displayName ?? '',
            photoURL: persistedData.photoURL ?? photoURL ?? '',
        });
    });

    // -----------------------------------------------------------------------
    // /api/auth/add-user
    //
    // Admin-only endpoint that creates a new user both in Firebase Auth and in
    // the Firestore `users` collection.  Creating the Firebase Auth account
    // server-side via the Admin SDK ensures the user can authenticate
    // immediately after being added by an admin, rather than only appearing in
    // Firebase Auth after their first sign-in.
    //
    // Steps:
    //  1. Verify the caller is an admin.
    //  2. Check that no Firestore document for the email already exists.
    //  3. Create (or reuse an existing) Firebase Auth account for the email.
    //  4. Write the `users/{email}` document with status='invited'.
    //     On failure, roll back the Auth account that was just created.
    // -----------------------------------------------------------------------
    app.post('/api/auth/add-user', limiter, authenticate, async (req: any, res) => {
        const callerIsBootstrapAdmin = BOOTSTRAP_ADMIN_EMAILS.includes((req.user.email ?? '').toLowerCase());
        const callerHasAdminClaim = req.user.role === 'admin';

        if (!callerIsBootstrapAdmin && !callerHasAdminClaim) {
            try {
                const callerDoc = await db.collection('users').doc((req.user.email ?? '').toLowerCase()).get();
                if (!callerDoc.exists || callerDoc.data()?.role !== 'admin') {
                    return res.status(403).json({ error: 'Admin access required' });
                }
            } catch {
                return res.status(403).json({ error: 'Could not verify admin role' });
            }
        }

        const { email, role, firstName, lastName, preferredName } = req.body;
        if (!email || !role || !['admin', 'user'].includes(role)) {
            return res.status(400).json({ error: 'email and role (admin|user) are required' });
        }

        const normalizedEmail = (email as string).toLowerCase().trim();
        const displayName = `${firstName ?? ''} ${lastName ?? ''}`.trim() || undefined;

        // 1. Check that no existing Firestore document already uses this email.
        const userDocRef = db.collection('users').doc(normalizedEmail);
        try {
            const existing = await userDocRef.get();
            if (existing.exists) {
                return res.status(400).json({ error: 'User with this email is already authorized.' });
            }
        } catch (err: any) {
            console.error('[add-user] Firestore existence check failed:', err.message);
            return res.status(500).json({ error: 'Could not verify user existence. Please try again.' });
        }

        // 2. Create (or locate an existing) Firebase Auth account for the email.
        let authUid: string | null = null;
        let authUserWasCreated = false;
        try {
            try {
                // Reuse the account if one already exists (e.g. from a previous
                // partial creation or an OAuth sign-in that pre-dates the admin
                // invitation).
                const existingAuthUser = await getAuth().getUserByEmail(normalizedEmail);
                authUid = existingAuthUser.uid;
            } catch (lookupErr: any) {
                if (lookupErr.code === 'auth/user-not-found') {
                    const newAuthUser = await getAuth().createUser({
                        email: normalizedEmail,
                        displayName,
                        emailVerified: false,
                    });
                    authUid = newAuthUser.uid;
                    authUserWasCreated = true;
                } else {
                    throw lookupErr;
                }
            }
        } catch (err: any) {
            console.error('[add-user] Firebase Auth user creation failed:', err.message);
            return res.status(500).json({ error: 'Could not create Firebase Auth user. Please try again.' });
        }

        // 3. Write the Firestore document.  Roll back the Auth account on failure.
        const now = Date.now();
        try {
            await userDocRef.set({
                email: normalizedEmail,
                firstName: firstName ?? '',
                lastName: lastName ?? '',
                preferredName: preferredName ?? '',
                displayName: displayName ?? null,
                role,
                status: 'invited',
                uid: authUid,
                authorizedBy: req.user.email,
                authorizedAt: now,
                createdAt: now,
                lastActive: null,
            });
        } catch (err: any) {
            // Clean up the Auth account we just created so the admin can retry.
            if (authUserWasCreated && authUid) {
                try {
                    await getAuth().deleteUser(authUid);
                } catch (cleanupErr: any) {
                    console.error('[add-user] Failed to clean up Auth user after Firestore failure:', cleanupErr.message);
                }
            }
            console.error('[add-user] Firestore document creation failed:', err.message);
            return res.status(500).json({ error: 'Could not create user profile. Please try again.' });
        }

        console.log(`[add-user] User ${normalizedEmail} added by ${req.user.email} with role '${role}'`);
        res.json({ success: true });
    });

    // -----------------------------------------------------------------------
    // /api/auth/audit-users
    //
    // Admin-only endpoint that audits the entire `users` Firestore collection
    // to ensure every entry has a corresponding Firebase Auth account.
    //
    // Steps:
    //  1. Verify the caller is an admin.
    //  2. Fetch all documents from the `users` collection.
    //  3. For each user, check whether a Firebase Auth account exists by email.
    //  4. If not found, create a Firebase Auth account and update the Firestore
    //     document with the new uid.
    //  5. Return a full audit report and write a summary to Audit_Logs.
    // -----------------------------------------------------------------------
    app.post('/api/auth/audit-users', limiter, authenticate, async (req: any, res) => {
        const callerIsBootstrapAdmin = BOOTSTRAP_ADMIN_EMAILS.includes((req.user.email ?? '').toLowerCase());
        const callerHasAdminClaim = req.user.role === 'admin';

        if (!callerIsBootstrapAdmin && !callerHasAdminClaim) {
            try {
                const callerDoc = await db.collection('users').doc((req.user.email ?? '').toLowerCase()).get();
                if (!callerDoc.exists || callerDoc.data()?.role !== 'admin') {
                    return res.status(403).json({ error: 'Admin access required' });
                }
            } catch {
                return res.status(403).json({ error: 'Could not verify admin role' });
            }
        }

        console.log(`[audit-users] Audit started by ${req.user.email}`);

        let allUsersSnap;
        try {
            allUsersSnap = await db.collection('users').get();
        } catch (err: any) {
            console.error('[audit-users] Failed to fetch users collection:', err.message);
            return res.status(500).json({ error: 'Could not fetch users. Please try again.' });
        }

        const details: Array<{
            email: string;
            status: 'already_synced' | 'uid_synced' | 'auth_created' | 'failed' | 'skipped';
            uid?: string;
            error?: string;
        }> = [];

        for (const userDoc of allUsersSnap.docs) {
            const data = userDoc.data();
            const email: string | undefined = (data.email as string | undefined)?.toLowerCase().trim();

            if (!email) {
                details.push({ email: userDoc.id, status: 'skipped', error: 'No email field on document' });
                continue;
            }

            try {
                // Check whether a Firebase Auth account already exists for this email.
                const existingAuthUser = await getAuth().getUserByEmail(email);

                // Auth account exists — make sure the Firestore uid field is in sync.
                if (!data.uid || data.uid !== existingAuthUser.uid) {
                    await userDoc.ref.set({ uid: existingAuthUser.uid }, { merge: true });
                    console.log(`[audit-users] Updated uid for existing auth user: ${email}`);
                    details.push({ email, status: 'uid_synced', uid: existingAuthUser.uid });
                } else {
                    details.push({ email, status: 'already_synced', uid: existingAuthUser.uid });
                }
            } catch (lookupErr: any) {
                if (lookupErr.code === 'auth/user-not-found') {
                    // No Firebase Auth account — create one now.
                    try {
                        const displayName = (data.displayName as string | undefined) ||
                            `${data.firstName ?? ''} ${data.lastName ?? ''}`.trim() || undefined;
                        const newAuthUser = await getAuth().createUser({
                            email,
                            displayName,
                            emailVerified: false,
                        });
                        // Persist the new uid back to Firestore.
                        await userDoc.ref.set({ uid: newAuthUser.uid }, { merge: true });
                        console.log(`[audit-users] Created Firebase Auth account for: ${email} (uid: ${newAuthUser.uid})`);
                        details.push({ email, status: 'auth_created', uid: newAuthUser.uid });
                    } catch (createErr: any) {
                        console.error(`[audit-users] Failed to create Auth account for ${email}:`, createErr.message);
                        details.push({ email, status: 'failed', error: createErr.message });
                    }
                } else {
                    console.error(`[audit-users] Auth lookup failed for ${email}:`, lookupErr.message);
                    details.push({ email, status: 'failed', error: lookupErr.message });
                }
            }
        }

        const summary = {
            total: details.length,
            alreadySynced: details.filter((d) => d.status === 'already_synced').length,
            uidSynced: details.filter((d) => d.status === 'uid_synced').length,
            authCreated: details.filter((d) => d.status === 'auth_created').length,
            failed: details.filter((d) => d.status === 'failed').length,
            skipped: details.filter((d) => d.status === 'skipped').length,
        };

        console.log(`[audit-users] Audit complete — total: ${summary.total}, already synced: ${summary.alreadySynced}, uid synced: ${summary.uidSynced}, created: ${summary.authCreated}, failed: ${summary.failed}, skipped: ${summary.skipped}`);

        // Write audit results to Audit_Logs for traceability.
        db.collection('Audit_Logs').add({
            action: 'audit_users',
            performedBy: req.user.email,
            timestamp: Date.now(),
            summary,
        }).catch((err: any) => console.error('[audit-users] Failed to write audit log:', err.message));

        res.json({ success: true, summary, details });
    });

    // -----------------------------------------------------------------------
    // /api/auth/set-user-role
    //
    // Admin-only endpoint that keeps the Firestore document and the JWT custom
    // claim in sync when an admin promotes or demotes a user.  The client SDK
    // will pick up the updated claim on the target user's next token refresh.
    // -----------------------------------------------------------------------
    app.post('/api/auth/set-user-role', limiter, authenticate, async (req: any, res) => {
        // Verify that the caller is an admin.  Check the custom claim first
        // (fast path); fall back to Firestore for sessions established before
        // the custom-claim migration.
        const callerIsBootstrapAdmin = BOOTSTRAP_ADMIN_EMAILS.includes((req.user.email ?? '').toLowerCase());
        const callerHasAdminClaim = req.user.role === 'admin';

        if (!callerIsBootstrapAdmin && !callerHasAdminClaim) {
            try {
                const callerDoc = await db.collection('users').doc(req.user.uid).get();
                if (!callerDoc.exists || callerDoc.data()?.role !== 'admin') {
                    return res.status(403).json({ error: 'Admin access required' });
                }
            } catch {
                return res.status(403).json({ error: 'Could not verify admin role' });
            }
        }

        const { userId, role } = req.body;
        if (!userId || !['admin', 'user'].includes(role)) {
            return res.status(400).json({ error: 'userId and role (admin|user) are required' });
        }

        try {
            // Persist the role in the Firestore document as the source of truth
            // and to keep the AdminDashboard user list up to date.
            await db.collection('users').doc(userId).set({ role }, { merge: true });

            // Update custom claims on the target user's Firebase Auth account.
            // userId may be an email (for users created in the new flow) or a
            // Firebase Auth uid (for legacy/bootstrap users).  Read the uid from
            // the document — claims can only be set using the Firebase Auth uid.
            const targetDoc = await db.collection('users').doc(userId).get();
            const firebaseUid = targetDoc.data()?.uid;
            if (firebaseUid) {
                await getAuth().setCustomUserClaims(firebaseUid, { verified: true, role });
            } else {
                console.warn(`[set-user-role] Cannot set custom claims: uid not found for ${userId} (user may not have logged in yet)`);
            }
            console.log(`[set-user-role] Role for ${userId} updated to '${role}' by ${req.user.email}`);
            res.json({ success: true });
        } catch (err: any) {
            console.error('[set-user-role] Error:', err.message);
            res.status(500).json({ error: err.message || 'Failed to update role' });
        }
    });

    // Admin-only: trigger an immediate ingestion run.
    // Runs the ingestion logic inline and returns once it completes (or fails).
    app.post('/api/internal/trigger-ingest', authenticate, limiter, async (req: any, res) => {
        try {
            // Check that the caller is an admin
            const userDoc = await db.collection('users').doc(req.user.uid).get();
            const role = userDoc.exists ? userDoc.data()?.role : null;
            if (role !== 'admin') {
                return res.status(403).json({ error: 'Admin access required' });
            }
        } catch {
            return res.status(403).json({ error: 'Could not verify admin role' });
        }

        // Respond immediately so the client is not left waiting
        res.json({ status: 'started' });

        // Run ingestion in the background
        runIngestion().catch((err: any) => console.error('❌ Background ingestion failed:', err.message));
    });

    // -----------------------------------------------------------------------
    // Audio Brief endpoints
    // -----------------------------------------------------------------------

    /**
     * POST /api/audio-brief/generate
     * Admin-only manual trigger for audio brief generation.
     * Returns immediately and runs generation in the background.
     */
    app.post('/api/audio-brief/generate', authenticate, limiter, async (req: any, res) => {
        // Verify admin role
        const callerIsBootstrapAdmin = BOOTSTRAP_ADMIN_EMAILS.includes((req.user.email ?? '').toLowerCase());
        if (!callerIsBootstrapAdmin) {
            try {
                const userDoc = await db.collection('users').doc(req.user.uid).get();
                const role = userDoc.exists ? userDoc.data()?.role : null;
                if (role !== 'admin') {
                    return res.status(403).json({ error: 'Admin access required' });
                }
            } catch {
                return res.status(403).json({ error: 'Could not verify admin role' });
            }
        }

        res.json({ status: 'started' });

        generateAudioBrief().catch((err: any) =>
            console.error('❌ Manual audio brief generation failed:', err.message)
        );
    });

    /**
     * GET /api/audio-brief/initial
     * Called on page load to ensure at least one active audio brief exists.
     * If an active brief is found, returns its metadata immediately.
     * If not, triggers immediate generation in the background and returns
     * { status: 'generating' } so the client knows to wait.
     */
    app.get('/api/audio-brief/initial', authenticate, limiter, async (_req, res) => {
        try {
            const snap = await db.collection(AUDIO_BRIEFS_COLLECTION)
                .where('status', '==', 'active')
                .orderBy('generatedAt', 'desc')
                .limit(1)
                .get();

            if (!snap.empty) {
                const doc = snap.docs[0];
                const data = doc.data();
                return res.json({
                    id: doc.id,
                    generatedAt: data.generatedAt,
                    updatesIncluded: data.updatesIncluded ?? [],
                    expiresAt: data.expiresAt,
                    status: data.status,
                    mimeType: data.mimeType ?? 'audio/wav',
                });
            }

            // No active brief found — trigger generation immediately in background
            res.json({ status: 'generating' });
            maybeGenerateAudioBrief().catch((err: any) =>
                console.error('❌ Initial audio brief generation failed:', err.message)
            );
        } catch (err: any) {
            console.error('❌ /api/audio-brief/initial error:', err.message);
            res.status(500).json({ error: err.message || 'Failed to initialize audio brief' });
        }
    });

    /**
     * GET /api/audio-brief/latest
     * Returns metadata of the most recent active audio brief (no audio bytes).
     */
    app.get('/api/audio-brief/latest', authenticate, limiter, async (_req, res) => {
        try {
            const snap = await db.collection(AUDIO_BRIEFS_COLLECTION)
                .where('status', '==', 'active')
                .orderBy('generatedAt', 'desc')
                .limit(1)
                .get();

            if (snap.empty) {
                return res.status(404).json({ error: 'No audio brief available' });
            }

            const doc = snap.docs[0];
            const data = doc.data();
            res.json({
                id: doc.id,
                generatedAt: data.generatedAt,
                updatesIncluded: data.updatesIncluded ?? [],
                expiresAt: data.expiresAt,
                status: data.status,
                mimeType: data.mimeType ?? 'audio/wav',
            });
        } catch (err: any) {
            console.error('❌ /api/audio-brief/latest error:', err.message);
            res.status(500).json({ error: err.message || 'Failed to fetch audio brief' });
        }
    });

    /**
     * GET /api/audio-brief/audio/:id
     * Streams the WAV audio file for the specified brief from Firebase Storage.
     */
    app.get('/api/audio-brief/audio/:id', authenticate, limiter, async (req, res) => {
        const { id } = req.params;

        // Validate id format to prevent path traversal
        if (!/^brief-\d+$/.test(id)) {
            return res.status(400).json({ error: 'Invalid audio brief ID' });
        }

        try {
            const docSnap = await db.collection(AUDIO_BRIEFS_COLLECTION).doc(id).get();
            if (!docSnap.exists) {
                return res.status(404).json({ error: 'Audio brief not found' });
            }

            const { storagePath, mimeType } = docSnap.data() as { storagePath: string; mimeType: string };
            if (!storagePath) {
                return res.status(404).json({ error: 'Audio file path not found' });
            }

            const storageBucketName = process.env.VITE_FIREBASE_STORAGE_BUCKET;
            if (!storageBucketName) {
                return res.status(500).json({ error: 'Storage not configured' });
            }

            const bucket = getStorage().bucket(storageBucketName);
            const file = bucket.file(storagePath);
            const [exists] = await file.exists();
            if (!exists) {
                return res.status(404).json({ error: 'Audio file not found in storage' });
            }

            const [metadata] = await file.getMetadata();
            res.setHeader('Content-Type', mimeType || 'audio/wav');
            if (metadata.size) res.setHeader('Content-Length', String(metadata.size));
            res.setHeader('Cache-Control', 'private, max-age=14400'); // cache 4 hours

            file.createReadStream().pipe(res);
        } catch (err: any) {
            console.error(`❌ /api/audio-brief/audio/${id} error:`, err.message);
            res.status(500).json({ error: err.message || 'Failed to serve audio' });
        }
    });

    if (process.env.NODE_ENV === 'production') {
        const distPath = path.resolve(__dirname); 
        app.use(express.static(distPath));
        app.get('*', (req, res) => res.sendFile(path.join(distPath, 'index.html')));
    }

    app.listen(Number(PORT), '0.0.0.0', () => {
        console.log(`🚀 Engine running on port ${PORT}`);

        // Schedule 4-hourly audio brief generation.
        // On startup, check whether a recent brief exists and generate one if not.
        if (process.env.VITE_FIREBASE_STORAGE_BUCKET) {
            maybeGenerateAudioBrief();
            setInterval(maybeGenerateAudioBrief, AUDIO_BRIEF_INTERVAL_MS);
            console.log('⏰ Audio brief scheduler started (4-hour interval).');
        } else {
            console.warn('⚠️  VITE_FIREBASE_STORAGE_BUCKET not set — audio brief scheduler disabled.');
        }
    });
}

startServer().catch(console.error);