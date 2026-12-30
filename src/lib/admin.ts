export const PLATFORM_ADMIN_EMAILS = [
  'indrapranata98@gmail.com',
  'buminda.home@gmail.com',
] as const;

export function isPlatformAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return (PLATFORM_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

/**
 * Show local Tester Mode strictly in dev/preview environments.
 * Hidden automatically on published domains (e.g., Vercel or custom domain).
 */
export function isPreviewEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  if (import.meta.env.DEV) return true;
  const host = window.location.hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.startsWith('ais-dev-') ||
    host.startsWith('ais-pre-')
  );
}
