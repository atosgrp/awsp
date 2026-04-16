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

// IMPORT: Moving up two levels to find the config in the root
import firebaseConfig from '../../firebase-applet-config.json';

// --- SMART AUTH DOMAIN LOGIC ---
const isLocal = window.location.hostname === 'localhost' || 
                 window.location.hostname.includes('cloudworkstations.dev') ||
                 window.location.hostname.includes('webcontainer.io');

const finalConfig = {
  ...firebaseConfig,
  // Use the default firebaseapp domain for dev/preview, and .web.app for prod
  authDomain: isLocal 
    ? "supple-century-492713-e9.firebaseapp.com" 
    : "supple-century-492713-e9.web.app"
};

// Initialize Firebase
const app = initializeApp(finalConfig);

// Initialize Services
export const auth = getAuth(app);

// DATABASE: Using the specific named ID from your config file
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();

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
    
    // Domain Lock for Atos/Eviden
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

// ... (Existing exports for handleRedirectResult, getIdToken, etc.)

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
