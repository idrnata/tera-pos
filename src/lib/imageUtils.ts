export const MAX_IMAGE_DATA_URL_LENGTH = 115000;
export const DEFAULT_IMAGE_MAX_DIM = 420;
export const MAX_VARIANT_IMAGE_DATA_URL_LENGTH = 52000;
export const DEFAULT_VARIANT_IMAGE_MAX_DIM = 360;
export const MAX_ITEM_EMBEDDED_IMAGES_BYTES = 450000;

export function isValidImageUrlInput(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > 120000) return false;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function estimateEmbeddedImagesSize(
  parentUrl: string | undefined,
  variantUrls: (string | undefined)[]
): number {
  let total = 0;
  if (parentUrl && parentUrl.startsWith('data:')) {
    total += parentUrl.length;
  }
  for (const url of variantUrls) {
    if (url && url.startsWith('data:')) {
      total += url.length;
    }
  }
  return total;
}

export async function compressImageFileToDataUrl(
  file: File,
  opts?: { maxDim?: number; maxLength?: number }
): Promise<string> {
  const maxDim = opts?.maxDim ?? DEFAULT_IMAGE_MAX_DIM;
  const maxLength = opts?.maxLength ?? MAX_IMAGE_DATA_URL_LENGTH;

  if (!file.type.startsWith('image/')) {
    throw new Error('Pilih file gambar (JPG, PNG, atau WebP).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width || maxDim;
    const srcH = img.naturalHeight || img.height || maxDim;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser tidak mendukung pemrosesan gambar.');
    }

    const renderWithDim = (dim: number, mime: 'image/webp' | 'image/jpeg', quality: number): string => {
      const scale = Math.min(1, dim / Math.max(srcW, srcH));
      const w = Math.max(1, Math.round(srcW * scale));
      const h = Math.max(1, Math.round(srcH * scale));
      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      return canvas.toDataURL(mime, quality);
    };

    const mimes: ('image/webp' | 'image/jpeg')[] = ['image/webp', 'image/jpeg'];
    const rawDims = [maxDim, Math.round(maxDim * 0.8), 280, 220, 180];
    const dims = Array.from(new Set(rawDims.filter((d) => d <= maxDim && d >= 180)));
    const qualities = [0.78, 0.66, 0.54, 0.44, 0.34];

    for (const dim of dims) {
      for (const quality of qualities) {
        for (const mime of mimes) {
          const out = renderWithDim(dim, mime, quality);
          if (out.startsWith(`data:${mime}`) && out.length <= maxLength) {
            return out;
          }
        }
      }
    }

    const fallback = renderWithDim(180, 'image/jpeg', 0.32);
    if (fallback.length <= maxLength) {
      return fallback;
    }

    throw new Error('Ukuran gambar terlalu besar setelah dikompresi. Gunakan foto lain yang lebih ringan.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
