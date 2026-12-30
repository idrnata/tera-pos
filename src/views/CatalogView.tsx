import React, { useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  Boxes,
  Edit3,
  Package,
  Plus,
  Search,
  Trash2,
  Wrench,
} from 'lucide-react';
import { calcRecipeHpp, formatQty, formatRupiah } from '../lib/calculator';
import { makeId } from '../lib/crypto';
import type {
  CatalogItem,
  ItemMode,
  ItemVariant,
  PriceTier,
  RecipeComponent,
  Supplier,
} from '../types/models';
import {
  dangerBtnCls,
  EmptyState,
  Field,
  inputCls,
  Modal,
  primaryBtnCls,
  secondaryBtnCls,
  selectCls,
  SwitchRow,
} from '../components/UI';

const MODE_LABEL: Record<ItemMode, string> = {
  direct: 'Barang Jadi',
  recipe: 'Resep / Komponen',
  service: 'Jasa Murni',
};

export const CatalogView: React.FC<{
  items: CatalogItem[];
  suppliers: Supplier[];
  canViewHpp: boolean;
  onSaveItem: (
    payload: Omit<CatalogItem, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onAdjustStock: (params: {
    item: CatalogItem;
    type: 'restock' | 'opname' | 'waste';
    qtyInput: number;
    unitCost?: number;
    supplierId?: string;
    supplierName?: string;
    notes?: string;
  }) => Promise<void>;
}> = ({ items, suppliers, canViewHpp, onSaveItem, onDeleteItem, onAdjustStock }) => {
  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | ItemMode>('all');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<CatalogItem | null>(null);
  const [stockItem, setStockItem] = useState<CatalogItem | null>(null);
  const [saving, setSaving] = useState(false);

  // Form states (Progressive Disclosure)
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [unit, setUnit] = useState('pcs');
  const [price, setPrice] = useState('');
  const [mode, setMode] = useState<ItemMode>('direct');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [allowDecimal, setAllowDecimal] = useState(false);
  const [minOrder, setMinOrder] = useState('1');
  const [buyUnit, setBuyUnit] = useState('');
  const [buyToBaseFactor, setBuyToBaseFactor] = useState('1');
  const [barcode, setBarcode] = useState('');
  const [hpp, setHpp] = useState('0');
  const [manualHpp, setManualHpp] = useState(false);
  const [stock, setStock] = useState('0');
  const [minStock, setMinStock] = useState('0');
  const [yieldPercent, setYieldPercent] = useState('100');
  const [directCost, setDirectCost] = useState('0');
  const [taxable, setTaxable] = useState(true);
  const [discountable, setDiscountable] = useState(true);
  const [pphApplicable, setPphApplicable] = useState(false);
  const [isPassThrough, setIsPassThrough] = useState(false);
  const [active, setActive] = useState(true);
  const [variants, setVariants] = useState<ItemVariant[]>([]);
  const [priceTiers, setPriceTiers] = useState<PriceTier[]>([]);
  const [recipe, setRecipe] = useState<RecipeComponent[]>([]);
  const [onlinePrice, setOnlinePrice] = useState('');
  const [memberPrice, setMemberPrice] = useState('');

  // Stock modal states
  const [adjType, setAdjType] = useState<'restock' | 'opname' | 'waste'>('restock');
  const [adjQty, setAdjQty] = useState('');
  const [adjCost, setAdjCost] = useState('');
  const [adjSupplierId, setAdjSupplierId] = useState('');
  const [adjNotes, setAdjNotes] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (modeFilter !== 'all' && item.mode !== modeFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.category || '').toLowerCase().includes(q) ||
        (item.barcode || '').toLowerCase().includes(q)
      );
    });
  }, [items, search, modeFilter]);

  const computedRecipeHpp = useMemo(
    () => calcRecipeHpp(recipe, Number(directCost) || 0, Number(yieldPercent) || 100),
    [recipe, directCost, yieldPercent]
  );

  const openCreate = () => {
    setEditing(null);
    setName('');
    setCategory('');
    setUnit('pcs');
    setPrice('');
    setMode('direct');
    setShowAdvanced(false);
    setAllowDecimal(false);
    setMinOrder('1');
    setBuyUnit('');
    setBuyToBaseFactor('1');
    setBarcode('');
    setHpp('0');
    setManualHpp(false);
    setStock('0');
    setMinStock('0');
    setYieldPercent('100');
    setDirectCost('0');
    setTaxable(true);
    setDiscountable(true);
    setPphApplicable(false);
    setIsPassThrough(false);
    setActive(true);
    setVariants([]);
    setPriceTiers([]);
    setRecipe([]);
    setOnlinePrice('');
    setMemberPrice('');
    setEditorOpen(true);
  };

  const openEdit = (item: CatalogItem) => {
    setEditing(item);
    setName(item.name);
    setCategory(item.category || '');
    setUnit(item.unit);
    setPrice(String(item.price));
    setMode(item.mode);
    setShowAdvanced(true);
    setAllowDecimal(!!item.allowDecimal);
    setMinOrder(String(item.minOrder ?? 1));
    setBuyUnit(item.buyUnit || '');
    setBuyToBaseFactor(String(item.buyToBaseFactor ?? 1));
    setBarcode(item.barcode || '');
    setHpp(String(item.hpp ?? 0));
    setManualHpp(!!item.manualHpp);
    setStock(String(item.stock ?? 0));
    setMinStock(String(item.minStock ?? 0));
    setYieldPercent(String(item.yieldPercent ?? 100));
    setDirectCost(String(item.directCost ?? 0));
    setTaxable(item.taxable ?? true);
    setDiscountable(item.discountable ?? true);
    setPphApplicable(!!item.pphApplicable);
    setIsPassThrough(!!item.isPassThrough);
    setActive(item.active);
    setVariants(item.variants ?? []);
    setPriceTiers(item.priceTiers ?? []);
    setRecipe(item.recipe ?? []);
    setOnlinePrice(item.channelPrices?.online ? String(item.channelPrices.online) : '');
    setMemberPrice(item.channelPrices?.member ? String(item.channelPrices.member) : '');
    setEditorOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !unit.trim()) return;
    setSaving(true);
    try {
      const finalHpp =
        mode === 'recipe' && recipe.length > 0 && !manualHpp
          ? computedRecipeHpp
          : Math.max(0, Number(hpp) || 0);
      await onSaveItem(
        {
          name: name.trim(),
          category: category.trim(),
          mode,
          unit: unit.trim(),
          allowDecimal,
          minOrder: Math.max(0, Number(minOrder) || 0),
          buyUnit: buyUnit.trim(),
          buyToBaseFactor: Math.max(1, Number(buyToBaseFactor) || 1),
          barcode: barcode.trim(),
          price: Math.max(0, Number(price) || 0),
          hpp: finalHpp,
          manualHpp,
          stock: mode === 'direct' ? Math.max(0, Number(stock) || 0) : 0,
          minStock: mode === 'direct' ? Math.max(0, Number(minStock) || 0) : 0,
          yieldPercent: Math.min(100, Math.max(1, Number(yieldPercent) || 100)),
          directCost: Math.max(0, Number(directCost) || 0),
          taxable: isPassThrough ? false : taxable,
          discountable: isPassThrough ? false : discountable,
          pphApplicable: isPassThrough ? false : pphApplicable,
          isPassThrough,
          active,
          variants: variants.filter((v) => v.name.trim()),
          priceTiers: priceTiers.filter((t) => t.minQty > 0 && t.price >= 0),
          channelPrices: {
            online: Number(onlinePrice) > 0 ? Number(onlinePrice) : undefined,
            member: Number(memberPrice) > 0 ? Number(memberPrice) : undefined,
          },
          recipe: recipe.filter((r) => r.name.trim()),
        },
        editing?.id
      );
      setEditorOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleStockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockItem) return;
    const val = Number(adjQty);
    if (!Number.isFinite(val) || val < 0) return;
    setSaving(true);
    try {
      const sup = suppliers.find((s) => s.id === adjSupplierId);
      await onAdjustStock({
        item: stockItem,
        type: adjType,
        qtyInput: val,
        unitCost: adjType === 'restock' ? Number(adjCost) || stockItem.hpp : undefined,
        supplierId: sup?.id,
        supplierName: sup?.name,
        notes: adjNotes.trim(),
      });
      setStockItem(null);
      setAdjQty('');
      setAdjNotes('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#102120]">Katalog Universal</h1>
          <p className="text-xs text-[#556b68] mt-1">
            Barang jadi, produk resep/kemasan, maupun jasa murni dengan aturan satuan fleksibel.
          </p>
        </div>
        <button type="button" onClick={openCreate} className={primaryBtnCls}>
          <Plus className="w-4 h-4" strokeWidth={1.75} />
          <span>Tambah Item</span>
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#556b68] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.75} />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama item, kategori, atau barcode..."
            className={`${inputCls} pl-10`}
          />
        </div>
        <div className="inline-flex items-center p-1 rounded-xl bg-[#102120]/6 gap-1 overflow-x-auto no-scrollbar shrink-0">
          {(['all', 'direct', 'recipe', 'service'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setModeFilter(m)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                modeFilter === m ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68] hover:text-[#102120]'
              }`}
            >
              {m === 'all' ? 'Semua' : MODE_LABEL[m]}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Package className="w-6 h-6" strokeWidth={1.75} />}
          title="Belum ada item di katalog"
          description="Cukup isi Nama, Satuan Jual, dan Harga Jual untuk mulai. Fitur resep, varian, desimal, dan pajak dapat dinyalakan kapan saja."
          action={
            <button type="button" onClick={openCreate} className={primaryBtnCls}>
              <Plus className="w-4 h-4" strokeWidth={1.75} />
              <span>Tambah Item Pertama</span>
            </button>
          }
        />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((item) => {
            const margin =
              item.price > 0 && !item.isPassThrough
                ? Math.round(((item.price - item.hpp) / item.price) * 1000) / 10
                : 0;
            const low =
              item.mode === 'direct' &&
              (item.minStock ?? 0) > 0 &&
              (item.stock ?? 0) <= (item.minStock ?? 0);
            return (
              <div key={item.id} className="solid-card rounded-2xl p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs text-[#556b68] flex flex-wrap items-center gap-1">
                        <span>{MODE_LABEL[item.mode]}</span>
                        {item.category && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{item.category}</span>
                          </>
                        )}
                        {item.isPassThrough && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 font-medium">Titipan</span>
                          </>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-[#102120] mt-1 truncate">
                        {item.name}
                      </h3>
                    </div>
                    {item.mode === 'direct' ? (
                      <Boxes className="w-4 h-4 text-[#556b68] shrink-0 mt-1" strokeWidth={1.75} />
                    ) : (
                      <Wrench className="w-4 h-4 text-[#556b68] shrink-0 mt-1" strokeWidth={1.75} />
                    )}
                  </div>

                  <div className="mt-3 flex items-baseline justify-between gap-2 tabular-nums">
                    <div>
                      <span className="text-lg font-bold text-[#102120]">{formatRupiah(item.price)}</span>
                      <span className="text-xs text-[#556b68]"> / {item.unit}</span>
                    </div>
                    {canViewHpp && !item.isPassThrough && (
                      <span className="text-xs font-medium text-[#0F766E]">
                        Margin {margin}%
                      </span>
                    )}
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#556b68] tabular-nums">
                    {canViewHpp && !item.isPassThrough && (
                      <span>HPP {formatRupiah(item.hpp)}</span>
                    )}
                    {item.mode === 'direct' && (
                      <>
                        {canViewHpp && <span aria-hidden="true">·</span>}
                        <span className={low ? 'text-rose-700 font-medium' : ''}>
                          Stok {formatQty(item.stock ?? 0, !!item.allowDecimal)} {item.unit}
                        </span>
                      </>
                    )}
                    {item.allowDecimal && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Desimal</span>
                      </>
                    )}
                    {(item.minOrder ?? 1) > 1 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Min {item.minOrder} {item.unit}</span>
                      </>
                    )}
                    {(item.variants?.length ?? 0) > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{item.variants?.length} varian</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#102120]/7">
                  {item.mode === 'direct' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setStockItem(item);
                        setAdjType('restock');
                        setAdjQty('');
                        setAdjCost(String(item.hpp || 0));
                        setAdjSupplierId('');
                        setAdjNotes('');
                      }}
                      className="min-h-[44px] px-3 rounded-xl bg-white border border-[#102120]/12 text-[#102120] text-xs font-medium inline-flex items-center gap-2 hover:bg-[#f4f8f7] transition-colors"
                    >
                      <ArrowDownToLine className="w-4 h-4 text-[#556b68]" strokeWidth={1.75} />
                      <span>Stok / Opname</span>
                    </button>
                  ) : (
                    <span className="text-xs text-[#556b68]">
                      {item.mode === 'recipe' ? `${item.recipe?.length ?? 0} komponen` : 'Non-stok'}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    className="min-h-[44px] px-3 rounded-xl text-xs font-medium text-[#3c524f] hover:bg-[#f4f8f7] inline-flex items-center gap-2 transition-colors"
                  >
                    <Edit3 className="w-4 h-4 text-[#556b68]" strokeWidth={1.75} />
                    <span>Ubah</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Item Editor Modal — Progressive Disclosure */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editing ? `Ubah Item — ${editing.name}` : 'Tambah Item Baru'}
        subtitle="Isi 3 kolom wajib untuk mulai cepat, aktifkan opsi lanjutan sesuai kebutuhan."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {/* Core 3 fields + Mode */}
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Nama Item *">
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Kopi Susu / Pipa PVC / Jasa Akta"
                className={inputCls}
              />
            </Field>
            <Field label="Kategori (Opsional)">
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Kopi, Material, Kiloan, Honorarium"
                className={inputCls}
              />
            </Field>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <Field label="Satuan Jual *">
              <input
                type="text"
                required
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="pcs, kg, gr, m, cup, berkas"
                className={inputCls}
              />
            </Field>
            <Field label="Harga Jual (Rp) *">
              <input
                type="number"
                inputMode="numeric"
                min={0}
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0"
                className={`${inputCls} tabular-nums`}
              />
            </Field>
            <Field label="Mode Item">
              <select value={mode} onChange={(e) => setMode(e.target.value as ItemMode)} className={selectCls}>
                <option value="direct">Barang Jadi (Stok)</option>
                <option value="recipe">Resep / Komponen</option>
                <option value="service">Jasa Murni</option>
              </select>
            </Field>
          </div>

          <div className="pt-2 border-t border-[#102120]/8">
            <SwitchRow
              label="Tampilkan Opsi Lanjutan"
              description="Satuan desimal, minimum order, konversi, HPP/resep, varian, multi-harga, barcode & pajak"
              checked={showAdvanced}
              onChange={setShowAdvanced}
            />
          </div>

          {showAdvanced && (
            <div className="space-y-4 pt-2">
              {/* UoM & Barcode */}
              <div className="inset-surface rounded-xl p-4 space-y-3">
                <h4 className="text-xs font-semibold text-[#102120]">Satuan, Minimum Order &amp; Barcode</h4>
                <div className="grid sm:grid-cols-3 gap-3">
                  <Field label="Min. Order">
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.01"
                      value={minOrder}
                      onChange={(e) => setMinOrder(e.target.value)}
                      className={`${inputCls} tabular-nums`}
                    />
                  </Field>
                  <Field label="Satuan Beli (Opsional)" hint="Contoh: batang, dus, kg">
                    <input
                      type="text"
                      value={buyUnit}
                      onChange={(e) => setBuyUnit(e.target.value)}
                      placeholder="batang / kg"
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Isi ke Satuan Jual" hint="Contoh: 1 batang = 4 m">
                    <input
                      type="number"
                      inputMode="decimal"
                      min={1}
                      step="0.01"
                      value={buyToBaseFactor}
                      onChange={(e) => setBuyToBaseFactor(e.target.value)}
                      className={`${inputCls} tabular-nums`}
                    />
                  </Field>
                </div>
                <div className="grid sm:grid-cols-2 gap-3 items-center">
                  <Field label="Kode Barcode">
                    <input
                      type="text"
                      value={barcode}
                      onChange={(e) => setBarcode(e.target.value)}
                      placeholder="Opsional"
                      className={`${inputCls} tabular-nums`}
                    />
                  </Field>
                  <div className="pt-4">
                    <SwitchRow
                      label="Izinkan Qty Desimal"
                      description="Untuk kg, gram, meter, jam"
                      checked={allowDecimal}
                      onChange={setAllowDecimal}
                    />
                  </div>
                </div>
              </div>

              {/* HPP & Stock */}
              <div className="inset-surface rounded-xl p-4 space-y-3">
                <h4 className="text-xs font-semibold text-[#102120]">HPP &amp; Stok</h4>
                <div className="grid sm:grid-cols-3 gap-3">
                  <Field label={mode === 'recipe' && recipe.length > 0 && !manualHpp ? 'HPP Otomatis (Resep)' : 'HPP / Modal per Unit (Rp)'}>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      disabled={mode === 'recipe' && recipe.length > 0 && !manualHpp}
                      value={mode === 'recipe' && recipe.length > 0 && !manualHpp ? String(computedRecipeHpp) : hpp}
                      onChange={(e) => setHpp(e.target.value)}
                      className={`${inputCls} tabular-nums disabled:bg-[#eef3f2]`}
                    />
                  </Field>
                  {mode === 'direct' && (
                    <>
                      <Field label="Stok Saat Ini">
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="0.01"
                          value={stock}
                          onChange={(e) => setStock(e.target.value)}
                          className={`${inputCls} tabular-nums`}
                        />
                      </Field>
                      <Field label="Batas Peringatan Stok">
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="0.01"
                          value={minStock}
                          onChange={(e) => setMinStock(e.target.value)}
                          className={`${inputCls} tabular-nums`}
                        />
                      </Field>
                    </>
                  )}
                  {mode === 'recipe' && (
                    <>
                      <Field label="Biaya Langsung / Overhead">
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          value={directCost}
                          onChange={(e) => setDirectCost(e.target.value)}
                          className={`${inputCls} tabular-nums`}
                        />
                      </Field>
                      <Field label="Yield Bersih (%)">
                        <input
                          type="number"
                          inputMode="decimal"
                          min={1}
                          max={100}
                          value={yieldPercent}
                          onChange={(e) => setYieldPercent(e.target.value)}
                          className={`${inputCls} tabular-nums`}
                        />
                      </Field>
                    </>
                  )}
                </div>

                {mode === 'recipe' && (
                  <div className="space-y-3 pt-2 border-t border-[#102120]/7">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[#3c524f]">
                        Komponen Bahan &amp; Kemasan
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setRecipe((r) => [
                            ...r,
                            { name: '', qty: 1, unit: 'gr', unitCost: 0, yieldPercent: 100 },
                          ])
                        }
                        className="text-xs font-medium text-[#0F766E] hover:underline"
                      >
                        + Tambah Komponen
                      </button>
                    </div>
                    {recipe.map((comp, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                        <input
                          type="text"
                          value={comp.name}
                          onChange={(e) =>
                            setRecipe((r) =>
                              r.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                            )
                          }
                          placeholder="Bahan / kemasan"
                          className={`${inputCls} col-span-4`}
                        />
                        <input
                          type="number"
                          inputMode="decimal"
                          value={comp.qty}
                          onChange={(e) =>
                            setRecipe((r) =>
                              r.map((x, i) => (i === idx ? { ...x, qty: Number(e.target.value) || 0 } : x))
                            )
                          }
                          placeholder="Qty"
                          className={`${inputCls} col-span-2 tabular-nums`}
                        />
                        <input
                          type="text"
                          value={comp.unit}
                          onChange={(e) =>
                            setRecipe((r) =>
                              r.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x))
                            )
                          }
                          placeholder="unit"
                          className={`${inputCls} col-span-2`}
                        />
                        <input
                          type="number"
                          inputMode="numeric"
                          value={comp.unitCost}
                          onChange={(e) =>
                            setRecipe((r) =>
                              r.map((x, i) =>
                                i === idx ? { ...x, unitCost: Number(e.target.value) || 0 } : x
                              )
                            )
                          }
                          placeholder="Rp/unit"
                          className={`${inputCls} col-span-3 tabular-nums`}
                        />
                        <button
                          type="button"
                          onClick={() => setRecipe((r) => r.filter((_, i) => i !== idx))}
                          className="col-span-1 min-h-[44px] flex items-center justify-center text-rose-600 hover:bg-rose-50 rounded-xl"
                          aria-label="Hapus komponen"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                      </div>
                    ))}
                    <SwitchRow
                      label="Kunci HPP Manual"
                      description="Abaikan perhitungan otomatis resep"
                      checked={manualHpp}
                      onChange={setManualHpp}
                    />
                  </div>
                )}
              </div>

              {/* Variants */}
              <div className="inset-surface rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold text-[#102120]">Varian / Modifier</h4>
                  <button
                    type="button"
                    onClick={() =>
                      setVariants((v) => [...v, { id: makeId('var'), name: '', priceDelta: 0, hppDelta: 0 }])
                    }
                    className="text-xs font-medium text-[#0F766E] hover:underline"
                  >
                    + Tambah Varian
                  </button>
                </div>
                {variants.length === 0 ? (
                  <p className="text-xs text-[#697f7c]">Contoh: Large, Extra Shot, Ukuran XL.</p>
                ) : (
                  variants.map((v, idx) => (
                    <div key={v.id} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={v.name}
                        onChange={(e) =>
                          setVariants((arr) => arr.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                        }
                        placeholder="Nama varian"
                        className={`${inputCls} col-span-5`}
                      />
                      <input
                        type="number"
                        inputMode="numeric"
                        value={v.priceDelta}
                        onChange={(e) =>
                          setVariants((arr) =>
                            arr.map((x, i) => (i === idx ? { ...x, priceDelta: Number(e.target.value) || 0 } : x))
                          )
                        }
                        placeholder="+Harga"
                        className={`${inputCls} col-span-3 tabular-nums`}
                      />
                      <input
                        type="number"
                        inputMode="numeric"
                        value={v.hppDelta}
                        onChange={(e) =>
                          setVariants((arr) =>
                            arr.map((x, i) => (i === idx ? { ...x, hppDelta: Number(e.target.value) || 0 } : x))
                          )
                        }
                        placeholder="+HPP"
                        className={`${inputCls} col-span-3 tabular-nums`}
                      />
                      <button
                        type="button"
                        onClick={() => setVariants((arr) => arr.filter((_, i) => i !== idx))}
                        className="col-span-1 min-h-[44px] flex items-center justify-center text-rose-600 hover:bg-rose-50 rounded-xl"
                      >
                        <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                    </div>
                  ))
                )}
              </div>

              {/* Multi-price & Wholesale Tiers */}
              <div className="inset-surface rounded-xl p-4 space-y-3">
                <h4 className="text-xs font-semibold text-[#102120]">Multi-Harga (Kanal &amp; Grosir)</h4>
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Harga Kanal Online / Ojol (Rp)">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      value={onlinePrice}
                      onChange={(e) => setOnlinePrice(e.target.value)}
                      placeholder="Kosongkan jika sama"
                      className={`${inputCls} tabular-nums`}
                    />
                  </Field>
                  <Field label="Harga Member (Rp)">
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      value={memberPrice}
                      onChange={(e) => setMemberPrice(e.target.value)}
                      placeholder="Kosongkan jika sama"
                      className={`${inputCls} tabular-nums`}
                    />
                  </Field>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-[#102120]/7">
                  <span className="text-xs font-medium text-[#3c524f]">Harga Bertingkat (Grosir)</span>
                  <button
                    type="button"
                    onClick={() => setPriceTiers((t) => [...t, { minQty: 10, price: Number(price) || 0 }])}
                    className="text-xs font-medium text-[#0F766E] hover:underline"
                  >
                    + Tambah Tingkat
                  </button>
                </div>
                {priceTiers.map((t, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="number"
                      inputMode="decimal"
                      value={t.minQty}
                      onChange={(e) =>
                        setPriceTiers((arr) =>
                          arr.map((x, i) => (i === idx ? { ...x, minQty: Number(e.target.value) || 0 } : x))
                        )
                      }
                      placeholder="Min qty"
                      className={`${inputCls} col-span-5 tabular-nums`}
                    />
                    <input
                      type="number"
                      inputMode="numeric"
                      value={t.price}
                      onChange={(e) =>
                        setPriceTiers((arr) =>
                          arr.map((x, i) => (i === idx ? { ...x, price: Number(e.target.value) || 0 } : x))
                        )
                      }
                      placeholder="Harga / unit"
                      className={`${inputCls} col-span-6 tabular-nums`}
                    />
                    <button
                      type="button"
                      onClick={() => setPriceTiers((arr) => arr.filter((_, i) => i !== idx))}
                      className="col-span-1 min-h-[44px] flex items-center justify-center text-rose-600 hover:bg-rose-50 rounded-xl"
                    >
                      <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                    </button>
                  </div>
                ))}
              </div>

              {/* Tax & Accounting Flags */}
              <div className="inset-surface rounded-xl p-4 divide-y divide-[#102120]/7">
                <SwitchRow
                  label="Biaya Titipan / Non-Omzet"
                  description="Contoh: materai, PNBP, titipan ongkir (bebas diskon, pajak & PPh)"
                  checked={isPassThrough}
                  onChange={setIsPassThrough}
                />
                {!isPassThrough && (
                  <>
                    <SwitchRow label="Kena Pajak (PPN / PB1)" checked={taxable} onChange={setTaxable} />
                    <SwitchRow label="Boleh Kena Diskon Nota" checked={discountable} onChange={setDiscountable} />
                    <SwitchRow
                      label="Objek Potongan PPh"
                      description="Untuk honorarium jasa profesional / transaksi B2B"
                      checked={pphApplicable}
                      onChange={setPphApplicable}
                    />
                  </>
                )}
                <SwitchRow label="Tampilkan di Kasir" checked={active} onChange={setActive} />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            {editing ? (
              <button
                type="button"
                onClick={async () => {
                  await onDeleteItem(editing.id);
                  setEditorOpen(false);
                }}
                className={dangerBtnCls}
              >
                <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                <span>Hapus</span>
              </button>
            ) : (
              <div />
            )}
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setEditorOpen(false)} className={secondaryBtnCls}>
                Batal
              </button>
              <button type="submit" disabled={saving} className={primaryBtnCls}>
                {saving ? 'Menyimpan...' : 'Simpan Item'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Stock Adjustment Modal (Restock Moving Average, Opname, Waste) */}
      <Modal
        open={!!stockItem}
        onClose={() => setStockItem(null)}
        title={`Kelola Stok — ${stockItem?.name || ''}`}
        subtitle={`Stok saat ini: ${formatQty(stockItem?.stock ?? 0, !!stockItem?.allowDecimal)} ${stockItem?.unit || ''} · HPP: ${formatRupiah(stockItem?.hpp ?? 0)}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleStockSubmit} className="space-y-4">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#102120]/6">
            {(['restock', 'opname', 'waste'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setAdjType(t)}
                className={`min-h-[36px] rounded-lg text-xs font-medium transition-colors ${
                  adjType === t ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
                }`}
              >
                {t === 'restock' ? 'Stok Masuk' : t === 'opname' ? 'Opname' : 'Rusak/Waste'}
              </button>
            ))}
          </div>

          <Field
            label={
              adjType === 'restock'
                ? `Qty Masuk (${stockItem?.unit})`
                : adjType === 'opname'
                ? `Stok Fisik Sebenarnya (${stockItem?.unit})`
                : `Qty Rusak / Terbuang (${stockItem?.unit})`
            }
          >
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              required
              value={adjQty}
              onChange={(e) => setAdjQty(e.target.value)}
              className={`${inputCls} tabular-nums`}
            />
          </Field>

          {adjType === 'restock' && (
            <>
              <Field label={`Harga Beli per ${stockItem?.unit} (Rp)`} hint="Otomatis menghitung ulang HPP rata-rata (Moving Average).">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={adjCost}
                  onChange={(e) => setAdjCost(e.target.value)}
                  className={`${inputCls} tabular-nums`}
                />
              </Field>
              <Field label="Supplier (Opsional)">
                <select
                  value={adjSupplierId}
                  onChange={(e) => setAdjSupplierId(e.target.value)}
                  className={selectCls}
                >
                  <option value="">Tanpa supplier</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}

          <Field label="Catatan">
            <input
              type="text"
              value={adjNotes}
              onChange={(e) => setAdjNotes(e.target.value)}
              placeholder="Opsional"
              className={inputCls}
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setStockItem(null)} className={secondaryBtnCls}>
              Batal
            </button>
            <button type="submit" disabled={saving} className={primaryBtnCls}>
              {saving ? 'Memproses...' : 'Simpan Perubahan'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
