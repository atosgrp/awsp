import { initializeApp, FirebaseApp } from 'firebase/app';
import { 
  Auth,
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
  Firestore,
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
  FirebaseStorage,
  getStorage, 
  ref, 
  uploadBytes, 
  getDownloadURL, 
  deleteObject 
} from 'firebase/storage';

// --- Firebase Runtime Initialization ---
// Firebase is no longer configured at build time via VITE_* environment variables.
// Instead, the client fetches the configuration from /api/config at runtime.
// This keeps all secrets secure in Cloud Run's server-side environment variables
// and eliminates the need to embed them in Docker images or the built bundle.

let _app: FirebaseApp = null!;

// Exported module-level references — set by initializeFirebase() before the
// React app renders.  They are safe to use synchronously in services/components
// because main.tsx awaits initializeFirebase() before mounting the tree.
export let auth: Auth = null!;
export let db: Firestore = null!;
export let storage: FirebaseStorage = null!;
export let googleProvider: GoogleAuthProvider = null!;

let _initialized = false;

/**
 * Fetch Firebase Web SDK configuration from the backend and initialise all
 * Firebase services.  Must be awaited in main.tsx before the React tree mounts.
 */
export async function initializeFirebase(): Promise<void> {
  if (_initialized) return;

  const response = await fetch('/api/config');
  if (!response.ok) {
    throw new Error(`Failed to fetch Firebase config from server: ${response.status} ${response.statusText}`);
  }

  const { firebaseConfig, firestoreDatabaseId } = await response.json();

  if (!firebaseConfig?.apiKey || !firestoreDatabaseId) {
    throw new Error(
      'Invalid Firebase configuration received from /api/config. ' +
      'Ensure VITE_FIREBASE_* and FIREBASE_DATABASE_ID are set in the Cloud Run environment.',
    );
  }

  _app = initializeApp(firebaseConfig);
  auth = getAuth(_app);
  db = getFirestore(_app, firestoreDatabaseId);
  storage = getStorage(_app);
  googleProvider = new GoogleAuthProvider();

  googleProvider.setCustomParameters({
    prompt: 'select_account',
  });

  // Clear the token cache whenever auth state changes (sign-out or user switch).
  onAuthStateChanged(auth, (user) => {
    if (!user) {
      _cachedToken = null;
      _tokenExpiresAt = 0;
    }
  });

  _initialized = true;
}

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