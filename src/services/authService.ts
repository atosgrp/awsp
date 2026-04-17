/**
 * authService — Google Sign-In flow, session management, and user-document
 * creation / subscription.
 *
 * This is the only place that enforces the @atos.net / @eviden.com domain
 * restriction and the Authorized_Users whitelist.  All other services assume
 * the user has already been authenticated and authorised.
 *
 * Race-condition mitigations ("Settler" pattern):
 *  - waitForWhitelistCheck()        — retries the whitelist query with
 *    exponential back-off instead of silently treating permission errors as
 *    "not found".
 *  - waitForUserDocumentSettlement() — retries getDoc() until the freshly
 *    written document is visible, guarding against Firestore read-your-writes
 *    propagation lag.
 */

import { User } from '../types';
import {
  auth,
  db,
  loginWithGoogle,
  signOut,
  doc,
  getDoc,
  setDoc,
  collection,
  getDocs,
  query,
  where,
  onSnapshot,
  waitForTokenPropagation,
} from '../lib/firebase';
import type { QueryDocumentSnapshot, DocumentSnapshot } from 'firebase/firestore';

// Bootstrap admins always have the admin role regardless of Firestore.
const ADMIN_EMAILS = ['rob.duffy@atos.net', 'rob.duffy@eviden.com'];

/**
 * Initiate Google OAuth sign-in with local persistence.
 * The resulting auth state change is handled by AuthContext via onAuthStateChanged.
 */
export async function loginWithGoogleAuth(): Promise<void> {
  await loginWithGoogle();
}

/**
 * Sign out the currently authenticated user.
 */
export async function logoutAuth(): Promise<void> {
  await signOut(auth);
}

// ---------------------------------------------------------------------------
// Settler helpers
// ---------------------------------------------------------------------------

/**
 * Query the Authorized_Users whitelist with exponential back-off retry.
 *
 * A Firestore `permission-denied` error here means the freshly refreshed token
 * has not yet propagated to the backend (RC1/RC2).  Rather than silently
 * treating this as "user not found" (which causes an infinite login loop), we
 * retry until the token is accepted or the maximum retry count is exhausted.
 */
async function waitForWhitelistCheck(email: string, maxRetries = 5): Promise<QueryDocumentSnapshot | null> {
  const authQuery = query(collection(db, 'Authorized_Users'), where('email', '==', email));

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const authSnap = await getDocs(authQuery);
      console.log(
        `[authService] Whitelist check resolved (attempt ${attempt + 1}), empty=${authSnap.empty}`,
      );
      return authSnap.empty ? null : authSnap.docs[0];
    } catch (e: any) {
      if (e?.code === 'permission-denied' || e?.code === 'unauthenticated') {
        const delayMs = 200 * Math.pow(2, attempt); // 200, 400, 800, 1600, 3200 ms
        console.warn(
          `[authService] Whitelist check permission denied (attempt ${attempt + 1}), retrying in ${delayMs}ms:`,
          e.code,
        );
        await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
      } else {
        // Surface unexpected errors immediately (e.g. network unavailable).
        throw e;
      }
    }
  }

  console.error('[authService] Whitelist check exhausted all retries — treating as not found');
  return null;
}

/**
 * Wait for a freshly written user document to become visible via getDoc().
 *
 * Firestore guarantees read-your-writes for the same client, but replica
 * propagation lag can cause a subsequent getDoc() to return a stale snapshot.
 * We retry until the document exists or we exhaust retries (RC3).
 */
async function waitForUserDocumentSettlement(uid: string, maxRetries = 5): Promise<DocumentSnapshot | null> {
  const userDocRef = doc(db, 'users', uid);

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const snap = await getDoc(userDocRef);
      if (snap.exists()) {
        console.log(`[authService] User document settled (attempt ${attempt + 1})`);
        return snap;
      }
    } catch (e: any) {
      console.warn(
        `[authService] User document read error (attempt ${attempt + 1}):`,
        e?.code ?? e,
      );
    }

    const delayMs = 200 * Math.pow(2, attempt); // 200, 400, 800, 1600, 3200 ms
    console.warn(
      `[authService] User document not yet visible (attempt ${attempt + 1}), retrying in ${delayMs}ms`,
    );
    await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
  }

  console.error('[authService] User document settlement exhausted — falling back to auth data');
  return null;
}

// ---------------------------------------------------------------------------
// Core auth processing
// ---------------------------------------------------------------------------

/**
 * Process a newly authenticated Firebase user:
 *  1. Enforce the @atos.net / @eviden.com domain restriction.
 *  2. Refresh the ID token and wait for it to propagate to Firestore.
 *  3. Verify the email exists in the Authorized_Users whitelist (with retry).
 *  4. Create or update the user's document in the `users` collection.
 *  5. Wait for the document to settle before returning the user profile.
 *
 * Throws an "UNAUTHORIZED:" error (caught by AuthContext) if access is denied.
 */
