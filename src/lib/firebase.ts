import { initializeApp, FirebaseApp } from 'firebase/app';
import { 
  Auth,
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

/**
 * Returns true when running on a mobile device.
 *
 * signInWithPopup opens a new browser window and uses sessionStorage to pass
 * state between the popup and the opener.  On mobile Chrome (and other mobile
 * browsers) Chrome's storage-partitioning feature can isolate that
 * sessionStorage so the opener cannot read it, producing the error:
 *   "Unable to process request due to missing initial state"
 * Using signInWithRedirect avoids the cross-window sessionStorage dependency
 * because the entire flow happens inside a single browser tab.
 *
 * Detection uses W3C touch-capability and viewport width rather than
 * user-agent sniffing so it keeps working regardless of UA strings.
 */
const isMobileDevice = (): boolean => {
  const hasTouch =
    navigator.maxTouchPoints > 1 ||
    ('ontouchstart' in window);
  const narrowViewport = window.innerWidth <= 768;
  return hasTouch && narrowViewport;
};

export const loginWithGoogle = async () => {
  await setPersistence(auth, browserLocalPersistence);
  if (isMobileDevice()) {
    // Redirect flow: the browser navigates to Google's auth page and back.
    // signInWithRedirect resolves before the navigation happens, then the page
    // reloads; handleRedirectResult() (called on app start) picks up the result.
    await signInWithRedirect(auth, googleProvider);
    return null;
  }
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
};

/**
 * Process the result of a signInWithRedirect flow.
 *
 * Should be called once on every app load so that the Firebase SDK can finish
 * processing any pending redirect (mobile sign-in).  Returns the signed-in
 * FirebaseUser when a redirect just completed, or null otherwise.
 * Throws if the redirect result carries an error (e.g. the user denied access).
 */
export const handleRedirectResult = async (): Promise<FirebaseUser | null> => {
  const result = await getRedirectResult(auth);
  return result?.user ?? null;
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
  try {
    const token = await user.getIdToken();
    // Firebase ID tokens are valid for 1 hour; cache for 55 minutes to stay safe
    _cachedToken = token;
    _tokenExpiresAt = now + 55 * 60 * 1000;
    return token;
  } catch (e: any) {
    // RC4: If the token fetch fails (e.g. signed out in another tab), clear
    // the cache so the next call forces a fresh request.
    _cachedToken = null;
    _tokenExpiresAt = 0;
    console.warn('[firebase] getIdToken failed — cache cleared:', e?.code ?? e);
    throw e;
  }
};

/**
 * Invalidate the cached ID token so the next getIdToken() call fetches a
 * fresh token from the Firebase Auth SDK.  Must be called after any
 * force-refresh (getIdToken(true)) so that the new token — which carries
 * updated custom claims — is used immediately for subsequent API requests.
 */
export function clearTokenCache(): void {
  _cachedToken = null;
  _tokenExpiresAt = 0;
}

/**
 * Verify that the most recently refreshed token is accepted by Firestore.
 *
 * After getIdToken(true) the Firebase Auth SDK has a fresh JWT, but there is a
 * brief propagation window (50-500 ms) during which Firestore security rules
 * may still reject the request with "permission-denied".  This function reads
 * the caller's own `users/{uid}` document (rule: isAuthenticated() is enough)
 * and retries with exponential back-off until the token is accepted.
 *
 * A "not-found" result is treated as success — the document may not exist yet
 * for brand-new users, but the absence of a permission error confirms the token
 * is live on the backend.
 */
export async function waitForTokenPropagation(uid: string, maxRetries = 5): Promise<void> {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const userDocRef = doc(db, 'users', uid);
      await getDoc(userDocRef);
      console.log(`[firebase] Token propagation confirmed (attempt ${attempt + 1})`);
      return;
    } catch (e: any) {
      if (e?.code === 'permission-denied' || e?.code === 'unauthenticated') {
        const delayMs = 100 * Math.pow(2, attempt); // 100, 200, 400, 800, 1600 ms
        console.warn(
          `[firebase] Token not yet propagated (attempt ${attempt + 1}), retrying in ${delayMs}ms`,
        );
        await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
      } else {
        // Unexpected error — surface it immediately.
        throw e;
      }
    }
  }
  console.warn('[firebase] Token propagation check exhausted — proceeding anyway');
}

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