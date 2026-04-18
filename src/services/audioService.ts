/**
 * audioService — client-side helper for pre-recorded audio briefs.
 *
 * Audio briefs are generated server-side every 4 hours and stored in Firebase
 * Storage.  These methods wrap the corresponding server endpoints so that
 * AtosIntel.tsx can fetch and play the latest brief without calling the TTS
 * API on every click.
 */

import { getIdToken } from '../lib/firebase';

export interface AudioBriefMeta {
  id: string;
  generatedAt: number;
  updatesIncluded: string[];
  expiresAt: number;
  status: 'active' | 'archived';
  mimeType: string;
}

async function buildHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  const token = await getIdToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

export const audioService = {
  /**
   * Fetch metadata of the most recent active audio brief.
   * Returns null if no brief is available (404) or on network error.
   */
  async getLatestAudioBrief(): Promise<AudioBriefMeta | null> {
    const headers = await buildHeaders();
    const response = await fetch('/api/audio-brief/latest', { headers });
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(`Failed to fetch latest audio brief: ${response.status}`);
    }
    return response.json() as Promise<AudioBriefMeta>;
  },

  /**
   * Fetch the raw audio bytes for the given brief ID.
   * Returns an ArrayBuffer suitable for Web Audio API's decodeAudioData().
   */
  async fetchAudioData(id: string): Promise<ArrayBuffer> {
    const headers = await buildHeaders();
    const response = await fetch(`/api/audio-brief/audio/${encodeURIComponent(id)}`, { headers });
    if (!response.ok) {
      throw new Error(`Failed to fetch audio data: ${response.status}`);
    }
    return response.arrayBuffer();
  },

  /**
   * Called on component mount to ensure an audio brief exists.
   * If one already exists, returns its metadata immediately.
   * If not, the server triggers generation in the background and returns null.
   */
  async ensureInitialBrief(): Promise<AudioBriefMeta | null> {
    const headers = await buildHeaders();
    const response = await fetch('/api/audio-brief/initial', { headers });
    if (!response.ok) {
      throw new Error(`Failed to initialize audio brief: ${response.status}`);
    }
    const data = await response.json() as { status: string; id?: string } & Partial<AudioBriefMeta>;
    if (!data.id) return null;
    return data as AudioBriefMeta;
  },

  /**
   * Admin-only: trigger an immediate audio brief generation on the server.
   * Responds immediately; generation runs in the background.
   */
  async triggerGenerate(): Promise<void> {
    const token = await getIdToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const response = await fetch('/api/audio-brief/generate', {
      method: 'POST',
      headers,
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({})) as { error?: string };
      throw new Error(error.error || 'Failed to trigger audio brief generation');
    }
  },
};
