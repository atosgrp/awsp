/**
 * geminiService — all Gemini AI operations.
 *
 * All calls go through the unified /api/ai endpoint via callAI (aiClient.ts)
 * which provides:
 *  - Automatic exponential-backoff retry on 429 / 5xx
 *  - A single auth-header injection point
 *  - responseMimeType JSON mode via the expectJson flag
 *
 * "Fake streaming" methods that previously returned AsyncGenerator<…> now
 * return Promise<string> to match what they actually do.  The callers in
 * AtosIntel and Networker have been updated accordingly.
 */

import { KnowledgeDoc, Lead, Demo, LiveBriefing } from '../types';
import { getIdToken } from '../lib/firebase';
import { callAI, parseAIJson } from '../lib/aiClient';

export const geminiService = {
  // ---------------------------------------------------------------------------
  // Core Atos Intel Q&A (RAG — vector search)
  // ---------------------------------------------------------------------------

  async askAtosIntel(query: string, ragContext?: string): Promise<string> {
    const ragContextText = ragContext ? `\n\nRelevant Context from Vector Search:\n${ragContext}` : '';
    const prompt =
      `You are an expert Atos sales engineer. Answer the following question strictly based on ` +
      `the provided documents and the relevant context from vector search. If the answer is not ` +
      `in the documents or updates, say "I don't have enough information in the current knowledge ` +
      `base to answer that."\n\nQuestion: ${query}${ragContextText}`;
    return callAI(prompt, /* useRag */ true);
  },

  // ---------------------------------------------------------------------------
  // Contact extraction
  // ---------------------------------------------------------------------------

  async extractContactFromImage(base64Image: string, mimeType: string): Promise<Record<string, unknown>> {
    try {
      const prompt =
        `Extract the contact information from this business card or badge. ` +
        `Return JSON with firstName, lastName, title, company, email, phone. ` +
        `Image data (base64): ${base64Image.substring(0, 100)}... [truncated]`;
      const text = await callAI(prompt, false, /* expectJson */ true);
      return parseAIJson<Record<string, unknown>>(text);
    } catch (error) {
      console.error('extractContactFromImage error:', error);
      return {};
    }
  },

  async transcribeAudio(base64Audio: string, mimeType: string) {
    try {
      const token = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const response = await fetch('/api/transcribe-audio', {
        method: 'POST',
        headers,
        body: JSON.stringify({ base64Audio, mimeType }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
        throw new Error(errorData.error || 'Audio transcription failed');
      }

      const data = await response.json();
      return data.text as string;
    } catch (error) {
      console.error('transcribeAudio error:', error);
      return '';
    }
  },

  async searchLinkedIn(firstName: string, lastName: string, company: string) {
    try {
      const prompt =
        `Find the LinkedIn profile URL for ${firstName} ${lastName} who works at ${company} ` +
        `attending Google Next. Return ONLY the URL, or an empty string if you cannot find it.`;
      const text = await callAI(prompt);
      const urlMatch = text.match(/https:\/\/[a-zA-Z0-9.-]*linkedin\.com\/in\/[a-zA-Z0-9_-]+/i);
      return urlMatch ? urlMatch[0] : '';
    } catch (e) {
      console.error('LinkedIn search error', e);
      return '';
    }
  },

  // ---------------------------------------------------------------------------
  // Bingo verification — uses a separate multimodal endpoint
  // ---------------------------------------------------------------------------

  async verifyBingoChallenge(
    base64Image: string,
    mimeType: string,
    challenge: string,
  ): Promise<{ verified: boolean; reason: string; confidence: number }> {
    try {
      const token = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const response = await fetch('/api/verify-image', {
        method: 'POST',
        headers,
        body: JSON.stringify({ base64Image, mimeType, challenge }),
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || 'Image verification request failed');
      }

      const data = await response.json();
      return {
        verified: Boolean(data.verified),
        reason: String(data.reason || ''),
        confidence: typeof data.confidence === 'number' ? data.confidence : 0,
      };
    } catch (error) {
      console.error('verifyBingoChallenge error:', error);
      return { verified: false, reason: 'AI service failed', confidence: 0 };
    }
  },

  async fetchDocAsBase64(doc: KnowledgeDoc): Promise<string> {
    if (doc.data) return doc.data;
    if (!doc.url) throw new Error('Document has no data or URL');
    const response = await fetch(doc.url);
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  },

  // ---------------------------------------------------------------------------
  // Podcast script generation
  // ---------------------------------------------------------------------------

  async generatePodcastScript(docs: KnowledgeDoc[], liveUpdates: any[]): Promise<string> {
    const liveUpdatesText =
      liveUpdates.length > 0 ? `\n\nLive Google Updates:\n${JSON.stringify(liveUpdates)}` : '';

    const prompt =
      `When I click 'Audio Brief,' do not just summarize the text. Write a spoken-word script. ` +
      `Use SSML to ensure the voice emphasizes the 'Atos So-What' and pauses naturally between news items. ` +
      `Ensure the output is a clean audio-ready stream, free of any visible markdown symbols.\n\n` +
      `CRITICAL RULES:\n` +
      `1. Strip Markdown: Never include **, *, #, or - in the final text passed to the audio engine.\n` +
      `2. SSML Conversion: Wrap important Atos messaging in <emphasis level="moderate"> or <emphasis level="strong"> tags.\n` +
      `3. Pauses: Insert <break time="500ms"/> between distinct topics and <break time="200ms"/> after commas.\n` +
      `4. Sentence Variation: Use <prosody rate="medium" pitch="default"> for general news.\n` +
      `5. The Intro: Start with a 1-second silence (<break time="1s"/>), then: "Welcome back, Atos Team. ` +
      `Here is your Google Next briefing for ${new Date().toLocaleDateString()}."\n` +
      `6. The Bridge: Use transition phrases like "Moving on to..." or "Interestingly, Google also announced..."\n` +
      `7. Do NOT read out any metadata, file names, upload dates, JSON keys, or raw data structures.\n` +
      `8. Weave in the "Live Google Updates" seamlessly as breaking news or fresh context.\n` +
      `9. Wrap the entire output in <speak> tags.\n` +
      liveUpdatesText;

    let script = await callAI(prompt);
    script = script.replace(/\*\*/g, '').replace(/\*/g, '').replace(/#/g, '').replace(/`/g, '');
    if (!script.includes('<speak>')) {
      script = `<speak>${script}</speak>`;
    }
    return script;
  },

  // ---------------------------------------------------------------------------
  // Knowledge base helpers
  // ---------------------------------------------------------------------------

  async generateCheatSheet(doc: KnowledgeDoc): Promise<string> {
    try {
      const prompt =
        `Create a quick "Cheat Sheet" for this document. Include: ` +
        `1. Elevator Pitch (2 sentences). 2. Key Features (3 bullet points). ` +
        `3. Why Atos? (1 sentence). 4. Target Audience (1 sentence). ` +
        `Format nicely with Markdown. Document Title: ${doc.title}`;
      return callAI(prompt);
    } catch (error) {
      console.error('generateCheatSheet error:', error);
      return 'Failed to generate cheat sheet.';
    }
  },

  // ---------------------------------------------------------------------------
  // Follow-up email
  // ---------------------------------------------------------------------------

  async draftFollowUpEmail(
    lead: Lead,
    _docs: KnowledgeDoc[],
    liveUpdates: any[],
    user?: any,
  ): Promise<string> {
    const liveUpdatesText =
      liveUpdates.length > 0 ? `\n\nLive Google Updates:\n${JSON.stringify(liveUpdates)}` : '';

    const signatureName =
      user?.firstName && user?.lastName
        ? `${user.firstName} ${user.lastName}`
        : user?.email?.split('@')[0] ?? 'Atos Team';

    const prompt =
      `Draft a personalized follow-up email for a lead met at Google Next 2026.\n\n` +
      `Lead Info:\n` +
      `Name: ${lead.firstName} ${lead.lastName}\n` +
      `Company: ${lead.company}\n` +
      `Areas of Interest: ${lead.areasOfInterest.join(', ')}\n` +
      `My Voice Note about them: "${lead.voiceNote}"\n\n` +
      `Instructions:\n` +
      `1. Use the provided Atos documents and Live Google Updates to weave in 1-2 relevant points about their Areas of Interest.\n` +
      `2. Mention something specific from the Voice Note to show we listened.\n` +
      `3. Keep the tone professional, energetic, and "Atos-branded".\n` +
      `4. Do NOT include a subject line in the output, just the email body.\n` +
      `5. Sign off with:\n   Best regards,\n   ${signatureName}\n   Atos Team\n` +
      liveUpdatesText;

    return callAI(prompt);
  },

  async weaveIntelIntoEmail(email: string, icebreaker: string): Promise<string> {
    const prompt =
      `You are an expert Atos sales assistant. Weave the following "Icebreaker" into the very ` +
      `first paragraph of the provided email draft. Ensure it sounds natural and professional.\n\n` +
      `Icebreaker: ${icebreaker}\n\nEmail Draft:\n${email}`;
    return callAI(prompt);
  },

  // ---------------------------------------------------------------------------
  // Icebreaker generator
  // Returns Promise<string> — the previous AsyncGenerator wrapper was a no-op.
  // ---------------------------------------------------------------------------

  async generateDynamicIcebreaker(
    lead: any,
    liveUpdates: LiveBriefing[],
    anchor: string,
    style: string,
  ): Promise<string> {
    const leadAreaOfInterest = lead.areasOfInterest?.[0] ?? 'your digital transformation goals';
    const selectedUpdate = liveUpdates[0];
    const selectedGoogleUpdate = selectedUpdate
      ? `${selectedUpdate.title}: ${selectedUpdate.summary}`
      : 'Latest Google Cloud innovations';

    const prompt =
      `ACT AS: A Senior Strategic Consultant at Atos with a background in investigative journalism.\n\n` +
      `OBJECTIVE: Analyze a Google Next 2026 news story and find the hidden "friction point" that a ` +
      `client would face, then bridge it to an Atos solution.\n\n` +
      `STEP 1: REASONING (DO NOT OUTPUT THIS PART)\n` +
      `What is the "catch"? If Google released a new AI tool, the "catch" is usually data privacy, ` +
      `implementation complexity, or legacy debt.\n` +
      `Where does Atos fit? Match the "catch" to an Atos Strategic Anchor.\n\n` +
      `STEP 2: THE OUTPUT (ONE SENTENCE ONLY) Create a high-impact "Expert Insight" icebreaker using these strict rules:\n` +
      `No Fluff: Start immediately with the technical or business implication.\n` +
      `The "So What" Hook: Use the formula: "[Specific Tech Update] is a game changer, but the real ` +
      `challenge for [LeadCompany] will be [Specific Technical Friction Point]."\n` +
      `The Atos Pivot: Connect that friction point to why you are reaching out.\n\n` +
      `STYLING VARIATIONS:\n` +
      `THE VISIONARY: "While the market is focused on Google's new [Update], the long-term play for ` +
      `[LeadAreaOfInterest] is actually [Future Trend], which Atos is currently architecting at our AI Lab."\n` +
      `THE OPERATOR: "Google's [Update] effectively slashes deployment time, but without [Atos Anchor], ` +
      `most [LeadAreaOfInterest] teams will still struggle with the underlying data fragmented across legacy silos."\n` +
      `THE SPECIALIST: "The specific security handshake in today's [Update] creates a new compliance ` +
      `hurdle for [LeadAreaOfInterest]—one that our 'Sovereignty by Design' team has already solved for three global banks."\n\n` +
      `CONSTRAINTS:\nBanned Words: exciting, innovative, pleasure, interested, reach out, hope, conference, help.\n` +
      `Voice: Blunt, authoritative, and helpful. You are a peer, not a salesperson.\n\n` +
      `INPUT DATA:\nLead Company: ${lead.company ?? 'your organization'}\n` +
      `Lead Area of Interest: ${leadAreaOfInterest}\n` +
      `Google Update: ${selectedGoogleUpdate}\n` +
      `Atos Strategic Anchor: ${anchor}\n` +
      `Requested Style: ${style}`;

    return callAI(prompt);
  },

  // ---------------------------------------------------------------------------
  // Generic generation (used by AdminDashboard for video analysis and scripts)
  // ---------------------------------------------------------------------------

  async generateContent(prompt: string): Promise<string> {
    return callAI(prompt);
  },

  // ---------------------------------------------------------------------------
  // Embeddings
  // ---------------------------------------------------------------------------

  async embedText(text: string): Promise<number[]> {
    const token = await getIdToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    try {
      const response = await fetch('/api/embed', {
        method: 'POST',
        headers,
        body: JSON.stringify({ text }),
      });
      if (!response.ok) {
        console.warn('Embedding request failed, falling back to zero vector.');
        return new Array(768).fill(0);
      }
      const data = await response.json();
      return data.embedding;
    } catch (e) {
      console.warn('Embedding request threw, falling back to zero vector.', e);
      return new Array(768).fill(0);
    }
  },

  // ---------------------------------------------------------------------------
  // Live Intel Feed
  // ---------------------------------------------------------------------------

  async fetchLiveGoogleUpdates(docs: KnowledgeDoc[]): Promise<LiveBriefing[]> {
    try {
      const docContext = docs.map((d) => ({ id: d.id, title: d.title }));

      const prompt =
        `Search for the latest news and announcements from Google Cloud or Google Next. ` +
        `Return a JSON array of the top 3-5 most important updates.\n\n` +
        `For each update, you MUST generate:\n` +
        `- title: A short, catchy title\n` +
        `- summary: A 1-2 sentence summary\n` +
        `- url: A link to the news (or a placeholder if not found)\n` +
        `- relevantDocId: If this news relates to any of the following Atos documents, provide the document ID. Otherwise null.\n` +
        `- atos_strategic_value: 2-3 sentences on the direct value-add for Atos and its clients.\n` +
        `- outreach_icebreaker_text: One professional sentence usable as a follow-up email opener. Use the placeholder [Area of Interest].\n\n` +
        `Atos Documents:\n${JSON.stringify(docContext)}`;

      const text = await callAI(prompt, false, /* expectJson */ true);
      const updates = parseAIJson<any[]>(text);
      if (!Array.isArray(updates)) return [];

      return updates.map((u: any, idx: number) => {
        const now = Date.now();
        return {
          ...u,
          id: `update-${now}-${idx}`,
          timestamp: now,
          sort_key: now,
          published_at: new Date().toISOString(),
          status: 'active',
          isVerified: false,
        };
      }) as LiveBriefing[];
    } catch (error) {
      console.error('Error fetching live updates:', error);
      return [];
    }
  },

  async parseDemoInfoSheet(markdown: string): Promise<Partial<Demo>> {
    try {
      const prompt =
        `Parse the following Markdown demo info sheet into a structured JSON object representing a Demo. ` +
        `Extract all fields, code samples, and metadata. If any required fields are missing, ` +
        `infer reasonable defaults based on the content.\n\nMarkdown Content:\n${markdown}`;
      const text = await callAI(prompt, false, /* expectJson */ true);
      return parseAIJson(text);
    } catch (e) {
      console.error('Failed to parse Gemini response', e);
      throw new Error('Failed to parse demo info sheet');
    }
  },

  async generatePulseRecap(updates: LiveBriefing[]): Promise<string> {
    const newsContext = updates.map((u) => `${u.title}: ${u.summary}`).join('\n');
    const prompt =
      `ACT AS: A Senior Strategic Analyst at Atos.\n` +
      `Analyze the following Google Next 2026 news updates from today.\n\n` +
      `OBJECTIVE: Generate a single, high-impact "Atos Angle" sentence that connects these updates ` +
      `to Atos Strategic Anchors (Data Analytics, Cloud Infrastructure, Cybersecurity, GenAI, Sovereignty by Design).\n\n` +
      `RULES:\n- ONE SENTENCE ONLY.\n- Focus on the strategic implication for Atos clients.\n` +
      `- Use a blunt, authoritative tone.\n\nNEWS UPDATES:\n${newsContext}`;
    return callAI(prompt);
  },

  async analyzeDeletionReason(item: LiveBriefing, reason: string): Promise<string> {
    const prompt =
      `Analyze why an Admin deleted this news item from the Atos Intel feed.\n\n` +
      `ITEM: ${item.title} - ${item.summary}\n` +
      `ADMIN REASON: ${reason}\n\n` +
      `OBJECTIVE: Summarize the "noise" pattern so we can tune our scrapers.\n` +
      `Return a short summary of the pattern (e.g., "Off-topic advertisement", "Duplicate content", ` +
      `"Irrelevant to Atos anchors").`;
    return callAI(prompt);
  },

  async generateLinkedInPost(update: LiveBriefing): Promise<string> {
    const prompt =
      `ACT AS: A Thought Leader at Atos specializing in Google Cloud technologies.\n\n` +
      `OBJECTIVE: Create a professional, engaging LinkedIn post based on the following news item.\n\n` +
      `NEWS ITEM:\nTitle: ${update.title}\nSummary: ${update.summary}\n` +
      `Atos Strategic Value: ${update.atos_strategic_value}\n\n` +
      `INSTRUCTIONS:\n1. Provide a contextual overview of the news item.\n` +
      `2. Provide insight based on Atos messaging and strategic value.\n` +
      `3. Use a professional yet conversational tone suitable for LinkedIn.\n` +
      `4. Include 2-3 relevant hashtags (e.g., #Atos, #GoogleCloud, #GoogleNext).\n` +
      `5. Keep the post concise and impactful.\n` +
      `6. Do NOT use generic buzzwords like "excited" or "thrilled".\n\n` +
      `Return ONLY the post content.`;
    return callAI(prompt);
  },
};
