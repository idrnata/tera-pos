import jsQR from 'jsqr';
import QRCode from 'qrcode';

export interface TLVEntry {
  tag: string;
  length: number;
  value: string;
}

export interface ParsedQRIS {
  raw: string;
  payloadFormat: string;
  pointOfInitiation: string;
  type: 'static' | 'dynamic' | 'unknown';
  merchantName: string;
  merchantCity: string;
  postalCode?: string;
  countryCode: string;
  currencyCode: string;
  mcc?: string;
  amount?: number;
  feeType?: 'prompt' | 'fixed' | 'percentage';
  feeValue?: number;
  acquirerDomain?: string;
  nmid?: string;
  crc: string;
  crcValid: boolean;
  entries: TLVEntry[];
}

export interface QRISValidationResult {
  valid: boolean;
  errors: string[];
  parsed?: ParsedQRIS;
}

export interface QRISFeeOption {
  type: 'fixed' | 'percentage';
  value: number;
}

export interface ConvertQRISOptions {
  amount: number;
  fee?: QRISFeeOption;
}

/**
 * Compute CRC16-CCITT (FALSE): poly 0x1021, initial value 0xFFFF.
 * Returned as uppercase 4-character hexadecimal string.
 */
export function calcCRC16CCITT(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Format a single EMVCo TLV segment: 2-digit tag + 2-digit length + value.
 */
function encodeTLV(tag: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${tag}${len}${value}`;
}

/**
 * Parse an EMVCo Tag-Length-Value string into structured entries.
 */
export function parseTLV(data: string): TLVEntry[] {
  const entries: TLVEntry[] = [];
  let idx = 0;
  const trimmed = data.trim();

  while (idx < trimmed.length) {
    if (idx + 4 > trimmed.length) {
      throw new Error(`Format TLV tidak lengkap pada posisi ${idx}.`);
    }
    const tag = trimmed.slice(idx, idx + 2);
    const lenStr = trimmed.slice(idx + 2, idx + 4);
    const length = Number.parseInt(lenStr, 10);
    if (!Number.isFinite(length) || length < 0 || !/^\d{2}$/.test(lenStr)) {
      throw new Error(`Panjang TLV tidak valid untuk tag ${tag}.`);
    }
    const valueStart = idx + 4;
    const valueEnd = valueStart + length;
    if (valueEnd > trimmed.length) {
      throw new Error(`Nilai TLV terpotong untuk tag ${tag}.`);
    }
    entries.push({
      tag,
      length,
      value: trimmed.slice(valueStart, valueEnd),
    });
    idx = valueEnd;
  }

  return entries;
}

/**
 * Validate QRIS raw string structure and CRC16-CCITT checksum.
 */
export function validateQRIS(qrisString: string): QRISValidationResult {
  const raw = (qrisString || '').trim();
  const errors: string[] = [];

  if (!raw) {
    return { valid: false, errors: ['String QRIS tidak boleh kosong.'] };
  }
  if (!raw.startsWith('000201')) {
    errors.push('Header EMVCo harus dimulai dengan 000201.');
  }
  if (raw.length < 20) {
    errors.push('Panjang string QRIS terlalu pendek.');
  }

  let entries: TLVEntry[] = [];
  try {
    entries = parseTLV(raw);
  } catch (err) {
    return {
      valid: false,
      errors: [err instanceof Error ? err.message : 'Struktur TLV QRIS tidak valid.'],
    };
  }

  const tagMap = new Map(entries.map((e) => [e.tag, e.value]));
  const lastEntry = entries[entries.length - 1];

  if (!lastEntry || lastEntry.tag !== '63' || lastEntry.value.length !== 4) {
    errors.push('Tag checksum CRC16 (63) tidak ditemukan di akhir QRIS.');
  } else {
    const bodyWithCrcTag = raw.slice(0, raw.length - 4);
    const expectedCrc = calcCRC16CCITT(bodyWithCrcTag);
    if (expectedCrc !== lastEntry.value.toUpperCase()) {
      errors.push(`Checksum CRC16 tidak cocok (terbaca ${lastEntry.value}, seharusnya ${expectedCrc}).`);
    }
  }

  if (!tagMap.has('53') || tagMap.get('53') !== '360') {
    errors.push('Mata uang QRIS harus IDR (kode 360).');
  }
  if (!tagMap.has('58') || tagMap.get('58') !== 'ID') {
    errors.push('Kode negara QRIS harus Indonesia (ID).');
  }
  if (!tagMap.has('59')) {
    errors.push('Nama merchant (tag 59) tidak ditemukan.');
  }

  const hasMerchantInfo = entries.some((e) => {
    const num = Number.parseInt(e.tag, 10);
    return num >= 26 && num <= 51;
  });
  if (!hasMerchantInfo) {
    errors.push('Informasi rekening/acquirer merchant (tag 26–51) tidak ditemukan.');
  }

  const parsed = safeBuildParsed(raw, entries);
  return {
    valid: errors.length === 0,
    errors,
    parsed,
  };
}

function safeBuildParsed(raw: string, entries: TLVEntry[]): ParsedQRIS {
  const tagMap = new Map(entries.map((e) => [e.tag, e.value]));
  const poi = tagMap.get('01') || '';
  const type: ParsedQRIS['type'] = poi === '11' ? 'static' : poi === '12' ? 'dynamic' : 'unknown';

  let acquirerDomain: string | undefined;
  let nmid: string | undefined;
  for (const e of entries) {
    const num = Number.parseInt(e.tag, 10);
    if (num >= 26 && num <= 51) {
      try {
        const nested = parseTLV(e.value);
        const nestedMap = new Map(nested.map((n) => [n.tag, n.value]));
        if (!acquirerDomain && nestedMap.get('00')) acquirerDomain = nestedMap.get('00');
        if (!nmid && nestedMap.get('02')) nmid = nestedMap.get('02');
      } catch {
        // Ignore non-TLV nested entries
      }
    }
  }
  // Check tag 51 (NMID national repository) specifically
  const tag51 = tagMap.get('51');
  if (tag51) {
    try {
      const nested51 = new Map(parseTLV(tag51).map((n) => [n.tag, n.value]));
      if (nested51.get('02')) nmid = nested51.get('02');
    } catch {
      // Ignore
    }
  }

  const amountRaw = tagMap.get('54');
  const amount = amountRaw ? Number(amountRaw) : undefined;

  const feeFlag = tagMap.get('55');
  let feeType: ParsedQRIS['feeType'];
  let feeValue: number | undefined;
  if (feeFlag === '01') {
    feeType = 'prompt';
  } else if (feeFlag === '02') {
    feeType = 'fixed';
    feeValue = tagMap.get('56') ? Number(tagMap.get('56')) : undefined;
  } else if (feeFlag === '03') {
    feeType = 'percentage';
    feeValue = tagMap.get('57') ? Number(tagMap.get('57')) : undefined;
  }

  const crc = (tagMap.get('63') || '').toUpperCase();
  const expectedCrc = raw.length >= 4 ? calcCRC16CCITT(raw.slice(0, raw.length - 4)) : '';

  return {
    raw,
    payloadFormat: tagMap.get('00') || '',
    pointOfInitiation: poi,
    type,
    merchantName: tagMap.get('59') || 'Merchant',
    merchantCity: tagMap.get('60') || '',
    postalCode: tagMap.get('61'),
    countryCode: tagMap.get('58') || '',
    currencyCode: tagMap.get('53') || '',
    mcc: tagMap.get('52'),
    amount: amount && Number.isFinite(amount) ? amount : undefined,
    feeType,
    feeValue: feeValue && Number.isFinite(feeValue) ? feeValue : undefined,
    acquirerDomain,
    nmid,
    crc,
    crcValid: crc.length === 4 && crc === expectedCrc,
    entries,
  };
}

/**
 * Parse a raw QRIS string into structured merchant/payment metadata.
 */
export function parseQRIS(qrisString: string): ParsedQRIS {
  const raw = (qrisString || '').trim();
  const entries = parseTLV(raw);
  return safeBuildParsed(raw, entries);
}

/**
 * Compute final payable amount including optional QRIS fee.
 */
export function calcQRISFeeAmount(baseAmount: number, fee?: QRISFeeOption): number {
  const base = Math.max(0, Math.round(baseAmount));
  if (!fee || fee.value <= 0) return 0;
  if (fee.type === 'fixed') return Math.round(fee.value);
  return Math.round((base * fee.value) / 100);
}

/**
 * Convert a Static QRIS string into a Dynamic QRIS string with embedded amount,
 * optional convenience fee, and recalculated CRC16-CCITT checksum.
 * Mirrors the EMVCo API design of verssache/qris-dinamis.
 */
export function convertQRIS(qrisString: string, options: ConvertQRISOptions): string {
  const raw = (qrisString || '').trim();
  const validation = validateQRIS(raw);
  if (!validation.valid) {
    throw new Error(validation.errors[0] || 'QRIS statis tidak valid.');
  }

  const amount = Math.round(Number(options.amount) || 0);
  if (amount <= 0) {
    throw new Error('Nominal QRIS harus lebih dari 0.');
  }

  const entries = parseTLV(raw);
  const tagMap = new Map<string, string>();
  for (const e of entries) {
    if (e.tag === '63' || e.tag === '54' || e.tag === '55' || e.tag === '56' || e.tag === '57') {
      continue;
    }
    tagMap.set(e.tag, e.value);
  }

  // Flip Point of Initiation Method: 11 (static) -> 12 (dynamic)
  tagMap.set('01', '12');

  // Inject exact transaction amount (Tag 54)
  tagMap.set('54', String(amount));

  // Optional convenience fee (Tags 55, 56, 57)
  if (options.fee && options.fee.value > 0) {
    if (options.fee.type === 'fixed') {
      tagMap.set('55', '02');
      tagMap.set('56', String(Math.round(options.fee.value)));
    } else if (options.fee.type === 'percentage') {
      const pct = Math.min(100, Math.max(0, options.fee.value));
      tagMap.set('55', '03');
      tagMap.set('57', Number.isInteger(pct) ? String(pct) : pct.toFixed(2).replace(/\.?0+$/, ''));
    }
  }

  // Serialize tags in numeric ascending order, CRC tag (63) always appended last
  const sortedTags = Array.from(tagMap.keys()).sort((a, b) => Number(a) - Number(b));
  const body = sortedTags.map((tag) => encodeTLV(tag, tagMap.get(tag) || '')).join('') + '6304';
  const crc = calcCRC16CCITT(body);
  return body + crc;
}

/**
 * Render any QR payload string to a crisp PNG data URL for screen or print.
 */
export async function renderQRDataUrl(payload: string, width = 320): Promise<string> {
  return QRCode.toDataURL(payload, {
    width,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#102120',
      light: '#FFFFFF',
    },
  });
}

/**
 * Decode a QR code directly from an uploaded image File inside the browser.
 */
export async function decodeQRFromImageFile(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca gambar QRIS.'));
      el.src = objectUrl;
    });

    const maxDim = 1400;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser tidak mendukung pemindaian gambar.');
    ctx.drawImage(img, 0, 0, width, height);

    const imageData = ctx.getImageData(0, 0, width, height);
    const code = jsQR(imageData.data, width, height, {
      inversionAttempts: 'attemptBoth',
    });

    if (!code || !code.data) {
      throw new Error('Kode QR tidak terdeteksi pada gambar. Pastikan gambar jelas & tidak terpotong.');
    }
    return code.data.trim();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Generate a valid EMVCo static QRIS string for local Tester Mode demonstration only.
 * Not connected to any live bank account or payment acquirer.
 */
export function buildSampleStaticQRIS(params: {
  merchantName: string;
  merchantCity: string;
  nmid: string;
  postalCode?: string;
}): string {
  const cleanName = params.merchantName.toUpperCase().slice(0, 25);
  const cleanCity = params.merchantCity.toUpperCase().slice(0, 15);
  const tag26 =
    encodeTLV('00', 'ID.CO.QRIS.WWW') +
    encodeTLV('01', '936009990000000001') +
    encodeTLV('02', params.nmid) +
    encodeTLV('03', 'UME');
  const tag51 =
    encodeTLV('00', 'ID.CO.QRIS.WWW') +
    encodeTLV('02', params.nmid) +
    encodeTLV('03', 'UME');

  const parts = [
    encodeTLV('00', '01'),
    encodeTLV('01', '11'),
    encodeTLV('26', tag26),
    encodeTLV('51', tag51),
    encodeTLV('52', '5812'),
    encodeTLV('53', '360'),
    encodeTLV('58', 'ID'),
    encodeTLV('59', cleanName),
    encodeTLV('60', cleanCity),
    encodeTLV('61', (params.postalCode || '12730').slice(0, 10)),
  ];
  const body = parts.join('') + '6304';
  return body + calcCRC16CCITT(body);
}
