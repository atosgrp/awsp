/**
 * authService — Google Sign-In flow, session management, and user-document
 * creation / subscription.
 *
 * This is the only place that enforces the @atos.net / @eviden.com domain
 * restriction and the Authorized_Users whitelist.  All other services assume
 * the user has already been authenticated and authorised.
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
} from '../lib/firebase';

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

/**
 * Process a newly authenticated Firebase user:
 *  1. Enforce the @atos.net / @eviden.com domain restriction.
 *  2. Verify the email exists in the Authorized_Users whitelist.
 *  3. Create or update the user's document in the `users` collection.
 *
 * Throws an "UNAUTHORIZED:" error (caught by AuthContext) if access is denied.
 *
 * Google best-practice notes:
 *  - `getIdToken(true)` is called once to force-refresh the token so Firestore
 *    security rules see the current identity immediately after sign-in.
 *  - The domain check lives here only — never in the sign-in helper — so the
 *    rule is defined exactly once.
 */
export async function processAuthenticatedUser(firebaseUser: any): Promise<User> {
  if (!firebaseUser.email) throw new Error('No email found in Google account');

  const email = (firebaseUser.email as string).toLowerCase();
  console.log('Auth Status: [Logged In], Email:', email);

  // Force-refresh the ID token so Firestore rules see the authenticated identity
  // immediately.  A fresh token also prevents the 500ms propagation race.
  console.log('Identity Settling: Refreshing ID token...');
  try {
    await firebaseUser.getIdToken(/* forceRefresh */ true);
  } catch (tokenError: any) {
    console.warn(
      '[authService] Token refresh failed, proceeding with existing token:',
      tokenError?.code ?? tokenError,
    );
  }

  // Domain lock — @atos.net or @eviden.com only.
  if (!email.endsWith('@atos.net') && !email.endsWith('@eviden.com')) {
    console.warn('Auth Status: [Logged In], Whitelist Status: [Domain Rejected]');
    await signOut(auth);
    throw new Error(
      'UNAUTHORIZED: Access Denied. Only @atos.net or @eviden.com emails are allowed.',
    );
  }

  const isBootstrapAdmin = ADMIN_EMAILS.includes(email);

  // Check the Authorized_Users whitelist.
  const authQuery = query(collection(db, 'Authorized_Users'), where('email', '==', email));
  let authDoc: any = null;
  try {
    const authSnap = await getDocs(authQuery);
    if (!authSnap.empty) authDoc = authSnap.docs[0];
  } catch (e) {
    // A permission-denied error here means the token may not yet have fully
    // propagated.  Treat as "not found" so the UNAUTHORIZED path below handles it.
    console.warn(
      '[authService] Could not fetch Authorized_Users doc, treating as not found:',
      e,
    );
  }

  if (!authDoc && !isBootstrapAdmin) {
    console.warn('Auth Status: [Logged In], Whitelist Status: [Not Found]');
    await signOut(auth);
    throw new Error('UNAUTHORIZED: Access Denied. Your account is not on the Atos authorized list.');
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
    console.log('Whitelist Status: [Found] — Creating new user document.');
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
      userDoc = await getDoc(userDocRef);
    } catch (e) {
      console.warn('[authService] Could not create user document, using auth data:', e);
      return baseUser;
    }
  } else {
    console.log('Whitelist Status: [Found] — User document exists.');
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
