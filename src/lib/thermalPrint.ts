import { formatDateTimeID, formatQty, formatRupiah } from './calculator';
import type { PrintableDocument } from '../components/DocumentModal';
import type { Business } from '../types/models';

// Minimal Web Bluetooth types so no extra @types package is required
interface BleCharacteristic {
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  writeValue: (value: BufferSource) => Promise<void>;
}

interface BleService {
  getCharacteristics: () => Promise<(BleCharacteristic & { properties: { write?: boolean; writeWithoutResponse?: boolean } })[]>;
}

interface BleGattServer {
  connected: boolean;
  connect: () => Promise<BleGattServer>;
  getPrimaryService: (uuid: string) => Promise<BleService>;
}

interface BleDevice {
  name?: string;
  gatt?: BleGattServer;
}

interface BleNavigator {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices?: boolean;
      filters?: { services?: string[] }[];
      optionalServices?: string[];
    }) => Promise<BleDevice>;
  };
}

const KNOWN_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
];

let cachedChar: (BleCharacteristic & { properties: { write?: boolean; writeWithoutResponse?: boolean } }) | null = null;
let cachedDevice: BleDevice | null = null;

export function isBluetoothPrintSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  return !!(navigator as unknown as BleNavigator).bluetooth;
}

function asciiClean(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function padLine(left: string, right: string, width: number): string {
  const l = asciiClean(left);
  const r = asciiClean(right);
  const gap = width - l.length - r.length;
  if (gap >= 1) {
    return l + ' '.repeat(gap) + r;
  }
  const maxLeft = Math.max(4, width - r.length - 1);
  return `${l.slice(0, maxLeft)} ${r}`.slice(0, width);
}

function wrapCenter(text: string, width: number): string[] {
  const clean = asciiClean(text).trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= width) {
      cur += ` ${w}`;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.map((line) => {
    const pad = Math.max(0, Math.floor((width - line.length) / 2));
    return ' '.repeat(pad) + line;
  });
}

export function buildEscPosReceiptBytes(
  business: Business,
  docData: PrintableDocument,
  paperWidth: '58' | '80' = '58'
): Uint8Array {
  const width = paperWidth === '80' ? 48 : 32;
  const sep = '-'.repeat(width);
  const rows: string[] = [];

  rows.push(...wrapCenter(business.name, width));
  if (business.address) rows.push(...wrapCenter(business.address, width));
  if (business.phone) rows.push(...wrapCenter(business.phone, width));
  if (business.npwp) rows.push(...wrapCenter(`NPWP: ${business.npwp}`, width));
  rows.push(sep);
  rows.push(padLine(docData.docLabel, docData.docNumber, width));
  rows.push(asciiClean(formatDateTimeID(docData.createdAt || new Date(), business.timezone)).slice(0, width));
  if (docData.customerName) {
    rows.push(asciiClean(`Pelanggan: ${docData.customerName}`).slice(0, width));
  }
  if (docData.tableOrRef) {
    rows.push(asciiClean(`Ref/Meja: ${docData.tableOrRef}`).slice(0, width));
  }
  rows.push(sep);

  const regularLines = docData.lines.filter((l) => !l.isPassThrough);
  for (const line of regularLines) {
    const idx = docData.lines.findIndex((x) => x.id === line.id);
    const res = docData.summary.lineResults[idx];
    const title = `${line.name}${line.variantName ? ` - ${line.variantName}` : ''}`;
    rows.push(asciiClean(title).slice(0, width));
    rows.push(
      padLine(
        `${formatQty(line.effectiveQty)} ${line.unit} x ${formatRupiah(line.unitPrice)}`,
        formatRupiah(res?.netAfterItemDiscount ?? 0),
        width
      )
    );
    if (res && res.itemDiscountAmount > 0) {
      rows.push(padLine('  Diskon item', `-${formatRupiah(res.itemDiscountAmount)}`, width));
    }
  }

  rows.push(sep);
  rows.push(
    padLine(
      'Subtotal',
      formatRupiah(docData.summary.revenueGrossSubtotal - docData.summary.itemDiscountTotal),
      width
    )
  );
  if (docData.summary.notaDiscountTotal > 0) {
    rows.push(padLine('Diskon Nota', `-${formatRupiah(docData.summary.notaDiscountTotal)}`, width));
  }
  if (docData.summary.serviceChargeAmount > 0) {
    rows.push(
      padLine(
        docData.settings.serviceLabel,
        formatRupiah(docData.summary.serviceChargeAmount),
        width
      )
    );
  }
  if (docData.settings.taxEnabled && docData.summary.taxAmount > 0) {
    rows.push(
      padLine(
        `${docData.settings.taxLabel} (${docData.settings.taxRate}%)`,
        formatRupiah(docData.summary.taxAmount),
        width
      )
    );
  }
  if (docData.settings.pphEnabled && docData.summary.pphAmount > 0) {
    rows.push(padLine(`Pot. ${docData.settings.pphLabel}`, `-${formatRupiah(docData.summary.pphAmount)}`, width));
  }
  if (docData.summary.roundingDiff !== 0) {
    rows.push(padLine('Pembulatan', formatRupiah(docData.summary.roundingDiff), width));
  }
  rows.push(sep);
  rows.push(padLine('TOTAL', formatRupiah(docData.summary.grandTotal), width));

  if (docData.payments && docData.payments.length > 0) {
    for (const p of docData.payments) {
      rows.push(padLine(p.method, formatRupiah(p.amount), width));
    }
  }
  if (docData.paidTotal !== undefined) {
    rows.push(padLine('Dibayar', formatRupiah(docData.paidTotal), width));
  }
  if (docData.balanceDue !== undefined && docData.balanceDue > 0) {
    rows.push(padLine('Sisa Tagihan', formatRupiah(docData.balanceDue), width));
  }
  if (docData.notes?.trim()) {
    rows.push(sep);
    rows.push(asciiClean(`Catatan: ${docData.notes.trim()}`).slice(0, width));
  }
  if (business.receiptFooter?.trim()) {
    rows.push(sep);
    rows.push(...wrapCenter(business.receiptFooter.trim(), width));
  }

  const text = `${rows.join('\n')}\n\n\n`;
  const encoder = new TextEncoder();
  const body = encoder.encode(text);

  // ESC @ (init), body, GS V 66 0 (partial cut)
  const init = new Uint8Array([0x1b, 0x40]);
  const cut = new Uint8Array([0x1d, 0x56, 0x42, 0x00]);
  const out = new Uint8Array(init.length + body.length + cut.length);
  out.set(init, 0);
  out.set(body, init.length);
  out.set(cut, init.length + body.length);
  return out;
}

async function ensurePrinterCharacteristic(): Promise<
  BleCharacteristic & { properties: { write?: boolean; writeWithoutResponse?: boolean } }
> {
  if (cachedChar && cachedDevice?.gatt?.connected) {
    return cachedChar;
  }
  const ble = (navigator as unknown as BleNavigator).bluetooth;
  if (!ble) {
    throw new Error('Browser ini belum mendukung cetak Bluetooth langsung. Gunakan Cetak / PDF.');
  }
  const device = await ble.requestDevice({
    acceptAllDevices: true,
    optionalServices: KNOWN_PRINTER_SERVICES,
  });
  if (!device.gatt) {
    throw new Error('Printer Bluetooth tidak menyediakan koneksi GATT.');
  }
  const server = await device.gatt.connect();

  for (const uuid of KNOWN_PRINTER_SERVICES) {
    try {
      const svc = await server.getPrimaryService(uuid);
      const chars = await svc.getCharacteristics();
      const writable = chars.find(
        (c) => c.properties.writeWithoutResponse || c.properties.write
      );
      if (writable) {
        cachedDevice = device;
        cachedChar = writable;
        return writable;
      }
    } catch {
      // Try next common ESC/POS service UUID
    }
  }
  throw new Error('Layanan cetak ESC/POS tidak ditemukan pada perangkat Bluetooth yang dipilih.');
}

export async function printReceiptBluetooth(
  business: Business,
  docData: PrintableDocument,
  paperWidth: '58' | '80' = '58'
): Promise<void> {
  const char = await ensurePrinterCharacteristic();
  const bytes = buildEscPosReceiptBytes(business, docData, paperWidth);
  const chunkSize = 100;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.slice(i, i + chunkSize);
    if (char.properties.writeWithoutResponse && char.writeValueWithoutResponse) {
      await char.writeValueWithoutResponse(chunk);
    } else {
      await char.writeValue(chunk);
    }
  }
}
