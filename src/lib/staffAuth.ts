import { deleteApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  inMemoryPersistence,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth } from './firebase';

const STAFF_EMAIL_SUFFIX = '@staff.tera.internal';
const PROVISIONER_APP_NAME = 'tera-staff-provisioner';

export function normalizeBusinessCode(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return cleaned.replace(/-+$/g, '');
}

export function isValidBusinessCode(code: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/.test(code);
}

export function deriveDefaultBusinessCode(name: string, businessId: string): string {
  const slug = normalizeBusinessCode(name).slice(0, 18) || 'toko';
  const suffixRaw = businessId.replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(-4) || '0001';
  const candidate = normalizeBusinessCode(`${slug}-${suffixRaw}`);
  if (isValidBusinessCode(candidate)) return candidate;
  return `tera-${suffixRaw}`.padEnd(6, '0');
}

export function normalizeStaffUsername(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]+/g, '')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 32);
}

export function isValidStaffUsername(username: string): boolean {
  return /^[a-z0-9._-]{3,32}$/.test(username);
}

export function buildStaffSyntheticEmail(username: string, businessCode: string): string {
  const cleanUser = normalizeStaffUsername(username);
  const cleanCode = normalizeBusinessCode(businessCode);
  return `${cleanUser}.${cleanCode}${STAFF_EMAIL_SUFFIX}`;
}

export function isStaffSyntheticEmail(email?: string | null): boolean {
  return Boolean(email && email.toLowerCase().endsWith(STAFF_EMAIL_SUFFIX));
}

function getErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  return '';
}

export function mapStaffAuthError(err: unknown, mode: 'create' | 'login'): string {
  const code = getErrorCode(err);
  if (code === 'auth/operation-not-allowed') {
    return 'Login User ID & Password belum diaktifkan di Firebase Console (Authentication > Sign-in method > Email/Password).';
  }
  if (code === 'auth/weak-password') {
    return 'Password minimal 6 karakter.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'User ID ini pernah dipakai dengan password berbeda. Gunakan User ID lain.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return mode === 'create'
      ? 'User ID ini sudah ada dengan password berbeda. Gunakan User ID lain.'
      : 'Kode Toko, User ID, atau Password salah.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Terlalu banyak percobaan login. Tunggu sebentar lalu coba lagi.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Koneksi internet bermasalah saat menghubungi server autentikasi.';
  }
  return err instanceof Error ? err.message : 'Gagal memproses akun tim.';
}

async function getSecondaryApp(): Promise<FirebaseApp> {
  const existing = getApps().find((a) => a.name === PROVISIONER_APP_NAME);
  if (existing) return existing;
  const envAuthDomain = import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN as string | undefined;
  return initializeApp(
    {
      ...firebaseConfig,
      authDomain: envAuthDomain?.trim() || firebaseConfig.authDomain,
    },
    PROVISIONER_APP_NAME
  );
}

/**
 * Provisions a Firebase Auth Email/Password user on an isolated secondary app instance
 * with inMemoryPersistence so the currently signed-in Owner session is never disturbed.
 */
export async function provisionStaffAuthAccount(params: {
  businessCode: string;
  username: string;
  password: string;
  displayName: string;
}): Promise<{ authUid: string; syntheticEmail: string }> {
  const cleanCode = normalizeBusinessCode(params.businessCode);
  const cleanUser = normalizeStaffUsername(params.username);
  if (!isValidBusinessCode(cleanCode)) {
    throw new Error('Kode Toko harus 3–32 karakter (huruf kecil, angka, atau tanda hubung).');
  }
  if (!isValidStaffUsername(cleanUser)) {
    throw new Error('User ID harus 3–32 karakter (huruf kecil, angka, titik, atau garis bawah).');
  }
  if (params.password.length < 6) {
    throw new Error('Password minimal 6 karakter.');
  }

  const syntheticEmail = buildStaffSyntheticEmail(cleanUser, cleanCode);
  const secondaryApp = await getSecondaryApp();
  const secondaryAuth = getAuth(secondaryApp);
  await setPersistence(secondaryAuth, inMemoryPersistence);

  try {
    let cred;
    try {
      cred = await createUserWithEmailAndPassword(secondaryAuth, syntheticEmail, params.password);
    } catch (createErr) {
      if (getErrorCode(createErr) === 'auth/email-already-in-use') {
        // Recover if username was previously deleted from Firestore and re-created with same password
        cred = await signInWithEmailAndPassword(secondaryAuth, syntheticEmail, params.password);
      } else {
        throw createErr;
      }
    }
    if (params.displayName.trim()) {
      await updateProfile(cred.user, { displayName: params.displayName.trim().slice(0, 120) }).catch(() => {});
    }
    const uid = cred.user.uid;
    await signOut(secondaryAuth).catch(() => {});
    return { authUid: uid, syntheticEmail };
  } catch (err) {
    await signOut(secondaryAuth).catch(() => {});
    throw new Error(mapStaffAuthError(err, 'create'));
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }
}

export async function signInStaffWithCredentials(params: {
  businessCode: string;
  username: string;
  password: string;
}): Promise<string> {
  const cleanCode = normalizeBusinessCode(params.businessCode);
  const cleanUser = normalizeStaffUsername(params.username);
  if (!isValidBusinessCode(cleanCode)) {
    throw new Error('Format Kode Toko tidak valid.');
  }
  if (!isValidStaffUsername(cleanUser)) {
    throw new Error('Format User ID tidak valid.');
  }
  if (!params.password) {
    throw new Error('Password wajib diisi.');
  }
  const syntheticEmail = buildStaffSyntheticEmail(cleanUser, cleanCode);
  try {
    const cred = await signInWithEmailAndPassword(auth, syntheticEmail, params.password);
    return cred.user.uid;
  } catch (err) {
    throw new Error(mapStaffAuthError(err, 'login'));
  }
}
