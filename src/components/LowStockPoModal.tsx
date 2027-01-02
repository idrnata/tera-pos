import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy, MessageCircle, Package } from 'lucide-react';
import { formatQty, formatRupiah } from '../lib/calculator';
import { buildWhatsAppLink } from '../lib/whatsapp';
import type { Business, CatalogItem, Supplier } from '../types/models';
import { NumericInput } from './NumericInput';
import { Modal, secondaryBtnCls } from './UI';

export interface LowStockEntry {
  key: string;
  itemId: string;
  itemName: string;
  variantId?: string;
  variantName?: string;
  unit: string;
  stock: number;
  minStock: number;
  suggestedQty: number;
  lastCost: number;
  supplierId?: string;
  supplierName: string;
}

export function collectLowStockEntries(
  items: CatalogItem[],
  suppliers: Supplier[]
): LowStockEntry[] {
  const supById = new Map(suppliers.map((s) => [s.id, s]));
  const entries: LowStockEntry[] = [];

  for (const item of items) {
    if (!item.active || item.mode !== 'direct') continue;
    if (item.variants && item.variants.length > 0) {
      for (const v of item.variants) {
        const min = Number(v.minStock ?? 0);
        const stock = Number(v.stock ?? 0);
        if (min > 0 && stock <= min) {
          const sup = v.supplierId ? supById.get(v.supplierId) : undefined;
          const supName = (v.supplierName || sup?.name || 'Tanpa Supplier').trim();
          entries.push({
            key: `${item.id}::${v.id}`,
            itemId: item.id,
            itemName: item.name,
            variantId: v.id,
            variantName: v.name,
            unit: item.unit || 'pcs',
            stock,
            minStock: min,
            suggestedQty: Math.max(1, Math.ceil(min * 2 - stock)),
            lastCost: Number(v.hpp ?? item.lastPurchaseCost ?? item.hpp ?? 0),
            supplierId: v.supplierId,
            supplierName: supName,
          });
        }
      }
    } else {
      const min = Number(item.minStock ?? 0);
      const stock = Number(item.stock ?? 0);
      if (min > 0 && stock <= min) {
        const sup = item.supplierId ? supById.get(item.supplierId) : undefined;
        const supName = (item.supplierName || sup?.name || 'Tanpa Supplier').trim();
        entries.push({
          key: item.id,
          itemId: item.id,
          itemName: item.name,
          unit: item.unit || 'pcs',
          stock,
          minStock: min,
          suggestedQty: Math.max(1, Math.ceil(min * 2 - stock)),
          lastCost: Number(item.lastPurchaseCost ?? item.hpp ?? 0),
          supplierId: item.supplierId,
          supplierName: supName,
        });
      }
    }
  }
  return entries;
}

