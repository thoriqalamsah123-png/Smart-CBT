import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer, type Firestore } from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import appletConfig from '../../firebase-applet-config.json';

const envConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || appletConfig.apiKey,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || appletConfig.authDomain,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || appletConfig.projectId,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || appletConfig.storageBucket,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || appletConfig.messagingSenderId,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || appletConfig.appId,
  firestoreDatabaseId: import.meta.env.VITE_FIREBASE_DATABASE_ID || appletConfig.firestoreDatabaseId,
};

export const isFirebaseConfigured = Boolean(
  envConfig.apiKey &&
    envConfig.projectId &&
    envConfig.projectId !== 'remixed-project-id' &&
    !envConfig.apiKey.includes('MY_')
);

export const firebaseApp: FirebaseApp = getApps().length
  ? getApps()[0]
  : initializeApp({
      apiKey: envConfig.apiKey,
      authDomain: envConfig.authDomain,
      projectId: envConfig.projectId,
      storageBucket: envConfig.storageBucket,
      messagingSenderId: envConfig.messagingSenderId,
      appId: envConfig.appId,
    });

export const db: Firestore = envConfig.firestoreDatabaseId
  ? getFirestore(firebaseApp, envConfig.firestoreDatabaseId)
  : getFirestore(firebaseApp);

export const auth: Auth = getAuth(firebaseApp);
export const storage: FirebaseStorage = getStorage(firebaseApp);
export const firebaseProjectId = envConfig.projectId;
export const firebaseDatabaseId = envConfig.firestoreDatabaseId || '(default)';

// Secondary app instance used strictly when Admins provision new Email/Password accounts
// without displacing the Admin's active Firebase Auth session.
export function getSecondaryAuth(): Auth {
  const existing = getApps().find((a) => a.name === 'secondary-provisioner');
  const secApp =
    existing ??
    initializeApp(
      {
        apiKey: envConfig.apiKey,
        authDomain: envConfig.authDomain,
        projectId: envConfig.projectId,
        storageBucket: envConfig.storageBucket,
        messagingSenderId: envConfig.messagingSenderId,
        appId: envConfig.appId,
      },
      'secondary-provisioner'
    );
  return getAuth(secApp);
}

export async function testFirestoreConnection(): Promise<{ online: boolean; error?: string }> {
  if (!isFirebaseConfigured) {
    return { online: false, error: 'Firebase belum dikonfigurasi.' };
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { online: true };
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return { online: false, error: 'Koneksi Firestore offline. Periksa konfigurasi Firebase Anda.' };
    }
    // Permission denied on test/connection confirms Firestore server is reachable.
    return { online: true };
  }
}
