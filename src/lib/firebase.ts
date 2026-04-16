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

// Import the central config
import firebaseConfig from '../firebase-applet-config.json';

// --- SMART AUTH DOMAIN LOGIC ---
// Detects if you are in development (localhost/IDX) or production
const isLocal = window.location.hostname === 'localhost' || 
                 window.location.hostname.includes('cloudworkstations.dev') ||
                 window.location.hostname.includes('webcontainer.io');

const finalConfig = {
  ...firebaseConfig,
  // Ensure the authDomain matches the environment to avoid login loops
  authDomain: isLocal 
    ? "supple-century-492713-e9.firebaseapp.com" 
    : "supple-century-492713-e9.web.app"
};

// Initialize Firebase
const app = initializeApp(finalConfig);

// Initialize Services using the ID from your config file
export const auth = getAuth(app);

// CRITICAL: Since you deleted the default DB, we MUST use this ID
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();

// Configure Google Provider
googleProvider.setCustomParameters({
  prompt: 'select_account'
});

/**
 * Modern Login Function
 */
export const loginWithGoogle = async () => {
  try {
    await setPersistence(auth, browserLocalPersistence);
    const result = await signInWithPopup(auth, googleProvider);
    
    // Domain Lock: Only allow Atos corporate accounts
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
