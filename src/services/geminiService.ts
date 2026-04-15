import { GoogleGenAI, Type, Modality } from '@google/genai';
import { KnowledgeDoc, Lead, Demo, LiveBriefing } from '../types';
import { getIdToken } from '../lib/firebase';

// Ensure 'ai' is declared outside the function if it isn't already
let ai: any = null; 

export function getGemini(): GoogleGenAI {
  if (!ai) {
    // In AI Studio, the key is provided via process.env.GEMINI_API_KEY
    // We also check VITE_GEMINI_API_KEY for compatibility with the user's production build
    const key = process.env.GEMINI_API_KEY || import.meta.env.VITE_GEMINI_API_KEY;
    
    if (!key || key === 'undefined') {
      console.error("Critical: Gemini API Key is missing from the environment.");
      throw new Error('Gemini API Key environment variable is required');
    }
    
    // Initialize the modern GoogleGenAI SDK
    // CRITICAL: Must pass an object with { apiKey: key }
    ai = new GoogleGenAI({ apiKey: key });
  }
  return ai;
}

const SUPPORTED_MIME_TYPES = [
  'application/pdf',
  'text/plain',
  'text/csv',
  'text/html',
  'text/xml',
  'text/rtf',
  'text/markdown',
  'text/md',
  'application/x-javascript',
  'text/javascript',
  'application/x-python',
  'text/x-python'
];

let atosKnowledgeCacheName: string | null = null;
let atosKnowledgeCacheDocsHash: string | null = null;

const getDocsHash = (docs: KnowledgeDoc[]) => {
  return docs.map(d => d.id + d.uploadedAt).join(',');
};

function handleGeminiError(error: any, context: string) {
  console.error(`Gemini Error [${context}]:`, error);
  
  let message = 'An unexpected error occurred with the AI service.';
  
  try {
    // Handle the case where error is already an object or a string
    const errorObj = typeof error === 'string' ? JSON.parse(error) : error;
    const errorMessage = errorObj?.error?.message || errorObj?.message || (typeof error === 'string' ? error : '');
    
    if (errorMessage.includes('API key expired')) {
      message = 'The Gemini API key has expired. Please update it in the AI Studio Settings menu.';
    } else if (errorMessage.includes('NOT_FOUND')) {
      message = 'The requested AI model was not found. Please check the model configuration.';
    } else if (errorMessage.includes('quota')) {
      message = 'Gemini API quota exceeded. Please try again later.';
    } else if (errorMessage.includes('User location is not supported')) {
      message = 'The Gemini API is not available in your current region.';
    } else if (errorMessage) {
      message = `Gemini API Error: ${errorMessage}`;
    }
  } catch (e) {
    // If parsing fails, use the string representation if available
    if (typeof error === 'string' && error.length > 0) {
      message = `Gemini API Error: ${error}`;
    }
  }
  
  return message;
}

