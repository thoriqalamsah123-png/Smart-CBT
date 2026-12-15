import { auth } from './config';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isOperationNotAllowedError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return (
    code.includes('auth/operation-not-allowed') ||
    msg.includes('auth/operation-not-allowed') ||
    msg.includes('OPERATION_NOT_ALLOWED')
  );
}

export function formatFirebaseAuthError(error: unknown, projectId?: string): string | null {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const combined = `${code} ${raw}`;

  if (
    combined.includes('auth/operation-not-allowed') ||
    combined.includes('OPERATION_NOT_ALLOWED')
  ) {
    const projectLabel = projectId ? ` pada proyek "${projectId}"` : '';
    return `Provider login Email/Password belum diaktifkan di Firebase Console${projectLabel}. Aktifkan menu Authentication > Sign-in method > Email/Password, atau gunakan mode Pra-Registrasi Akun Google.`;
  }
  if (combined.includes('auth/email-already-in-use')) {
    return 'Email tersebut sudah terdaftar pada Firebase Authentication.';
  }
  if (combined.includes('auth/invalid-email')) {
    return 'Format alamat email tidak valid.';
  }
  if (combined.includes('auth/weak-password')) {
    return 'Kata sandi terlalu lemah. Gunakan minimal 6 karakter kombinasi huruf dan angka.';
  }
  if (combined.includes('auth/unauthorized-domain')) {
    return 'Domain aplikasi saat ini belum terdaftar pada Authorized domains di Firebase Console.';
  }
  if (
    combined.includes('auth/user-not-found') ||
    combined.includes('auth/wrong-password') ||
    combined.includes('auth/invalid-credential')
  ) {
    return 'Email/NISN atau kata sandi tidak sesuai.';
  }
  if (combined.includes('auth/too-many-requests')) {
    return 'Terlalu banyak percobaan login. Silakan tunggu beberapa menit lalu coba lagi.';
  }
  return null;
}

export function formatFirestoreErrorMessage(error: unknown, projectId?: string): string {
  const authFriendly = formatFirebaseAuthError(error, projectId);
  if (authFriendly) return authFriendly;

  const raw = error instanceof Error ? error.message : String(error ?? '');
  if (!raw) return 'Terjadi kesalahan saat mengakses database.';
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed.error === 'string') {
      const target = parsed.path ? ` (${parsed.path})` : '';
      return `${parsed.error}${target}`;
    }
  } catch {
    // Plain error message
  }
  return raw;
}
