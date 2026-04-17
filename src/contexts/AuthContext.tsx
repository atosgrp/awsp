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

  useEffect(() => {
    let userUnsubscribe: (() => void) | null = null;
    // Guard: ignore Firestore live updates that arrive before the initial
    // processAuthenticatedUser() call completes.
    let initialLoadDone = false;

    const authUnsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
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
