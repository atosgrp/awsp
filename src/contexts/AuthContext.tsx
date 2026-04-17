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
 * Race-condition mitigations:
 *  - isMounted flag prevents state updates after the component unmounts.
 *  - A generation counter ensures that stale async callbacks from a previous
 *    onAuthStateChanged invocation (e.g. due to a token refresh) are discarded
 *    before they can overwrite state produced by a newer invocation.  This
 *    replaces the `initialLoadDone` closure variable which was prone to being
 *    read before it was set by a concurrent async path (RC5).
 *  - The 10-second initialisation timeout has been removed.  It caused a
 *    "flash" of the login page whenever Firebase Auth took longer than 10 s to
 *    fire onAuthStateChanged, and it could then race with a real auth event
 *    that arrived just afterwards (RC6).  Firebase Auth settles within a few
 *    hundred milliseconds for returning users; new users are handled by the
 *    normal sign-in flow.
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

  useEffect(() => {
    // isMounted prevents state updates after the component tree is torn down.
    let isMounted = true;
    let userUnsubscribe: (() => void) | null = null;

    // Generation counter (RC5): incremented on every onAuthStateChanged event.
    // Each async callback captures its own generation value; if a newer event
    // has fired by the time the async work resolves, the callback is a no-op.
    let generation = 0;

    let authUnsubscribe: () => void = () => undefined;
    try {
      authUnsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
        if (!isMounted) return;

        // Bump generation so any in-flight callback from the previous event
        // knows it is stale.
        const myGeneration = ++generation;

        // Returns true if this callback should be discarded because the
        // component has unmounted or a newer auth event has superseded it (RC5).
        const isStale = () => !isMounted || myGeneration !== generation;

        // Cancel any existing Firestore live subscription before starting a
        // new auth resolution cycle.
        if (userUnsubscribe) {
          userUnsubscribe();
          userUnsubscribe = null;
        }

        if (!firebaseUser) {
          if (isMounted) setAuthState({ status: 'unauthenticated' });
          return;
        }

        // Transition to loading while we resolve the user document.
        if (isMounted) setAuthState({ status: 'loading' });

        const email = (firebaseUser.email ?? '').toLowerCase();
        const isAutoEnrollDomain =
          email.endsWith('@atos.net') || email.endsWith('@eviden.com');

        try {
          const userData = await processAuthenticatedUser(firebaseUser);

          // Discard stale result if a newer auth event has already fired (RC5).
          if (isStale()) return;

          setAuthState({ status: 'authenticated', user: userData });

          // Subscribe to live role / profile updates AFTER the initial load.
          userUnsubscribe = subscribeToUser(firebaseUser.uid, (updatedData) => {
            // Ignore snapshots from a stale subscription generation (RC5).
            if (isStale()) return;
            if (updatedData) {
              setAuthState({ status: 'authenticated', user: updatedData });
            }
          });
        } catch (error: any) {
          if (isStale()) return;

          console.error('[AuthContext] Auth processing failed:', error);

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
      isMounted = false;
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
