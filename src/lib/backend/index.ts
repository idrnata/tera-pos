import type { BackendProviderKind } from '../../types/models';
import { firebaseBackendAdapter } from './firebaseAdapter';
import type { BackendAdapter } from './types';

const configuredProvider =
  (import.meta.env.VITE_BACKEND_PROVIDER as BackendProviderKind | undefined) || 'firebase';

export const activeBackendProvider: BackendProviderKind =
  configuredProvider === 'supabase' ? 'supabase' : 'firebase';

// Saat migrasi ke Supabase: tambahkan supabaseBackendAdapter yang memenuhi interface BackendAdapter
// dan arahkan pilihan di sini berdasarkan activeBackendProvider.
export const activeBackend: BackendAdapter = firebaseBackendAdapter;

export type { BackendAdapter, BackendAuthSession, CreateStaffAccountInput } from './types';
