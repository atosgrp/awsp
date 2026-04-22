import { collection, doc, getDoc, setDoc, updateDoc, onSnapshot, getDocs, deleteDoc, writeBatch } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { BingoBoard, BingoTile } from '../types';

const COLLECTION_NAME = 'Next26_BingoBoards';

const MASTER_CHALLENGES = [
  "Selfie with a Google Cloud Executive",
  "Photo of a TPU v5e pod",
  "The most impressive GenAI demo booth",
  "A slide showing 'Vertex AI'",
  "Someone wearing a Google Cloud jacket",
  "A photo of the main keynote stage",
  "A Google Cloud partner booth (not Atos)",
  "A robot or hardware demo",
  "A slide mentioning 'Gemini 1.5 Pro'",
  "A photo of the Atos/Eviden booth",
  "A developer coding live",
  "A photo of a data center model",
  "A slide about cybersecurity",
  "A slide about sovereign cloud",
  "A Google Cloud certification badge",
  "Group selfie with 3+ Atos colleagues",
  "An Atos team dinner",
  "Someone wearing Atos/Eviden branded swag",
  "Cheers! (Clinking glasses with a colleague)",
  "A colleague presenting or speaking",
  "High-five with a partner",
  "A colleague looking very tired",
  "A colleague drinking coffee",
  "A team member at the airport",
  "A team member with a Google employee",
  "The Las Vegas Sign",
  "A casino floor (no gambling photos, just the vibe)",
  "A fancy Vegas cocktail or meal",
  "The Bellagio Fountains",
  "A photo of the Sphere",
  "A Vegas show ticket or marquee",
  "A replica of a famous landmark",
  "A very expensive car",
  "A palm tree",
  "A neon sign",
  "A street performer",
  "A photo from a high floor window",
  "A Vegas buffet",
  "A slot machine",
  "A photo of the Mandalay Bay convention center"
];

function shuffleArray<T>(array: T[]): T[] {
  const newArray = [...array];
  for (let i = newArray.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [newArray[i], newArray[j]] = [newArray[j], newArray[i]];
  }
  return newArray;
}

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

export const bingoService = {
  async getOrCreateBoard(userId: string, userName: string): Promise<BingoBoard> {
    try {
      const docRef = doc(db, COLLECTION_NAME, userId);
      const snapshot = await getDoc(docRef);
      
      if (snapshot.exists()) {
        return { id: snapshot.id, ...snapshot.data() } as BingoBoard;
      }

      // Create new board
      const selectedChallenges = shuffleArray(MASTER_CHALLENGES).slice(0, 25);
      const tiles: BingoTile[] = selectedChallenges.map((challenge, index) => ({
        id: `tile_${index}`,
        challenge,
        completed: false
      }));

      const newBoard: BingoBoard = {
        id: userId,
        userId,
        userName,
        tiles,
        completedCount: 0
      };

      await setDoc(docRef, newBoard);
      return newBoard;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `${COLLECTION_NAME}/${userId}`);
      throw error;
    }
  },

  async updateBoard(boardId: string, updates: Partial<BingoBoard>): Promise<void> {
    try {
      const docRef = doc(db, COLLECTION_NAME, boardId);
      await updateDoc(docRef, updates);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${boardId}`);
      throw error;
    }
  },

  async getAllBoards(): Promise<BingoBoard[]> {
    try {
      const snapshot = await getDocs(collection(db, COLLECTION_NAME));
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as BingoBoard));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
      throw error;
    }
  },

  async resetAllBoards(): Promise<void> {
    try {
      const snapshot = await getDocs(collection(db, COLLECTION_NAME));
      const batch = writeBatch(db);
      snapshot.docs.forEach(docSnapshot =>
        batch.delete(doc(db, COLLECTION_NAME, docSnapshot.id))
      );
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, COLLECTION_NAME);
      throw error;
    }
  },

  subscribeToBoard(userId: string, callback: (board: BingoBoard | null) => void) {
    const docRef = doc(db, COLLECTION_NAME, userId);
    return onSnapshot(docRef, (snapshot) => {
      if (snapshot.exists()) {
        callback({ id: snapshot.id, ...snapshot.data() } as BingoBoard);
      } else {
        callback(null);
      }
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, `${COLLECTION_NAME}/${userId}`);
    });
  },

  subscribeToBoards(callback: (boards: BingoBoard[]) => void) {
    return onSnapshot(collection(db, COLLECTION_NAME), (snapshot) => {
      const boards = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as BingoBoard));
      callback(boards);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, COLLECTION_NAME);
    });
  }
};
