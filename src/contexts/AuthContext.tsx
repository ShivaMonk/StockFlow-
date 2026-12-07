import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import { nowUtcIso } from '../lib/format';
import type { UserProfile, UserRole } from '../types/inventory';

const BOOTSTRAPPED_ADMIN_EMAIL = 'patelbiren131095@gmail.com';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  authError: string | null;
  signingIn: boolean;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  triggerPasswordReset: (email: string) => Promise<void>;
  getIdToken: () => Promise<string | null>;
  isAdmin: boolean;
  canManage: boolean;
  canOperate: boolean;
  isAccounts: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError(null);

      if (!user) {
        setProfile(null);
        setAuthReady(true);
        return;
      }

      try {
        const userRef = doc(db, 'users', user.uid);
        const snap = await getDoc(userRef);
        const ts = nowUtcIso();

        if (!snap.exists()) {
          const isBootAdmin =
            user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() &&
            user.emailVerified;
          const initialRole: UserRole = isBootAdmin ? 'Administrator' : 'Warehouse Staff';
          const newProfile = {
            uid: user.uid,
            email: (user.email || '').toLowerCase(),
            displayName: (user.displayName || user.email?.split('@')[0] || 'Team Member').slice(0, 120),
            role: initialRole,
            status: 'active' as const,
            createdAt: ts,
            updatedAt: ts,
            lastLoginAt: ts,
          };
          await setDoc(userRef, newProfile);
          setProfile({ id: user.uid, ...newProfile });
        } else {
          const data = snap.data() as Omit<UserProfile, 'id'>;
          if (data.status === 'active') {
            await updateDoc(userRef, {
              lastLoginAt: ts,
              updatedAt: ts,
            });
          }
          setProfile({ id: snap.id, ...data, lastLoginAt: ts });
        }
      } catch (err) {
        setAuthError(
          err instanceof Error ? err.message : 'Unable to load user profile from Firestore.'
        );
        handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, []);

  const signInWithGoogle = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const logout = async () => {
    await signOut(auth);
    setProfile(null);
  };

  const triggerPasswordReset = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const getIdToken = async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  };

  const role = profile?.role;
  const isActive = profile?.status === 'active';
  const isAdmin = Boolean(isActive && role === 'Administrator');
  const canManage = Boolean(isActive && (role === 'Administrator' || role === 'Warehouse Manager'));
  const canOperate = Boolean(
    isActive && (role === 'Administrator' || role === 'Warehouse Manager' || role === 'Warehouse Staff')
  );
  const isAccounts = Boolean(isActive && role === 'Accounts');

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        authReady,
        authError,
        signingIn,
        signInWithGoogle,
        logout,
        triggerPasswordReset,
        getIdToken,
        isAdmin,
        canManage,
        canOperate,
        isAccounts,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
