import { Demo, User, DemoRun } from '../types';
import { auth, db, googleProvider, loginWithGoogle, handleRedirectResult, signOut, doc, getDoc, setDoc, collection, getDocs, query, where, addDoc, deleteDoc, onSnapshot } from '../lib/firebase';
import { orderBy } from 'firebase/firestore';

const STORAGE_KEY = 'demo_station_data';
const RUNS_KEY = 'demo_station_runs';

const ADMIN_EMAILS = ['rob.duffy@atos.net', 'rob.duffy@eviden.com'];

enum OperationType {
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
  }
}

function getFirebaseErrorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code: string }).code;
    switch (code) {
      case 'permission-denied':
        return 'Permission denied. Contact your administrator to enable profile updates.';
      case 'not-found':
        return 'User profile document not found. Please log out and log back in.';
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

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const firebaseCode = (error && typeof error === 'object' && 'code' in error)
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
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  };
  console.error(`[Firestore] ❌ ${operationType} failed on "${path}"`);
  console.error(`[Firestore] Error Code: ${firebaseCode}`);
  console.error(`[Firestore] Error Message: ${errInfo.error}`);
  console.error(`[Firestore] User ID: ${errInfo.authInfo.userId ?? 'unauthenticated'}`);
  console.error('[Firestore] Full details:', errInfo);
  throw new Error(getFirebaseErrorMessage(error));
}

