import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  FileText,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import {
  calculateBilling,
  defaultBillingSettingsFromBusiness,
  formatQty,
  formatRupiah,
} from '../lib/calculator';
import { formatDocNumber, makeId } from '../lib/crypto';
import type {
  BillingLine,
  BillingSettings,
  Business,
  CatalogItem,
  ChargeItem,
  Customer,
  Quotation,
} from '../types/models';
import { NumericInput } from '../components/NumericInput';
import { SearchableSelect } from '../components/SearchableSelect';
import { useTabSwipe } from '../hooks/useTabSwipe';
import { readStoredEnum, VIEW_STATE_KEYS, writeStoredValue } from '../lib/viewState';
import type { PrintableDocument } from '../components/DocumentModal';
import {
  Field,
  inputCls,
  primaryBtnCls,
  secondaryBtnCls,
  selectCls,
  SwitchRow,
} from '../components/UI';

export const SimulationView: React.FC<{
  business: Business;
  items: CatalogItem[];
  customers: Customer[];
  quotations: Quotation[];
  canViewHpp: boolean;
  onSaveQuotation: (
    payload: Omit<Quotation, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onDeleteQuotation: (id: string) => Promise<void>;
  onConvertToTransaction: (q: Quotation) => Promise<void>;
  onApplyPriceToItem: (itemId: string, newPrice: number) => Promise<void>;
  onPreviewDoc: (docData: PrintableDocument) => void;
  embedded?: boolean;
  onBoundarySwipe?: (direction: 'prev' | 'next') => void;
}> = ({
  business,
  items,
  customers,
  quotations,
  canViewHpp,
  onSaveQuotation,
  onDeleteQuotation,
  onConvertToTransaction,
  onApplyPriceToItem,
  onPreviewDoc,
  embedded = false,
  onBoundarySwipe,
}) => {
  const [subTab, setSubTab] = useState<'quotation' | 'hpp'>(() =>
    readStoredEnum<'quotation' | 'hpp'>(
      VIEW_STATE_KEYS.simulationSubTab,
      ['quotation', 'hpp'],
      'quotation'
    )
  );
  const handleChangeSubTab = (next: 'quotation' | 'hpp') => {
    setSubTab(next);
    writeStoredValue(VIEW_STATE_KEYS.simulationSubTab, next);
  };
  const tabSwipeHandlers = useTabSwipe({
    tabs: ['quotation', 'hpp'] as const,
    activeTab: subTab,
    onChangeTab: handleChangeSubTab,
    onBoundarySwipe,
  });

  // Quotation state
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<BillingLine[]>([]);
  const [charges, setCharges] = useState<ChargeItem[]>([]);
  const [settings, setSettings] = useState<BillingSettings>(() =>
    defaultBillingSettingsFromBusiness(business)
  );
  const [pickItemId, setPickItemId] = useState('');
  const [saving, setSaving] = useState(false);

  // HPP Margin Calculator state
  const [calcItemId, setCalcItemId] = useState(items[0]?.id || '');
  const [customHpp, setCustomHpp] = useState('12000');
  const [targetMargin, setTargetMargin] = useState('55');
  const [commissionPct, setCommissionPct] = useState('20');
  const [promoPct, setPromoPct] = useState('0');

  const summary = useMemo(
    () => calculateBilling(lines, charges, settings),
    [lines, charges, settings]
  );

  const selectedCalcItem = useMemo(
    () => items.find((i) => i.id === calcItemId) || null,
    [items, calcItemId]
  );

  const activeHpp = selectedCalcItem ? selectedCalcItem.hpp : Number(customHpp) || 0;
  const marginNum = Math.min(95, Math.max(1, Number(targetMargin) || 50)) / 100;
  const commNum = Math.min(80, Math.max(0, Number(commissionPct) || 0)) / 100;
  const promoNum = Math.min(80, Math.max(0, Number(promoPct) || 0)) / 100;
  const suggestedBasePrice = activeHpp > 0 ? Math.ceil(activeHpp / (1 - marginNum) / 100) * 100 : 0;
  const suggestedAfterPromo = promoNum < 1 ? Math.ceil(suggestedBasePrice / (1 - promoNum) / 100) * 100 : suggestedBasePrice;
  const suggestedOnlinePrice =
    commNum < 1 ? Math.ceil(suggestedBasePrice / (1 - commNum) / 100) * 100 : suggestedBasePrice;
  const netFromOnline = Math.round(suggestedOnlinePrice * (1 - commNum) - activeHpp);

  const addCatalogItemLine = (idToAdd: string) => {
    const it = items.find((x) => x.id === idToAdd);
    if (!it) return;
    const minOrd = it.minOrder ?? 1;
    const isPass = !!business.enablePassThrough && !!it.isPassThrough;
    setLines((prev) => [
      ...prev,
      {
        id: makeId('ln'),
        itemId: it.id,
        name: it.name,
        mode: it.mode,
        unit: it.unit,
        qty: minOrd > 0 ? minOrd : 1,
        minOrder: minOrd,
        effectiveQty: minOrd > 0 ? minOrd : 1,
        unitPrice: it.price,
        unitHpp: it.hpp,
        discountType: 'percent',
        discountValue: 0,
        taxable: isPass ? false : (it.taxable ?? true),
        discountable: isPass ? false : (it.discountable ?? true),
        pphApplicable: isPass ? false : !!it.pphApplicable,
        isPassThrough: isPass,
      },
    ]);
    setPickItemId('');
  };

  const addCustomLine = () => {
    setLines((prev) => [
      ...prev,
      {
        id: makeId('ln'),
        name: 'Item Kustom',
        mode: 'service',
        unit: 'paket',
        qty: 1,
        minOrder: 1,
        effectiveQty: 1,
        unitPrice: 100000,
        unitHpp: 0,
        discountType: 'percent',
        discountValue: 0,
        taxable: true,
        discountable: true,
        pphApplicable: false,
        isPassThrough: false,
      },
    ]);
  };

  const handleSaveDraft = async () => {
    if (lines.length === 0) return;
    setSaving(true);
    try {
      const cust = customers.find((c) => c.id === customerId);
      const docNumber = editingId
        ? quotations.find((q) => q.id === editingId)?.docNumber || formatDocNumber(business.prefixQuotation || 'QUO', business.nextSequence ?? 1)
        : formatDocNumber(business.prefixQuotation || 'QUO', (business.nextSequence ?? 1) + quotations.length);
      await onSaveQuotation(
        {
          docNumber,
          title: title.trim() || `Penawaran ${customerName || cust?.name || 'Umum'}`,
          customerId: cust?.id,
          customerName: customerName.trim() || cust?.name || 'Umum',
          customerPhone: cust?.phone,
          channel: 'takeaway',
          lines: lines.map((l) => ({
            ...l,
            effectiveQty: l.minOrder > 0 && l.qty < l.minOrder ? l.minOrder : l.qty,
          })),
          charges,
          settings,
          summary,
          notes: notes.trim(),
          status: 'draft',
        },
        editingId
      );
      setEditingId(undefined);
    } finally {
      setSaving(false);
    }
  };

  const loadDraft = (q: Quotation) => {
    setEditingId(q.id);
    setTitle(q.title || '');
    setCustomerId(q.customerId || '');
    setCustomerName(q.customerName || '');
    setNotes(q.notes || '');
    setLines(q.lines);
    setCharges(q.charges ?? []);
    setSettings(q.settings);
    handleChangeSubTab('quotation');
  };

  return (
    <div {...tabSwipeHandlers} className="space-y-6">
      <div className={`flex flex-wrap items-end gap-4 ${embedded ? 'justify-start' : 'justify-between'}`}>
        {!embedded && (
          <div className="hidden md:block">
            <h1 className="text-2xl font-bold tracking-tight text-[#102120]">Simulasi &amp; Kalkulator</h1>
            <p className="text-xs text-[#556b68] mt-1">
              Hitung estimasi tagihan atau margin HPP tanpa ubah stok &amp; omzet.
            </p>
          </div>
        )}
        <div className="inline-flex items-center p-1 rounded-xl bg-[#102120]/6 gap-1">
          <button
            type="button"
            data-tab-active={subTab === 'quotation' ? 'true' : undefined}
            onClick={() => handleChangeSubTab('quotation')}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap ${
              subTab === 'quotation' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
            }`}
          >
            <FileText className="w-4 h-4" strokeWidth={1.75} />
            Simulasi Tagihan
          </button>
          <button
            type="button"
            data-tab-active={subTab === 'hpp' ? 'true' : undefined}
            onClick={() => handleChangeSubTab('hpp')}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap ${
              subTab === 'hpp' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
            }`}
          >
            <Calculator className="w-4 h-4" strokeWidth={1.75} />
            Kalkulator HPP
          </button>
        </div>
      </div>

      {subTab === 'quotation' ? (
        <div className="grid lg:grid-cols-12 gap-4 items-start">
          {/* Left builder */}
          <div className="lg:col-span-7 space-y-4">
            <div className="solid-card rounded-2xl p-4 sm:p-6 space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                <Field label="Judul Simulasi / Penawaran">
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Contoh: Estimasi Akta PT / Proyek Pipa"
                    className={inputCls}
                  />
                </Field>
                <Field label="Pelanggan / Klien">
                  <SearchableSelect
                    value={customerId}
                    onChange={(id) => {
                      setCustomerId(id);
                      const found = customers.find((c) => c.id === id);
                      if (found) setCustomerName(found.name);
                    }}
                    options={customers.map((c) => ({
                      value: c.id,
                      label: c.name,
                      sublabel: c.phone || undefined,
                    }))}
                    emptyOptionLabel="Klien baru / umum"
                    searchPlaceholder="Cari pelanggan / klien..."
                    ariaLabel="Pilih pelanggan atau klien"
                  />
                </Field>
              </div>
              {!customerId && (
                <Field label="Nama Klien (Opsional)">
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Ketik nama klien"
                    className={inputCls}
                  />
                </Field>
              )}

              <div className="flex flex-wrap gap-2 items-end pt-2 border-t border-[#102120]/7">
                <div className="flex-1 min-w-[200px]">
                  <Field label="Tambah dari Katalog">
                    <SearchableSelect
                      value={pickItemId}
                      onChange={(val) => {
                        setPickItemId(val);
                        if (val) addCatalogItemLine(val);
                      }}
                      options={items.map((it) => ({
                        value: it.id,
                        label: it.name,
                        sublabel: `${formatRupiah(it.price)}/${it.unit}`,
                      }))}
                      placeholder="Pilih barang atau jasa..."
                      searchPlaceholder="Cari barang / jasa..."
                      ariaLabel="Tambah item dari katalog"
                    />
                  </Field>
                </div>
                <button type="button" onClick={addCustomLine} className={secondaryBtnCls}>
                  <Plus className="w-4 h-4" strokeWidth={1.75} />
                  <span>Baris Kustom</span>
                </button>
              </div>

              {lines.length > 0 && (
                <div className="space-y-3 pt-2">
                  {lines.map((l, idx) => (
                    <div key={l.id} className="p-3 rounded-xl inset-surface space-y-3">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={l.name}
                          onChange={(e) =>
                            setLines((arr) => arr.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                          }
                          className={`${inputCls} flex-1`}
                        />
                        <button
                          type="button"
                          onClick={() => setLines((arr) => arr.filter((_, i) => i !== idx))}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                      </div>
                      <div className={`grid gap-2 ${business.enablePassThrough ? 'grid-cols-3 sm:grid-cols-4' : 'grid-cols-3'}`}>
                        <Field label={`Qty (${l.unit})`}>
                          <NumericInput
                            allowDecimal
                            min={0}
                            value={l.qty}
                            onValueChange={(qty) => {
                              setLines((arr) =>
                                arr.map((x, i) =>
                                  i === idx
                                    ? { ...x, qty, effectiveQty: x.minOrder > 0 && qty < x.minOrder ? x.minOrder : qty }
                                    : x
                                )
                              );
                            }}
                            calcTitle={`Qty (${l.unit})`}
                          />
                        </Field>
                        <Field label="Harga (Rp)">
                          <NumericInput
                            min={0}
                            value={l.unitPrice}
                            onValueChange={(num) =>
                              setLines((arr) =>
                                arr.map((x, i) => (i === idx ? { ...x, unitPrice: num } : x))
                              )
                            }
                            calcTitle="Harga Satuan (Rp)"
                          />
                        </Field>
                        <Field label="Diskon (%)">
                          <NumericInput
                            allowDecimal
                            maxDecimals={2}
                            min={0}
                            max={100}
                            value={l.discountType === 'percent' ? l.discountValue : 0}
                            onValueChange={(num) =>
                              setLines((arr) =>
                                arr.map((x, i) =>
                                  i === idx ? { ...x, discountType: 'percent', discountValue: num } : x
                                )
                              )
                            }
                            calcTitle="Diskon Item (%)"
                          />
                        </Field>
                        {business.enablePassThrough && (
                          <div className="flex items-end">
                            <button
                              type="button"
                              onClick={() =>
                                setLines((arr) =>
                                  arr.map((x, i) =>
                                    i === idx
                                      ? { ...x, isPassThrough: !x.isPassThrough, taxable: x.isPassThrough, discountable: x.isPassThrough }
                                      : x
                                  )
                                )
                              }
                              className={`min-h-[44px] w-full rounded-xl text-xs font-medium border transition-colors ${
                                l.isPassThrough
                                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                                  : 'bg-white border-[#102120]/10 text-[#556b68]'
                              }`}
                            >
                              {l.isPassThrough ? 'Titipan' : 'Omzet'}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Custom charges */}
              <div className="pt-3 border-t border-[#102120]/7 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#102120]">
                    {business.enablePassThrough ? 'Biaya Tambahan / Titipan' : 'Biaya Tambahan'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setCharges((prev) => [
                        ...prev,
                        { id: makeId('chg'), label: 'Biaya Tambahan', type: 'fixed', value: 0, taxable: false, isPassThrough: false },
                      ])
                    }
                    className="text-xs font-medium text-[#0F766E] hover:underline"
                  >
                    + Tambah Biaya
                  </button>
                </div>
                {charges.map((chg, idx) => (
                  <div key={chg.id} className="inset-surface rounded-xl p-3 space-y-3">
                    <div className="flex items-end gap-2">
                      <div className="flex-1 min-w-0">
                        <Field label="Label Biaya">
                          <input
                            type="text"
                            value={chg.label}
                            onChange={(e) =>
                              setCharges((arr) => arr.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                            }
                            placeholder="Express, Materai, Ongkir"
                            className={inputCls}
                          />
                        </Field>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCharges((arr) => arr.filter((_, i) => i !== idx))}
                        aria-label="Hapus biaya"
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-rose-600 hover:bg-rose-50 rounded-xl shrink-0"
                      >
                        <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                    </div>
                    {business.enablePassThrough ? (
                      <div className="grid grid-cols-3 gap-2 items-end">
                        <div className="col-span-2">
                          <Field label="Nominal (Rp)">
                            <NumericInput
                              min={0}
                              value={chg.value}
                              onValueChange={(num) =>
                                setCharges((arr) =>
                                  arr.map((x, i) => (i === idx ? { ...x, value: num } : x))
                                )
                              }
                              calcTitle="Nominal Biaya (Rp)"
                            />
                          </Field>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setCharges((arr) =>
                              arr.map((x, i) => (i === idx ? { ...x, isPassThrough: !x.isPassThrough } : x))
                            )
                          }
                          className={`min-h-[44px] rounded-xl text-xs font-medium border ${
                            chg.isPassThrough
                              ? 'bg-amber-50 border-amber-300 text-amber-800'
                              : 'bg-white border-[#102120]/10 text-[#556b68]'
                          }`}
                        >
                          {chg.isPassThrough ? 'Titipan' : 'Omzet'}
                        </button>
                      </div>
                    ) : (
                      <Field label="Nominal (Rp)">
                        <NumericInput
                          min={0}
                          value={chg.value}
                          onValueChange={(num) =>
                            setCharges((arr) =>
                              arr.map((x, i) => (i === idx ? { ...x, value: num } : x))
                            )
                          }
                          calcTitle="Nominal Biaya (Rp)"
                        />
                      </Field>
                    )}
                  </div>
                ))}
              </div>

              {/* Tax / Service / PPh / Discount / Rounding toggles */}
              <div className="pt-3 border-t border-[#102120]/7 grid sm:grid-cols-2 gap-3">
                <Field label="Diskon Nota">
                  <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-2 items-start">
                    <select
                      value={settings.notaDiscountType}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, notaDiscountType: e.target.value as 'percent' | 'fixed' }))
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
                        setSettings((s) => ({ ...s, notaDiscountValue: num }))
                      }
                      calcTitle={settings.notaDiscountType === 'percent' ? 'Diskon Nota (%)' : 'Diskon Nota (Rp)'}
                    />
                  </div>
                </Field>
                {business.taxEnabled && (
                  <Field label="Mode Pajak">
                    <select
                      value={!settings.taxEnabled ? 'off' : settings.taxMode}
                      onChange={(e) => {
                        if (e.target.value === 'off') setSettings((s) => ({ ...s, taxEnabled: false }));
                        else setSettings((s) => ({ ...s, taxEnabled: true, taxMode: e.target.value as 'exclusive' | 'inclusive' }));
                      }}
                      className={selectCls}
                    >
                      <option value="off">Tanpa Pajak</option>
                      <option value="exclusive">{settings.taxLabel} Eksklusif ({settings.taxRate}%)</option>
                      <option value="inclusive">{settings.taxLabel} Inklusif ({settings.taxRate}%)</option>
                    </select>
                  </Field>
                )}
                {business.serviceEnabled && (
                  <SwitchRow
                    label={`${settings.serviceLabel} (${settings.serviceRate}%)`}
                    checked={settings.serviceEnabled}
                    onChange={(v) => setSettings((s) => ({ ...s, serviceEnabled: v }))}
                  />
                )}
                {business.pphEnabled && (
                  <SwitchRow
                    label={`Potongan ${settings.pphLabel} (${settings.pphRate}%)`}
                    checked={settings.pphEnabled}
                    onChange={(v) => setSettings((s) => ({ ...s, pphEnabled: v }))}
                  />
                )}
              </div>

              <Field label="Catatan Penawaran">
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Misal: Harga belum termasuk biaya ekspedisi luar kota"
                  className={inputCls}
                />
              </Field>
            </div>

            {/* Saved drafts list */}
            {quotations.length > 0 && (
              <div className="solid-card rounded-2xl p-4 sm:p-6 space-y-3">
                <h3 className="text-sm font-semibold text-[#102120]">Draft Penawaran Tersimpan</h3>
                <div className="divide-y divide-[#102120]/7">
                  {quotations.map((q) => (
                    <div key={q.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#102120] truncate">
                          {q.title || q.docNumber}
                        </div>
                        <div className="text-xs text-[#556b68] tabular-nums">
                          {q.docNumber} · {q.customerName || 'Umum'} · {formatRupiah(q.summary.grandTotal)} ·{' '}
                          <span className={q.status === 'converted' ? 'text-[#0F766E] font-medium' : ''}>
                            {q.status === 'converted' ? 'Sudah Dikonversi' : 'Draft'}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onPreviewDoc({
                              docNumber: q.docNumber,
                              docLabel: 'Penawaran / Simulasi',
                              createdAt: q.createdAt,
                              customerName: q.customerName,
                              customerPhone: q.customerPhone,
                              lines: q.lines,
                              settings: q.settings,
                              summary: q.summary,
                              notes: q.notes,
                            })
                          }
                          className="min-h-[36px] px-3 rounded-lg border border-[#102120]/10 text-xs font-medium text-[#3c524f] hover:bg-[#f4f8f7]"
                        >
                          PDF / WA
                        </button>
                        {q.status === 'draft' && (
                          <>
                            <button
                              type="button"
                              onClick={() => loadDraft(q)}
                              className="min-h-[36px] px-3 rounded-lg border border-[#102120]/10 text-xs font-medium text-[#3c524f] hover:bg-[#f4f8f7]"
                            >
                              Ubah
                            </button>
                            <button
                              type="button"
                              onClick={() => onConvertToTransaction(q)}
                              className="min-h-[36px] px-3 rounded-lg bg-[#0F766E] text-white text-xs font-medium inline-flex items-center gap-1 hover:bg-[#0D625C]"
                            >
                              <span>Konversi</span>
                              <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteQuotation(q.id)}
                              className="min-h-[36px] w-9 rounded-lg text-rose-600 hover:bg-rose-50 flex items-center justify-center"
                            >
                              <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right live summary */}
          <div className="lg:col-span-5 solid-card rounded-2xl p-4 sm:p-6 space-y-4 lg:sticky lg:top-20">
            <h3 className="text-sm font-semibold text-[#102120]">Ringkasan Tagihan</h3>
            <div className="space-y-2 text-sm tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#59706d]">Subtotal Bersih</span>
                <span>{formatRupiah(summary.subtotalAfterDiscount)}</span>
              </div>
              {summary.discountTotal > 0 && (
                <div className="flex justify-between text-[#59706d]">
                  <span>Total Diskon</span>
                  <span>-{formatRupiah(summary.discountTotal)}</span>
                </div>
              )}
              {summary.serviceChargeAmount > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#59706d]">{settings.serviceLabel}</span>
                  <span>{formatRupiah(summary.serviceChargeAmount)}</span>
                </div>
              )}
              {settings.taxEnabled && summary.taxAmount > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#59706d]">
                    {settings.taxLabel} ({settings.taxMode === 'inclusive' ? 'inklusif' : 'eksklusif'})
                  </span>
                  <span>{formatRupiah(summary.taxAmount)}</span>
                </div>
              )}
              {settings.pphEnabled && summary.pphAmount > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#59706d]">Potongan {settings.pphLabel}</span>
                  <span>-{formatRupiah(summary.pphAmount)}</span>
                </div>
              )}
              {business.enablePassThrough && summary.passThroughTotal > 0 && (
                <div className="flex justify-between text-amber-800">
                  <span>Titipan / Non-Omzet</span>
                  <span>{formatRupiah(summary.passThroughTotal)}</span>
                </div>
              )}
              {summary.roundingDiff !== 0 && (
                <div className="flex justify-between text-[#59706d]">
                  <span>Pembulatan</span>
                  <span>{formatRupiah(summary.roundingDiff)}</span>
                </div>
              )}
              <div className="flex justify-between items-baseline pt-3 border-t border-[#102120]/12 font-bold text-lg text-[#102120]">
                <span>Total Klien</span>
                <span>{formatRupiah(summary.grandTotal)}</span>
              </div>
            </div>

            {canViewHpp && (
              <div className="p-4 rounded-xl inset-surface space-y-2 text-xs tabular-nums">
                <div className="font-semibold text-[#102120]">Panel Owner (Khusus Internal)</div>
                <div className="flex justify-between text-[#3c524f]">
                  <span>Estimasi HPP</span>
                  <span className="font-medium">{formatRupiah(summary.hppTotal)}</span>
                </div>
                <div className="flex justify-between text-[#3c524f]">
                  <span>Estimasi Laba Kotor</span>
                  <span className={`font-semibold ${summary.grossProfit >= 0 ? 'text-[#0F766E]' : 'text-rose-700'}`}>
                    {formatRupiah(summary.grossProfit)} ({summary.marginPercent}%)
                  </span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                disabled={lines.length === 0}
                onClick={() =>
                  onPreviewDoc({
                    docNumber: 'DRAFT-SIM',
                    docLabel: 'Penawaran / Simulasi',
                    customerName: customerName || 'Umum',
                    lines,
                    settings,
                    summary,
                    notes,
                  })
                }
                className={secondaryBtnCls}
              >
                <FileText className="w-4 h-4" strokeWidth={1.75} />
                <span>Pratinjau</span>
              </button>
              <button
                type="button"
                disabled={lines.length === 0 || saving}
                onClick={handleSaveDraft}
                className={primaryBtnCls}
              >
                <Save className="w-4 h-4" strokeWidth={1.75} />
                <span>{saving ? 'Menyimpan...' : 'Simpan Draft'}</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* HPP & Margin Calculator */
        <div className="grid lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-6 solid-card rounded-2xl p-4 sm:p-6 space-y-4">
            <Field label="Pilih Item dari Katalog (Opsional)">
              <SearchableSelect
                value={calcItemId}
                onChange={setCalcItemId}
                options={items.map((it) => ({
                  value: it.id,
                  label: it.name,
                  sublabel: `HPP ${formatRupiah(it.hpp)}/${it.unit}`,
                }))}
                emptyOptionLabel="Input HPP manual"
                searchPlaceholder="Cari item katalog..."
                ariaLabel="Pilih item dari katalog"
              />
            </Field>

            {!selectedCalcItem && (
              <Field label="HPP per Porsi / Unit (Rp)">
                <NumericInput
                  min={0}
                  value={customHpp}
                  onValueChange={(_, raw) => setCustomHpp(raw)}
                  calcTitle="HPP per Unit (Rp)"
                />
              </Field>
            )}

            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="Target Margin (%)">
                <NumericInput
                  allowDecimal
                  maxDecimals={2}
                  min={1}
                  max={95}
                  value={targetMargin}
                  onValueChange={(_, raw) => setTargetMargin(raw)}
                  calcTitle="Target Margin (%)"
                />
              </Field>
              <Field label="Diskon Promo (%)">
                <NumericInput
                  allowDecimal
                  maxDecimals={2}
                  min={0}
                  max={80}
                  value={promoPct}
                  onValueChange={(_, raw) => setPromoPct(raw)}
                  calcTitle="Diskon Promo (%)"
                />
              </Field>
              <Field label="Komisi Kanal / Ojol (%)">
                <NumericInput
                  allowDecimal
                  maxDecimals={2}
                  min={0}
                  max={80}
                  value={commissionPct}
                  onValueChange={(_, raw) => setCommissionPct(raw)}
                  calcTitle="Komisi Kanal (%)"
                />
              </Field>
            </div>

            {selectedCalcItem?.recipe && selectedCalcItem.recipe.length > 0 && (
              <div className="pt-3 border-t border-[#102120]/8 space-y-2">
                <div className="text-xs font-semibold text-[#102120]">Rincian Komponen</div>
                {selectedCalcItem.recipe.map((r, i) => {
                  const cost = Math.round((r.qty * r.unitCost) / ((r.yieldPercent || 100) / 100));
                  const share = activeHpp > 0 ? Math.round((cost / activeHpp) * 100) : 0;
                  return (
                    <div key={i} className="space-y-1">
                      <div className="flex justify-between text-xs tabular-nums">
                        <span className="text-[#3c524f]">
                          {r.name} ({formatQty(r.qty)} {r.unit})
                        </span>
                        <span className="font-medium text-[#102120]">
                          {formatRupiah(cost)} · {share}%
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[#102120]/8 overflow-hidden">
                        <div className="h-full bg-[#0F766E] rounded-full" style={{ width: `${Math.min(100, share)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="lg:col-span-6 solid-card rounded-2xl p-4 sm:p-6 space-y-4 tabular-nums">
            <div>
              <div className="text-xs text-[#59706d] font-medium">HPP Efektif per Unit</div>
              <div className="text-3xl font-bold text-[#102120] mt-1">{formatRupiah(activeHpp)}</div>
            </div>

            <div className="divide-y divide-[#102120]/8 text-sm">
              <div className="py-3 flex justify-between items-center">
                <span className="text-[#4f6663]">Saran Harga Jual Normal</span>
                <span className="font-bold text-[#0F766E] text-base">{formatRupiah(suggestedBasePrice)}</span>
              </div>
              {promoNum > 0 && (
                <div className="py-3 flex justify-between items-center">
                  <span className="text-[#4f6663]">Harga Coret Sebelum Promo ({promoPct}%)</span>
                  <span className="font-semibold text-[#102120]">{formatRupiah(suggestedAfterPromo)}</span>
                </div>
              )}
              <div className="py-3 flex justify-between items-center">
                <span className="text-[#4f6663]">Saran Harga Online / Ojol (Komisi {commissionPct}%)</span>
                <span className="font-bold text-[#102120] text-base">{formatRupiah(suggestedOnlinePrice)}</span>
              </div>
              <div className="py-3 flex justify-between items-center">
                <span className="text-[#4f6663]">Estimasi Laba Bersih dari Kanal Online</span>
                <span className="font-semibold text-[#0F766E]">{formatRupiah(netFromOnline)}</span>
              </div>
            </div>

            {selectedCalcItem && canViewHpp && suggestedBasePrice > 0 && (
              <button
                type="button"
                onClick={() => onApplyPriceToItem(selectedCalcItem.id, suggestedBasePrice)}
                className={`${primaryBtnCls} w-full`}
              >
                Terapkan {formatRupiah(suggestedBasePrice)} ke {selectedCalcItem.name}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
