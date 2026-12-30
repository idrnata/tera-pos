export function makeId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export async function hashPin(pin: string): Promise<string> {
  const normalized = pin.trim();
  if (!normalized) return '';
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(`tera-pin:${normalized}`);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `fb_${normalized}`;
}

export function formatDocNumber(prefix: string, seq: number): string {
  const cleanPrefix = (prefix || 'TRX').trim().toUpperCase().replace(/[^A-Z0-9/_-]/g, '');
  const year = new Date().getFullYear();
  return `${cleanPrefix}/${year}/${String(seq).padStart(4, '0')}`;
}
