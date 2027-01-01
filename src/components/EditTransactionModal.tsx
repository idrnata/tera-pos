import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Plus, Trash2 } from 'lucide-react';
import {
  calculateBilling,
  formatQty,
  formatRupiah,
  previewLineFifoHpp,
  resolveEffectiveUnitPrice,
  roundQty,
} from '../lib/calculator';
import { makeId } from '../lib/crypto';
import { formatFirestoreErrorMessage } from '../lib/firebase';
import { evaluateNumericExpression } from '../lib/numberInput';
import type {
  BillingLine,
  BillingSettings,
  Business,
  CatalogItem,
  Channel,
  Customer,
  ItemVariant,
  PaymentEntry,
  Transaction,
} from '../types/models';
import { NumericInput } from './NumericInput';
import { SearchableSelect } from './SearchableSelect';
import {
  Field,
  inputCls,
  Modal,
  primaryBtnCls,
  secondaryBtnCls,
  selectCls,
  SwitchRow,
} from './UI';

const PAYMENT_METHODS = ['Tunai', 'QRIS', 'Transfer', 'Debit/Kredit'];

export interface TransactionEditPatch {
  docType: Transaction['docType'];
  channel?: Transaction['channel'];
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  customerTaxId?: string;
  tableOrRef?: string;
  orderStatus?: string;
  estimatedFinish?: string;
  dueDate?: string;
  lines: Transaction['lines'];
  charges: Transaction['charges'];
  settings: Transaction['settings'];
  summary: Transaction['summary'];
  payments: PaymentEntry[];
  paidTotal: number;
  balanceDue: number;
  paymentStatus: Transaction['paymentStatus'];
  notes?: string;
}

interface PaymentDraft {
  id: string;
  method: string;
  amount: string;
  paidAt?: string;
}

