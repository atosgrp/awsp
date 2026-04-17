import { auth } from './firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

function getFirebaseErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code: string }).code;
    switch (code) {
      case 'permission-denied':
        return 'Permission denied. Contact your administrator to enable this action.';
      case 'not-found':
        return 'Document not found. Please log out and log back in.';
      case 'unauthenticated':
        return 'Not authenticated. Please log out and log back in.';
      case 'unavailable':
        return 'Service unavailable. Please try again in a moment.';
      case 'invalid-argument':
        return 'Invalid data. Please check your input and try again.';
      default:
        return `Firebase error (${code}): ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  return error instanceof Error ? error.message : 'An unexpected error occurred. Please try again.';
}

/**
 * Log a structured Firestore error and re-throw a user-friendly message.
 * Never returns — always throws — so call sites can write `handleFirestoreError(...)` without
 * adding a redundant `throw`.
 */
export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const firebaseCode =
    error && typeof error === 'object' && 'code' in error
      ? (error as { code: string }).code
      : 'unknown';

  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) ?? [],
    },
    operationType,
    path,
  };

  console.error(`[Firestore] ❌ ${operationType} failed on "${path}"`);
  console.error(`[Firestore] Error Code: ${firebaseCode}`);
  console.error(`[Firestore] Error Message: ${errInfo.error}`);
  console.error(`[Firestore] User ID: ${errInfo.authInfo.userId ?? 'unauthenticated'}`);
  console.error('[Firestore] Full details:', errInfo);

  throw new Error(getFirebaseErrorMessage(error));
}
