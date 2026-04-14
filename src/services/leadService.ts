import { collection, doc, getDocs, setDoc, updateDoc, deleteDoc, query, where, orderBy, onSnapshot } from 'firebase/firestore';
import { ref, uploadString, getDownloadURL } from 'firebase/storage';
import { db, storage, auth } from '../lib/firebase';
import { Lead } from '../types';

const COLLECTION_NAME = 'Next26_Leads';

const resizeImage = (dataUrl: string, targetWidth: number, targetHeight: number): Promise<string> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('No canvas context'));
      
      const size = Math.min(img.width, img.height);
      const startX = (img.width - size) / 2;
      const startY = (img.height - size) / 2;
      
      ctx.drawImage(img, startX, startY, size, size, 0, 0, targetWidth, targetHeight);
      resolve(canvas.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
};

const processAndUploadBadge = async (leadId: string, dataUrl: string): Promise<{ badgePhotoUrl: string, badgeThumbnailUrl: string }> => {
  if (!dataUrl.startsWith('data:image')) {
    return { badgePhotoUrl: dataUrl, badgeThumbnailUrl: dataUrl }; // Already a URL
  }

  const thumbnailDataUrl = await resizeImage(dataUrl, 150, 150);
  
  const originalRef = ref(storage, `Lead_Badges/${leadId}_original.jpg`);
  const thumbnailRef = ref(storage, `Lead_Badges/${leadId}_thumb.jpg`);
  
  await uploadString(originalRef, dataUrl, 'data_url');
  await uploadString(thumbnailRef, thumbnailDataUrl, 'data_url');
  
  const badgePhotoUrl = await getDownloadURL(originalRef);
  const badgeThumbnailUrl = await getDownloadURL(thumbnailRef);
  
  return { badgePhotoUrl, badgeThumbnailUrl };
};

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

export const leadService = {
  async getLeadsForUser(userId: string): Promise<Lead[]> {
    try {
      const q = query(
        collection(db, COLLECTION_NAME),
        where('atosOwnerId', '==', userId),
        orderBy('capturedOn', 'desc')
      );
      const snapshot = await getDocs(q);
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Lead));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
      throw error;
    }
  },

  subscribeToLeads(userId: string, callback: (leads: Lead[]) => void) {
    const q = query(
      collection(db, COLLECTION_NAME),
      where('atosOwnerId', '==', userId),
      orderBy('capturedOn', 'desc')
    );
    return onSnapshot(q, (snapshot) => {
      const leads = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Lead));
      callback(leads);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
    });
  },

  async getAllLeads(): Promise<Lead[]> {
    try {
      const q = query(collection(db, COLLECTION_NAME), orderBy('capturedOn', 'desc'));
      const snapshot = await getDocs(q);
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Lead));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
      throw error;
    }
  },

  async createLead(lead: Omit<Lead, 'id'>): Promise<Lead> {
    try {
      const docRef = doc(collection(db, COLLECTION_NAME));
      let newLead = { ...lead, id: docRef.id };
      
      if (newLead.badgePhotoUrl && newLead.badgePhotoUrl.startsWith('data:image')) {
        const urls = await processAndUploadBadge(docRef.id, newLead.badgePhotoUrl);
        newLead.badgePhotoUrl = urls.badgePhotoUrl;
        (newLead as any).badgeThumbnailUrl = urls.badgeThumbnailUrl;
      }
      
      await setDoc(docRef, newLead);
      return newLead;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, COLLECTION_NAME);
      throw error;
    }
  },

  async updateLead(id: string, updates: Partial<Lead>): Promise<void> {
    try {
      const docRef = doc(db, COLLECTION_NAME, id);
      let finalUpdates = { ...updates };
      
      if (finalUpdates.badgePhotoUrl && finalUpdates.badgePhotoUrl.startsWith('data:image')) {
        const urls = await processAndUploadBadge(id, finalUpdates.badgePhotoUrl);
        finalUpdates.badgePhotoUrl = urls.badgePhotoUrl;
        (finalUpdates as any).badgeThumbnailUrl = urls.badgeThumbnailUrl;
      }
      
      await updateDoc(docRef, finalUpdates);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${id}`);
      throw error;
    }
  },

  async deleteLead(id: string): Promise<void> {
    try {
      const docRef = doc(db, COLLECTION_NAME, id);
      await deleteDoc(docRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_NAME}/${id}`);
      throw error;
    }
  }
};
