import React, { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { formatRupiah } from '../lib/calculator';
import {
  buildCatalogCsvContent,
  buildCatalogTemplateCsv,
  downloadCsvFile,
  parseCatalogCsv,
  type ParsedCatalogCsvRow,
} from '../lib/catalogCsv';
import type { Business, CatalogItem } from '../types/models';
import { Modal, primaryBtnCls, secondaryBtnCls } from './UI';

export const CatalogCsvModal: React.FC<{
  open: boolean;
  onClose: () => void;
  business: Business;
  items: CatalogItem[];
  onSaveItem: (
    payload: Omit<CatalogItem, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}> = ({ open, onClose, business, items, onSaveItem, onToast }) => {
  const [parsedRows, setParsedRows] = useState<ParsedCatalogCsvRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [importing, setImporting] = useState(false);

  const summary = useMemo(() => {
    let added = 0;
    let updated = 0;
    let errors = 0;
    for (const r of parsedRows) {
      if (r.error) errors++;
      else if (r.existingId) updated++;
      else added++;
    }
    return { added, updated, errors };
  }, [parsedRows]);

  const handleExport = () => {
    const csv = buildCatalogCsvContent(items);
    const slug = (business.businessCode || business.name || 'katalog')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    downloadCsvFile(csv, `katalog-${slug}.csv`);
    onToast(`${items.length} item diekspor ke CSV (siap dibuka di Excel).`);
  };

  const handleTemplate = () => {
    downloadCsvFile(buildCatalogTemplateCsv(), 'template-katalog-tera.csv');
    onToast('Template CSV diunduh.', 'info');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const rows = parseCatalogCsv(text, items);
      if (rows.length === 0) {
        onToast('File CSV kosong atau format kolom tidak terbaca.', 'error');
        return;
      }
      setFileName(file.name);
      setParsedRows(rows);
    } catch {
      onToast('Gagal membaca file CSV.', 'error');
    }
  };

  const handleConfirmImport = async () => {
    const validRows = parsedRows.filter((r) => !r.error);
    if (validRows.length === 0) return;
    setImporting(true);
    try {
      const byId = new Map(items.map((it) => [it.id, it]));
      for (const r of validRows) {
        const existing = r.existingId ? byId.get(r.existingId) : undefined;
        if (existing) {
          await onSaveItem(
            {
              name: r.name,
              category: r.category || existing.category || '',
              description: existing.description,
              imageUrl: existing.imageUrl,
              mode: r.mode,
              unit: r.unit || existing.unit,
              allowDecimal: existing.allowDecimal,
              minOrder: existing.minOrder,
              buyUnit: existing.buyUnit,
              buyToBaseFactor: existing.buyToBaseFactor,
              barcode: r.barcode || existing.barcode,
              price: r.price,
              hpp: r.hpp,
              manualHpp: existing.manualHpp,
              stock: r.mode === 'direct' ? r.stock : existing.stock,
              minStock: r.mode === 'direct' ? r.minStock : existing.minStock,
              costBatches: existing.costBatches,
              lastPurchaseCost: existing.lastPurchaseCost,
              previousPurchaseCost: existing.previousPurchaseCost,
              yieldPercent: existing.yieldPercent,
              directCost: existing.directCost,
              taxable: existing.taxable,
              discountable: existing.discountable,
              pphApplicable: existing.pphApplicable,
              isPassThrough: existing.isPassThrough,
              active: r.active,
              variants: existing.variants,
              priceTiers: existing.priceTiers,
              channelPrices: existing.channelPrices,
              recipe: existing.recipe,
              supplierId: existing.supplierId,
              supplierName: r.supplierName || existing.supplierName,
            },
            existing.id
          );
        } else {
          await onSaveItem({
            name: r.name,
            category: r.category,
            mode: r.mode,
            unit: r.unit || 'pcs',
            barcode: r.barcode || undefined,
            price: r.price,
            hpp: r.hpp,
            stock: r.mode === 'direct' ? r.stock : undefined,
            minStock: r.mode === 'direct' ? r.minStock : undefined,
            supplierName: r.supplierName || undefined,
            taxable: true,
            discountable: true,
            pphApplicable: false,
            isPassThrough: false,
            active: r.active,
          });
        }
      }
      onToast(`Impor selesai: ${summary.added} baru, ${summary.updated} diperbarui.`);
      setParsedRows([]);
      setFileName('');
      onClose();
    } catch {
      onToast('Sebagian item gagal diimpor. Periksa koneksi & coba lagi.', 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !importing && onClose()}
      title="Impor / Ekspor Katalog CSV"
      subtitle="Format kompatibel Microsoft Excel & Google Sheets"
      maxWidth="max-w-xl"
    >
      <div className="space-y-4">
        <div className="grid sm:grid-cols-2 gap-2">
          <button type="button" onClick={handleExport} className={secondaryBtnCls}>
            <Download className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
            <span>Ekspor Katalog ({items.length})</span>
          </button>
          <button type="button" onClick={handleTemplate} className={secondaryBtnCls}>
            <FileSpreadsheet className="w-4 h-4 text-[#556b68]" strokeWidth={1.75} />
            <span>Unduh Template</span>
          </button>
        </div>

        <div className="inset-surface rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-[#102120]">Impor File CSV</div>
            <label className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-white border border-[#102120]/12 text-xs font-semibold text-[#102120] hover:bg-[#f4f8f7] cursor-pointer">
              <Upload className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
              <span>Pilih File CSV</span>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
          </div>

          {parsedRows.length > 0 && (
            <div className="space-y-3">
              <div className="text-xs text-[#556b68] tabular-nums">
                {fileName} — <span className="font-semibold text-[#0F766E]">{summary.added} baru</span> ·{' '}
                <span className="font-semibold text-[#102120]">{summary.updated} update</span>
                {summary.errors > 0 && (
                  <span className="font-semibold text-rose-700"> · {summary.errors} error</span>
                )}
              </div>

              <div className="max-h-56 overflow-y-auto rounded-xl border border-[#102120]/10 bg-white divide-y divide-[#102120]/6">
                {parsedRows.slice(0, 60).map((r) => (
                  <div key={`${r.rowNum}-${r.name}`} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-[#102120] truncate">{r.name}</div>
                      <div className="text-[#556b68] tabular-nums">
                        {formatRupiah(r.price)} / {r.unit}
                        {r.mode === 'direct' ? ` · Stok ${r.stock}` : ''}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-1 rounded-lg font-semibold shrink-0 ${
                        r.error
                          ? 'bg-rose-50 text-rose-700'
                          : r.existingId
                          ? 'bg-[#f4f8f7] text-[#102120]'
                          : 'bg-[#0F766E]/10 text-[#0F766E]'
                      }`}
                    >
                      {r.error ? 'Error' : r.existingId ? 'Update' : 'Baru'}
                    </span>
                  </div>
                ))}
              </div>

              <button
                type="button"
                disabled={importing || parsedRows.every((r) => !!r.error)}
                onClick={handleConfirmImport}
                className={`${primaryBtnCls} w-full min-h-[48px]`}
              >
                {importing
                  ? 'Mengimpor...'
                  : `Impor ${summary.added + summary.updated} Item`}
              </button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
