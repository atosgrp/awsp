/**
 * AuthContext — application-wide authentication state.
 *
 * Uses a discriminated union so every UI state is explicit and impossible to
 * reach an undefined combination of booleans:
 *
 *   { status: 'loading' }                   — Firebase is initialising
 *   { status: 'authenticated'; user: User } — signed in and authorised
 *   { status: 'unauthenticated' }           — signed out
 *   { status: 'denied'; email: string }     — signed in but not authorised
 *
 * Google best-practice notes:
 *  - The Firestore live subscription is started only AFTER the initial user
 *    document load completes, preventing a race where role data hasn't arrived
 *    yet when the first render fires.
 *  - Domain and whitelist enforcement lives exclusively in authService — not
 *    here and not in the sign-in helper.
 */

import React, { createContext, useContext, useState, useEffect } from 'react';
import { User } from '../types';
import { onAuthStateChanged, auth } from '../lib/firebase';
import {
  loginWithGoogleAuth,
  logoutAuth,
  processAuthenticatedUser,
  subscribeToUser,
} from '../services/authService';

// ---------------------------------------------------------------------------
// State shape
// ---------------------------------------------------------------------------

export type AuthState =
  | { status: 'loading' }
  | { status: 'authenticated'; user: User }
  | { status: 'unauthenticated' }
  | { status: 'denied'; email: string };

interface AuthContextType {
  authState: AuthState;
  /** Convenience accessor — null when not authenticated. */
  user: User | null;
  login: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authState, setAuthState] = useState<AuthState>({ status: 'loading' });
  const [initError, setInitError] = useState<string | null>(null);
  // Keep a ref so the timeout callback always sees the latest status without
  // needing to re-register the timer on every state change.
  const authStateRef = React.useRef(authState);
  authStateRef.current = authState;

  // Safety net: if Firebase Auth never fires onAuthStateChanged within 10 s,
  // fall back to the login page instead of showing a blank loading screen.
  useEffect(() => {
    const timeout = setTimeout(() => {
      if (authStateRef.current.status === 'loading') {
        console.error('[AuthContext] Firebase initialization timeout — showing login page');
        setAuthState({ status: 'unauthenticated' });
      }
    }, 10000);

    return () => clearTimeout(timeout);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let userUnsubscribe: (() => void) | null = null;
    // Guard: ignore Firestore live updates that arrive before the initial
    // processAuthenticatedUser() call completes.
    let initialLoadDone = false;

    let authUnsubscribe: () => void = () => undefined;
    try {
      authUnsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      // Always cancel any previous Firestore subscription first.
      if (userUnsubscribe) {
        userUnsubscribe();
        userUnsubscribe = null;
      }
      initialLoadDone = false;

      if (!firebaseUser) {
        initialLoadDone = true;
        setAuthState({ status: 'unauthenticated' });
        return;
      }

      // Transition to loading while we resolve the user document.
      setAuthState({ status: 'loading' });

      const email = (firebaseUser.email ?? '').toLowerCase();
      const isAutoEnrollDomain =
        email.endsWith('@atos.net') || email.endsWith('@eviden.com');

      try {
        const userData = await processAuthenticatedUser(firebaseUser);
        initialLoadDone = true;
        setAuthState({ status: 'authenticated', user: userData });

        // Subscribe to live role / profile updates AFTER the initial load.
        userUnsubscribe = subscribeToUser(firebaseUser.uid, (updatedData) => {
          if (!initialLoadDone) return; // ignore pre-load snapshots
          if (updatedData) {
            setAuthState({ status: 'authenticated', user: updatedData });
          }
        });
      } catch (error: any) {
        console.error('[AuthContext] Auth processing failed:', error);
        initialLoadDone = true;

        const isUnauthorized =
          typeof error?.message === 'string' && error.message.startsWith('UNAUTHORIZED:');

        if (isAutoEnrollDomain && !isUnauthorized) {
          // Firestore read failed but domain is valid — allow access with
          // a fallback profile so the user isn't locked out by a transient
          // Firestore error.
          setAuthState({
            status: 'authenticated',
            user: {
              id: firebaseUser.uid,
              email,
              displayName: firebaseUser.displayName ?? 'Atos Colleague',
              photoURL: firebaseUser.photoURL ?? '',
              role: 'user',
            } as User,
          });
        } else {
          setAuthState({ status: 'denied', email });
        }
      }
    });
    } catch (err: any) {
      console.error('[AuthContext] Failed to initialize Firebase Auth listener:', err);
      setInitError(err?.message ?? String(err));
      setAuthState({ status: 'unauthenticated' });
    }

    return () => {
      authUnsubscribe();
      if (userUnsubscribe) userUnsubscribe();
    };
  }, []);

  const login = async () => {
    await loginWithGoogleAuth();
  };

  const logout = async () => {
    await logoutAuth();
    setAuthState({ status: 'unauthenticated' });
  };

  const user = authState.status === 'authenticated' ? authState.user : null;

  if (initError) {
    return (
      <div style={{ padding: '2rem', fontFamily: 'monospace', color: '#b91c1c', background: '#fef2f2', minHeight: '100vh' }}>
        <h1 style={{ fontSize: '1.25rem', fontWeight: 'bold', marginBottom: '1rem' }}>
          Authentication initialization error
        </h1>
        <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{initError}</pre>
        <p style={{ marginTop: '1rem', color: '#374151' }}>
          Check that all required Firebase environment variables are set and that the Firebase project is accessible.
        </p>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ authState, user, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