export const EditTransactionModal: React.FC<{
  open: boolean;
  tx: Transaction | null;
  business: Business;
  items: CatalogItem[];
  customers: Customer[];
  onClose: () => void;
  onSave: (
    oldTx: Transaction,
    patch: TransactionEditPatch,
    oldCustomer: Customer | null,
    newCustomer: Customer | null
  ) => Promise<void>;
  onToast?: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}> = ({ open, tx, business, items, customers, onClose, onSave, onToast }) => {
  const [channel, setChannel] = useState<Channel>('takeaway');
  const [customerId, setCustomerId] = useState('');
  const [tableOrRef, setTableOrRef] = useState('');
  const [orderStatus, setOrderStatus] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<BillingLine[]>([]);
  const [settings, setSettings] = useState<BillingSettings | null>(null);
  const [payments, setPayments] = useState<PaymentDraft[]>([]);
  const [pickItemKey, setPickItemKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    if (!open || !tx) return;
    setChannel(tx.channel || 'takeaway');
    setCustomerId(tx.customerId || '');
    setTableOrRef(tx.tableOrRef || '');
    setOrderStatus(tx.orderStatus || '');
    setDueDate(tx.dueDate || '');
    setNotes(tx.notes || '');
    setLines(tx.lines.map((l) => ({ ...l })));
    setSettings({ ...tx.settings });
    setPayments(
      (tx.payments && tx.payments.length > 0
        ? tx.payments.map((p) => ({
            id: p.id || makeId('pay'),
            method: p.method || 'Tunai',
            amount: String(p.amount ?? 0),
            paidAt: p.paidAt,
          }))
        : [{ id: makeId('pay'), method: 'Tunai', amount: '0' }])
    );
    setPickItemKey('');
    setSaveError('');
  }, [open, tx]);

  const catalogOptions = useMemo(() => {
    const opts: { key: string; label: string; item: CatalogItem; variant?: ItemVariant }[] = [];
    for (const item of items) {
      if (!item.active) continue;
      if (item.variants && item.variants.length > 0) {
        for (const v of item.variants) {
          opts.push({
            key: `${item.id}::${v.id}`,
            label: `${item.name} — ${v.name}`,
            item,
            variant: v,
          });
        }
      } else {
        opts.push({
          key: `${item.id}::`,
          label: item.name,
          item,
        });
      }
    }
    return opts;
  }, [items]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === customerId) || null,
    [customers, customerId]
  );

  const summary = useMemo(() => {
    if (!tx || !settings) return null;
    return calculateBilling(lines, tx.charges || [], settings);
  }, [lines, settings, tx]);

  const totalEnteredPay = useMemo(
    () =>
      payments.reduce(
        (s, p) => s + Math.max(0, Math.round(evaluateNumericExpression(p.amount) ?? 0)),
        0
      ),
    [payments]
  );

  const grandTotal = summary?.grandTotal ?? 0;
  const paidTotal = Math.min(grandTotal, totalEnteredPay);
  const balanceDue = Math.max(0, grandTotal - totalEnteredPay);
  const changeAmount = Math.max(0, totalEnteredPay - grandTotal);
  const paymentStatus: Transaction['paymentStatus'] =
    balanceDue === 0 ? 'paid' : paidTotal > 0 ? 'partial' : 'unpaid';

  const handleAddCatalogLine = () => {
    const opt = catalogOptions.find((o) => o.key === pickItemKey);
    if (!opt) return;
    const { item, variant } = opt;
    const initQty = item.minOrder && item.minOrder > 0 ? item.minOrder : 1;
    const tier = selectedCustomer?.tier || 'retail';
    const unitPrice = resolveEffectiveUnitPrice(item, initQty, channel, tier, variant);
    const fifo = previewLineFifoHpp(item, variant, initQty);
    const isPass = !!business.enablePassThrough && !!item.isPassThrough;
    setLines((prev) => [
      ...prev,
      {
        id: makeId('ln'),
        itemId: item.id,
        name: item.name,
        variantId: variant?.id,
        variantName: variant?.name,
        unit: item.unit,
        qty: initQty,
        minOrder: item.minOrder ?? 0,
        effectiveQty: initQty,
        entryMode: 'qty',
        targetAmount: undefined,
        unitPrice,
        unitHpp: fifo.unitHpp,
        batchAllocations: fifo.batchAllocations,
        discountType: 'percent',
        discountValue: 0,
        taxable: isPass ? false : (item.taxable ?? true),
        discountable: isPass ? false : (item.discountable ?? true),
        pphApplicable: isPass ? false : !!item.pphApplicable,
        isPassThrough: isPass,
        mode: item.mode,
      },
    ]);
    setPickItemKey('');
  };

  const handleUpdateLineQty = (idx: number, nextQtyRaw: number) => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const safeQty = Math.max(0, roundQty(nextQtyRaw));
        const minOrder = Math.max(0, Number(l.minOrder) || 0);
        const eff = minOrder > 0 && safeQty > 0 && safeQty < minOrder ? minOrder : safeQty;
        const catalogItem = items.find((it) => it.id === l.itemId);
        const matchedVar = l.variantId
          ? catalogItem?.variants?.find((v) => v.id === l.variantId)
          : undefined;
        const fifo = catalogItem ? previewLineFifoHpp(catalogItem, matchedVar, eff) : null;
        return {
          ...l,
          qty: safeQty,
          effectiveQty: eff,
          entryMode: 'qty',
          targetAmount: undefined,
          ...(fifo ? { unitHpp: fifo.unitHpp, batchAllocations: fifo.batchAllocations } : {}),
        };
      })
    );
  };

  const handleUpdateLineAmount = (idx: number, amountRaw: number) => {
    const targetAmount = Math.max(0, Math.round(amountRaw));
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const nextQty = l.unitPrice > 0 && targetAmount > 0 ? roundQty(targetAmount / l.unitPrice) : 0;
        const minOrder = Math.max(0, Number(l.minOrder) || 0);
        const eff = minOrder > 0 && nextQty > 0 && nextQty < minOrder ? minOrder : nextQty;
        const catalogItem = items.find((it) => it.id === l.itemId);
        const matchedVar = l.variantId
          ? catalogItem?.variants?.find((v) => v.id === l.variantId)
          : undefined;
        const fifo = catalogItem ? previewLineFifoHpp(catalogItem, matchedVar, eff) : null;
        return {
          ...l,
          qty: nextQty,
          effectiveQty: eff,
          entryMode: 'amount',
          targetAmount,
          ...(fifo ? { unitHpp: fifo.unitHpp, batchAllocations: fifo.batchAllocations } : {}),
        };
      })
    );
  };

  const handleToggleEntryMode = (idx: number, mode: 'qty' | 'amount') => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        if (mode === 'amount') {
          const currentAmount =
            l.entryMode === 'amount' && typeof l.targetAmount === 'number'
              ? l.targetAmount
              : Math.round(l.unitPrice * l.effectiveQty);
          return {
            ...l,
            entryMode: 'amount',
            targetAmount: currentAmount,
          };
        }
        return {
          ...l,
          entryMode: 'qty',
          targetAmount: undefined,
        };
      })
    );
  };

  const handleUpdateLinePrice = (idx: number, nextPriceRaw: number) => {
    const nextPrice = Math.max(0, Math.round(nextPriceRaw));
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        if (l.entryMode === 'amount' && typeof l.targetAmount === 'number' && l.targetAmount > 0 && nextPrice > 0) {
          const nextQty = roundQty(l.targetAmount / nextPrice);
          const minOrder = Math.max(0, Number(l.minOrder) || 0);
          const eff = minOrder > 0 && nextQty > 0 && nextQty < minOrder ? minOrder : nextQty;
          const catalogItem = items.find((it) => it.id === l.itemId);
          const matchedVar = l.variantId
            ? catalogItem?.variants?.find((v) => v.id === l.variantId)
            : undefined;
          const fifo = catalogItem ? previewLineFifoHpp(catalogItem, matchedVar, eff) : null;
          return {
            ...l,
            unitPrice: nextPrice,
            qty: nextQty,
            effectiveQty: eff,
            ...(fifo ? { unitHpp: fifo.unitHpp, batchAllocations: fifo.batchAllocations } : {}),
          };
        }
        return { ...l, unitPrice: nextPrice };
      })
    );
  };

  const handleUpdateLineVariant = (idx: number, nextVariantId: string) => {
    setLines((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        const catalogItem = items.find((it) => it.id === l.itemId);
        if (!catalogItem) return l;
        const matchedVar = nextVariantId
          ? catalogItem.variants?.find((v) => v.id === nextVariantId)
          : undefined;
        const tier = selectedCustomer?.tier || 'retail';
        const nextUnitPrice = resolveEffectiveUnitPrice(
          catalogItem,
          l.qty > 0 ? l.qty : 1,
          channel,
          tier,
          matchedVar
        );
        const fifo = previewLineFifoHpp(catalogItem, matchedVar, l.effectiveQty > 0 ? l.effectiveQty : 1);
        return {
          ...l,
          variantId: matchedVar ? matchedVar.id : undefined,
          variantName: matchedVar ? matchedVar.name : undefined,
          unitPrice: nextUnitPrice,
          unitHpp: fifo.unitHpp,
          batchAllocations: fifo.batchAllocations,
        };
      })
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tx || !settings || !summary || lines.length === 0) return;
    setSaveError('');
    setBusy(true);
    try {
      const normalizedLines: BillingLine[] = lines.map((l) => {
        const safeQty = Math.max(0, roundQty(l.qty));
        const minOrder = Math.max(0, Number(l.minOrder) || 0);
        const eff = minOrder > 0 && safeQty > 0 && safeQty < minOrder ? minOrder : safeQty;
        return { ...l, qty: safeQty, effectiveQty: eff };
      });
      const nowIso = new Date().toISOString();
      const validPayments: PaymentEntry[] = payments
        .map((p) => ({
          id: p.id || makeId('pay'),
          method: p.method || 'Tunai',
          amount: Math.max(0, Math.round(evaluateNumericExpression(p.amount) ?? 0)),
          paidAt: p.paidAt || nowIso,
        }))
        .filter((p) => p.amount > 0);

      const oldCustomer = tx.customerId
        ? customers.find((c) => c.id === tx.customerId) || null
        : null;
      const finalSummary = calculateBilling(normalizedLines, tx.charges || [], settings);
      const sumPay = validPayments.reduce((s, p) => s + p.amount, 0);
      const finalPaid = Math.min(finalSummary.grandTotal, sumPay);
      const finalDue = Math.max(0, finalSummary.grandTotal - sumPay);
      const finalStatus: Transaction['paymentStatus'] =
        finalDue === 0 ? 'paid' : finalPaid > 0 ? 'partial' : 'unpaid';

      await onSave(
        tx,
        {
          docType: tx.docType,
          channel,
          customerId: selectedCustomer?.id || '',
          customerName: selectedCustomer?.name || 'Umum',
          customerPhone: selectedCustomer?.phone || '',
          customerTaxId: selectedCustomer?.taxId || '',
          tableOrRef: tableOrRef.trim(),
          orderStatus: tx.docType === 'order' ? orderStatus : tx.orderStatus,
          estimatedFinish: tx.estimatedFinish,
          dueDate: tx.docType === 'invoice' ? dueDate : tx.dueDate,
          lines: normalizedLines,
          charges: tx.charges || [],
          settings,
          summary: finalSummary,
          payments: validPayments,
          paidTotal: finalPaid,
          balanceDue: finalDue,
          paymentStatus: finalStatus,
          notes: notes.trim(),
        },
        oldCustomer,
        selectedCustomer
      );
      onClose();
    } catch (err) {
      const msg = formatFirestoreErrorMessage(err, 'Gagal menyimpan perubahan transaksi.');
      setSaveError(msg);
      onToast?.(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!tx || !settings || !summary) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Edit Transaksi · ${tx.docNumber}`}
      subtitle="Stok, piutang pelanggan, dan kas shift terbuka akan disesuaikan otomatis."
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Meta fields */}
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Pelanggan">
            <SearchableSelect
              value={customerId}
              onChange={setCustomerId}
              emptyOptionLabel="Umum (Non-Member)"
              searchPlaceholder="Cari nama pelanggan..."
              ariaLabel="Pelanggan"
              options={customers.map((c) => ({
                value: c.id,
                label: c.name,
                sublabel: c.phone || undefined,
              }))}
            />
          </Field>
          <Field label="Kanal Jual">
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value as Channel)}
              className={selectCls}
            >
              <option value="takeaway">Bawa Pulang / Reguler</option>
              <option value="dine_in">Dine-in / Di Tempat</option>
              <option value="online">Online / Ojol</option>
            </select>
          </Field>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          {tx.docType === 'invoice' ? (
            <Field label="Jatuh Tempo">
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className={`${inputCls} min-w-0`}
              />
            </Field>
          ) : (
            <Field label="Meja / Referensi">
              <input
                type="text"
                value={tableOrRef}
                onChange={(e) => setTableOrRef(e.target.value)}
                placeholder="Opsional"
                className={inputCls}
              />
            </Field>
          )}
          {tx.docType === 'order' && business.orderStatuses && business.orderStatuses.length > 0 ? (
            <Field label="Status Order">
              <SearchableSelect
                value={orderStatus}
                onChange={setOrderStatus}
                ariaLabel="Status Order"
                options={business.orderStatuses.map((st) => ({ value: st, label: st }))}
              />
            </Field>
          ) : (
            <Field label="Catatan">
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Opsional"
                className={inputCls}
              />
            </Field>
          )}
        </div>

        {tx.docType === 'order' && (
          <Field label="Catatan">
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Opsional"
              className={inputCls}
            />
          </Field>
        )}

        {/* Line items */}
        <div className="inset-surface rounded-2xl p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#102120]">
              Daftar Item ({lines.length})
            </span>
          </div>

          <div className="space-y-3">
             {lines.map((line, idx) => {
              const isAmountMode = line.entryMode === 'amount';
              const lineSubtotal =
                isAmountMode && typeof line.targetAmount === 'number' && line.targetAmount > 0
                  ? Math.round(line.targetAmount)
                  : Math.round(line.unitPrice * line.effectiveQty);
              const catalogItem = items.find((it) => it.id === line.itemId);
              const hasVariants = !!catalogItem?.variants && catalogItem.variants.length > 0;
              return (
                <div
                  key={line.id}
                  className="bg-white border border-[#102120]/10 rounded-xl p-3 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-[#102120] truncate">
                        {line.name}
                        {line.variantName ? ` — ${line.variantName}` : ''}
                      </div>
                      <div className="text-xs text-[#556b68] tabular-nums">
                        Subtotal: {formatRupiah(lineSubtotal)}
                        {isAmountMode && line.unitPrice > 0 && (
                          <span> · Estimasi {formatQty(line.effectiveQty, true)} {line.unit}</span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Hapus item"
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center text-rose-600 hover:bg-rose-50 rounded-xl shrink-0"
                    >
                      <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                    </button>
                  </div>

                  {hasVariants && (
                    <Field label="Pilih Varian">
                      <SearchableSelect
                        value={line.variantId || ''}
                        onChange={(val) => handleUpdateLineVariant(idx, val)}
                        emptyOptionLabel="Pilih varian..."
                        searchPlaceholder="Cari varian..."
                        ariaLabel="Pilih Varian"
                        options={(catalogItem?.variants || []).map((v) => ({
                          value: v.id,
                          label: `${v.name} (${formatRupiah(v.price || catalogItem?.price || 0)})`,
                        }))}
                      />
                    </Field>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                    <div className="space-y-1">
                      <div className="text-xs font-medium text-[#556b68]">Mode Input</div>
                      <div className="grid grid-cols-2 p-1 rounded-xl bg-[#102120]/6 gap-1 h-[44px]">
                        <button
                          type="button"
                          onClick={() => handleToggleEntryMode(idx, 'qty')}
                          className={`h-[36px] rounded-lg text-xs font-medium ${
                            !isAmountMode ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
                          }`}
                        >
                          Item
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleEntryMode(idx, 'amount')}
                          className={`h-[36px] rounded-lg text-xs font-medium ${
                            isAmountMode ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
                          }`}
                        >
                          Harga
                        </button>
                      </div>
                    </div>

                    {isAmountMode ? (
                      <Field label="Nominal Total (Rp)">
                        <NumericInput
                          min={0}
                          value={line.targetAmount ?? 0}
                          onValueChange={(num) => handleUpdateLineAmount(idx, num)}
                          calcTitle={`Nominal ${line.name} (Rp)`}
                        />
                      </Field>
                    ) : (
                      <Field label={`Qty (${line.unit})`}>
                        <NumericInput
                          allowDecimal
                          maxDecimals={3}
                          min={0}
                          value={line.qty}
                          onValueChange={(num) => handleUpdateLineQty(idx, num)}
                          calcTitle={`Qty ${line.name} (${line.unit})`}
                        />
                      </Field>
                    )}

                    <Field label="Harga Satuan (Rp)">
                      <NumericInput
                        min={0}
                        value={line.unitPrice}
                        onValueChange={(num) => handleUpdateLinePrice(idx, num)}
                        calcTitle={`Harga ${line.name} (Rp)`}
                      />
                    </Field>
                  </div>
                </div>
              );
            })}
          </div>

          {catalogOptions.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-2 pt-2 border-t border-[#102120]/8">
              <SearchableSelect
                value={pickItemKey}
                onChange={setPickItemKey}
                placeholder="Tambah item dari katalog..."
                searchPlaceholder="Cari nama item atau varian..."
                ariaLabel="Pilih item untuk ditambahkan"
                options={catalogOptions.map((opt) => ({
                  value: opt.key,
                  label: opt.label,
                }))}
              />
              <button
                type="button"
                disabled={!pickItemKey}
                onClick={handleAddCatalogLine}
                className={`${secondaryBtnCls} justify-center disabled:opacity-50`}
              >
                <Plus className="w-4 h-4" strokeWidth={1.75} />
                <span>Tambah</span>
              </button>
            </div>
          )}
        </div>

        {/* Discount & Tax controls */}
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Diskon Nota">
            <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-2 items-start">
              <select
                value={settings.notaDiscountType}
                onChange={(e) =>
                  setSettings((s) =>
                    s ? { ...s, notaDiscountType: e.target.value as 'percent' | 'fixed' } : s
                  )
                }
                className={selectCls}
              >
                <option value="percent">%</option>
                <option value="fixed">Rp</option>
              </select>
              <NumericInput
                allowDecimal={settings.notaDiscountType === 'percent'}
                maxDecimals={2}
                min={0}
                value={settings.notaDiscountValue}
                onValueChange={(num) =>
                  setSettings((s) => (s ? { ...s, notaDiscountValue: num } : s))
                }
                calcTitle={settings.notaDiscountType === 'percent' ? 'Diskon Nota (%)' : 'Diskon Nota (Rp)'}
              />
            </div>
          </Field>
          {(business.taxEnabled || business.roundingEnabled) && (
            <div className="flex flex-col justify-end gap-1">
              {business.taxEnabled && (
                <SwitchRow
                  label={settings.taxLabel}
                  checked={settings.taxEnabled}
                  onChange={(v) => setSettings((s) => (s ? { ...s, taxEnabled: v } : s))}
                />
              )}
              {business.roundingEnabled && (
                <SwitchRow
                  label="Pembulatan"
                  checked={settings.roundingEnabled}
                  onChange={(v) => setSettings((s) => (s ? { ...s, roundingEnabled: v } : s))}
                />
              )}
            </div>
          )}
        </div>

        {/* Payments */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#102120]">Pembayaran</span>
            <button
              type="button"
              onClick={() =>
                setPayments((prev) => [
                  ...prev,
                  {
                    id: makeId('pay'),
                    method: 'QRIS',
                    amount: String(Math.max(0, grandTotal - totalEnteredPay)),
                  },
                ])
              }
              className="text-xs font-medium text-[#0F766E] hover:underline"
            >
              + Tambah Metode
            </button>
          </div>
          {payments.map((p, idx) => (
            <div
              key={p.id}
              className={
                payments.length > 1
                  ? 'grid grid-cols-[minmax(0,5fr)_minmax(0,6fr)_44px] gap-2 items-center'
                  : 'grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-2 items-center'
              }
            >
              <select
                value={p.method}
                onChange={(e) =>
                  setPayments((arr) =>
                    arr.map((x, i) => (i === idx ? { ...x, method: e.target.value } : x))
                  )
                }
                className={selectCls}
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <NumericInput
                min={0}
                value={p.amount}
                onValueChange={(_, raw) =>
                  setPayments((arr) =>
                    arr.map((x, i) => (i === idx ? { ...x, amount: raw } : x))
                  )
                }
                placeholder="Nominal Rp"
                calcTitle={`Nominal ${p.method} (Rp)`}
              />
              {payments.length > 1 && (
                <button
                  type="button"
                  onClick={() => setPayments((arr) => arr.filter((_, i) => i !== idx))}
                  aria-label="Hapus metode bayar"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center text-rose-600 hover:bg-rose-50 rounded-xl"
                >
                  <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                </button>
              )}
            </div>
          ))}
        </div>

        {/* Summary */}
        <div className="p-4 rounded-xl inset-surface space-y-1 text-sm tabular-nums">
          <div className="flex justify-between font-bold text-[#102120]">
            <span>Grand Total</span>
            <span>{formatRupiah(grandTotal)}</span>
          </div>
          <div className="flex justify-between text-xs text-[#556b68]">
            <span>Total Dibayar</span>
            <span>{formatRupiah(totalEnteredPay)}</span>
          </div>
          {changeAmount > 0 && (
            <div className="flex justify-between text-xs font-semibold text-[#0F766E]">
              <span>Kembalian</span>
              <span>{formatRupiah(changeAmount)}</span>
            </div>
          )}
          {balanceDue > 0 && (
            <div className="flex justify-between text-xs font-semibold text-amber-700">
              <span>Sisa / Piutang</span>
              <span>{formatRupiah(balanceDue)}</span>
            </div>
          )}
          <div className="flex justify-between text-xs pt-1 border-t border-[#102120]/8">
            <span className="text-[#556b68]">Status</span>
            <span
              className={`font-semibold ${
                paymentStatus === 'paid' ? 'text-[#0F766E]' : 'text-amber-700'
              }`}
            >
              {paymentStatus === 'paid'
                ? 'Lunas'
                : paymentStatus === 'partial'
                ? 'DP / Sebagian'
                : 'Belum Bayar'}
            </span>
          </div>
        </div>

        {saveError && (
          <div
            role="alert"
            className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 leading-relaxed"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-[1px]" strokeWidth={1.75} />
            <span>{saveError}</span>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryBtnCls}>
            Batal
          </button>
          <button
            type="submit"
            disabled={busy || lines.length === 0}
            className={`${primaryBtnCls} min-h-[48px]`}
          >
            {busy ? 'Menyimpan...' : 'Simpan Perubahan'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
