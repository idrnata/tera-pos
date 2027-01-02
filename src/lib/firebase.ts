import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  initializeFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const envAuthDomain = import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN as string | undefined;
const app = initializeApp({
  ...firebaseConfig,
  authDomain: envAuthDomain?.trim() || firebaseConfig.authDomain,
});

// CRITICAL: Pass firestoreDatabaseId explicitly for Enterprise Edition provisioned DB.
// Force long polling so Firestore stays reachable inside sandboxed iframes, Safari iOS, and proxies.
export const db = initializeFirestore(
  app,
  {
    experimentalForceLongPolling: true,
    experimentalLongPollingOptions: { timeoutSeconds: 20 },
    ignoreUndefinedProperties: true,
  },
  firebaseConfig.firestoreDatabaseId
);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFirestoreErrorMessage(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : String(error || '');
  let detail = raw;
  try {
    const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed.error === 'string') {
      detail = parsed.error;
    }
  } catch {
    // not JSON
  }
  const lower = detail.toLowerCase();
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return 'Akses ditolak oleh aturan Firestore (permission-denied). Pastikan firestore.rules terbaru sudah di-deploy dan peran akun diizinkan.';
  }
  if (lower.includes('unauthenticated')) {
    return 'Sesi login sudah berakhir. Silakan keluar lalu masuk kembali.';
  }
  if (lower.includes('unavailable') || lower.includes('client is offline') || lower.includes('could not reach')) {
    return 'Koneksi ke database terputus sementara. Periksa internet lalu coba lagi.';
  }
  if (lower.includes('invalid-argument') || lower.includes('failed-precondition')) {
    return `${fallback} Data tidak sesuai aturan database.`;
  }
  return fallback;
}

export function isOfflineOrUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  return (
    code === 'unavailable' ||
    msg.includes('the client is offline') ||
    msg.includes('could not reach cloud firestore')
  );
}

export async function withFirestoreRetry<T>(
  op: () => Promise<T>,
  retries = 2,
  baseDelayMs = 900
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await op();
    } catch (err) {
      lastError = err;
      if (
        attempt === retries ||
        !isOfflineOrUnavailable(err) ||
        (typeof navigator !== 'undefined' && !navigator.onLine)
      ) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * (attempt + 1)));
    }
  }
  throw lastError;
}

let connectionTested = false;
export async function testConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  // Brief settle delay avoids racing the initial Auth/WebChannel bootstrap inside sandboxed iframes.
  await new Promise((resolve) => setTimeout(resolve, 1500));
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      return;
    } catch (error) {
      if (!isOfflineOrUnavailable(error)) {
        // permission-denied or similar confirms backend is reachable
        return;
      }
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      } else {
        console.warn(
          'Firestore sedang tidak dapat dijangkau sementara. Pastikan koneksi internet stabil dan konfigurasi Firebase aktif.'
        );
      }
    }
  }
}
