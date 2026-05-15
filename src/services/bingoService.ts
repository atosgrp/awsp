import { collection, doc, getDoc, setDoc, updateDoc, onSnapshot, getDocs, deleteDoc } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { BingoBoard, BingoTile } from '../types';
import { DEFAULT_SITE_CONFIG, siteConfigService } from './siteConfigService';

const COLLECTION_NAME = 'Next26_BingoBoards';

const MASTER_CHALLENGES = [
  "Selfie with a {partner} Executive",
  "Photo of a TPU v5e pod",
  "The most impressive GenAI demo booth",
  "A slide showing 'Vertex AI'",
  "Someone wearing a {partner} jacket",
  "A photo of the main keynote stage",
  "A booth in the {partner} ecosystem (not Atos)",
  "A robot or hardware demo",
  "A slide mentioning 'Gemini 1.5 Pro'",
  "A photo of the Atos/Eviden booth",
  "A developer coding live",
  "A photo of a data center model",
  "A slide about cybersecurity",
  "A slide about sovereign cloud",
  "A {partner} certification badge",
  "Group selfie with 3+ Atos colleagues",
  "An Atos team dinner",
  "Someone wearing Atos/Eviden branded swag",
  "Cheers! (Clinking glasses with a colleague)",
  "A colleague presenting or speaking",
  "High-five with a partner",
  "A colleague looking very tired",
  "A colleague drinking coffee",
  "A team member at the airport in {location}",
  "A team member with a {partner} employee",
  "A landmark sign in {location}",
  "A city vibe photo from {location}",
  "A fancy cocktail or meal in {location}",
  "A famous attraction in {location}",
  "A unique venue or landmark in {location}",
  "A show ticket or marquee from {location}",
  "A local landmark replica in {location}",
  "A standout vehicle display in {location}",
  "A memorable outdoor scene in {location}",
  "A bright event sign in {location}",
  "A live public performance in {location}",
  "A skyline photo from a high floor in {location}",
  "A local buffet in {location}",
  "A unique local attraction in {location}",
  "A photo of the convention center in {location}"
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

      let siteConfig = DEFAULT_SITE_CONFIG;
      try {
        siteConfig = await siteConfigService.getSiteConfig();
      } catch (error) {
        console.error('Falling back to default site config for bingo board generation', error);
      }
      const selectedChallenges = shuffleArray(
        MASTER_CHALLENGES.map((challenge) =>
          challenge
            .replaceAll('{location}', siteConfig.location)
            .replaceAll('{partner}', siteConfig.partner),
        ),
      ).slice(0, 25);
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
      const deletePromises = snapshot.docs.map(docSnapshot => 
        deleteDoc(doc(db, COLLECTION_NAME, docSnapshot.id))
      );
      await Promise.all(deletePromises);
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
