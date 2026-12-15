import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile as updateFirebaseAuthProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, isFirebaseConfigured, testFirestoreConnection } from '../firebase/config';
import { OperationType, handleFirestoreError } from '../firebase/errors';
import type { PendingUserInvite, UserProfile, UserRole } from '../types';
import { normalizeLookupId } from '../utils/crypto';

const SUPER_ADMIN_EMAIL = 'thoriqalamsah123@gmail.com';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  firestoreOnline: boolean;
  accountInactiveError: string | null;
  loginWithGoogle: () => Promise<void>;
  loginWithIdentifier: (identifier: string, password: string) => Promise<void>;
  registerStudent: (payload: {
    displayName: string;
    email: string;
    password: string;
    username?: string;
    nisNisn?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  changeUserPassword: (newPassword: string) => Promise<void>;
  hasRole: (roles: UserRole[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [firestoreOnline, setFirestoreOnline] = useState(true);
  const [accountInactiveError, setAccountInactiveError] = useState<string | null>(null);

  useEffect(() => {
    testFirestoreConnection().then((res) => setFirestoreOnline(res.online));
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setAuthReady(true);
      return;
    }

    let profileUnsub: (() => void) | null = null;

    const authUnsub = onAuthStateChanged(auth, async (user) => {
      if (profileUnsub) {
        profileUnsub();
        profileUnsub = null;
      }

      setFirebaseUser(user);
      setAccountInactiveError(null);

      if (!user) {
        setProfile(null);
        setAuthReady(true);
        return;
      }

      const userRef = doc(db, 'users', user.uid);
      try {
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          const isOwnerAdmin =
            user.email?.toLowerCase() === SUPER_ADMIN_EMAIL && user.emailVerified;

          let matchedInviteId: string | null = null;
          let matchedInvite: PendingUserInvite | null = null;

          if (user.email && user.emailVerified) {
            try {
              const inviteSnap = await getDocs(
                query(
                  collection(db, 'pending_users'),
                  where('email', '==', user.email.toLowerCase()),
                  limit(5)
                )
              );
              const pendingDoc = inviteSnap.docs.find(
                (d) => (d.data() as PendingUserInvite).status === 'pending'
              );
              if (pendingDoc) {
                matchedInviteId = pendingDoc.id;
                matchedInvite = {
                  id: pendingDoc.id,
                  ...(pendingDoc.data() as Omit<PendingUserInvite, 'id'>),
                };
              }
            } catch (inviteErr) {
              console.warn('Pending invite lookup skipped:', inviteErr);
            }
          }

          const rawProfile: Record<string, unknown> = {
            uid: user.uid,
            email: user.email?.toLowerCase() || `${user.uid}@smartcbt.local`,
            displayName:
              matchedInvite?.displayName ||
              user.displayName ||
              user.email?.split('@')[0] ||
              'Pengguna Baru',
            username: matchedInvite?.username || undefined,
            nisNisn: matchedInvite?.nisNisn || undefined,
            role: isOwnerAdmin ? 'super_admin' : matchedInvite?.role || 'peserta',
            status: 'active',
            classId: matchedInvite?.classId || undefined,
            className: matchedInvite?.className || undefined,
            batchYear: matchedInvite?.batchYear || undefined,
            major: matchedInvite?.major || undefined,
            phone: matchedInvite?.phone || undefined,
            photoUrl: user.photoURL || '',
            inviteId: matchedInviteId || undefined,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            createdBy: user.uid,
          };

          const cleanInitialProfile = Object.fromEntries(
            Object.entries(rawProfile).filter(([, v]) => v !== undefined)
          );

          if (matchedInviteId && matchedInvite) {
            const batch = writeBatch(db);
            batch.set(userRef, cleanInitialProfile);
            batch.update(doc(db, 'pending_users', matchedInviteId), {
              status: 'claimed',
              claimedUid: user.uid,
              claimedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            if (matchedInvite.username?.trim()) {
              const uKey = normalizeLookupId(matchedInvite.username, 'username');
              batch.set(doc(db, 'account_lookup', uKey), {
                uid: user.uid,
                email: user.email?.toLowerCase() || '',
                identifier: matchedInvite.username.trim().toLowerCase(),
                identifierType: 'username',
                active: true,
                updatedAt: serverTimestamp(),
              });
            }
            if (matchedInvite.nisNisn?.trim()) {
              const nKey = normalizeLookupId(matchedInvite.nisNisn, 'nisn');
              batch.set(doc(db, 'account_lookup', nKey), {
                uid: user.uid,
                email: user.email?.toLowerCase() || '',
                identifier: matchedInvite.nisNisn.trim(),
                identifierType: 'nisn',
                active: true,
                updatedAt: serverTimestamp(),
              });
            }
            await batch.commit();
          } else {
            await setDoc(userRef, cleanInitialProfile);
          }
        }
      } catch (err) {
        console.error('Error initializing user profile:', err);
      }

      profileUnsub = onSnapshot(
        userRef,
        (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data() as UserProfile;
            if (data.status === 'inactive') {
              setAccountInactiveError('Akun Anda sedang dinonaktifkan oleh Administrator. Hubungi pengelola ujian.');
              setProfile(null);
            } else {
              setAccountInactiveError(null);
              setProfile(data);
            }
          } else {
            setProfile(null);
          }
          setAuthReady(true);
        },
        (error) => {
          setAuthReady(true);
          handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
        }
      );
    });

    return () => {
      authUnsub();
      if (profileUnsub) profileUnsub();
    };
  }, []);

  const loginWithGoogle = async () => {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await signInWithPopup(auth, provider);
  };

  const loginWithIdentifier = async (identifier: string, password: string) => {
    const trimmed = identifier.trim();
    let targetEmail = trimmed;

    if (!trimmed.includes('@')) {
      // Check NIS/NISN first, then username
      const nisKey = normalizeLookupId(trimmed, 'nisn');
      const usrKey = normalizeLookupId(trimmed, 'username');
      let resolvedEmail: string | null = null;

      const nisSnap = await getDoc(doc(db, 'account_lookup', nisKey));
      if (nisSnap.exists() && nisSnap.data().active) {
        resolvedEmail = nisSnap.data().email as string;
      } else {
        const usrSnap = await getDoc(doc(db, 'account_lookup', usrKey));
        if (usrSnap.exists() && usrSnap.data().active) {
          resolvedEmail = usrSnap.data().email as string;
        }
      }

      if (!resolvedEmail) {
        throw new Error('Username atau NIS/NISN tidak ditemukan atau akun tidak aktif.');
      }
      targetEmail = resolvedEmail;
    }

    await signInWithEmailAndPassword(auth, targetEmail, password);
  };

  const registerStudent = async (payload: {
    displayName: string;
    email: string;
    password: string;
    username?: string;
    nisNisn?: string;
  }) => {
    const cred = await createUserWithEmailAndPassword(auth, payload.email.trim(), payload.password);
    await updateFirebaseAuthProfile(cred.user, { displayName: payload.displayName.trim() });

    const newProfile: UserProfile = {
      uid: cred.user.uid,
      email: payload.email.trim().toLowerCase(),
      displayName: payload.displayName.trim(),
      username: payload.username?.trim() || undefined,
      nisNisn: payload.nisNisn?.trim() || undefined,
      role: 'peserta',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      createdBy: cred.user.uid,
    };

    // Remove undefined keys for strict Firestore validation
    const cleanProfile = Object.fromEntries(
      Object.entries(newProfile).filter(([, v]) => v !== undefined)
    );

    await setDoc(doc(db, 'users', cred.user.uid), cleanProfile);

    if (payload.username?.trim()) {
      const key = normalizeLookupId(payload.username, 'username');
      await setDoc(doc(db, 'account_lookup', key), {
        uid: cred.user.uid,
        email: payload.email.trim().toLowerCase(),
        identifier: payload.username.trim().toLowerCase(),
        identifierType: 'username',
        active: true,
        updatedAt: serverTimestamp(),
      });
    }

    if (payload.nisNisn?.trim()) {
      const key = normalizeLookupId(payload.nisNisn, 'nisn');
      await setDoc(doc(db, 'account_lookup', key), {
        uid: cred.user.uid,
        email: payload.email.trim().toLowerCase(),
        identifier: payload.nisNisn.trim(),
        identifierType: 'nisn',
        active: true,
        updatedAt: serverTimestamp(),
      });
    }
  };

  const logout = async () => {
    await signOut(auth);
    setProfile(null);
  };

  const resetPassword = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const changeUserPassword = async (newPassword: string) => {
    if (!auth.currentUser) throw new Error('Sesi login tidak ditemukan.');
    await updatePassword(auth.currentUser, newPassword);
  };

  const hasRole = (roles: UserRole[]) => {
    if (!profile) return false;
    return roles.includes(profile.role);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        authReady,
        firestoreOnline,
        accountInactiveError,
        loginWithGoogle,
        loginWithIdentifier,
        registerStudent,
        logout,
        resetPassword,
        changeUserPassword,
        hasRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
