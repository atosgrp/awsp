import React, { createContext, useContext, useState, useEffect } from 'react';
import { User } from '../types';
import { onAuthStateChanged, auth } from '../lib/firebase';
import { demoService } from '../services/demoService';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  isAuthorizing: boolean;
  accessDenied: { email: string } | null;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  setAccessDenied: (val: { email: string } | null) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAuthorizing, setIsAuthorizing] = useState(true);
  const [accessDenied, setAccessDenied] = useState<{ email: string } | null>(null);

  useEffect(() => {
    let userUnsubscribe: (() => void) | null = null;

    const authUnsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setIsAuthorizing(true);
      
      if (firebaseUser) {
        const email = (firebaseUser.email || '').toLowerCase();
        const isAutoEnrollDomain = email.endsWith('@atos.net') || email.endsWith('@eviden.com');

        try {
          const userData = await demoService.processAuthenticatedUser(firebaseUser);
          setUser(userData);
          
          if (userUnsubscribe) userUnsubscribe();
          userUnsubscribe = demoService.subscribeToUser(firebaseUser.uid, (updatedData) => {
            if (updatedData) {
              setUser(updatedData);
            }
          });
          setAccessDenied(null);
        } catch (error: any) {
          console.error('Auth processing failed:', error);
          
          // processAuthenticatedUser explicitly signs the user out and throws an
          // UNAUTHORIZED error when the account is rejected. In that case we must
          // NOT attempt auto-enroll — the sign-out will trigger a second
          // onAuthStateChanged(null) that clears the user anyway.
          const isUnauthorized = typeof error?.message === 'string' && error.message.startsWith('UNAUTHORIZED:');

          if (isAutoEnrollDomain && !isUnauthorized) {
            // Firestore read failed but domain is valid — allow access with basic profile.
            setUser({
              id: firebaseUser.uid,
              email: email,
              displayName: firebaseUser.displayName || 'Atos Colleague',
              photoURL: firebaseUser.photoURL || '',
              role: 'user'
            } as User);
            setAccessDenied(null);
          } else {
            setAccessDenied({ email });
            setUser(null);
          }
        }
      } else {
        if (userUnsubscribe) userUnsubscribe();
        userUnsubscribe = null;
        setUser(null);
      }
      
      setIsAuthorizing(false);
      setLoading(false);
    });

    return () => {
      authUnsubscribe();
      if (userUnsubscribe) userUnsubscribe();
    };
  }, []);

  const login = async () => {
    await demoService.loginWithGoogle();
  };

  const logout = async () => {
    await demoService.logout();
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, isAuthorizing, accessDenied, login, logout, setAccessDenied }}>
      {children}
    </AuthContext.Provider>
  );
}

// THE MISSING PIECE FROM LAST TIME:
export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
