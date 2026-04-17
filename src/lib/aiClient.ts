import { z } from 'zod';
import { getIdToken } from './firebase';

// ---------------------------------------------------------------------------
// Retry helper
// ---------------------------------------------------------------------------

const MAX_RETRIES = 3;
const BASE_DELAY_MS = 500;

async function withRetry<T>(fn: () => Promise<T>, retries = MAX_RETRIES): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      // Retry on rate-limit (429) and server errors (5xx); fail fast on other 4xx.
      const status: number = err?.status ?? err?.statusCode ?? 0;
      if (status >= 400 && status < 500 && status !== 429) throw err;
      if (attempt < retries - 1) {
        await new Promise((r) => setTimeout(r, BASE_DELAY_MS * 2 ** attempt));
      }
    }
  }
  throw lastError;
}

// ---------------------------------------------------------------------------
// Auth header helper
// ---------------------------------------------------------------------------

async function buildHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = await getIdToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

// ---------------------------------------------------------------------------
// JSON parsing utility
// ---------------------------------------------------------------------------

/**
 * Strip markdown code fences (```json ... ```) and parse JSON from an AI
 * response.  Optionally validates the result with a Zod schema.
 *
 * Using Gemini's responseMimeType: 'application/json' on the server removes
 * the need for fence-stripping, but this utility acts as a safe fallback for
 * any model that doesn't honour it.
 */
export function parseAIJson<T>(text: string, schema?: z.ZodType<T>): T {
  const cleaned = text
    .replace(/^```[a-z]*\n?/im, '')
    .replace(/```$/m, '')
    .trim();
  const parsed = JSON.parse(cleaned);
  return schema ? schema.parse(parsed) : (parsed as T);
}

// ---------------------------------------------------------------------------
// Unified AI call
// ---------------------------------------------------------------------------

/**
 * Call the server's /api/ai endpoint with automatic exponential-backoff retry.
 *
 * @param prompt    The prompt text.
 * @param useRag    When true, runs the RAG / vector-search flow. Default: false.
 * @param expectJson  When true, instructs the server to set responseMimeType
 *                    so Gemini returns raw JSON (no markdown fences).
 */
export async function callAI(
  prompt: string,
  useRag = false,
  expectJson = false,
): Promise<string> {
  return withRetry(async () => {
    const headers = await buildHeaders();
    const response = await fetch('/api/ai', {
      method: 'POST',
      headers,
      body: JSON.stringify({ prompt, useRag, json: expectJson }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const err: any = new Error(
        JSON.stringify({ error: errorData.error || 'AI service request failed' }),
      );
      err.status = response.status;
      throw err;
    }

    const data = await response.json();
    return data.text as string;
  });
}
