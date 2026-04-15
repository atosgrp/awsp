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

    // 1. Handle the return-trip from Google Login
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

    // 2. Monitor the real-time Auth State
    const authUnsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      // Ensure we don't conflict with the redirect check above
      await redirectCheckPromise;
      
      setIsAuthorizing(true);
      
      if (firebaseUser) {
        const email = firebaseUser.email || '';
        // Identify if this is an internal corporate user
        const isAutoEnrollDomain = email.endsWith('@atos.net') || email.endsWith('@eviden.com');

        try {
          // Attempt standard authorization (checks the Firestore whitelist)
          const userData = await demoService.processAuthenticatedUser(firebaseUser);
          setUser(userData);
          
          // Subscribe to real-time updates for this user
          if (userUnsubscribe) userUnsubscribe();
          userUnsubscribe = demoService.subscribeToUser(firebaseUser.uid, (updatedData) => {
            if (updatedData) {
              setUser(updatedData);
            }
          });

          // Reset access denied state if they were previously blocked
          setAccessDenied(null);

        } catch (error: any) {
          console.error('Auth Authorization check failed:', error);

          // --- AUTO-ENROLL LOGIC ---
          // If the whitelist check fails but they are Atos/Eviden, we force a "Pass"
          if (isAutoEnrollDomain) {
            console.log('Auto-enrolling internal domain user:', email);
            setUser({
              uid: firebaseUser.uid,
              email: email,
              displayName: firebaseUser.displayName || 'Atos Colleague',
              photoURL: firebaseUser.photoURL || '',
              role: 'user' // Grant standard user permissions
            } as User);
            setAccessDenied(null);
          } else {
            // If they aren't on the list AND aren't Atos/Eviden, show the "Access Denied" screen
            setAccessDenied({ email: firebaseUser.email || '' });
            setUser(null);
          }
        }
      } else {
        // Clear everything if the user logs out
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
