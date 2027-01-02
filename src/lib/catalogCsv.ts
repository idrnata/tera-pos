import { evaluateNumericExpression } from './numberInput';
import type { CatalogItem, ItemMode } from '../types/models';

export interface ParsedCatalogCsvRow {
  rowNum: number;
  name: string;
  category: string;
  mode: ItemMode;
  unit: string;
  barcode: string;
  price: number;
  hpp: number;
  stock: number;
  minStock: number;
  supplierName: string;
  active: boolean;
  existingId?: string;
  error?: string;
}

const CSV_HEADERS = [
  'Nama',
  'Kategori',
  'Jenis',
  'Satuan',
  'Barcode',
  'Harga Jual',
  'HPP',
  'Stok',
  'Stok Minimum',
  'Supplier',
  'Aktif',
];

function escapeCsvCell(val: string | number | boolean | undefined): string {
  const s = val === undefined || val === null ? '' : String(val);
  if (s.includes('"') || s.includes(';') || s.includes(',') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function modeToLabel(mode: ItemMode): string {
  if (mode === 'recipe') return 'Komponen';
  if (mode === 'service') return 'Jasa';
  return 'Barang';
}

function parseMode(raw: string): ItemMode {
  const v = raw.trim().toLowerCase();
  if (v === 'komponen' || v === 'recipe') return 'recipe';
  if (v === 'jasa' || v === 'service') return 'service';
  return 'direct';
}

function parseNumberCell(raw: string): number {
  const cleaned = raw.trim();
  if (!cleaned) return 0;
  const evaluated = evaluateNumericExpression(cleaned);
  if (evaluated !== null && Number.isFinite(evaluated)) {
    return Math.max(0, evaluated);
  }
  const fallback = Number(cleaned.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(fallback) ? Math.max(0, fallback) : 0;
}

export function buildCatalogCsvContent(items: CatalogItem[]): string {
  const lines: string[] = [CSV_HEADERS.join(';')];
  for (const item of items) {
    lines.push(
      [
        item.name,
        item.category || '',
        modeToLabel(item.mode),
        item.unit || 'pcs',
        item.barcode || '',
        Math.round(item.price || 0),
        Math.round(item.hpp || 0),
        item.stock ?? 0,
        item.minStock ?? 0,
        item.supplierName || '',
        item.active ? 'Ya' : 'Tidak',
      ]
        .map(escapeCsvCell)
        .join(';')
    );
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export function buildCatalogTemplateCsv(): string {
  const lines: string[] = [
    CSV_HEADERS.join(';'),
    ['Kopi Susu Gula Aren', 'Minuman', 'Barang', 'cup', '8991001', '18000', '9000', '50', '10', 'Agen Kopi', 'Ya']
      .map(escapeCsvCell)
      .join(';'),
    ['Jasa Cuci Motor', 'Layanan', 'Jasa', 'unit', '', '25000', '5000', '0', '0', '', 'Ya']
      .map(escapeCsvCell)
      .join(';'),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

export function downloadCsvFile(content: string, filename: string): void {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function parseCatalogCsv(
  rawText: string,
  existingItems: CatalogItem[]
): ParsedCatalogCsvRow[] {
  const text = rawText.replace(/^\uFEFF/, '').trim();
  if (!text) return [];

  const rawLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (rawLines.length < 2) return [];

  const headerLine = rawLines[0];
  const delimiter = headerLine.split(';').length >= headerLine.split(',').length ? ';' : ',';
  const headers = splitCsvLine(headerLine, delimiter).map((h) => h.trim().toLowerCase());

  const colIndex = (candidates: string[]): number =>
    headers.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const idxName = colIndex(['nama', 'name', 'produk', 'item']);
  const idxCategory = colIndex(['kategori', 'category']);
  const idxMode = colIndex(['jenis', 'mode', 'tipe']);
  const idxUnit = colIndex(['satuan', 'unit']);
  const idxBarcode = colIndex(['barcode', 'sku', 'kode']);
  const idxPrice = colIndex(['harga jual', 'harga', 'price']);
  const idxHpp = colIndex(['hpp', 'modal', 'cost']);
  const idxStock = colIndex(['stok', 'stock']);
  const idxMinStock = colIndex(['stok minimum', 'min stok', 'minimum', 'minstock']);
  const idxSupplier = colIndex(['supplier', 'pemasok']);
  const idxActive = colIndex(['aktif', 'active', 'status']);

  const byBarcode = new Map<string, CatalogItem>();
  const byName = new Map<string, CatalogItem>();
  for (const it of existingItems) {
    if (it.barcode?.trim()) byBarcode.set(it.barcode.trim().toLowerCase(), it);
    byName.set(it.name.trim().toLowerCase(), it);
  }

  const rows: ParsedCatalogCsvRow[] = [];
  for (let i = 1; i < rawLines.length; i++) {
    const cells = splitCsvLine(rawLines[i], delimiter);
    const get = (idx: number) => (idx >= 0 ? (cells[idx] ?? '').trim() : '');

    const name = get(idxName >= 0 ? idxName : 0);
    if (!name) continue;

    const barcode = get(idxBarcode);
    const existing =
      (barcode ? byBarcode.get(barcode.toLowerCase()) : undefined) ||
      byName.get(name.toLowerCase());

    const activeRaw = get(idxActive).toLowerCase();
    const active = activeRaw === '' ? true : !['tidak', 'nonaktif', 'no', 'false', '0'].includes(activeRaw);

    const price = parseNumberCell(get(idxPrice));
    const hpp = parseNumberCell(get(idxHpp));
    const stock = parseNumberCell(get(idxStock));
    const minStock = parseNumberCell(get(idxMinStock));

    const row: ParsedCatalogCsvRow = {
      rowNum: i + 1,
      name: name.slice(0, 140),
      category: get(idxCategory).slice(0, 60),
      mode: parseMode(get(idxMode)),
      unit: (get(idxUnit) || 'pcs').slice(0, 24),
      barcode: barcode.slice(0, 64),
      price: Math.round(price),
      hpp: Math.round(hpp),
      stock,
      minStock,
      supplierName: get(idxSupplier).slice(0, 120),
      active,
      existingId: existing?.id,
    };

    if (row.price < 0) {
      row.error = 'Harga tidak valid.';
    }
    rows.push(row);
  }

  return rows;
}
