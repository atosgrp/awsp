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
    let redirectCheckPromise: Promise<void>;

    const checkRedirect = async () => {
      try {
        setIsAuthorizing(true);
        const redirectUser = await demoService.handleLoginRedirect();
        if (redirectUser) {
          setUser(redirectUser);
        }
      } catch (error: any) {
        console.error('Redirect check failed:', error);
      } finally {
        setIsAuthorizing(false);
        setLoading(false);
      }
    };

    redirectCheckPromise = checkRedirect();

    const authUnsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      // Wait for redirect check to finish before processing auth state changes
      await redirectCheckPromise;
      
      setIsAuthorizing(true);
      
      if (firebaseUser) {
        try {
          // Process the user to ensure they are authorized
          const userData = await demoService.processAuthenticatedUser(firebaseUser);
          setUser(userData);
          
          // Subscribe to user document changes
          if (userUnsubscribe) userUnsubscribe();
          userUnsubscribe = demoService.subscribeToUser(firebaseUser.uid, (updatedData) => {
            if (updatedData) {
              setUser(updatedData);
            }
          });
        } catch (error: any) {
          console.error('Auth State Changed: Authorization failed:', error);
          if (error.message.includes('UNAUTHORIZED')) {
            setAccessDenied({ email: firebaseUser.email || '' });
          }
          setUser(null);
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

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
