import { collection, doc, getDocs, setDoc, updateDoc, deleteDoc, query, orderBy, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Photo } from '../types';

const COLLECTION_NAME = 'Next26_Photos';

export const photoService = {
  async getAllPhotos(): Promise<Photo[]> {
    try {
      const q = query(collection(db, COLLECTION_NAME), orderBy('timestamp', 'desc'));
      const snapshot = await getDocs(q);
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Photo));
    } catch (error) {
      console.error('Error fetching photos:', error);
      throw error;
    }
  },

  subscribeToPhotos(callback: (photos: Photo[]) => void) {
    const q = query(collection(db, COLLECTION_NAME), orderBy('timestamp', 'desc'));
    return onSnapshot(q, (snapshot) => {
      const photos = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Photo));
      callback(photos);
    }, (error) => {
      console.error('Error subscribing to photos:', error);
    });
  },

  async createPhoto(photo: Omit<Photo, 'id'>): Promise<Photo> {
    try {
      const docRef = doc(collection(db, COLLECTION_NAME));
      const newPhoto = { ...photo, id: docRef.id };
      await setDoc(docRef, newPhoto);
      return newPhoto;
    } catch (error) {
      console.error('Error creating photo:', error);
      throw error;
    }
  },

  async deletePhoto(id: string): Promise<void> {
    try {
      const docRef = doc(db, COLLECTION_NAME, id);
      await deleteDoc(docRef);
    } catch (error) {
      console.error('Error deleting photo:', error);
      throw error;
    }
  },

  async deleteAllPhotos(): Promise<void> {
    try {
      const snapshot = await getDocs(collection(db, COLLECTION_NAME));
      const deletePromises = snapshot.docs.map((d) => deleteDoc(doc(db, COLLECTION_NAME, d.id)));
      await Promise.all(deletePromises);
    } catch (error) {
      console.error('Error deleting all photos:', error);
      throw error;
    }
  }
};
