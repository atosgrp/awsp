/**
 * userService — user profile and role management.
 *
 * Handles all CRUD operations on the `users` and `Authorized_Users` Firestore
 * collections.  Authentication / session management lives in authService.
 */

import { User } from '../types';
import {
  db,
  auth,
  doc,
  getDoc,
  setDoc,
  collection,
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

export async function addUser(email: string, role: 'admin' | 'user'): Promise<void> {
  const normalizedEmail = email.toLowerCase().trim();
  try {
    const authDocRef = doc(db, 'Authorized_Users', normalizedEmail);
    const existing = await getDoc(authDocRef);
    if (existing.exists()) {
      throw new Error('User with this email is already authorized.');
    }
    await setDoc(authDocRef, { email: normalizedEmail, role, addedAt: Date.now() });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `Authorized_Users/${normalizedEmail}`);
  }
}
