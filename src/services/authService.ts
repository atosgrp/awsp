/**
 * authService — Google Sign-In flow, session management, and user-document
 * creation / subscription.
 *
 * Domain enforcement is performed here as a fast pre-flight check.  All
 * subsequent provisioning work (whitelist check, users/{uid} document
 * create/update, custom JWT claim assignment) is handled server-side by the
 * /api/auth/provision-user endpoint so that every step runs through the
 * Firebase Admin SDK — bypassing Firestore security rules and eliminating
 * the token-propagation race that affected client-side Firestore writes
 * immediately after sign-in.
 */

import { User } from '../types';
import {
  auth,
  loginWithGoogle,
  signOut,
  doc,
  onSnapshot,
  db,
} from '../lib/firebase';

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
 *  1. Enforce the @atos.net / @eviden.com domain restriction (pre-flight).
 *  2. Force-refresh the ID token — throws on failure so we never proceed
 *     with a stale credential.
 *  3. POST to /api/auth/provision-user which (via the Admin SDK) checks the
 *     Authorized_Users whitelist, creates/updates users/{uid}, and sets the
 *     { verified: true, role } custom JWT claims atomically.
 *  4. Force-refresh the token a second time so the client SDK picks up the
 *     new custom claims immediately, before any Firestore access.
 *
 * Throws an "UNAUTHORIZED:" error (caught by AuthContext) if access is denied.
 */
export async function processAuthenticatedUser(firebaseUser: any): Promise<User> {
  if (!firebaseUser.email) throw new Error('No email found in Google account');

  const email = (firebaseUser.email as string).toLowerCase();
  console.log('Auth Status: [Logged In], Email:', email);

  // Domain lock — @atos.net or @eviden.com only (fast pre-flight; the server
  // also enforces this via the `authenticate` middleware).
  if (!email.endsWith('@atos.net') && !email.endsWith('@eviden.com')) {
    console.warn('Auth Status: [Logged In], Whitelist Status: [Domain Rejected]');
    await signOut(auth);
    throw new Error(
      'UNAUTHORIZED: Access Denied. Only @atos.net or @eviden.com emails are allowed.',
    );
  }

  // Force-refresh the ID token so the server receives a current credential.
  // A failure here throws immediately — we must not silently proceed with a
  // potentially stale token, as the provision endpoint needs a valid credential.
  console.log('Identity Settling: Refreshing ID token...');
  let idToken: string;
  try {
    idToken = await firebaseUser.getIdToken(/* forceRefresh */ true);
  } catch (tokenError: any) {
    throw new Error(
      `Failed to refresh authentication token: ${tokenError?.message ?? tokenError}. Please try signing in again.`,
    );
  }

  // Provision the user entirely server-side: whitelist check, users/{uid}
  // create/update, and custom claim assignment all happen atomically via the
  // Admin SDK.  No client-side Firestore writes during sign-in means no race.
  console.log('[authService] Calling /api/auth/provision-user...');
  const provisionRes = await fetch('/api/auth/provision-user', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
  });

  if (!provisionRes.ok) {
    const body = await provisionRes.json().catch(() => ({})) as { error?: string };
    const msg = body?.error ?? `Provision failed (HTTP ${provisionRes.status})`;
    if (provisionRes.status === 403) {
      await signOut(auth);
      throw new Error(msg.startsWith('UNAUTHORIZED:') ? msg : `UNAUTHORIZED: ${msg}`);
    }
    throw new Error(msg);
  }

  const userData = await provisionRes.json() as User;
  console.log('Login successful. Role:', userData.role);

  // Force a second token refresh so the client SDK loads the custom claims
  // (verified: true, role: '...') that the server just set.  Without this the
  // claims are not available until the next automatic refresh (~1 hour later).
  try {
    await firebaseUser.getIdToken(/* forceRefresh */ true);
  } catch (claimRefreshError: any) {
    // Non-fatal: the user is already authenticated.  Firestore rules will fall
    // back to the legacy exists() check during the migration window.
    console.warn(
      '[authService] Post-provision claim refresh failed (non-fatal):',
      claimRefreshError?.code ?? claimRefreshError,
    );
  }

  return userData;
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
