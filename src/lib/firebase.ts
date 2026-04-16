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

// --- THE CONFIG FIX ---
// VITE_FIREBASE_API_KEY overrides the fallback value below so the key can be
// rotated without a code change.  The fallback keeps existing deployments working.
const firebaseConfig = {
  "apiKey": import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyDpTRCjGi472mmiViSvUD1B7tWx5OS6yHc",
  "authDomain": "supple-century-492713-e9.firebaseapp.com",
  "projectId": "supple-century-492713-e9",
  "storageBucket": "supple-century-492713-e9.firebasestorage.app",
  "messagingSenderId": "197283755059",
  "appId": "1:197283755059:web:61848b6cfe0d6406c71f46",
  "measurementId": "G-RY1TSTR48E",
  "firestoreDatabaseId": "ai-studio-d0b7bf10-959e-4831-849d-f5e8e98356f5" // Your Intel DB
};

// Smart Auth Domain selection based on the environment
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

// Initialize Services
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId); // Correctly targets named DB
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();

googleProvider.setCustomParameters({
  prompt: 'select_account'
});

// Authentication Helpers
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

let _cachedToken: string | null = null;
let _tokenExpiresAt = 0;
const TOKEN_VALIDITY_BUFFER_MS = 60_000; // Refresh if fewer than 60 seconds remain

// Clear the token cache whenever auth state changes (sign-out or user switch)
onAuthStateChanged(auth, (user) => {
  if (!user) {
    _cachedToken = null;
    _tokenExpiresAt = 0;
  }
});

export const getIdToken = async () => {
  const user = auth.currentUser;
  if (!user) return null;
  const now = Date.now();
  // Reuse the cached token if it has more than TOKEN_VALIDITY_BUFFER_MS of validity remaining
  if (_cachedToken && _tokenExpiresAt - now > TOKEN_VALIDITY_BUFFER_MS) {
    return _cachedToken;
  }
  const token = await user.getIdToken();
  // Firebase ID tokens are valid for 1 hour; cache for 55 minutes to stay safe
  _cachedToken = token;
  _tokenExpiresAt = now + 55 * 60 * 1000;
  return token;
};

// Re-export standard Firestore/Auth functions used by components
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