export const geminiService = {
  async getOrCreateKnowledgeCache(docs: KnowledgeDoc[]): Promise<string | null> {
    const supportedDocs = docs.filter(doc => SUPPORTED_MIME_TYPES.includes(doc.mimeType));
    if (supportedDocs.length === 0) return null;

    const currentHash = getDocsHash(supportedDocs);
    if (atosKnowledgeCacheName && atosKnowledgeCacheDocsHash === currentHash) {
      return atosKnowledgeCacheName;
    }

    try {
      const ai = getGemini();
      const documentContents = await Promise.all(supportedDocs.map(async doc => {
        const base64Data = await this.fetchDocAsBase64(doc);
        return {
          inlineData: {
            data: base64Data,
            mimeType: doc.mimeType
          }
        };
      }));

      // Add padding to ensure we hit the 1024 token minimum for caching
      const padding = "Atos Knowledge Base. ".repeat(500);

      const cache = await ai.caches.create({
        model: 'gemini-3-flash-preview',
        config: {
          contents: [
            {
              role: 'user',
              parts: [
                ...documentContents,
                { text: padding }
              ]
            }
          ],
          ttl: '3600s'
        }
      });

      atosKnowledgeCacheName = cache.name;
      atosKnowledgeCacheDocsHash = currentHash;
      return cache.name;
    } catch (error) {
      console.error('Failed to create knowledge cache:', error);
      return null;
    }
  },
  async extractContactFromImage(base64Image: string, mimeType: string) {
    try {
      const ai = getGemini();
      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  data: base64Image,
                  mimeType: mimeType,
                },
              },
              {
                text: 'Extract the contact information from this business card or badge. Return JSON.',
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              firstName: { type: Type.STRING },
              lastName: { type: Type.STRING },
              title: { type: Type.STRING },
              company: { type: Type.STRING },
              email: { type: Type.STRING },
              phone: { type: Type.STRING },
            },
          },
        },
      });

      return JSON.parse(response.text || '{}');
    } catch (error) {
      const message = handleGeminiError(error, 'extractContactFromImage');
      console.error(message);
      return {};
    }
  },

  async transcribeAudio(base64Audio: string, mimeType: string) {
    try {
      const ai = getGemini();
      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  data: base64Audio,
                  mimeType: mimeType,
                },
              },
              {
                text: 'Transcribe this audio precisely. Just return the text.',
              },
            ],
          },
        ],
      });

      return response.text || '';
    } catch (error) {
      const message = handleGeminiError(error, 'transcribeAudio');
      console.error(message);
      return '';
    }
  },

  async searchLinkedIn(firstName: string, lastName: string, company: string) {
    const ai = getGemini();
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: [{ role: 'user', parts: [{ text: `Find the LinkedIn profile URL for ${firstName} ${lastName} who works at ${company} attending Google Next. Return ONLY the URL, or an empty string if you cannot find it.` }] }],
        config: {
          tools: [{ googleSearch: {} }]
        }
      });

      const text = response.text?.trim() || '';
      const urlMatch = text.match(/https:\/\/[a-zA-Z0-9.-]*linkedin\.com\/in\/[a-zA-Z0-9_-]+/i);
      if (urlMatch) {
        return urlMatch[0];
      }
      return '';
    } catch (e) {
      console.error('LinkedIn search error', e);
      return '';
    }
  },

  async verifyBingoChallenge(base64Image: string, mimeType: string, challenge: string): Promise<{ verified: boolean, reason: string }> {
    try {
      const ai = getGemini();
      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  data: base64Image,
                  mimeType: mimeType,
                },
              },
              {
                text: `Does this image satisfy the following bingo challenge: "${challenge}"? Return JSON with "verified" (boolean) and "reason" (string explaining why). Be lenient but accurate.`,
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              verified: { type: Type.BOOLEAN },
              reason: { type: Type.STRING },
            },
          },
        },
      });

      return JSON.parse(response.text || '{"verified": false, "reason": "Failed to parse response"}');
    } catch (error) {
      const message = handleGeminiError(error, 'verifyBingoChallenge');
      console.error(message);
      return { verified: false, reason: message };
    }
  },

  async fetchDocAsBase64(doc: KnowledgeDoc): Promise<string> {
    if (doc.data) {
      return doc.data;
    }
    if (!doc.url) {
      throw new Error('Document has no data or URL');
    }
    const response = await fetch(doc.url);
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  },

  async askAtosIntelStream(query: string, docs: KnowledgeDoc[], ragContext?: string): Promise<AsyncGenerator<any, void, unknown>> {
    const ai = getGemini();
    
    // Attempt to use cache
    const cacheName = await this.getOrCreateKnowledgeCache(docs);
    
    const ragContextText = ragContext ? `\n\nRelevant Context from Vector Search:\n${ragContext}` : '';
    
    const requestConfig: any = {
      model: 'gemini-3-flash-preview',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `You are an expert Atos sales engineer. Answer the following question strictly based on the provided documents and the relevant context from vector search. If the answer is not in the documents or updates, say "I don't have enough information in the current knowledge base to answer that." \n\nQuestion: ${query}${ragContextText}`
            }
          ]
        }
      ]
    };

    if (cacheName) {
      requestConfig.config = { cachedContent: cacheName };
    } else {
      // Fallback if cache fails
      const supportedDocs = docs.filter(doc => SUPPORTED_MIME_TYPES.includes(doc.mimeType));
      const documentContents = await Promise.all(supportedDocs.map(async doc => {
        const base64Data = await this.fetchDocAsBase64(doc);
        return {
          inlineData: {
            data: base64Data,
            mimeType: doc.mimeType
          }
        };
      }));
      requestConfig.contents[0].parts.unshift(...documentContents);
    }

    return await ai.models.generateContentStream(requestConfig);
  },

  async generatePodcastScript(docs: KnowledgeDoc[], liveUpdates: any[]): Promise<string> {
    const ai = getGemini();
    
    const supportedDocs = docs.filter(doc => SUPPORTED_MIME_TYPES.includes(doc.mimeType));
    const documentContents = await Promise.all(supportedDocs.map(async doc => {
      const base64Data = await this.fetchDocAsBase64(doc);
      return {
        inlineData: {
          data: base64Data,
          mimeType: doc.mimeType
        }
      };
    }));

    const liveUpdatesText = liveUpdates.length > 0 
      ? `\n\nLive Google Updates:\n${JSON.stringify(liveUpdates, null, 2)}`
      : '';

    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: [
        {
          role: 'user',
          parts: [
            ...documentContents.map(c => c.inlineData ? { inlineData: c.inlineData } : c),
            {
              text: `When I click 'Audio Brief,' do not just summarize the text. Write a spoken-word script. Use SSML to ensure the voice emphasizes the 'Atos So-What' and pauses naturally between news items. Ensure the output is a clean audio-ready stream, free of any visible markdown symbols.

CRITICAL RULES:
1. Strip Markdown: Never include **, *, #, or - in the final text passed to the audio engine.
2. SSML Conversion: Wrap important Atos messaging in <emphasis level="moderate"> or <emphasis level="strong"> tags.
3. Pauses: Insert <break time="500ms"/> between distinct topics and <break time="200ms"/> after commas to allow the AI to "breathe."
4. Sentence Variation: Use <prosody rate="medium" pitch="default"> for general news, but slightly increase the pitch and speed when talking about "Breaking Google News" to convey excitement.
5. The Intro: Start with a 1-second silence (<break time="1s"/>), then a welcoming intro: "Welcome back, Atos Team. Here is your Google Next briefing for ${new Date().toLocaleDateString()}."
6. The Bridge: Instead of bullet points, use transition phrases like "Moving on to..." or "Interestingly, Google also announced..."
7. Do NOT read out any metadata, file names, upload dates, JSON keys, or raw data structures.
8. Weave in the "Live Google Updates" seamlessly as breaking news or fresh context.
9. Wrap the entire output in <speak> tags.

${liveUpdatesText}`
            }
          ]
        }
      ]
    });

    let script = response.text || '<speak>Failed to generate script.</speak>';
    
    // Strip markdown bold/italic
    script = script.replace(/\*\*/g, '').replace(/\*/g, '').replace(/#/g, '').replace(/`/g, '');
    
    // Ensure it's wrapped in <speak>
    if (!script.includes('<speak>')) {
      script = `<speak>${script}</speak>`;
    }

    return script;
  },

  async generatePodcastAudio(ssmlScript: string): Promise<string> {
    try {
      const ai = getGemini();
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash-preview-tts",
        contents: [{ role: 'user', parts: [{ text: ssmlScript }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Zephyr' },
            },
          },
        },
      });
      const audioData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!audioData) {
        throw new Error("No audio data returned from Gemini API.");
      }
      return audioData;
    } catch (error) {
      const message = handleGeminiError(error, 'generatePodcastAudio');
      throw new Error(message);
    }
  },

  async generateCheatSheet(doc: KnowledgeDoc): Promise<string> {
    if (!SUPPORTED_MIME_TYPES.includes(doc.mimeType)) {
      return 'This document type is not natively supported for cheat sheet generation. Please upload as PDF or TXT.';
    }

    try {
      const ai = getGemini();
      const base64Data = await this.fetchDocAsBase64(doc);
      
      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  data: base64Data,
                  mimeType: doc.mimeType
                }
              },
              {
                text: `Create a quick "Cheat Sheet" for this document. Include: 1. Elevator Pitch (2 sentences). 2. Key Features (3 bullet points). 3. Why Atos? (1 sentence). 4. Target Audience (1 sentence). Format nicely with Markdown.`
              }
            ]
          }
        ]
      });

      return response.text || 'Failed to generate cheat sheet.';
    } catch (error) {
      return handleGeminiError(error, 'generateCheatSheet');
    }
  },

  async draftFollowUpEmail(lead: Lead, docs: KnowledgeDoc[], liveUpdates: any[], user?: any): Promise<string> {
    const ai = getGemini();
    
    const supportedDocs = docs.filter(doc => SUPPORTED_MIME_TYPES.includes(doc.mimeType));
    const documentContents = await Promise.all(supportedDocs.map(async doc => {
      const base64Data = await this.fetchDocAsBase64(doc);
      return {
        inlineData: {
          data: base64Data,
          mimeType: doc.mimeType
        }
      };
    }));

    const liveUpdatesText = liveUpdates.length > 0 
      ? `\n\nLive Google Updates:\n${JSON.stringify(liveUpdates, null, 2)}`
      : '';

    const signatureName = user?.firstName && user?.lastName 
      ? `${user.firstName} ${user.lastName}`
      : (user?.email?.split('@')[0] || 'Atos Team');

    const prompt = `
      Draft a personalized follow-up email for a lead met at Google Next 2026.
      
      Lead Info:
      Name: ${lead.firstName} ${lead.lastName}
      Company: ${lead.company}
      Areas of Interest: ${lead.areasOfInterest.join(', ')}
      My Voice Note about them: "${lead.voiceNote}"
      
      Instructions:
      1. Use the provided Atos documents and Live Google Updates to weave in 1-2 relevant points about their Areas of Interest.
      2. Mention something specific from the Voice Note to show we listened.
      3. Keep the tone professional, energetic, and "Atos-branded".
      4. Do NOT include a subject line in the output, just the email body.
      5. Sign off with:
         Best regards,
         ${signatureName}
         Atos Team
      ${liveUpdatesText}
    `;

    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: [
        {
          role: 'user',
          parts: [
            ...documentContents.map(c => c.inlineData ? { inlineData: c.inlineData } : c),
            { text: prompt }
          ]
        }
      ]
    });

    return response.text || 'Failed to draft email.';
  },

  async weaveIntelIntoEmail(email: string, icebreaker: string): Promise<string> {
    const ai = getGemini();
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: [{
        role: 'user',
        parts: [{
          text: `You are an expert Atos sales assistant. Weave the following "Icebreaker" into the very first paragraph of the provided email draft. Ensure it sounds natural and professional.
      
      Icebreaker: ${icebreaker}
      
      Email Draft:
      ${email}`
        }]
      }]
    });
    return response.text || email;
  },

  async generateDynamicIcebreakerStream(lead: any, liveUpdates: LiveBriefing[], anchor: string, style: string): Promise<AsyncGenerator<any, void, unknown>> {
    const ai = getGemini();
    
    // Filter updates from the last 4 hours
    const fourHoursAgo = Date.now() - (4 * 60 * 60 * 1000);
    const recentUpdates = liveUpdates.filter(u => u.timestamp >= fourHoursAgo);
    
    // Fallback to all updates if none are recent
    const updatesToUse = recentUpdates.length > 0 ? recentUpdates : liveUpdates;
    
    // Pick a random update or the most relevant one
    const interests = lead.areasOfInterest?.map((a: string) => a.toLowerCase()) || [];
    let selectedUpdate = updatesToUse[0];
    if (interests.length > 0) {
      const relevant = updatesToUse.find(u => 
        interests.some((interest: string) => 
          u.title.toLowerCase().includes(interest) || 
          u.summary.toLowerCase().includes(interest)
        )
      );
      if (relevant) selectedUpdate = relevant;
    }

    const leadAreaOfInterest = lead.areasOfInterest?.[0] || 'your digital transformation goals';
    const selectedGoogleUpdate = `${selectedUpdate.title}: ${selectedUpdate.summary}`;

    const prompt = `
      ACT AS: A Senior Strategic Consultant at Atos with a background in investigative journalism.
      
      OBJECTIVE: Analyze a Google Next 2026 news story and find the hidden "friction point" that a client would face, then bridge it to an Atos solution.
      
      STEP 1: REASONING (DO NOT OUTPUT THIS PART)
      What is the "catch"? If Google released a new AI tool, the "catch" is usually data privacy, implementation complexity, or legacy debt.
      Where does Atos fit? Match the "catch" to an Atos Strategic Anchor.
      
      STEP 2: THE OUTPUT (ONE SENTENCE ONLY) Create a high-impact "Expert Insight" icebreaker using these strict rules:
      No Fluff: Start immediately with the technical or business implication.
      The "So What" Hook: Use the formula: "[Specific Tech Update] is a game changer, but the real challenge for [LeadCompany] will be [Specific Technical Friction Point]."
      The Atos Pivot: Connect that friction point to why you are reaching out (e.g., "That’s exactly why we’ve built the Atos [Strategic Anchor] framework.")
      
      STYLING VARIATIONS:
      THE VISIONARY: "While the market is focused on Google's new [Update], the long-term play for [LeadAreaOfInterest] is actually [Future Trend], which Atos is currently architecting at our AI Lab."
      THE OPERATOR: "Google's [Update] effectively slashes deployment time, but without [Atos Anchor], most [LeadAreaOfInterest] teams will still struggle with the underlying data fragmented across legacy silos."
      THE SPECIALIST: "The specific security handshake in today's [Update] creates a new compliance hurdle for [LeadAreaOfInterest]—one that our 'Sovereignty by Design' team has already solved for three global banks."
      
      CONSTRAINTS:
      Banned Words: exciting, innovative, pleasure, interested, reach out, hope, conference, help.
      Voice: Blunt, authoritative, and helpful. You are a peer, not a salesperson.

      INPUT DATA:
      Lead Company: ${lead.company || 'your organization'}
      Lead Area of Interest: ${leadAreaOfInterest}
      Google Update: ${selectedGoogleUpdate}
      Atos Strategic Anchor: ${anchor}
      Requested Style: ${style}
    `;

    return await ai.models.generateContentStream({
      model: 'gemini-3-flash-preview',
      contents: [{ role: 'user', parts: [{ text: prompt }] }]
    });
  },

  async embedText(text: string): Promise<number[]> {
    const ai = getGemini();
    const response = await ai.models.embedContent({
      model: 'gemini-embedding-2-preview',
      contents: [{ role: 'user', parts: [{ text }] }]
    });
    return response.embeddings[0].values;
  },

  async fetchLiveGoogleUpdates(docs: KnowledgeDoc[]): Promise<LiveBriefing[]> {
    try {
      const ai = getGemini();
      const docContext = docs.map(d => ({ id: d.id, title: d.title }));

      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: [{
          role: 'user',
          parts: [{
            text: `Search for the latest news and announcements from Google Cloud or Google Next. 
            Return a JSON array of the top 3-5 most important updates. 
            
            For each update, you MUST generate:
            - title: A short, catchy title
            - summary: A 1-2 sentence summary
            - url: A link to the news (or a placeholder if not found)
            - relevantDocId: If this news relates to any of the following Atos documents, provide the document ID. Otherwise, leave it null.
            
            - atos_strategic_value: (THE "SO WHAT" LOGIC) 
              Compare the update against Atos’s core specializations: Data Analytics, Cloud Infrastructure, Cybersecurity, and GenAI.
              Write a 2-3 sentence internal brief explaining the direct value-add for Atos and its clients.
              Example: "Google’s new BigQuery vector search allows us to upgrade our 'Data Modernization' clients to GenAI-ready architectures without moving their data. This is a direct value-add for our Financial Services accounts."
            
            - outreach_icebreaker_text: (THE "STRATEGIST CONVERSATION STARTER")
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
              - The Skeptic (Risk-Focused): "Everyone is talking about [Google Update], but the real issue is how it handles [X] without breaking [Legacy System Y]. At Atos, we're seeing that the 'Digital Transformation Engineer' is the only way to bridge that gap safely. How are you planning to manage that logic fidelity?"
              - The Power-Broker (Moat-Focused): "Google’s new [Update] is great for startups, but for a Global 2000, it creates a massive 'Complexity Moat'. We’ve been using Polaris AI to turn that legacy mess into actual AI equity. Do you see your legacy estate as a burden or a training set?"
              - The Architect (Infrastructure-Focused): "The sub-1ms latency on [Ironwood TPUs/Cloud WAN] is impressive, but it’s useless if your data is still trapped in a 30-year-old COBOL silo. We’re refactoring those environments for real-time agentic action right now. Are you modernizing the apps or just the infrastructure?"
              
              Context Injection: Use the NotebookLM Strategic Blueprint (Vertical Matrix, Modernization Toolkit, and Moats) to ensure every line is uniquely "Atos".

            Atos Documents:
            ${JSON.stringify(docContext, null, 2)}`
          }]
        }],
        config: {
          tools: [{ googleSearch: {} }],
          responseMimeType: "application/json",
        }
      });

      const updates = JSON.parse(response.text || '[]');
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
          isVerified: false
        };
      }) as LiveBriefing[];
    } catch (error) {
      const message = handleGeminiError(error, 'fetchLiveGoogleUpdates');
      console.error('Error fetching live updates:', message);
      return [];
    }
  },

  async parseDemoInfoSheet(markdown: string): Promise<Partial<Demo>> {
    const ai = getGemini();
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: [{ role: 'user', parts: [{ text: `Parse the following Markdown demo info sheet into a structured JSON object representing a Demo. Extract all fields, code samples, and metadata. If any required fields are missing, infer reasonable defaults based on the content.\n\nMarkdown Content:\n${markdown}` }] }],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            description: { type: Type.STRING },
            category: { type: Type.STRING },
            valueProposition: { type: Type.STRING },
            instructions: { type: Type.STRING },
            scriptOutline: { type: Type.STRING },
            demoUrl: { type: Type.STRING },
            demoIntro: { type: Type.STRING },
            closingRemarks: { type: Type.STRING },
            importanceAndInnovation: { type: Type.STRING },
            codeSamples: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  label: { type: Type.STRING },
                  language: { type: Type.STRING },
                  code: { type: Type.STRING }
                }
              }
            }
          },
          required: ["title", "description", "category"]
        }
      }
    });

    try {
      return JSON.parse(response.text || '{}');
    } catch (e) {
      console.error('Failed to parse Gemini response', e);
      throw new Error('Failed to parse demo info sheet');
    }
  },

  async generatePulseRecap(updates: LiveBriefing[]): Promise<string> {
    const ai = getGemini();
    const newsContext = updates.map(u => `${u.title}: ${u.summary}`).join('\n');
    
    const prompt = `
      ACT AS: A Senior Strategic Analyst at Atos.
      Analyze the following Google Next 2026 news updates from today.
      
      OBJECTIVE: Generate a single, high-impact "Atos Angle" sentence that connects these updates to Atos Strategic Anchors (Data Analytics, Cloud Infrastructure, Cybersecurity, GenAI, Sovereignty by Design).
      
      RULES:
      - ONE SENTENCE ONLY.
      - Focus on the strategic implication for Atos clients.
      - Use a blunt, authoritative tone.
      - Example: "Focus: Google's new Sovereign Cloud enclaves directly amplify our 'Sovereignty by Design' play for BFSI clients."
      
      NEWS UPDATES:
      ${newsContext}
    `;

    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: [{ role: 'user', parts: [{ text: prompt }] }]
    });

    return response.text?.trim() || "Monitoring the pulse of Google Next 2026 for Atos strategic opportunities.";
  },

  async analyzeDeletionReason(item: LiveBriefing, reason: string): Promise<string> {
    const ai = getGemini();
    const prompt = `
      Analyze why an Admin deleted this news item from the Atos Intel feed.
      
      ITEM: ${item.title} - ${item.summary}
      ADMIN REASON: ${reason}
      
      OBJECTIVE: Summarize the "noise" pattern so we can tune our scrapers.
      Return a short summary of the pattern (e.g., "Off-topic advertisement", "Duplicate content", "Irrelevant to Atos anchors").
    `;

    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: [{ role: 'user', parts: [{ text: prompt }] }]
    });

    return response.text?.trim() || "Unspecified noise pattern.";
  },

  async generateLinkedInPost(update: LiveBriefing): Promise<string> {
    const ai = getGemini();
    const prompt = `
      ACT AS: A Thought Leader at Atos specializing in Google Cloud technologies.
      
      OBJECTIVE: Create a professional, engaging LinkedIn post based on the following news item.
      
      NEWS ITEM:
      Title: ${update.title}
      Summary: ${update.summary}
      Atos Strategic Value: ${update.atos_strategic_value}
      
      INSTRUCTIONS:
      1. Provide a contextual overview of the news item.
      2. Provide insight based on Atos messaging and strategic value.
      3. Use a professional yet conversational tone suitable for LinkedIn.
      4. Include 2-3 relevant hashtags (e.g., #Atos, #GoogleCloud, #GoogleNext).
      5. Keep the post concise and impactful.
      6. Do NOT use generic buzzwords like "excited" or "thrilled".
      
      Return ONLY the post content.
    `;

    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: [{ role: 'user', parts: [{ text: prompt }] }]
    });

    return response.text?.trim() || 'Failed to generate LinkedIn post.';
  }
};