export const LowStockPoModal: React.FC<{
  open: boolean;
  onClose: () => void;
  business: Business;
  entries: LowStockEntry[];
  suppliers: Supplier[];
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}> = ({ open, onClose, business, entries, suppliers, onToast }) => {
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({});
  const [copiedGroup, setCopiedGroup] = useState('');

  const supById = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);

  const groups = useMemo(() => {
    const map = new Map<
      string,
      { groupKey: string; supplierId?: string; supplierName: string; phone?: string; rows: LowStockEntry[] }
    >();
    for (const e of entries) {
      const gKey = e.supplierId || `name:${e.supplierName.toLowerCase()}`;
      const existing = map.get(gKey);
      if (existing) {
        existing.rows.push(e);
      } else {
        const sup = e.supplierId ? supById.get(e.supplierId) : undefined;
        map.set(gKey, {
          groupKey: gKey,
          supplierId: e.supplierId,
          supplierName: e.supplierName,
          phone: sup?.phone,
          rows: [e],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.supplierName.localeCompare(b.supplierName));
  }, [entries, supById]);

  const getOrderQty = (e: LowStockEntry) => {
    const v = qtyMap[e.key];
    return v !== undefined ? v : e.suggestedQty;
  };

  const buildPoMessage = (supplierName: string, rows: LowStockEntry[]) => {
    const lines = rows
      .filter((r) => getOrderQty(r) > 0)
      .map(
        (r, i) =>
          `${i + 1}. ${r.itemName}${r.variantName ? ` (${r.variantName})` : ''} — Pesan ${formatQty(getOrderQty(r))} ${r.unit} (sisa ${formatQty(r.stock)})`
      );
    const estTotal = rows.reduce((s, r) => s + getOrderQty(r) * (r.lastCost || 0), 0);
    const parts = [
      `Halo ${supplierName},`,
      `Kami dari ${business.name} ingin memesan ulang barang berikut:`,
      '',
      ...lines,
      '',
    ];
    if (estTotal > 0) {
      parts.push(`Estimasi modal terakhir: ${formatRupiah(estTotal)}`);
    }
    parts.push('Mohon konfirmasi ketersediaan & jadwal kirim. Terima kasih.');
    return parts.join('\n');
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Stok Menipis & PO Supplier"
      subtitle={`${entries.length} barang di bawah batas minimum`}
      maxWidth="max-w-2xl"
    >
      {entries.length === 0 ? (
        <div className="py-10 text-center space-y-2 text-[#556b68]">
          <Package className="w-8 h-8 mx-auto opacity-40" strokeWidth={1.75} />
          <div className="text-sm font-semibold text-[#102120]">Semua stok aman</div>
          <div className="text-xs">Belum ada barang di bawah stok minimum.</div>
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => {
            const msg = buildPoMessage(g.supplierName, g.rows);
            const waLink = buildWhatsAppLink(g.phone, msg);
            return (
              <div key={g.groupKey} className="inset-surface rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#102120] flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" strokeWidth={1.75} />
                      <span className="truncate">{g.supplierName}</span>
                    </div>
                    <div className="text-xs text-[#556b68]">
                      {g.phone ? g.phone : 'Belum ada nomor WA supplier'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(msg);
                          setCopiedGroup(g.groupKey);
                          onToast(`Draft PO ${g.supplierName} disalin.`, 'info');
                          window.setTimeout(() => setCopiedGroup(''), 1800);
                        } catch {
                          onToast('Gagal menyalin pesan PO.', 'error');
                        }
                      }}
                      className={secondaryBtnCls}
                    >
                      {copiedGroup === g.groupKey ? (
                        <Check className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
                      ) : (
                        <Copy className="w-4 h-4" strokeWidth={1.75} />
                      )}
                      <span>{copiedGroup === g.groupKey ? 'Tersalin' : 'Salin PO'}</span>
                    </button>
                    {waLink && (
                      <a
                        href={waLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D625C] transition-colors whitespace-nowrap"
                      >
                        <MessageCircle className="w-4 h-4" strokeWidth={1.75} />
                        <span>Kirim PO WA</span>
                      </a>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  {g.rows.map((r) => (
                    <div
                      key={r.key}
                      className="bg-white border border-[#102120]/10 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-[#102120] truncate">
                          {r.itemName}
                          {r.variantName ? ` — ${r.variantName}` : ''}
                        </div>
                        <div className="text-xs text-amber-700 tabular-nums">
                          Sisa {formatQty(r.stock)} {r.unit} · Min {formatQty(r.minStock)} {r.unit}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs text-[#556b68]">Pesan</span>
                        <NumericInput
                          compact
                          min={0}
                          allowDecimal
                          hideCalcButton
                          value={getOrderQty(r)}
                          onValueChange={(num) =>
                            setQtyMap((prev) => ({ ...prev, [r.key]: Math.max(0, num) }))
                          }
                          wrapperClassName="w-20"
                          className="text-center px-2"
                          ariaLabel={`Qty pesan ${r.itemName}`}
                        />
                        <span className="text-xs text-[#556b68] w-10 truncate">{r.unit}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Modal>
  );
};
