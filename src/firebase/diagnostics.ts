import {
  auth,
  firebaseApp,
  firebaseAuthDomain,
  firebaseProjectId,
  verifyFirebaseInitialization,
  type FirebaseInitializationVerification,
} from './config';

export interface FirebaseAuthDiagnosticReport {
  ok: boolean;
  checkedAt: string;
  projectId: string;
  authDomain: string;
  currentHostname: string;
  maskedApiKey: string;
  maskedAppId: string;
  initialization: FirebaseInitializationVerification;
  remoteVerification: {
    status: 'verified' | 'error' | 'skipped';
    remoteProjectNumber: string | null;
    apiKeyMatchesAppIdProject: boolean | null;
    authorizedDomains: string[];
    authDomainMatchesAuthorizedDomains: boolean | null;
    currentHostnameMatchesAuthorizedDomains: boolean | null;
    errorMessage?: string;
  };
  errors: string[];
  warnings: string[];
  recommendations: string[];
}

const IP_ADDRESS_REGEX = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

function maskValue(value: string | undefined, head = 8, tail = 4): string {
  if (!value) return '(kosong)';
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}...${value.slice(-tail)}`;
}

function normalizeHostCandidate(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  try {
    if (trimmed.includes('://')) {
      return new URL(trimmed).hostname.toLowerCase();
    }
    return trimmed.split('/')[0].split(':')[0].toLowerCase();
  } catch {
    return trimmed.toLowerCase();
  }
}

/**
 * Evaluates whether a hostname matches Firebase Authentication's Authorized Domains list
 * using the same exact/subdomain & IP matching rules as the Firebase Auth SDK.
 */
export function matchAuthorizedDomain(
  hostname: string,
  authorizedDomains: string[]
): boolean {
  const normalizedHost = normalizeHostCandidate(hostname);
  if (!normalizedHost) return false;

  for (const rawEntry of authorizedDomains) {
    const expected = rawEntry.trim().toLowerCase();
    if (!expected || expected.startsWith('chrome-extension://')) continue;

    if (IP_ADDRESS_REGEX.test(expected)) {
      if (normalizedHost === expected) return true;
      continue;
    }

    const escaped = expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`^(.+\\.${escaped}|${escaped})$`, 'i');
    if (regex.test(normalizedHost)) {
      return true;
    }
  }

  return false;
}

/**
 * Verifies that Firebase Auth configuration (apiKey, appId, authDomain, projectId)
 * is cleanly loaded from environment variables or firebase-applet-config.json,
 * properly injected into the Firebase SDK instances without environment mismatch,
 * and checks whether authDomain and the current origin match Firebase Console's
 * Authorized Domains list.
 */
export async function diagnoseFirebaseAuthConfig(options?: {
  timeoutMs?: number;
}): Promise<FirebaseAuthDiagnosticReport> {
  const timeoutMs = options?.timeoutMs ?? 6000;
  const initialization = verifyFirebaseInitialization();

  const apiKey = firebaseApp.options.apiKey || '';
  const appId = firebaseApp.options.appId || '';
  const authDomain = auth.app.options.authDomain || firebaseAuthDomain || '';
  const currentHostname =
    typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : '';

  const errors: string[] = [...initialization.errors];
  const warnings: string[] = [...initialization.warnings];
  const recommendations: string[] = [];

  if (authDomain.includes('://') || authDomain.includes('/')) {
    errors.push(
      `Format authDomain tidak valid ("${authDomain}"). Gunakan hostname saja tanpa https:// atau path.`
    );
  }

  if (initialization.environmentStatus === 'mixed_sources') {
    recommendations.push(
      'Set seluruh variabel VITE_FIREBASE_* secara lengkap di environment deployment (Vercel) atau kosongkan semuanya agar membaca firebase-applet-config.json secara konsisten.'
    );
  }

  let remoteStatus: FirebaseAuthDiagnosticReport['remoteVerification']['status'] = 'skipped';
  let remoteProjectNumber: string | null = null;
  let apiKeyMatchesAppIdProject: boolean | null = null;
  let authorizedDomains: string[] = [];
  let authDomainMatchesAuthorizedDomains: boolean | null = null;
  let currentHostnameMatchesAuthorizedDomains: boolean | null = null;
  let remoteErrorMessage: string | undefined;

  if (initialization.apiKeyValid && initialization.apiKeyInjected && apiKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(
        `https://identitytoolkit.googleapis.com/v1/projects?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'GET',
          signal: controller.signal,
        }
      );

      const payload = (await response.json()) as {
        projectId?: string;
        authorizedDomains?: string[];
        error?: { message?: string };
      };

      if (!response.ok) {
        remoteStatus = 'error';
        remoteErrorMessage =
          payload.error?.message || `HTTP ${response.status} dari Identity Toolkit API`;
        errors.push(`Verifikasi API Key Firebase Auth gagal: ${remoteErrorMessage}`);
      } else {
        remoteStatus = 'verified';
        remoteProjectNumber = payload.projectId ? String(payload.projectId) : null;
        authorizedDomains = Array.isArray(payload.authorizedDomains)
          ? payload.authorizedDomains
          : [];

        const appIdMatch = appId.match(/^1:(\d+):web:/);
        const appIdProjectNumber = appIdMatch?.[1] ?? null;

        if (remoteProjectNumber && appIdProjectNumber) {
          apiKeyMatchesAppIdProject = remoteProjectNumber === appIdProjectNumber;
          if (!apiKeyMatchesAppIdProject) {
            errors.push(
              `Mismatch environment terdeteksi: apiKey terhubung ke proyek bernomor ${remoteProjectNumber}, sedangkan appId menunjuk ke proyek bernomor ${appIdProjectNumber}.`
            );
            recommendations.push(
              'Pastikan VITE_FIREBASE_API_KEY, VITE_FIREBASE_APP_ID, dan VITE_FIREBASE_PROJECT_ID berasal dari proyek Firebase yang sama.'
            );
          }
        }

        if (authDomain) {
          authDomainMatchesAuthorizedDomains = matchAuthorizedDomain(
            authDomain,
            authorizedDomains
          );
          if (!authDomainMatchesAuthorizedDomains) {
            errors.push(
              `authDomain ("${authDomain}") tidak ditemukan pada daftar Authorized Domains di Firebase Console untuk proyek ${firebaseProjectId || '(unknown)'}.`
            );
            recommendations.push(
              `Tambahkan "${normalizeHostCandidate(authDomain)}" ke Firebase Console > Authentication > Settings > Authorized domains, atau pastikan VITE_FIREBASE_AUTH_DOMAIN sesuai dengan proyek ${firebaseProjectId}.`
            );
          }
        }

        if (currentHostname) {
          currentHostnameMatchesAuthorizedDomains = matchAuthorizedDomain(
            currentHostname,
            authorizedDomains
          );
          if (!currentHostnameMatchesAuthorizedDomains) {
            errors.push(
              `Domain aplikasi saat ini ("${currentHostname}") belum terdaftar pada Authorized Domains di Firebase Console untuk proyek ${firebaseProjectId}.`
            );
            recommendations.push(
              `Buka Firebase Console proyek "${firebaseProjectId}" > Authentication > Settings > Authorized domains, lalu tambahkan "${currentHostname}" (tanpa https://).`
            );
          }
        }
      }
    } catch (err) {
      remoteStatus = 'error';
      remoteErrorMessage =
        err instanceof Error ? err.message : 'Gagal menghubungi server Firebase Auth';
      warnings.push(
        `Pemeriksaan jarak jauh Authorized Domains tidak dapat diselesaikan: ${remoteErrorMessage}`
      );
    } finally {
      clearTimeout(timer);
    }
  } else {
    remoteStatus = 'skipped';
    warnings.push(
      'Pemeriksaan Authorized Domains dilewati karena apiKey belum valid atau belum terinjeksi.'
    );
  }

  return {
    ok:
      errors.length === 0 &&
      initialization.valid &&
      (apiKeyMatchesAppIdProject ?? true) &&
      (authDomainMatchesAuthorizedDomains ?? true) &&
      (currentHostnameMatchesAuthorizedDomains ?? true),
    checkedAt: new Date().toISOString(),
    projectId: firebaseProjectId,
    authDomain,
    currentHostname,
    maskedApiKey: maskValue(apiKey, 8, 4),
    maskedAppId: maskValue(appId, 12, 6),
    initialization,
    remoteVerification: {
      status: remoteStatus,
      remoteProjectNumber,
      apiKeyMatchesAppIdProject,
      authorizedDomains,
      authDomainMatchesAuthorizedDomains,
      currentHostnameMatchesAuthorizedDomains,
      errorMessage: remoteErrorMessage,
    },
    errors,
    warnings,
    recommendations,
  };
}
