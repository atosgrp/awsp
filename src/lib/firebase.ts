import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  GoogleAuthProvider, 
  signInWithPopup, 
  signInWithRedirect,
  getRedirectResult,
  setPersistence, 
  browserLocalPersistence,
  signOut,
  onAuthStateChanged,
  User as FirebaseUser
} from 'firebase/auth';
import { 
  getFirestore, 
  doc, 
  getDoc, 
  setDoc, 
  collection, 
  query, 
  where, 
  getDocs, 
  onSnapshot, 
  updateDoc, 
  deleteDoc, 
  addDoc, 
  serverTimestamp,
  writeBatch 
} from 'firebase/firestore';
import { 
  getStorage, 
  ref, 
  uploadBytes, 
  getDownloadURL, 
  deleteObject 
} from 'firebase/storage';

// --- 1. THE FIX: REMOVED THE JSON IMPORT AND ADDED THE CONFIG DIRECTLY ---
const firebaseConfig = {
  apiKey: "YOUR_FIREBASE_WEB_API_KEY", // Replace with the API key from your JSON file
  authDomain: "supple-century-492713-e9.firebaseapp.com",
  projectId: "supple-century-492713-e9",
  storageBucket: "supple-century-492713-e9.firebasestorage.app",
  messagingSenderId: "YOUR_SENDER_ID", // Replace with the ID from your JSON file
  appId: "YOUR_APP_ID", // Replace with the App ID from your JSON file
  measurementId: "YOUR_MEASUREMENT_ID", // Replace with the ID from your JSON file
  firestoreDatabaseId: "ai-studio-d0b7bf10-959e-4831-849d-f5e8e98356f5"
};

const isLocal = window.location.hostname === 'localhost' || 
                 window.location.hostname.includes('cloudworkstations.dev') ||
                 window.location.hostname.includes('webcontainer.io');

const finalConfig = {
  ...firebaseConfig,
  authDomain: isLocal 
    ? "supple-century-492713-e9.firebaseapp.com" 
    : "supple-century-492713-e9.web.app"
};

const app = initializeApp(finalConfig);

export const auth = getAuth(app);
// Using the specific named database ID
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();

googleProvider.setCustomParameters({
  prompt: 'select_account'
});

export const loginWithGoogle = async () => {
  try {
    await setPersistence(auth, browserLocalPersistence);
    const result = await signInWithPopup(auth, googleProvider);
    if (!result.user.email?.endsWith('@atos.net') && !result.user.email?.endsWith('@eviden.com')) {
      await auth.signOut();
      throw new Error("Access restricted to Atos corporate accounts.");
    }
    return result.user;
  } catch (error: any) {
    console.error("Firebase Login Error:", error.message);
    throw error;
  }
};

export const handleRedirectResult = async () => {
  try {
    const result = await getRedirectResult(auth);
    return result;
  } catch (error: any) {
    console.error('Redirect result error:', error);
    throw error;
  }
};

export const getIdToken = async () => {
  const user = auth.currentUser;
  if (!user) return null;
  return user.getIdToken();
};

export { 
  signInWithPopup, 
  signInWithRedirect,
  getRedirectResult,
  signOut, 
  onAuthStateChanged, 
  doc, 
  getDoc, 
  setDoc, 
  collection, 
  query, 
  where, 
  getDocs, 
  onSnapshot, 
  updateDoc, 
  deleteDoc, 
  addDoc, 
  serverTimestamp,
  writeBatch,
  ref,
  uploadBytes,
  getDownloadURL,
  deleteObject
};
export type { FirebaseUser };
export default app;
