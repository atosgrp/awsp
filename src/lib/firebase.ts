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

const firebaseConfig = {
  apiKey: "AIzaSyDpTRCjGi472mmiViSvUD1B7tWx5OS6yHc",
  authDomain: "supple-century-492713-e9.firebaseapp.com",
  projectId: "supple-century-492713-e9",
  storageBucket: "supple-century-492713-e9.firebasestorage.app",
  messagingSenderId: "197283755059",
  appId: "1:197283755059:web:61848b6cfe0d6406c71f46",
  measurementId: "G-RY1TSTR48E"
};

// --- SMART AUTH DOMAIN LOGIC ---
// This detects if you are in the AI Studio/IDX Preview or on your local machine
const isLocal = window.location.hostname === 'localhost' || 
                 window.location.hostname.includes('cloudworkstations.dev') ||
                 window.location.hostname.includes('webcontainer.io');

if (isLocal) {
  // Use the default Firebase domain for the preview environment
  firebaseConfig.authDomain = "supple-century-492713-e9.firebaseapp.com";
} else {
  // Use your high-security unified domain for the live production site
  firebaseConfig.authDomain = "supple-century-492713-e9.web.app";
}

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Services
export const auth = getAuth(app);
export const db = getFirestore(app, "ai-studio-d0b7bf10-959e-4831-849d-f5e8e98356f5");
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();

// Configure Google Provider
googleProvider.setCustomParameters({
  prompt: 'select_account'
});

/**
 * Modern Login Function
 * Uses Pop-up for a better "vibe" and reliability across different domains
 */
export const loginWithGoogle = async () => {
  try {
    // Ensure the user stays logged in even after closing the tab
    await setPersistence(auth, browserLocalPersistence);
    
    const result = await signInWithPopup(auth, googleProvider);
    
    // Domain Lock: Only allow Atos emails
    if (!result.user.email?.endsWith('@atos.net') && !result.user.email?.endsWith('@eviden.com')) {
      await auth.signOut();
      throw new Error("Access restricted to Atos corporate accounts.");
    }
    
    return result.user;
  } catch (error: any) {
    console.error("Firebase Login Error:", error.message);
    throw error;
  }
};

export const handleRedirectResult = async () => {
  try {
    const result = await getRedirectResult(auth);
    return result;
  } catch (error: any) {
    console.error('Redirect result error:', error);
    throw error;
  }
};

export const getIdToken = async () => {
  const user = auth.currentUser;
  if (!user) return null;
  return user.getIdToken();
};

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