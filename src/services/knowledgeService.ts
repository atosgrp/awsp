import { collection, doc, getDocs, setDoc, deleteDoc, query, orderBy, onSnapshot } from 'firebase/firestore';
import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from 'firebase/storage';
import { db, storage } from '../lib/firebase';
import { KnowledgeDoc } from '../types';
import { OperationType, handleFirestoreError } from '../lib/firestoreError';

const COLLECTION_NAME = 'Next26_Knowledge';

export const knowledgeService = {
  async getAllDocs(): Promise<KnowledgeDoc[]> {
    try {
      const q = query(collection(db, COLLECTION_NAME), orderBy('uploadedAt', 'desc'));
      const snapshot = await getDocs(q);
      return snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as KnowledgeDoc));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
    }
  },

  subscribeToDocs(callback: (docs: KnowledgeDoc[]) => void) {
    const q = query(collection(db, COLLECTION_NAME), orderBy('uploadedAt', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as KnowledgeDoc));
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
      },
    );
  },

  async uploadDoc(file: File, title: string, uploadedBy: string): Promise<KnowledgeDoc> {
    const docRef = doc(collection(db, COLLECTION_NAME));
    const safeFilename = file.name.replace(/[^a-zA-Z0-9.]/g, '_');
    const storagePath = `knowledge/${docRef.id}/${safeFilename}`;
    const storageRef = ref(storage, storagePath);

    return new Promise((resolve, reject) => {
      const uploadTask = uploadBytesResumable(storageRef, file);

      uploadTask.on(
        'state_changed',
        (snapshot) => {
          const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
          console.log(`Upload is ${progress.toFixed(0)}% done`);
        },
        (error) => {
          let friendlyMessage = 'Upload failed. ';
          if (error.code === 'storage/retry-limit-exceeded') {
            friendlyMessage +=
              'The connection timed out. This usually means CORS is not configured or the Storage bucket is not yet activated in the Firebase Console.';
          } else if (error.code === 'storage/unauthorized') {
            friendlyMessage +=
              'You do not have permission to upload to this bucket. Check your Security Rules.';
          } else if (error.code === 'storage/canceled') {
            friendlyMessage += 'Upload was canceled.';
          }
          const enhancedError = new Error(friendlyMessage);
          (enhancedError as any).code = error.code;
          reject(enhancedError);
        },
        async () => {
          try {
            const url = await getDownloadURL(uploadTask.snapshot.ref);
            const newDoc: KnowledgeDoc = {
              id: docRef.id,
              title,
              filename: file.name,
              mimeType: file.type || 'application/octet-stream',
              url,
              storagePath,
              uploadedBy,
              uploadedAt: Date.now(),
            };
            await setDoc(docRef, newDoc);
            resolve(newDoc);
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, `${COLLECTION_NAME}/${docRef.id}`);
            reject(err);
          }
        },
      );
    });
  },

  async uploadTextDoc(
    text: string,
    filename: string,
    title: string,
    uploadedBy: string,
  ): Promise<KnowledgeDoc> {
    const docRef = doc(collection(db, COLLECTION_NAME));
    const safeFilename = filename.replace(/[^a-zA-Z0-9.]/g, '_');
    const storagePath = `knowledge/${docRef.id}/${safeFilename}`;
    const storageRef = ref(storage, storagePath);
    const blob = new Blob([text], { type: 'text/plain' });

    return new Promise((resolve, reject) => {
      const uploadTask = uploadBytesResumable(storageRef, blob);

      uploadTask.on(
        'state_changed',
        (snapshot) => {
          const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
          console.log(`Text upload is ${progress.toFixed(0)}% done`);
        },
        (error) => {
          let friendlyMessage = 'Text upload failed. ';
          if (error.code === 'storage/retry-limit-exceeded') {
            friendlyMessage +=
              'The connection timed out. This usually means CORS is not configured or the Storage bucket is not yet activated in the Firebase Console.';
          } else if (error.code === 'storage/unauthorized') {
            friendlyMessage +=
              'You do not have permission to upload to this bucket. Check your Security Rules.';
          }
          const enhancedError = new Error(friendlyMessage);
          (enhancedError as any).code = error.code;
          reject(enhancedError);
        },
        async () => {
          try {
            const url = await getDownloadURL(uploadTask.snapshot.ref);
            const newDoc: KnowledgeDoc = {
              id: docRef.id,
              title,
              filename,
              mimeType: 'text/plain',
              url,
              storagePath,
              uploadedBy,
              uploadedAt: Date.now(),
            };
            await setDoc(docRef, newDoc);
            resolve(newDoc);
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, `${COLLECTION_NAME}/${docRef.id}`);
            reject(err);
          }
        },
      );
    });
  },

  async deleteDoc(docData: KnowledgeDoc): Promise<void> {
    try {
      if (docData.storagePath) {
        const storageRef = ref(storage, docData.storagePath);
        await deleteObject(storageRef).catch((e) =>
          console.warn('File might already be deleted', e),
        );
      }
      await deleteDoc(doc(db, COLLECTION_NAME, docData.id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_NAME}/${docData.id}`);
    }
  },
};
