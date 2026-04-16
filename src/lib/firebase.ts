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

// --- Firebase Config ---
// VITE_FIREBASE_API_KEY and VITE_FIREBASE_DATABASE_ID can be set in .env to
// rotate values without a code change. Both fall back to hardcoded values so
// that existing deployments keep working, but setting the env vars is strongly
// recommended so secrets can be rotated without touching source code.
const firestoreDatabaseId =
  import.meta.env.VITE_FIREBASE_DATABASE_ID ||
  "ai-studio-d0b7bf10-959e-4831-849d-f5e8e98356f5";

if (!import.meta.env.VITE_FIREBASE_DATABASE_ID) {
  console.warn(
    '⚠️ VITE_FIREBASE_DATABASE_ID is not set. ' +
    'Using the hardcoded fallback — add the variable to .env to allow rotation without code changes.'
  );
}

// VITE_FIREBASE_AUTH_DOMAIN selects the OAuth redirect origin.
// Set it to "supple-century-492713-e9.web.app" for production deployments
// and leave it unset (or set to the .firebaseapp.com domain) for local dev.
const authDomain =
  import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
  "supple-century-492713-e9.firebaseapp.com";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyDpTRCjGi472mmiViSvUD1B7tWx5OS6yHc",
  authDomain,
  projectId: "supple-century-492713-e9",
  storageBucket: "supple-century-492713-e9.firebasestorage.app",
  messagingSenderId: "197283755059",
  appId: "1:197283755059:web:61848b6cfe0d6406c71f46",
  measurementId: "G-RY1TSTR48E",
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
    // Firebase occasionally throws an internal error (e.g. auth/error-code:-47) even
    // when the popup sign-in actually completed successfully and the user is now
    // authenticated in the local auth state.  This happens due to cross-origin timing
    // in the popup→main-window handshake.  If auth.currentUser is already set, the
    // sign-in succeeded; apply the domain check and return the user so the caller
    // never sees the confusing internal error code.
    if (error?.code?.startsWith('auth/error-code:') && auth.currentUser) {
      const currentUser = auth.currentUser;
      if (!currentUser.email?.endsWith('@atos.net') && !currentUser.email?.endsWith('@eviden.com')) {
        await auth.signOut();
        throw new Error("Access restricted to Atos corporate accounts.");
      }
      console.warn('[loginWithGoogle] Popup auth threw internal error but user is authenticated; proceeding:', error.code);
      return currentUser;
    }
    console.error("Firebase Login Error:", error.message);
    throw error;
  }
};

export const handleRedirectResult = async () => {
  try {
    const result = await getRedirectResult(auth);
    return result;
  } catch (error: any) {
    // getRedirectResult can throw internal Firebase errors (e.g. auth/error-code:-47)
    // when there is no valid redirect result to process (e.g. after a popup-based
    // sign-in).  Treat any error here as "no redirect result" so we never corrupt
    // the auth state or block the subsequent popup sign-in flow.
    console.warn('Redirect result check failed (no redirect to process):', error?.code ?? error);
    return null;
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