export async function processAuthenticatedUser(firebaseUser: any): Promise<User> {
  if (!firebaseUser.email) throw new Error('No email found in Google account');

  const email = (firebaseUser.email as string).toLowerCase();
  console.log('Auth Status: [Logged In], Email:', email);

  // Domain lock — @atos.net or @eviden.com only.
  if (!email.endsWith('@atos.net') && !email.endsWith('@eviden.com')) {
    console.warn('Auth Status: [Logged In], Whitelist Status: [Domain Rejected]');
    await signOut(auth);
    throw new Error(
      'UNAUTHORIZED: Access Denied. Only @atos.net or @eviden.com emails are allowed.',
    );
  }

  // Force-refresh the ID token and wait for it to be accepted by Firestore
  // (RC1: token propagation lag).
  console.log('[authService] Refreshing ID token...');
  try {
    await firebaseUser.getIdToken(/* forceRefresh */ true);
    console.log('[authService] Token refreshed — waiting for Firestore propagation...');
    await waitForTokenPropagation(firebaseUser.uid);
  } catch (tokenError: any) {
    // Log but do not abort — a stale token often still works and the whitelist
    // retry below will surface any real permission issues.
    console.warn(
      '[authService] Token settlement failed, proceeding:',
      tokenError?.code ?? tokenError,
    );
  }

  const isBootstrapAdmin = ADMIN_EMAILS.includes(email);

  // Check the Authorized_Users whitelist with retry (RC1/RC2).
  console.log('[authService] Checking whitelist...');
  let authDoc: any = null;
  try {
    authDoc = await waitForWhitelistCheck(email);
  } catch (e: any) {
    // Unexpected error (e.g. network failure).  Propagate so the caller can
    // surface a meaningful error instead of silently treating it as denied.
    console.error('[authService] Whitelist check failed with unexpected error:', e);
    throw e;
  }

  if (!authDoc && !isBootstrapAdmin) {
    console.warn('Auth Status: [Logged In], Whitelist Status: [Not Found]');
    await signOut(auth);
    throw new Error(
      'UNAUTHORIZED: Access Denied. Your account is not on the Atos authorized list.',
    );
  }

  const authData = authDoc ? (authDoc.data() as any) : null;
  const resolvedRole: 'admin' | 'user' =
    authData?.role ?? (isBootstrapAdmin ? 'admin' : 'user');

  // Baseline user built from Firebase auth data — returned as a fallback if
  // Firestore read/write is temporarily unavailable.
  const baseUser: User = {
    id: firebaseUser.uid,
    email,
    role: resolvedRole,
    lastActive: Date.now(),
    displayName: firebaseUser.displayName ?? '',
    photoURL: firebaseUser.photoURL ?? '',
  };

  // Check / create the user document in the `users` collection.
  const userDocRef = doc(db, 'users', firebaseUser.uid);
  let userDoc: any;
  try {
    userDoc = await getDoc(userDocRef);
  } catch (e) {
    console.warn('[authService] Could not read user document, using auth data:', e);
    return baseUser;
  }

  if (!userDoc.exists()) {
    console.log('[authService] Creating new user document...');
    try {
      await setDoc(userDocRef, {
        email,
        role: resolvedRole,
        uid: firebaseUser.uid,
        displayName: firebaseUser.displayName ?? '',
        photoURL: firebaseUser.photoURL ?? '',
        createdAt: Date.now(),
        lastActive: Date.now(),
      });
      // Wait for the write to become visible before reading back (RC3).
      userDoc = await waitForUserDocumentSettlement(firebaseUser.uid);
    } catch (e) {
      console.warn('[authService] Could not create user document, using auth data:', e);
      return baseUser;
    }
  } else {
    console.log('[authService] User document exists. Updating lastActive...');
    try {
      await setDoc(userDocRef, { lastActive: Date.now() }, { merge: true });
    } catch (e) {
      console.warn('[authService] Could not update lastActive:', e);
    }
  }

  const data = userDoc?.data() as any;
  if (!data) {
    console.warn('[authService] User document has no data, using auth data');
    return baseUser;
  }

  console.log('Login successful. Role:', data.role);
  return {
    id: firebaseUser.uid,
    email,
    role: data.role,
    lastActive: data.lastActive,
    firstName: data.firstName,
    lastName: data.lastName,
    displayName: data.displayName,
    photoURL: data.photoURL ?? firebaseUser.photoURL ?? '',
  };
}

/**
 * Subscribe to live updates for a user document.
 * Returns an unsubscribe function.
 */
export function subscribeToUser(
  userId: string,
  callback: (user: User | null) => void,
): () => void {
  const userDocRef = doc(db, 'users', userId);
  return onSnapshot(
    userDocRef,
    (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        callback({
          id: snap.id,
          email: data.email,
          role: data.role,
          lastActive: data.lastActive,
          firstName: data.firstName,
          lastName: data.lastName,
          displayName: data.displayName,
          photoURL: data.photoURL ?? '',
        });
      } else {
        callback(null);
      }
    },
    (error) => {
      console.error('[authService] subscribeToUser error:', error);
    },
  );
}
