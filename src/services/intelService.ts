import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  limit,
  onSnapshot,
  where,
  startAfter,
  QueryDocumentSnapshot,
  addDoc,
} from 'firebase/firestore';
import { db, auth, getIdToken } from '../lib/firebase';
import { LiveBriefing, IntelFeedConfig } from '../types';
import { OperationType, handleFirestoreError } from '../lib/firestoreError';
import { sanitiseBriefing } from '../lib/briefingSchema';
import { DEFAULT_INTEL_SEARCH_QUERY, normaliseDomainList, normaliseRssFeedUrls } from '../lib/intelFeedConfig';

const COLLECTION_NAME = 'Live_Briefing_Feed';
const LOGS_COLLECTION = 'Moderation_Logs';

export const intelService = {
  async getLatestBriefings(
    count = 10,
    lastDoc?: QueryDocumentSnapshot,
  ): Promise<{ briefings: LiveBriefing[]; lastVisible: QueryDocumentSnapshot | null }> {
    try {
      let q = query(
        collection(db, COLLECTION_NAME),
        where('status', '!=', 'deleted'),
        orderBy('status'),
        orderBy('sort_key', 'desc'),
        limit(count),
      );
      if (lastDoc) {
        q = query(q, startAfter(lastDoc));
      }
      const snapshot = await getDocs(q);
      const briefings = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as LiveBriefing));
      const lastVisible = snapshot.docs[snapshot.docs.length - 1] ?? null;
      return { briefings, lastVisible };
    } catch (error) {
      if (error instanceof Error && error.message.includes('permission')) {
        handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
      }
      console.error('Error fetching briefings:', error);
      return { briefings: [], lastVisible: null };
    }
  },

  subscribeToBriefings(callback: (briefings: LiveBriefing[]) => void) {
    const q = query(
      collection(db, COLLECTION_NAME),
      where('status', '==', 'active'),
      orderBy('sort_key', 'desc'),
      limit(20),
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const briefings = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as LiveBriefing));
        callback(briefings);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
      },
    );
  },

  async updateBriefingStatus(id: string, status: 'active' | 'deleted' | 'archived'): Promise<void> {
    try {
      await updateDoc(doc(db, COLLECTION_NAME, id), { status });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${id}`);
    }
  },

  async verifyBriefing(id: string, isVerified: boolean): Promise<void> {
    try {
      await updateDoc(doc(db, COLLECTION_NAME, id), { isVerified });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${id}`);
    }
  },

  async logModerationAction(
    action: string,
    item: LiveBriefing,
    reason: string,
    aiAnalysis: string,
  ): Promise<void> {
    try {
      await addDoc(collection(db, LOGS_COLLECTION), {
        action,
        itemId: item.id,
        itemTitle: item.title,
        reason,
        aiAnalysis,
        timestamp: Date.now(),
        adminEmail: auth.currentUser?.email ?? 'unknown',
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, LOGS_COLLECTION);
    }
  },

  /**
   * Persist an array of briefings to Firestore.
   * Uses BriefingSchema (sanitiseBriefing) as the single source of truth for
   * field limits and defaults, replacing the previous ~40-line manual
   * truncation block.
   */
  async saveBriefings(briefings: LiveBriefing[]): Promise<void> {
    try {
      for (const briefing of briefings) {
        const { id, ...rest } = briefing;
        const briefingRef = doc(db, COLLECTION_NAME, id);
        const data = sanitiseBriefing({
          ...rest,
          // Provide defaults for required fields if not present.
          status: rest.status ?? 'active',
          isVerified: rest.isVerified ?? false,
          published_at: rest.published_at ?? new Date().toISOString(),
          sort_key: rest.sort_key ?? Date.now(),
          timestamp: rest.timestamp ?? Date.now(),
        } as Record<string, unknown>);
        await setDoc(briefingRef, data);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTION_NAME);
    }
  },

  async getIntelFeedConfig(): Promise<IntelFeedConfig> {
    try {
      const snap = await getDoc(doc(db, 'System_Config', 'intel_feed_config'));
      if (snap.exists()) {
        const data = snap.data();
        return {
          searchQuery: typeof data.searchQuery === 'string' ? data.searchQuery : '',
          domainWhitelist: normaliseDomainList(data.domainWhitelist),
          rssFeedUrls: normaliseRssFeedUrls(data.rssFeedUrls),
        };
      }
      return { searchQuery: DEFAULT_INTEL_SEARCH_QUERY, domainWhitelist: [], rssFeedUrls: [] };
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, 'System_Config/intel_feed_config');
    }
  },

  async saveIntelFeedConfig(config: IntelFeedConfig, updatedBy: string): Promise<void> {
    try {
      await setDoc(doc(db, 'System_Config', 'intel_feed_config'), {
        searchQuery: config.searchQuery.trim(),
        domainWhitelist: normaliseDomainList(config.domainWhitelist),
        rssFeedUrls: normaliseRssFeedUrls(config.rssFeedUrls),
        updatedAt: Date.now(),
        updatedBy,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'System_Config/intel_feed_config');
    }
  },

  async deleteAllBriefings(): Promise<void> {
    try {
      const snapshot = await getDocs(collection(db, COLLECTION_NAME));
      const deletePromises = snapshot.docs.map((d) => deleteDoc(doc(db, COLLECTION_NAME, d.id)));
      await Promise.all(deletePromises);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, COLLECTION_NAME);
    }
  },

  async resetFeedConfig(): Promise<void> {
    try {
      await deleteDoc(doc(db, 'System_Config', 'intel_feed_config'));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'System_Config/intel_feed_config');
    }
  },

  /**
   * Trigger a server-side RSS ingestion run.
   * Requires the caller to be an admin; responds immediately while
   * ingestion runs in the background on the server.
   */
  async triggerIngest(): Promise<void> {
    const token = await getIdToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const response = await fetch('/api/internal/trigger-ingest', {
      method: 'POST',
      headers,
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({})) as { error?: string };
      throw new Error(error.error || 'Failed to trigger ingestion');
    }
  },
};
