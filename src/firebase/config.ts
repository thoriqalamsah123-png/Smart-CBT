import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer, type Firestore } from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import appletConfig from '../../firebase-applet-config.json';

export type FirebaseConfigSource = 'env' | 'config_file' | 'missing';

export interface FirebaseConfigFieldStatus {
  key: 'apiKey' | 'authDomain' | 'projectId' | 'storageBucket' | 'messagingSenderId' | 'appId' | 'firestoreDatabaseId';
  source: FirebaseConfigSource;
  present: boolean;
  injectedIntoApp: boolean;
  injectedIntoAuth: boolean;
}

export interface FirebaseInitializationVerification {
  valid: boolean;
  apiKeyValid: boolean;
  appIdValid: boolean;
  apiKeyInjected: boolean;
  appIdInjected: boolean;
  authDomainInjected: boolean;
  senderAppIdConsistent: boolean;
  environmentStatus: 'consistent_env' | 'consistent_config_file' | 'mixed_sources' | 'incomplete';
  fields: FirebaseConfigFieldStatus[];
  errors: string[];
  warnings: string[];
}

function readConfigField(
  envValue: string | undefined,
  fileValue: string | undefined
): { value: string; source: FirebaseConfigSource } {
  const envTrimmed = typeof envValue === 'string' ? envValue.trim() : '';
  if (envTrimmed) {
    return { value: envTrimmed, source: 'env' };
  }
  const fileTrimmed = typeof fileValue === 'string' ? fileValue.trim() : '';
  if (fileTrimmed) {
    return { value: fileTrimmed, source: 'config_file' };
  }
  return { value: '', source: 'missing' };
}

const resolvedFields = {
  apiKey: readConfigField(import.meta.env.VITE_FIREBASE_API_KEY, appletConfig.apiKey),
  authDomain: readConfigField(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN, appletConfig.authDomain),
  projectId: readConfigField(import.meta.env.VITE_FIREBASE_PROJECT_ID, appletConfig.projectId),
  storageBucket: readConfigField(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET, appletConfig.storageBucket),
  messagingSenderId: readConfigField(
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appletConfig.messagingSenderId
  ),
  appId: readConfigField(import.meta.env.VITE_FIREBASE_APP_ID, appletConfig.appId),
  firestoreDatabaseId: readConfigField(
    import.meta.env.VITE_FIREBASE_DATABASE_ID,
    appletConfig.firestoreDatabaseId
  ),
};

const envConfig = {
  apiKey: resolvedFields.apiKey.value,
  authDomain: resolvedFields.authDomain.value,
  projectId: resolvedFields.projectId.value,
  storageBucket: resolvedFields.storageBucket.value,
  messagingSenderId: resolvedFields.messagingSenderId.value,
  appId: resolvedFields.appId.value,
  firestoreDatabaseId: resolvedFields.firestoreDatabaseId.value,
};

