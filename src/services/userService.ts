/**
 * userService — user profile and role management.
 *
 * Handles all CRUD operations on the `users` Firestore collection.
 * Authentication / session management lives in authService.
 *
 * Users are created via the /api/auth/add-user server endpoint, which creates
 * both a Firestore document (status='invited') and a Firebase Auth user.
 * On first login the server updates the document with status='active' and
 * assigns custom JWT claims.
 */

import { User } from '../types';
import {
  db,
  auth,
  doc,
  collection,
  getDoc,
  setDoc,
  getDocs,
  deleteDoc,
  getIdToken,
} from '../lib/firebase';
import { OperationType, handleFirestoreError } from '../lib/firestoreError';

const ADMIN_EMAILS = ['rob.duffy@atos.net', 'rob.duffy@eviden.com'];

/**
 * Returns the currently authenticated Firebase user as a minimal User object.
 * Role is derived from the bootstrap admin list as a client-side fallback only;
 * the authoritative role always lives in the Firestore `users` document.
 */
export function getCurrentUser(): User | null {
  const firebaseUser = auth.currentUser;
  if (!firebaseUser?.email) return null;
  return {
    id: firebaseUser.uid,
    email: firebaseUser.email,
    role: ADMIN_EMAILS.includes(firebaseUser.email) ? 'admin' : 'user',
    lastActive: Date.now(),
  };
}

export async function updateUserProfile(
  userId: string,
  firstName: string,
  lastName: string,
): Promise<void> {
  if (!userId) {
    throw new Error('Cannot update profile: user ID is missing. Please log out and log back in.');
  }
  console.log(`[userService] Updating profile for user: ${userId}`);
  try {
    const userDocRef = doc(db, 'users', userId);
    await setDoc(
      userDocRef,
      { firstName, lastName, displayName: `${firstName} ${lastName}`.trim() },
      { merge: true },
    );
    console.log(`[userService] ✅ Profile updated for user: ${userId}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
  }
}

export async function getAllUsers(): Promise<User[]> {
  try {
    const usersSnap = await getDocs(collection(db, 'users'));
    return usersSnap.docs.map((d) => ({ id: d.id, ...(d.data() as object) } as User));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function updateUserRole(userId: string, role: 'admin' | 'user'): Promise<void> {
  const token = await getIdToken();
  if (!token) throw new Error('Failed to retrieve authentication token. Please log out and log back in.');
  const res = await fetch('/api/auth/set-user-role', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ userId, role }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as { error?: string };
    handleFirestoreError(
      new Error(body?.error ?? `Failed to update role (HTTP ${res.status})`),
      OperationType.UPDATE,
      `users/${userId}`,
    );
  }
}

export async function deleteUser(userId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', userId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${userId}`);
  }
}

/**
 * Add a new user via the server-side /api/auth/add-user endpoint.
 * The endpoint creates the user in both the `users` Firestore collection
 * (status='invited') and as a Firebase Auth user, so they can log in
 * immediately after being invited by an admin.
 */
export async function addUser(
  email: string,
  role: 'admin' | 'user',
  firstName: string,
  lastName: string,
  preferredName: string,
  authorizedBy: string,
): Promise<void> {
  const token = await getIdToken();
  if (!token) throw new Error('Authentication token is missing. Please refresh your session and try again.');
  const normalizedEmail = email.toLowerCase().trim();
  const res = await fetch('/api/auth/add-user', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ email: normalizedEmail, role, firstName, lastName, preferredName, authorizedBy }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as { error?: string };
    handleFirestoreError(
      new Error(body?.error ?? `Failed to add user (HTTP ${res.status})`),
      OperationType.WRITE,
      `users/${normalizedEmail}`,
    );
  }
}
