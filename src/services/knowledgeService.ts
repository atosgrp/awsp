import { collection, doc, getDocs, setDoc, deleteDoc, query, orderBy, onSnapshot } from 'firebase/firestore';
import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from 'firebase/storage';
import { db, storage, auth } from '../lib/firebase';
import { KnowledgeDoc } from '../types';

const COLLECTION_NAME = 'Next26_Knowledge';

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

export const knowledgeService = {
  async getAllDocs(): Promise<KnowledgeDoc[]> {
    try {
      const q = query(collection(db, COLLECTION_NAME), orderBy('uploadedAt', 'desc'));
      const snapshot = await getDocs(q);
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as KnowledgeDoc));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
      throw error;
    }
  },

  subscribeToDocs(callback: (docs: KnowledgeDoc[]) => void) {
    const q = query(collection(db, COLLECTION_NAME), orderBy('uploadedAt', 'desc'));
    return onSnapshot(q, (snapshot) => {
      const docs = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as KnowledgeDoc));
      callback(docs);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
    });
  },

  async uploadDoc(file: File, title: string, uploadedBy: string): Promise<KnowledgeDoc> {
    console.log('knowledgeService: Starting uploadDoc...');
    const docRef = doc(collection(db, COLLECTION_NAME));
    // Sanitize filename: remove spaces and special characters
    const safeFilename = file.name.replace(/[^a-zA-Z0-9.]/g, '_');
    const storagePath = `knowledge/${docRef.id}/${safeFilename}`;
    const storageRef = ref(storage, storagePath);
    
    console.log('knowledgeService: Uploading to storage path:', storagePath);
    
    return new Promise((resolve, reject) => {
      const uploadTask = uploadBytesResumable(storageRef, file);

      uploadTask.on('state_changed', 
        (snapshot) => {
          const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
          console.log('Upload is ' + progress + '% done');
        }, 
        (error) => {
          console.error('knowledgeService: Upload failed:', error);
          let friendlyMessage = 'Upload failed. ';
          if (error.code === 'storage/retry-limit-exceeded') {
            friendlyMessage += 'The connection timed out. This usually means CORS is not configured or the Storage bucket is not yet activated in the Firebase Console.';
          } else if (error.code === 'storage/unauthorized') {
            friendlyMessage += 'You do not have permission to upload to this bucket. Check your Security Rules.';
          } else if (error.code === 'storage/canceled') {
            friendlyMessage += 'Upload was canceled.';
          }
          const enhancedError = new Error(friendlyMessage);
          (enhancedError as any).code = error.code;
          reject(enhancedError);
        }, 
        async () => {
          try {
            console.log('knowledgeService: Uploaded to storage, getting download URL...');
            const url = await getDownloadURL(uploadTask.snapshot.ref);
            console.log('knowledgeService: Download URL obtained:', url);

            const newDoc: KnowledgeDoc = {
              id: docRef.id,
              title,
              filename: file.name,
              mimeType: file.type || 'application/octet-stream',
              url,
              storagePath,
              uploadedBy,
              uploadedAt: Date.now()
            };

            console.log('knowledgeService: Saving metadata to Firestore...');
            await setDoc(docRef, newDoc);
            console.log('knowledgeService: Metadata saved to Firestore');
            resolve(newDoc);
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, `${COLLECTION_NAME}/${docRef.id}`);
            reject(err);
          }
        }
      );
    });
  },

  async uploadTextDoc(text: string, filename: string, title: string, uploadedBy: string): Promise<KnowledgeDoc> {
    console.log('knowledgeService: Starting uploadTextDoc...');
    const docRef = doc(collection(db, COLLECTION_NAME));
    // Sanitize filename
    const safeFilename = filename.replace(/[^a-zA-Z0-9.]/g, '_');
    const storagePath = `knowledge/${docRef.id}/${safeFilename}`;
    const storageRef = ref(storage, storagePath);
    
    console.log('knowledgeService: Uploading text blob to storage path:', storagePath);
    const blob = new Blob([text], { type: 'text/plain' });
    
    return new Promise((resolve, reject) => {
      const uploadTask = uploadBytesResumable(storageRef, blob);

      uploadTask.on('state_changed', 
        (snapshot) => {
          const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
          console.log('Text upload is ' + progress + '% done');
        }, 
        (error) => {
          console.error('knowledgeService: Text upload failed:', error);
          let friendlyMessage = 'Text upload failed. ';
          if (error.code === 'storage/retry-limit-exceeded') {
            friendlyMessage += 'The connection timed out. This usually means CORS is not configured or the Storage bucket is not yet activated in the Firebase Console.';
          } else if (error.code === 'storage/unauthorized') {
            friendlyMessage += 'You do not have permission to upload to this bucket. Check your Security Rules.';
          }
          const enhancedError = new Error(friendlyMessage);
          (enhancedError as any).code = error.code;
          reject(enhancedError);
        }, 
        async () => {
          try {
            console.log('knowledgeService: Uploaded to storage, getting download URL...');
            const url = await getDownloadURL(uploadTask.snapshot.ref);
            console.log('knowledgeService: Download URL obtained:', url);

            const newDoc: KnowledgeDoc = {
              id: docRef.id,
              title,
              filename,
              mimeType: 'text/plain',
              url,
              storagePath,
              uploadedBy,
              uploadedAt: Date.now()
            };

            console.log('knowledgeService: Saving metadata to Firestore...');
            await setDoc(docRef, newDoc);
            console.log('knowledgeService: Metadata saved to Firestore');
            resolve(newDoc);
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, `${COLLECTION_NAME}/${docRef.id}`);
            reject(err);
          }
        }
      );
    });
  },

  async deleteDoc(docData: KnowledgeDoc): Promise<void> {
    try {
      // Delete from Storage
      if (docData.storagePath) {
        const storageRef = ref(storage, docData.storagePath);
        await deleteObject(storageRef).catch(e => console.warn('File might already be deleted', e));
      }
      
      // Delete from Firestore
      const docRef = doc(db, COLLECTION_NAME, docData.id);
      await deleteDoc(docRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_NAME}/${docData.id}`);
      throw error;
    }
  }
};