export const isFirebaseConfigured = Boolean(
  envConfig.apiKey &&
    envConfig.appId &&
    envConfig.projectId &&
    envConfig.projectId !== 'remixed-project-id' &&
    !envConfig.apiKey.includes('MY_') &&
    !envConfig.appId.includes('MY_')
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
export const firebaseAuthDomain = envConfig.authDomain;
export const firebaseDatabaseId = envConfig.firestoreDatabaseId || '(default)';

const FIREBASE_API_KEY_REGEX = /^AIza[0-9A-Za-z_-]{20,}$/;
const FIREBASE_WEB_APP_ID_REGEX = /^1:(\d+):web:[0-9a-zA-Z]+$/;

export function verifyFirebaseInitialization(): FirebaseInitializationVerification {
  const errors: string[] = [];
  const warnings: string[] = [];

  const appOptions = firebaseApp.options;
  const authAppOptions = auth.app.options;

  const apiKeyPresent = Boolean(envConfig.apiKey) && !envConfig.apiKey.includes('MY_');
  const apiKeyFormatValid = apiKeyPresent && FIREBASE_API_KEY_REGEX.test(envConfig.apiKey);
  const apiKeyInjectedIntoApp = Boolean(appOptions.apiKey) && appOptions.apiKey === envConfig.apiKey;
  const apiKeyInjectedIntoAuth = Boolean(authAppOptions.apiKey) && authAppOptions.apiKey === envConfig.apiKey;
  const apiKeyInjected = apiKeyInjectedIntoApp && apiKeyInjectedIntoAuth;

  if (!apiKeyPresent) {
    errors.push('Firebase apiKey belum tersedia atau masih menggunakan nilai placeholder.');
  } else if (!apiKeyFormatValid) {
    errors.push('Format Firebase apiKey tidak valid (diharapkan diawali dengan "AIza...").');
  }
  if (apiKeyPresent && !apiKeyInjected) {
    errors.push('Firebase apiKey tidak terinjeksi dengan benar ke instance firebaseApp atau Auth.');
  }

  const appIdPresent = Boolean(envConfig.appId) && !envConfig.appId.includes('MY_');
  const appIdMatch = envConfig.appId.match(FIREBASE_WEB_APP_ID_REGEX);
  const appIdFormatValid = Boolean(appIdMatch);
  const appIdInjectedIntoApp = Boolean(appOptions.appId) && appOptions.appId === envConfig.appId;
  const appIdInjectedIntoAuth = Boolean(authAppOptions.appId) && authAppOptions.appId === envConfig.appId;
  const appIdInjected = appIdInjectedIntoApp && appIdInjectedIntoAuth;

  if (!appIdPresent) {
    errors.push('Firebase appId belum tersedia atau masih menggunakan nilai placeholder.');
  } else if (!appIdFormatValid) {
    errors.push('Format Firebase appId tidak valid (diharapkan format "1:<projectNumber>:web:<id>").');
  }
  if (appIdPresent && !appIdInjected) {
    errors.push('Firebase appId tidak terinjeksi dengan benar ke instance firebaseApp atau Auth.');
  }

  const appIdProjectNumber = appIdMatch?.[1] ?? null;
  const senderAppIdConsistent =
    !envConfig.messagingSenderId ||
    !appIdProjectNumber ||
    envConfig.messagingSenderId === appIdProjectNumber;

  if (!senderAppIdConsistent) {
    errors.push(
      `Terdeteksi mismatch environment: project number pada appId (${appIdProjectNumber}) tidak cocok dengan messagingSenderId (${envConfig.messagingSenderId}).`
    );
  }

  const authDomainInjected =
    Boolean(envConfig.authDomain) &&
    appOptions.authDomain === envConfig.authDomain &&
    authAppOptions.authDomain === envConfig.authDomain;

  if (!envConfig.authDomain) {
    errors.push('Firebase authDomain belum dikonfigurasi.');
  } else if (!authDomainInjected) {
    errors.push('Firebase authDomain tidak cocok pada instance firebaseApp/Auth.');
  }

  if (!envConfig.projectId || envConfig.projectId === 'remixed-project-id') {
    errors.push('Firebase projectId belum dikonfigurasi atau masih placeholder.');
  }

  const coreKeys: Array<keyof typeof resolvedFields> = ['apiKey', 'appId', 'authDomain', 'projectId'];
  const coreSources = new Set(coreKeys.map((k) => resolvedFields[k].source));
  let environmentStatus: FirebaseInitializationVerification['environmentStatus'];
  if (coreSources.has('missing')) {
    environmentStatus = 'incomplete';
  } else if (coreSources.size > 1) {
    environmentStatus = 'mixed_sources';
    const envKeys = coreKeys.filter((k) => resolvedFields[k].source === 'env');
    const fileKeys = coreKeys.filter((k) => resolvedFields[k].source === 'config_file');
    warnings.push(
      `Sumber konfigurasi Firebase tercampur antara environment variables (${envKeys.join(', ')}) dan firebase-applet-config.json (${fileKeys.join(', ')}). Pastikan semua variabel VITE_FIREBASE_* diset lengkap saat deployment agar tidak terjadi mismatch antar environment.`
    );
  } else if (coreSources.has('env')) {
    environmentStatus = 'consistent_env';
  } else {
    environmentStatus = 'consistent_config_file';
  }

  const allKeys: Array<FirebaseConfigFieldStatus['key']> = [
    'apiKey',
    'authDomain',
    'projectId',
    'storageBucket',
    'messagingSenderId',
    'appId',
    'firestoreDatabaseId',
  ];

  const fields: FirebaseConfigFieldStatus[] = allKeys.map((key) => {
    const val = envConfig[key];
    const appOptVal =
      key === 'firestoreDatabaseId'
        ? envConfig.firestoreDatabaseId
        : (appOptions[key as keyof typeof appOptions] as string | undefined);
    const authOptVal =
      key === 'firestoreDatabaseId'
        ? envConfig.firestoreDatabaseId
        : (authAppOptions[key as keyof typeof authAppOptions] as string | undefined);
    return {
      key,
      source: resolvedFields[key].source,
      present: Boolean(val),
      injectedIntoApp: Boolean(val) && appOptVal === val,
      injectedIntoAuth: Boolean(val) && authOptVal === val,
    };
  });

  return {
    valid:
      errors.length === 0 &&
      apiKeyFormatValid &&
      appIdFormatValid &&
      apiKeyInjected &&
      appIdInjected &&
      authDomainInjected &&
      senderAppIdConsistent,
    apiKeyValid: apiKeyFormatValid,
    appIdValid: appIdFormatValid,
    apiKeyInjected,
    appIdInjected,
    authDomainInjected,
    senderAppIdConsistent,
    environmentStatus,
    fields,
    errors,
    warnings,
  };
}

export const firebaseInitVerification = verifyFirebaseInitialization();

if (!firebaseInitVerification.valid) {
  console.error('[Firebase Init Verification Failed]', firebaseInitVerification.errors, {
    environmentStatus: firebaseInitVerification.environmentStatus,
  });
} else if (firebaseInitVerification.warnings.length > 0) {
  console.warn('[Firebase Init Verification Warning]', firebaseInitVerification.warnings);
}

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