export const downloadMarkdown = (markdown: string, filename: string) => {
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

export const exportDemoToMarkdown = (demo: Demo): string => {
  let md = `# Demo: ${demo.title}\n\n`;
  md += `**Category:** ${demo.category}\n\n`;
  
  md += `## Description\n${demo.description}\n\n`;
  
  if (demo.valueProposition) md += `## Value Proposition\n${demo.valueProposition}\n\n`;
  if (demo.importanceAndInnovation) md += `## Importance & Innovation\n${demo.importanceAndInnovation}\n\n`;
  if (demo.demoIntro) md += `## Demo Intro\n${demo.demoIntro}\n\n`;
  if (demo.instructions) md += `## Instructions\n${demo.instructions}\n\n`;
  if (demo.scriptOutline) md += `## Script Outline\n${demo.scriptOutline}\n\n`;
  if (demo.closingRemarks) md += `## Closing Remarks\n${demo.closingRemarks}\n\n`;
  if (demo.demoUrl) md += `## Demo URL\n${demo.demoUrl}\n\n`;
  
  if (demo.codeSamples && demo.codeSamples.length > 0) {
    md += `## Code Samples\n\n`;
    demo.codeSamples.forEach(code => {
      md += `### ${code.label}\n`;
      md += `\`\`\`${code.language.toLowerCase()}\n${code.code}\n\`\`\`\n\n`;
    });
  }

  return md;
};

export const demoService = {
  getDemos: async (): Promise<Demo[]> => {
    try {
      const demosSnap = await getDocs(query(collection(db, 'demos'), orderBy('title')));
      const demos = demosSnap.docs.map(doc => ({ id: doc.id, ...(doc.data() as object) } as Demo));
      
      // Migration logic: If Firestore is empty but localStorage has data, migrate it
      if (demos.length === 0) {
        const localData = localStorage.getItem(STORAGE_KEY);
        if (localData) {
          const localDemos: Demo[] = JSON.parse(localData);
          if (localDemos.length > 0) {
            console.log('Migrating demos from localStorage to Firestore...');
            for (const demo of localDemos) {
              const { id, ...demoData } = demo;
              await setDoc(doc(db, 'demos', id), demoData);
            }
            return localDemos;
          }
        }
      }
      
      return demos;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'demos');
      return [];
    }
  },

  saveDemo: async (demo: Demo) => {
    try {
      const { id, ...demoData } = demo;
      await setDoc(doc(db, 'demos', id), demoData);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `demos/${demo.id}`);
    }
  },

  deleteDemo: async (id: string) => {
    try {
      await deleteDoc(doc(db, 'demos', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `demos/${id}`);
    }
  },
  
  // Firebase Auth Methods
  loginWithGoogle: async (): Promise<void> => {
    console.log('Initiating Google login redirect...');
    await loginWithGoogle();
  },

  handleLoginRedirect: async (): Promise<User | null> => {
    console.log('Checking for login redirect result...');
    const result = await handleRedirectResult();
    if (!result) {
      console.log('No redirect result found.');
      return null;
    }
    
    const firebaseUser = result.user;
    return await demoService.processAuthenticatedUser(firebaseUser);
  },

  processAuthenticatedUser: async (firebaseUser: any): Promise<User> => {
    if (!firebaseUser.email) throw new Error('No email found in Google account');
    
    // Normalize email to lowercase
    const email = firebaseUser.email.toLowerCase();
    console.log('Auth Status: [Logged In], Email:', email);

    // Force a fresh ID token so Firestore security rules see the authenticated
    // identity immediately. This replaces the old 500ms sleep and is robust
    // against token-propagation delays without any arbitrary wait.
    // Note: for brand-new accounts the Firebase backend may not have finished
    // initialising the account when this refresh is requested, which can cause
    // an internal error (e.g. auth/error-code:-47).  We catch and swallow the
    // failure so the existing short-lived token from the sign-in can be used
    // for the Firestore queries below.
    console.log('Identity Settling: Refreshing ID token...');
    try {
      await firebaseUser.getIdToken(/* forceRefresh */ true);
    } catch (tokenError: any) {
      console.warn('[processAuthenticatedUser] Token refresh failed, proceeding with existing token:', tokenError?.code ?? tokenError);
    }

    // Domain Lock: Only allow @atos.net or @eviden.com
    if (!email.endsWith('@atos.net') && !email.endsWith('@eviden.com')) {
      console.warn('Auth Status: [Logged In], Whitelist Status: [Domain Rejected]');
      await signOut(auth);
      throw new Error('UNAUTHORIZED: Access Denied. Only @atos.net or @eviden.com emails are allowed.');
    }

    // Check if user is a bootstrap admin
    const isBootstrapAdmin = ADMIN_EMAILS.includes(email);

    // Verify email exists in Authorized_Users collection using a query (case-insensitive)
    const authQuery = query(collection(db, 'Authorized_Users'), where('email', '==', email));
    let authDoc = null;
    try {
      const authSnap = await getDocs(authQuery);
      if (!authSnap.empty) {
        authDoc = authSnap.docs[0];
      }
    } catch (e) {
      console.warn('Whitelist Status: [Error] - Could not fetch auth doc:', e);
      handleFirestoreError(e, OperationType.LIST, 'Authorized_Users');
    }

    if (!authDoc && !isBootstrapAdmin) {
      console.warn('Auth Status: [Logged In], Whitelist Status: [Not Found]');
      await signOut(auth);
      throw new Error('UNAUTHORIZED: Access Denied. Your account is not on the Atos authorized list.');
    }

    // Determine the role from the authorized user doc (if present)
    const authData = authDoc ? (authDoc.data() as any) : null;
    const resolvedRole: 'admin' | 'user' = authData?.role || (isBootstrapAdmin ? 'admin' : 'user');

    // Build a baseline user from Firebase auth data that can be returned even if
    // Firestore read/write is denied (e.g. new users without write permission yet).
    const baseUser: User = {
      id: firebaseUser.uid,
      email: email,
      role: resolvedRole,
      lastActive: Date.now(),
      displayName: firebaseUser.displayName || '',
      photoURL: firebaseUser.photoURL || ''
    };

    // Now check/create the user document
    const userDocRef = doc(db, 'users', firebaseUser.uid);
    let userDoc;
    try {
      userDoc = await getDoc(userDocRef);
    } catch (e) {
      console.warn('[processAuthenticatedUser] Could not read user document, using auth data:', e);
      return baseUser;
    }
    
    if (!userDoc.exists()) {
      console.log('Whitelist Status: [Found] - Creating new user document.');
      
      try {
        await setDoc(userDocRef, {
          email: email,
          role: resolvedRole,
          uid: firebaseUser.uid,
          displayName: firebaseUser.displayName || '',
          photoURL: firebaseUser.photoURL || '',
          createdAt: Date.now(),
          lastActive: Date.now()
        });
        userDoc = await getDoc(userDocRef);
      } catch (e) {
        console.warn('[processAuthenticatedUser] Could not create user document, using auth data:', e);
        return baseUser;
      }
    } else {
      console.log('Whitelist Status: [Found] - User document exists.');
      // Update last active — ignore failures (non-critical)
      try {
        await setDoc(userDocRef, { lastActive: Date.now() }, { merge: true });
      } catch (e) {
        console.warn('[processAuthenticatedUser] Could not update lastActive:', e);
      }
    }

    const data = userDoc?.data() as any;
    if (!data) {
      console.warn('[processAuthenticatedUser] User document has no data, using auth data');
      return baseUser;
    }
    console.log('Login successful. Role:', data.role);
    return {
      id: firebaseUser.uid,
      email: email,
      role: data.role,
      lastActive: data.lastActive,
      firstName: data.firstName,
      lastName: data.lastName,
      displayName: data.displayName,
      photoURL: data.photoURL || firebaseUser.photoURL || ''
    };
  },

  logout: async () => {
    await signOut(auth);
  },

  subscribeToUser: (userId: string, callback: (user: User | null) => void) => {
    const userDocRef = doc(db, 'users', userId);
    return onSnapshot(userDocRef, (doc) => {
      if (doc.exists()) {
        const data = doc.data();
        callback({
          id: doc.id,
          email: data.email,
          role: data.role,
          lastActive: data.lastActive,
          firstName: data.firstName,
          lastName: data.lastName,
          displayName: data.displayName,
          photoURL: data.photoURL || ''
        });
      } else {
        callback(null);
      }
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, `users/${userId}`);
    });
  },

  getCurrentUser: (): User | null => {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser || !firebaseUser.email) return null;
    
    return {
      id: firebaseUser.uid,
      email: firebaseUser.email,
      role: ADMIN_EMAILS.includes(firebaseUser.email) ? 'admin' : 'user', // Fallback check
      lastActive: Date.now()
    };
  },

  // User Management (Admin only)
  updateUserProfile: async (userId: string, firstName: string, lastName: string) => {
    if (!userId) throw new Error('Cannot update profile: user ID is missing. Please log out and log back in.');
    console.log(`[updateUserProfile] Starting profile update for user: ${userId}`);
    console.log(`[updateUserProfile] Updating: firstName="${firstName}", lastName="${lastName}"`);
    try {
      const userDocRef = doc(db, 'users', userId);
      await setDoc(userDocRef, {
        firstName,
        lastName,
        displayName: `${firstName} ${lastName}`.trim()
      }, { merge: true });
      console.log(`[updateUserProfile] ✅ Successfully updated profile for user: ${userId}`);
    } catch (error) {
      console.error(`[updateUserProfile] ❌ Error updating profile for user: ${userId}`);
      handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
    }
  },

  getAllUsers: async (): Promise<User[]> => {
    try {
      const usersSnap = await getDocs(collection(db, 'users'));
      return usersSnap.docs.map(doc => ({
        id: doc.id,
        ...(doc.data() as object)
      } as User));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'users');
      return [];
    }
  },

  updateUserRole: async (userId: string, role: 'admin' | 'user') => {
    try {
      const userDocRef = doc(db, 'users', userId);
      await setDoc(userDocRef, { role }, { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${userId}`);
    }
  },

  deleteUser: async (userId: string) => {
    try {
      const userDocRef = doc(db, 'users', userId);
      await deleteDoc(userDocRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${userId}`);
    }
  },

  addUser: async (email: string, role: 'admin' | 'user') => {
    // Always normalize to lowercase so the stored value matches the login query.
    const normalizedEmail = email.toLowerCase().trim();
    try {
      // Check if user already exists in Authorized_Users
      const authDocRef = doc(db, 'Authorized_Users', normalizedEmail);
      const authDoc = await getDoc(authDocRef);
      if (authDoc.exists()) {
        throw new Error('User with this email is already authorized.');
      }

      await setDoc(authDocRef, {
        email: normalizedEmail,
        role,
        addedAt: Date.now()
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `Authorized_Users/${normalizedEmail}`);
    }
  },

  recordDemoRun: async (run: Omit<DemoRun, 'id' | 'runAt' | 'userId'>) => {
    const user = demoService.getCurrentUser();
    if (!user) return;

    const newRun = {
      ...run,
      runAt: Date.now(),
      userId: user.id
    };
    
    try {
      await addDoc(collection(db, 'runs'), newRun);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'runs');
    }
  },

  getDemoRuns: async (role?: 'admin' | 'user'): Promise<DemoRun[]> => {
    try {
      const user = demoService.getCurrentUser();
      if (!user) return [];

      const activeRole = role || user.role;

      let q;
      if (activeRole === 'admin') {
        q = query(collection(db, 'runs'), orderBy('runAt', 'desc'));
      } else {
        q = query(collection(db, 'runs'), where('userId', '==', user.id), orderBy('runAt', 'desc'));
      }

      const runsSnap = await getDocs(q);
      const runs = runsSnap.docs.map(doc => ({ id: doc.id, ...(doc.data() as object) } as DemoRun));

      return runs;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'runs');
      return [];
    }
  }
};
