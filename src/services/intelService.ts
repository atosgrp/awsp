import { 
  collection, 
  doc, 
  getDoc,
  getDocs, 
  setDoc, 
  updateDoc,
  query, 
  orderBy, 
  limit, 
  onSnapshot, 
  where,
  startAfter,
  QueryDocumentSnapshot,
  addDoc
} from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { LiveBriefing } from '../types';

const COLLECTION_NAME = 'Live_Briefing_Feed';
const LOGS_COLLECTION = 'Moderation_Logs';

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export const intelService = {
  async getLatestBriefings(count: number = 10, lastDoc?: QueryDocumentSnapshot): Promise<{ briefings: LiveBriefing[], lastVisible: QueryDocumentSnapshot | null }> {
    try {
      let q = query(
        collection(db, COLLECTION_NAME), 
        where('status', '!=', 'deleted'),
        orderBy('status'), // Required for inequality filter
        orderBy('sort_key', 'desc'), 
        limit(count)
      );

      if (lastDoc) {
        q = query(q, startAfter(lastDoc));
      }

      const snapshot = await getDocs(q);
      const briefings = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as LiveBriefing));
      const lastVisible = snapshot.docs[snapshot.docs.length - 1] || null;
      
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
      limit(20)
    );
    return onSnapshot(q, (snapshot) => {
      const briefings = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as LiveBriefing));
      callback(briefings);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
    });
  },

  async updateBriefingStatus(id: string, status: 'active' | 'deleted' | 'archived'): Promise<void> {
    try {
      const briefingRef = doc(db, COLLECTION_NAME, id);
      await updateDoc(briefingRef, { status });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${id}`);
      throw error;
    }
  },

  async verifyBriefing(id: string, isVerified: boolean): Promise<void> {
    try {
      const briefingRef = doc(db, COLLECTION_NAME, id);
      await updateDoc(briefingRef, { isVerified });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${id}`);
      throw error;
    }
  },

  async logModerationAction(action: string, item: LiveBriefing, reason: string, aiAnalysis: string): Promise<void> {
    try {
      await addDoc(collection(db, LOGS_COLLECTION), {
        action,
        itemId: item.id,
        itemTitle: item.title,
        reason,
        aiAnalysis,
        timestamp: Date.now(),
        adminEmail: auth.currentUser?.email || 'unknown'
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, LOGS_COLLECTION);
    }
  },

  async saveBriefings(briefings: LiveBriefing[]): Promise<void> {
    try {
      for (const briefing of briefings) {
        const briefingRef = doc(db, COLLECTION_NAME, briefing.id);
        
        const { id, ...rest } = briefing;
        
        const allowedKeys = [
          'title', 'summary', 'atos_strategic_value', 'outreach_icebreaker_text', 
          'timestamp', 'published_at', 'sort_key', 'status', 'isVerified',
          'url', 'relevantDocId', 'embedding', 'urlHash', 'workerSecret'
        ];
        const briefingData: Record<string, any> = {};
        
        for (const key of allowedKeys) {
          if (key in rest) {
            briefingData[key] = (rest as any)[key];
          }
        }
        
        // Ensure defaults
        if (!briefingData.status) briefingData.status = 'active';
        if (briefingData.isVerified === undefined) briefingData.isVerified = false;
        if (!briefingData.published_at) briefingData.published_at = new Date().toISOString();
        if (!briefingData.sort_key) briefingData.sort_key = Date.now();

        // Remove nulls and invalid types to satisfy Firestore rules
        if (typeof briefingData.relevantDocId !== 'string') {
          delete briefingData.relevantDocId;
        } else {
          briefingData.relevantDocId = briefingData.relevantDocId.substring(0, 99);
        }
        
        if (typeof briefingData.url !== 'string') {
          delete briefingData.url;
        } else {
          briefingData.url = briefingData.url.substring(0, 499);
        }

        // Truncate required fields to satisfy Firestore rules
        briefingData.title = (typeof briefingData.title === 'string' ? briefingData.title.substring(0, 199) : '') || 'Untitled Update';
        briefingData.summary = (typeof briefingData.summary === 'string' ? briefingData.summary.substring(0, 999) : '') || 'No summary provided.';
        briefingData.atos_strategic_value = (typeof briefingData.atos_strategic_value === 'string' ? briefingData.atos_strategic_value.substring(0, 1999) : '') || 'No strategic value provided.';
        briefingData.outreach_icebreaker_text = (typeof briefingData.outreach_icebreaker_text === 'string' ? briefingData.outreach_icebreaker_text.substring(0, 999) : '') || 'No icebreaker provided.';
        if (typeof briefingData.timestamp !== 'number') briefingData.timestamp = Date.now();

        if ('urlHash' in briefingData && typeof briefingData.urlHash !== 'string') {
          delete briefingData.urlHash;
        } else if (typeof briefingData.urlHash === 'string') {
          briefingData.urlHash = briefingData.urlHash.substring(0, 99);
        }

        if (Array.isArray(briefingData.embedding)) {
          if (briefingData.embedding.length === 0) {
            delete briefingData.embedding;
          }
        } else if ('embedding' in briefingData) {
          delete briefingData.embedding;
        }

        if ('workerSecret' in briefingData && typeof briefingData.workerSecret !== 'string') {
          delete briefingData.workerSecret;
        }

        await setDoc(briefingRef, briefingData);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTION_NAME);
    }
  },

  async getIntelFeedConfig(): Promise<{ searchQuery: string }> {
    try {
      const snap = await getDoc(doc(db, 'System_Config', 'intel_feed_config'));
      if (snap.exists()) {
        const data = snap.data();
        return { searchQuery: typeof data.searchQuery === 'string' ? data.searchQuery : '' };
      }
      return { searchQuery: '' };
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, 'System_Config/intel_feed_config');
      return { searchQuery: '' };
    }
  },

  async saveIntelFeedConfig(searchQuery: string, updatedBy: string): Promise<void> {
    try {
      await setDoc(doc(db, 'System_Config', 'intel_feed_config'), {
        searchQuery,
        updatedAt: Date.now(),
        updatedBy,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'System_Config/intel_feed_config');
    }
  },
};
