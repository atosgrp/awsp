import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  GoogleAuthProvider, 
  signInWithPopup, 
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

// --- Firebase Config ---
// In production (Cloud Run), all values are injected as environment variables
// at deploy time — there are no hardcoded fallbacks.
// In development, missing variables produce a console warning instead of a
// hard crash so that `npm run dev` works without a fully configured .env file.
// Firebase operations will fail later if a variable is actually needed, but
// the page will load and developers see clear warnings in the console.

function requireEnv(key: string): string {
  // Vite replaces import.meta.env.* at build time but does not allow dynamic
  // string-key access via the typed ImportMetaEnv interface.  The cast to
  // Record<string, string | undefined> is intentional so we can centralise
  // the validation in a single helper instead of repeating it per-key.
  const value = (import.meta.env as Record<string, string | undefined>)[key];
  if (!value) {
    if (import.meta.env.DEV) {
      // Development mode: warn but allow the app to continue loading.
      // Variables will be provided by Cloud Run in production.
      console.warn(
        `⚠️  Development mode: environment variable "${key}" is not set. ` +
        `Firebase operations that depend on this value will fail. ` +
        `Copy .env.example to .env and fill in the value to test Firebase locally.`,
      );
      return '';
    }
    // Production mode: fail immediately so bad deployments are caught early.
    throw new Error(
      `Missing required environment variable: ${key}. ` +
      `Ensure it is set in the Cloud Run service configuration before deploying.`,
    );
  }
  return value;
}

const firestoreDatabaseId = requireEnv('VITE_FIREBASE_DATABASE_ID');

// VITE_FIREBASE_AUTH_DOMAIN selects the OAuth redirect origin.
// Use the web.app hosting domain (not the .firebaseapp.com domain) to avoid
// cross-origin popup failures (auth/error-code:-47).
const authDomain = requireEnv('VITE_FIREBASE_AUTH_DOMAIN');

const firebaseConfig = {
  apiKey: requireEnv('VITE_FIREBASE_API_KEY'),
  authDomain,
  projectId: requireEnv('VITE_FIREBASE_PROJECT_ID'),
  storageBucket: requireEnv('VITE_FIREBASE_STORAGE_BUCKET'),
  messagingSenderId: requireEnv('VITE_FIREBASE_MESSAGING_SENDER_ID'),
  appId: requireEnv('VITE_FIREBASE_APP_ID'),
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID, // optional
};

const app = initializeApp(firebaseConfig);

// Initialize Services
export const auth = getAuth(app);
export const db = getFirestore(app, firestoreDatabaseId); // Targets the named Firestore DB
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();

googleProvider.setCustomParameters({
  prompt: 'select_account'
});

// Authentication Helpers
// This helper only performs the sign-in handshake — it does NOT enforce domain
// authorization.  Domain and whitelist checks are the responsibility of
// authService.processAuthenticatedUser, which is called by AuthContext after
// onAuthStateChanged fires.  Keeping the two concerns separate means the rule
// is defined exactly once and cannot silently diverge.
export const loginWithGoogle = async () => {
  await setPersistence(auth, browserLocalPersistence);
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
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