import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownToLine,
  Boxes,
  Edit3,
  LayoutGrid,
  List,
  MoreVertical,
  Package,
  Plus,
  Search,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  calcRecipeHpp,
  formatQty,
  formatRupiah,
  getItemPriceRange,
  getItemTotalStock,
  isItemLowStock,
} from '../lib/calculator';
import { makeId } from '../lib/crypto';
import type {
  Business,
  CatalogItem,
  ItemMode,
  ItemVariant,
  PriceTier,
  RecipeComponent,
  Supplier,
} from '../types/models';
import { readStoredEnum, VIEW_STATE_KEYS, writeStoredValue } from '../lib/viewState';
import { NumericInput } from '../components/NumericInput';
import { PriceMarkupInput } from '../components/PriceMarkupInput';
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
  direct: 'Barang',
  recipe: 'Komponen',
  service: 'Jasa',
};

export const CatalogView: React.FC<{
  business: Business;
  items: CatalogItem[];
  suppliers: Supplier[];
  canViewHpp: boolean;
  canManageCatalog?: boolean;
  onSaveSupplier?: (
    payload: Omit<Supplier, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<string>;
  onSaveItem: (
    payload: Omit<CatalogItem, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
  onAdjustStock: (params: {
    item: CatalogItem;
    variantId?: string;
    type: 'restock' | 'opname' | 'waste';
    qtyInput: number;
    unitCost?: number;
    supplierId?: string;
    supplierName?: string;
    notes?: string;
  }) => Promise<void>;
}> = ({
  business,
  items,
  suppliers,
  canViewHpp,
  canManageCatalog = true,
  onSaveSupplier,
  onSaveItem,
  onDeleteItem,
  onAdjustStock,
}) => {
  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | ItemMode>(() =>
    readStoredEnum<'all' | ItemMode>(
      VIEW_STATE_KEYS.catalogModeFilter,
      ['all', 'direct', 'recipe', 'service'],
      'all'
    )
  );
  const handleChangeModeFilter = (next: 'all' | ItemMode) => {
    setModeFilter(next);
    writeStoredValue(VIEW_STATE_KEYS.catalogModeFilter, next);
  };
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
    try {
      return localStorage.getItem('tera_catalog_view_mode') === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const handleChangeViewMode = (next: 'grid' | 'list') => {
    setViewMode(next);
    try {
      localStorage.setItem('tera_catalog_view_mode', next);
    } catch {
      // ignore storage errors
    }
  };
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<CatalogItem | null>(null);
  const [stockItem, setStockItem] = useState<CatalogItem | null>(null);
  const [catalogActionMenu, setCatalogActionMenu] = useState<{
    item: CatalogItem;
    right: number;
    top?: number;
    bottom?: number;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!catalogActionMenu) return;
    const close = () => setCatalogActionMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [catalogActionMenu]);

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
  const [supplierId, setSupplierId] = useState('');

  // Quick-add supplier modal state
  const [quickSupTarget, setQuickSupTarget] = useState<'item' | 'stock' | { variantIdx: number } | null>(null);
  const [quickSupName, setQuickSupName] = useState('');
  const [quickSupPhone, setQuickSupPhone] = useState('');
  const [savingQuickSup, setSavingQuickSup] = useState(false);

  // Stock modal states
  const [adjVariantId, setAdjVariantId] = useState('');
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
        (item.barcode || '').toLowerCase().includes(q) ||
        (item.variants ?? []).some((v) => (v.barcode || '').toLowerCase().includes(q))
      );
    });
  }, [items, search, modeFilter]);

  const computedRecipeHpp = useMemo(
    () => calcRecipeHpp(recipe, Number(directCost) || 0, Number(yieldPercent) || 100),
    [recipe, directCost, yieldPercent]
  );

  const activeBaseHpp =
    mode === 'recipe' && recipe.length > 0 && !manualHpp
      ? computedRecipeHpp
      : Math.max(0, Number(hpp) || 0);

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
    setSupplierId('');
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
    setVariants(
      (item.variants ?? []).map((v) => ({
        ...v,
        barcode: v.barcode || '',
        price: typeof v.price === 'number' ? v.price : Math.max(0, (item.price || 0) + (v.priceDelta || 0)),
        hpp: typeof v.hpp === 'number' ? v.hpp : Math.max(0, (item.hpp || 0) + (v.hppDelta || 0)),
        stock: item.mode === 'direct' ? (typeof v.stock === 'number' ? v.stock : 0) : undefined,
        minStock: item.mode === 'direct' ? (typeof v.minStock === 'number' ? v.minStock : 0) : undefined,
        channelPrices: v.channelPrices ? { ...v.channelPrices } : undefined,
        priceTiers: v.priceTiers ? v.priceTiers.map((t) => ({ ...t })) : [],
      }))
    );
    setPriceTiers(item.priceTiers ?? []);
    setRecipe(item.recipe ?? []);
    setOnlinePrice(item.channelPrices?.online ? String(item.channelPrices.online) : '');
    setMemberPrice(item.channelPrices?.member ? String(item.channelPrices.member) : '');
    setSupplierId(item.mode === 'direct' ? item.supplierId || '' : '');
    setEditorOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !unit.trim()) return;
    setSaving(true);
    try {
      const basePrice = Math.max(0, Number(price) || 0);
      const baseHpp =
        mode === 'recipe' && recipe.length > 0 && !manualHpp
          ? computedRecipeHpp
          : Math.max(0, Number(hpp) || 0);
      const cleanedVariants = variants
        .filter((v) => v.name.trim())
        .map((v) => {
          const vPrice = typeof v.price === 'number' ? Math.max(0, v.price) : Math.max(0, basePrice + (v.priceDelta || 0));
          const vHpp = typeof v.hpp === 'number' ? Math.max(0, v.hpp) : Math.max(0, baseHpp + (v.hppDelta || 0));
          const rawCp = v.channelPrices;
          const cleanedCp = rawCp
            ? {
                dine_in: rawCp.dine_in && rawCp.dine_in > 0 ? rawCp.dine_in : undefined,
                takeaway: rawCp.takeaway && rawCp.takeaway > 0 ? rawCp.takeaway : undefined,
                online: rawCp.online && rawCp.online > 0 ? rawCp.online : undefined,
                member: rawCp.member && rawCp.member > 0 ? rawCp.member : undefined,
                wholesale: rawCp.wholesale && rawCp.wholesale > 0 ? rawCp.wholesale : undefined,
              }
            : undefined;
          const hasAnyCp =
            !!cleanedCp &&
            Object.values(cleanedCp).some((val) => typeof val === 'number' && val > 0);
          const cleanedTiers = (v.priceTiers ?? []).filter((t) => t.minQty > 0 && t.price >= 0);
          const vSup = mode === 'direct' && v.supplierId ? suppliers.find((s) => s.id === v.supplierId) : undefined;
          return {
            ...v,
            name: v.name.trim(),
            barcode: v.barcode?.trim() || undefined,
            price: vPrice,
            hpp: vHpp,
            priceDelta: Math.round(vPrice - basePrice),
            hppDelta: Math.round(vHpp - baseHpp),
            stock: mode === 'direct' ? Math.max(0, Number(v.stock) || 0) : undefined,
            minStock: mode === 'direct' ? Math.max(0, Number(v.minStock) || 0) : undefined,
            supplierId: vSup?.id || (mode === 'direct' ? v.supplierId || undefined : undefined),
            supplierName: vSup?.name || (mode === 'direct' ? v.supplierName || undefined : undefined),
            channelPrices: hasAnyCp ? cleanedCp : undefined,
            priceTiers: cleanedTiers.length > 0 ? cleanedTiers : undefined,
          };
        });
      const finalStock =
        mode === 'direct'
          ? cleanedVariants.length > 0
            ? Math.round(cleanedVariants.reduce((s, v) => s + (v.stock ?? 0), 0) * 1000) / 1000
            : Math.max(0, Number(stock) || 0)
          : 0;
      const finalMinStock =
        mode === 'direct'
          ? cleanedVariants.length > 0
            ? Math.max(0, ...cleanedVariants.map((v) => v.minStock ?? 0))
            : Math.max(0, Number(minStock) || 0)
          : 0;
      const effectiveBasePrice = cleanedVariants.length > 0 ? Math.min(...cleanedVariants.map((v) => v.price)) : basePrice;
      const effectiveBaseHpp = cleanedVariants.length > 0 ? Math.min(...cleanedVariants.map((v) => v.hpp)) : baseHpp;
      const syncedVariants = cleanedVariants.map((v) => ({
        ...v,
        priceDelta: Math.round(v.price - effectiveBasePrice),
        hppDelta: Math.round(v.hpp - effectiveBaseHpp),
      }));

      const effectivePassThrough = !!business.enablePassThrough && isPassThrough;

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
          price: effectiveBasePrice,
          hpp: effectiveBaseHpp,
          manualHpp,
          stock: finalStock,
          minStock: finalMinStock,
          yieldPercent: Math.min(100, Math.max(1, Number(yieldPercent) || 100)),
          directCost: Math.max(0, Number(directCost) || 0),
          taxable: effectivePassThrough ? false : taxable,
          discountable: effectivePassThrough ? false : discountable,
          pphApplicable: effectivePassThrough ? false : pphApplicable,
          isPassThrough: effectivePassThrough,
          active,
          variants: syncedVariants,
          priceTiers: priceTiers.filter((t) => t.minQty > 0 && t.price >= 0),
          channelPrices: {
            online: Number(onlinePrice) > 0 ? Number(onlinePrice) : undefined,
            member: Number(memberPrice) > 0 ? Number(memberPrice) : undefined,
          },
          recipe: recipe.filter((r) => r.name.trim()),
          supplierId:
            mode === 'direct' && cleanedVariants.length === 0 && supplierId
              ? supplierId
              : undefined,
          supplierName:
            mode === 'direct' && cleanedVariants.length === 0 && supplierId
              ? suppliers.find((s) => s.id === supplierId)?.name || undefined
              : undefined,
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
        variantId: adjVariantId || undefined,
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

  const handleQuickSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveSupplier || !quickSupName.trim()) return;
    setSavingQuickSup(true);
    try {
      const newId = await onSaveSupplier({
        name: quickSupName.trim(),
        phone: quickSupPhone.trim(),
      });
      const newName = quickSupName.trim();
      if (quickSupTarget === 'item') {
        setSupplierId(newId);
      } else if (quickSupTarget === 'stock') {
        setAdjSupplierId(newId);
      } else if (quickSupTarget && typeof quickSupTarget === 'object') {
        const targetIdx = quickSupTarget.variantIdx;
        setVariants((arr) =>
          arr.map((x, i) =>
            i === targetIdx ? { ...x, supplierId: newId, supplierName: newName } : x
          )
        );
      }
      setQuickSupTarget(null);
      setQuickSupName('');
      setQuickSupPhone('');
    } finally {
      setSavingQuickSup(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="hidden md:block">
        <h1 className="text-2xl font-bold tracking-tight text-[#102120]">Katalog Universal</h1>
        <p className="text-xs text-[#556b68] mt-1">
          Barang, komponen, dan jasa dengan aturan satuan dan varian.
        </p>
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
        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center p-1 rounded-xl bg-[#102120]/6 gap-1 overflow-x-auto no-scrollbar min-w-0 flex-1 sm:flex-initial h-[44px]">
            {(['all', 'direct', 'recipe', 'service'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => handleChangeModeFilter(m)}
                className={`h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  modeFilter === m ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68] hover:text-[#102120]'
                }`}
              >
                {m === 'all' ? 'Semua' : MODE_LABEL[m]}
              </button>
            ))}
          </div>
          <div
            className="inline-flex items-center p-1 rounded-xl bg-[#102120]/6 gap-1 shrink-0 h-[44px]"
            role="group"
            aria-label="Mode tampilan katalog"
          >
            <button
              type="button"
              onClick={() => handleChangeViewMode('grid')}
              aria-label="Tampilan grid"
              aria-pressed={viewMode === 'grid'}
              title="Grid"
              className={`h-[36px] min-w-[36px] rounded-lg flex items-center justify-center transition-colors ${
                viewMode === 'grid' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68] hover:text-[#102120]'
              }`}
            >
              <LayoutGrid className="w-4 h-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => handleChangeViewMode('list')}
              aria-label="Tampilan list"
              aria-pressed={viewMode === 'list'}
              title="List"
              className={`h-[36px] min-w-[36px] rounded-lg flex items-center justify-center transition-colors ${
                viewMode === 'list' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68] hover:text-[#102120]'
              }`}
            >
              <List className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>
          {canManageCatalog && (
            <button
              type="button"
              onClick={openCreate}
              aria-label="Tambah Item"
              title="Tambah Item"
              className="h-[44px] w-11 rounded-xl bg-[#0F766E] text-white hover:bg-[#0D625C] active:scale-[0.99] flex items-center justify-center shrink-0 transition-all"
            >
              <Plus className="w-5 h-5" strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Package className="w-6 h-6" strokeWidth={1.75} />}
          title="Belum ada item di katalog"
          description={
            canManageCatalog
              ? 'Isi Nama, Satuan Jual, dan Harga Jual untuk mulai.'
              : 'Belum ada item yang ditambahkan oleh Pemilik atau Admin.'
          }
          action={
            canManageCatalog ? (
              <button type="button" onClick={openCreate} className={primaryBtnCls}>
                <Plus className="w-4 h-4" strokeWidth={1.75} />
                <span>Tambah Item Pertama</span>
              </button>
            ) : undefined
          }
        />
      ) : viewMode === 'list' ? (
        <div className="solid-card rounded-2xl divide-y divide-[#102120]/7 overflow-hidden">
          {filtered.map((item) => {
            const range = getItemPriceRange(item);
            const totalStock = getItemTotalStock(item);
            const low = isItemLowStock(item);
            const margin =
              item.price > 0 && !item.isPassThrough
                ? Math.round(((item.price - item.hpp) / item.price) * 1000) / 10
                : 0;
            const hasVars = (item.variants?.length ?? 0) > 0;
            return (
              <div
                key={item.id}
                onClick={canManageCatalog ? () => openEdit(item) : undefined}
                className={`px-3 py-2 sm:px-4 flex items-center justify-between gap-2 hover:bg-[#f4f8f7]/70 transition-colors ${
                  canManageCatalog ? 'cursor-pointer' : ''
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-baseline justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <h3 className="text-sm font-medium text-[#102120] truncate">{item.name}</h3>
                      {business.enablePassThrough && item.isPassThrough && (
                        <span className="text-[11px] font-medium text-amber-700 shrink-0">Titipan</span>
                      )}
                    </div>
                    <div className="text-right tabular-nums whitespace-nowrap shrink-0">
                      <span className="text-sm font-semibold text-[#102120]">
                        {range.isRange
                          ? `${formatRupiah(range.min)} – ${formatRupiah(range.max)}`
                          : formatRupiah(range.min)}
                      </span>
                      <span className="text-[11px] text-[#556b68]">/{item.unit}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-x-2 text-xs text-[#556b68] tabular-nums truncate">
                    <span className="shrink-0">{MODE_LABEL[item.mode]}</span>
                    {item.category && (
                      <span className="truncate">· {item.category}</span>
                    )}
                    {hasVars && (
                      <span className="shrink-0">· {item.variants?.length} var</span>
                    )}
                    {item.mode === 'direct' ? (
                      <span className={`shrink-0 ${low ? 'text-rose-700 font-medium' : ''}`}>
                        · Stok {formatQty(totalStock, !!item.allowDecimal)} {item.unit}
                      </span>
                    ) : (
                      <span className="shrink-0">
                        · {item.mode === 'recipe' ? `${item.recipe?.length ?? 0} komponen` : 'Non-stok'}
                      </span>
                    )}
                    {canViewHpp && !item.isPassThrough && !range.isRange && (
                      <span className="shrink-0 text-[#0F766E] font-medium">
                        · {margin}% <span className="hidden sm:inline text-[#556b68] font-normal">(HPP {formatRupiah(item.hpp)})</span>
                      </span>
                    )}
                    {item.mode === 'direct' && !hasVars && item.supplierName && (
                      <span className="hidden md:inline truncate">· {item.supplierName}</span>
                    )}
                  </div>
                </div>

                {canManageCatalog && (
                  <div
                    className="flex items-center gap-1 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (catalogActionMenu?.item.id === item.id) {
                          setCatalogActionMenu(null);
                          return;
                        }
                        const rect = e.currentTarget.getBoundingClientRect();
                        const right = Math.max(12, window.innerWidth - rect.right);
                        const estimatedHeight = item.mode === 'direct' ? 144 : 96;
                        const spaceBelow = window.innerHeight - rect.bottom - 84;
                        if (spaceBelow >= estimatedHeight) {
                          setCatalogActionMenu({ item, right, top: rect.bottom + 4 });
                        } else {
                          setCatalogActionMenu({ item, right, bottom: window.innerHeight - rect.top + 4 });
                        }
                      }}
                      aria-label={`Aksi ${item.name}`}
                      aria-expanded={catalogActionMenu?.item.id === item.id}
                      className={`inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl transition-colors ${
                        catalogActionMenu?.item.id === item.id
                          ? 'bg-[#102120]/8 text-[#102120]'
                          : 'text-[#556b68] hover:text-[#102120] hover:bg-[#102120]/6'
                      }`}
                    >
                      <MoreVertical className="w-4 h-4" strokeWidth={1.75} />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
          {filtered.map((item) => {
            const range = getItemPriceRange(item);
            const totalStock = getItemTotalStock(item);
            const low = isItemLowStock(item);
            const margin =
              item.price > 0 && !item.isPassThrough
                ? Math.round(((item.price - item.hpp) / item.price) * 1000) / 10
                : 0;
            const hasVars = (item.variants?.length ?? 0) > 0;
            return (
              <div
                key={item.id}
                onClick={canManageCatalog ? () => openEdit(item) : undefined}
                className={`solid-card rounded-2xl p-3 flex flex-col justify-between gap-2 transition-colors ${
                  canManageCatalog ? 'cursor-pointer hover:bg-[#f4f8f7]/40' : ''
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <div className="text-[11px] text-[#556b68] truncate">
                      {MODE_LABEL[item.mode]}
                      {item.category ? ` · ${item.category}` : ''}
                      {business.enablePassThrough && item.isPassThrough ? ' · Titipan' : ''}
                    </div>
                    {item.mode === 'direct' ? (
                      <Boxes className="w-4 h-4 text-[#556b68] shrink-0" strokeWidth={1.75} />
                    ) : (
                      <Wrench className="w-4 h-4 text-[#556b68] shrink-0" strokeWidth={1.75} />
                    )}
                  </div>

                  <h3 className="text-sm font-semibold text-[#102120] truncate">
                    {item.name}
                  </h3>

                  <div className="tabular-nums truncate">
                    <span className="text-sm font-bold text-[#102120]">
                      {range.isRange
                        ? `${formatRupiah(range.min)}–${formatRupiah(range.max)}`
                        : formatRupiah(range.min)}
                    </span>
                    <span className="text-[11px] text-[#556b68]">/{item.unit}</span>
                  </div>

                  <div className="text-[11px] text-[#556b68] tabular-nums truncate">
                    {item.mode === 'direct' ? (
                      <span className={low ? 'text-rose-700 font-medium' : ''}>
                        Stok {formatQty(totalStock, !!item.allowDecimal)} {item.unit}
                      </span>
                    ) : (
                      <span>{item.mode === 'recipe' ? `${item.recipe?.length ?? 0} komponen` : 'Non-stok'}</span>
                    )}
                    {hasVars && <span> · {item.variants?.length} var</span>}
                    {canViewHpp && !item.isPassThrough && !range.isRange && (
                      <span className="text-[#0F766E] font-medium"> · {margin}%</span>
                    )}
                  </div>
                </div>

                {canManageCatalog && (
                  <div
                    className="flex items-center justify-end pt-2 border-t border-[#102120]/7"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (catalogActionMenu?.item.id === item.id) {
                          setCatalogActionMenu(null);
                          return;
                        }
                        const rect = e.currentTarget.getBoundingClientRect();
                        const right = Math.max(12, window.innerWidth - rect.right);
                        const estimatedHeight = item.mode === 'direct' ? 144 : 96;
                        const spaceBelow = window.innerHeight - rect.bottom - 84;
                        if (spaceBelow >= estimatedHeight) {
                          setCatalogActionMenu({ item, right, top: rect.bottom + 4 });
                        } else {
                          setCatalogActionMenu({ item, right, bottom: window.innerHeight - rect.top + 4 });
                        }
                      }}
                      aria-label={`Aksi ${item.name}`}
                      aria-expanded={catalogActionMenu?.item.id === item.id}
                      className={`inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl transition-colors ${
                        catalogActionMenu?.item.id === item.id
                          ? 'bg-[#102120]/8 text-[#102120]'
                          : 'text-[#556b68] hover:text-[#102120] hover:bg-[#102120]/6'
                      }`}
                    >
                      <MoreVertical className="w-4 h-4" strokeWidth={1.75} />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Compact Floating Liquid Glass 3-Dot Action Popover for Catalog */}
      {catalogActionMenu &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-40"
              aria-hidden="true"
              onClick={() => setCatalogActionMenu(null)}
            />
            <div
              role="menu"
              style={{
                position: 'fixed',
                right: catalogActionMenu.right,
                top: catalogActionMenu.top,
                bottom: catalogActionMenu.bottom,
                zIndex: 50,
              }}
              className="liquid-glass-pill rounded-2xl p-1 min-w-[176px]"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const it = catalogActionMenu.item;
                  setCatalogActionMenu(null);
                  openEdit(it);
                }}
                className="w-full min-h-[44px] px-3 rounded-xl text-sm font-medium text-[#102120] flex items-center gap-3 hover:bg-[#102120]/6 transition-colors text-left"
              >
                <Edit3 className="w-4 h-4 text-[#556b68] shrink-0" strokeWidth={1.75} />
                <span>Ubah Item</span>
              </button>

              {catalogActionMenu.item.mode === 'direct' && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const it = catalogActionMenu.item;
                    setCatalogActionMenu(null);
                    const firstVar = it.variants?.[0];
                    setStockItem(it);
                    setAdjVariantId(firstVar ? firstVar.id : '');
                    setAdjType('restock');
                    setAdjQty('');
                    setAdjCost(String(firstVar?.hpp ?? it.hpp ?? 0));
                    setAdjSupplierId(firstVar?.supplierId || it.supplierId || '');
                    setAdjNotes('');
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl text-sm font-medium text-[#0F766E] flex items-center gap-3 hover:bg-[#0F766E]/8 transition-colors text-left"
                >
                  <ArrowDownToLine className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                  <span>Stok / Opname</span>
                </button>
              )}
            </div>
          </>,
          document.body
        )}

      {/* Item Editor Modal — Progressive Disclosure */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editing ? `Ubah Item — ${editing.name}` : 'Tambah Item Baru'}
        subtitle="Isi 3 kolom wajib untuk mulai cepat."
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

          <div className="grid sm:grid-cols-2 gap-4">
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
            <Field label="Kelompok Jenis">
              <select value={mode} onChange={(e) => setMode(e.target.value as ItemMode)} className={selectCls}>
                <option value="direct">Barang</option>
                <option value="recipe">Komponen</option>
                <option value="service">Jasa</option>
              </select>
            </Field>
            <div className="sm:col-span-2">
              <Field
                label={variants.length > 0 ? 'Harga Jual Dasar (Rp)' : 'Harga Jual (Rp / % Markup) *'}
                hint={variants.length > 0 ? 'Diatur per varian di bawah.' : undefined}
              >
                {variants.length > 0 ? (
                  <NumericInput
                    min={0}
                    allowEmpty
                    value={price}
                    onValueChange={(_, raw) => setPrice(raw)}
                    placeholder="0"
                    calcTitle="Harga Jual Dasar (Rp)"
                  />
                ) : (
                  <PriceMarkupInput
                    required
                    value={price}
                    costBasis={activeBaseHpp}
                    onValueChange={(_, raw) => setPrice(raw)}
                    placeholder="0"
                    calcTitle="Harga Jual"
                    showProfitHint={canViewHpp}
                  />
                )}
              </Field>
            </div>
          </div>

          <div className="pt-2 border-t border-[#102120]/8">
            <SwitchRow
              label="Tampilkan Opsi Lanjutan"
              description="Satuan, HPP, komponen, varian, multi-harga & pajak"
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
                    <NumericInput
                      allowDecimal
                      min={0}
                      value={minOrder}
                      onValueChange={(_, raw) => setMinOrder(raw)}
                      calcTitle="Min. Order"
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
                    <NumericInput
                      allowDecimal
                      min={1}
                      value={buyToBaseFactor}
                      onValueChange={(_, raw) => setBuyToBaseFactor(raw)}
                      calcTitle="Isi ke Satuan Jual"
                    />
                  </Field>
                </div>
                <div className="grid sm:grid-cols-2 gap-3 items-center">
                  <Field
                    label="Kode Barcode"
                    hint={variants.length > 0 ? 'Diatur per varian di bawah.' : undefined}
                  >
                    <input
                      type="text"
                      value={barcode}
                      disabled={variants.length > 0}
                      onChange={(e) => setBarcode(e.target.value)}
                      placeholder={variants.length > 0 ? 'Diatur per varian' : 'Opsional'}
                      className={`${inputCls} tabular-nums disabled:bg-[#eef3f2] disabled:text-[#697f7c]`}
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
                {variants.length > 0 ? (
                  <div className="space-y-2 text-xs text-[#556b68] leading-relaxed">
                    <p>
                      <span className="font-semibold text-[#102120]">Harga Jual, HPP, Stok{mode === 'direct' ? ', dan Supplier' : ''}</span> diatur per varian di bawah.
                    </p>
                    {mode === 'direct' && (
                      <p className="tabular-nums text-[#102120] font-medium">
                        Total stok dari {variants.filter((v) => v.name.trim()).length || variants.length} varian:{' '}
                        {formatQty(
                          variants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0),
                          allowDecimal
                        )}{' '}
                        {unit}
                      </p>
                    )}
                  </div>
                ) : (
                <div className="grid sm:grid-cols-3 gap-3">
                  <Field label={mode === 'recipe' && recipe.length > 0 && !manualHpp ? 'HPP Otomatis (Komponen)' : 'HPP / Modal per Unit (Rp)'}>
                    <NumericInput
                      min={0}
                      disabled={mode === 'recipe' && recipe.length > 0 && !manualHpp}
                      value={mode === 'recipe' && recipe.length > 0 && !manualHpp ? computedRecipeHpp : hpp}
                      onValueChange={(_, raw) => setHpp(raw)}
                      className="disabled:bg-[#eef3f2]"
                      calcTitle="HPP / Modal (Rp)"
                    />
                  </Field>
                  {mode === 'direct' && (
                    <>
                      <Field label="Stok Saat Ini">
                        <NumericInput
                          allowDecimal
                          min={0}
                          value={stock}
                          onValueChange={(_, raw) => setStock(raw)}
                          calcTitle="Stok Saat Ini"
                        />
                      </Field>
                      <Field label="Batas Peringatan Stok">
                        <NumericInput
                          allowDecimal
                          min={0}
                          value={minStock}
                          onValueChange={(_, raw) => setMinStock(raw)}
                          calcTitle="Batas Peringatan Stok"
                        />
                      </Field>
                    </>
                  )}
                  {mode === 'recipe' && (
                    <>
                      <Field label="Biaya Langsung / Overhead">
                        <NumericInput
                          min={0}
                          value={directCost}
                          onValueChange={(_, raw) => setDirectCost(raw)}
                          calcTitle="Biaya Langsung (Rp)"
                        />
                      </Field>
                      <Field label="Yield Bersih (%)">
                        <NumericInput
                          allowDecimal
                          maxDecimals={2}
                          min={1}
                          max={100}
                          value={yieldPercent}
                          onValueChange={(_, raw) => setYieldPercent(raw)}
                          calcTitle="Yield Bersih (%)"
                        />
                      </Field>
                    </>
                  )}
                </div>
                )}

                {mode === 'direct' && variants.length === 0 && (
                  <div className="pt-2 border-t border-[#102120]/7 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#3c524f]">Supplier (Opsional)</span>
                      {onSaveSupplier && (
                        <button
                          type="button"
                          onClick={() => {
                            setQuickSupName('');
                            setQuickSupPhone('');
                            setQuickSupTarget('item');
                          }}
                          className="text-xs font-semibold text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
                        >
                          + Supplier Baru
                        </button>
                      )}
                    </div>
                    <select
                      value={supplierId}
                      onChange={(e) => setSupplierId(e.target.value)}
                      className={selectCls}
                      aria-label="Supplier default barang"
                    >
                      <option value="">Tanpa supplier</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    <p className="text-xs text-[#697f7c]">
                      Otomatis dipilih saat Stok Masuk.
                    </p>
                  </div>
                )}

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
                      <div key={idx} className="bg-white border border-[#102120]/10 rounded-xl p-3 space-y-3">
                        <div className="flex items-end gap-2">
                          <div className="flex-1 min-w-0">
                            <Field label={`Bahan / Komponen ${idx + 1}`}>
                              <input
                                type="text"
                                value={comp.name}
                                onChange={(e) =>
                                  setRecipe((r) =>
                                    r.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                                  )
                                }
                                placeholder="Bahan / kemasan"
                                className={inputCls}
                              />
                            </Field>
                          </div>
                          <button
                            type="button"
                            onClick={() => setRecipe((r) => r.filter((_, i) => i !== idx))}
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-rose-600 hover:bg-rose-50 rounded-xl shrink-0"
                            aria-label="Hapus komponen"
                          >
                            <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                          </button>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          <Field label="Qty">
                            <NumericInput
                              allowDecimal
                              min={0}
                              value={comp.qty}
                              onValueChange={(num) =>
                                setRecipe((r) =>
                                  r.map((x, i) => (i === idx ? { ...x, qty: num } : x))
                                )
                              }
                              placeholder="1"
                              calcTitle="Qty Komponen"
                            />
                          </Field>
                          <Field label="Satuan">
                            <input
                              type="text"
                              value={comp.unit}
                              onChange={(e) =>
                                setRecipe((r) =>
                                  r.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x))
                                )
                              }
                              placeholder="gr / ml / pcs"
                              className={inputCls}
                            />
                          </Field>
                          <div className="col-span-2 sm:col-span-1">
                            <Field label="Harga / Satuan (Rp)">
                              <NumericInput
                                min={0}
                                value={comp.unitCost}
                                onValueChange={(num) =>
                                  setRecipe((r) =>
                                    r.map((x, i) =>
                                      i === idx ? { ...x, unitCost: num } : x
                                    )
                                  )
                                }
                                placeholder="0"
                                calcTitle="Harga Komponen (Rp)"
                              />
                            </Field>
                          </div>
                        </div>
                      </div>
                    ))}
                    <SwitchRow
                      label="Kunci HPP Manual"
                      description="Abaikan perhitungan otomatis komponen"
                      checked={manualHpp}
                      onChange={setManualHpp}
                    />
                  </div>
                )}
              </div>

              {/* Variants */}
              <div className="inset-surface rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-[#102120]">Varian</h4>
                    <p className="text-xs text-[#556b68] mt-1">
                      Atur barcode, harga, HPP, stok, dan grosir per varian.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const baseP = Math.max(0, Number(price) || 0);
                      const baseH = Math.max(0, Number(hpp) || 0);
                      setVariants((v) => [
                        ...v,
                        {
                          id: makeId('var'),
                          name: '',
                          barcode: '',
                          priceDelta: 0,
                          hppDelta: 0,
                          price: baseP,
                          hpp: baseH,
                          stock: mode === 'direct' ? 0 : undefined,
                          minStock: mode === 'direct' ? 0 : undefined,
                          supplierId: mode === 'direct' ? supplierId || undefined : undefined,
                          supplierName:
                            mode === 'direct' && supplierId
                              ? suppliers.find((s) => s.id === supplierId)?.name || undefined
                              : undefined,
                          channelPrices: undefined,
                          priceTiers: [],
                        },
                      ]);
                    }}
                    className="min-h-[36px] text-xs font-semibold text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
                  >
                    + Tambah Varian
                  </button>
                </div>
                {variants.length === 0 ? (
                  <p className="text-xs text-[#697f7c]">Contoh: 3 Kg, 12 Kg atau Regular, Large.</p>
                ) : (
                  <div className="space-y-3">
                    {variants.map((v, idx) => (
                      <div key={v.id} className="bg-white border border-[#102120]/10 rounded-xl p-3 space-y-3">
                        <div className="flex items-end gap-2">
                          <div className="grid sm:grid-cols-2 gap-3 flex-1 min-w-0">
                            <Field label={`Nama Varian ${idx + 1}`}>
                              <input
                                type="text"
                                required
                                value={v.name}
                                onChange={(e) =>
                                  setVariants((arr) =>
                                    arr.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                                  )
                                }
                                placeholder="Misal: 3 Kg / 12 Kg"
                                className={inputCls}
                              />
                            </Field>
                            <Field label="Kode Barcode Varian">
                              <input
                                type="text"
                                value={v.barcode ?? ''}
                                onChange={(e) =>
                                  setVariants((arr) =>
                                    arr.map((x, i) => (i === idx ? { ...x, barcode: e.target.value } : x))
                                  )
                                }
                                placeholder="Opsional"
                                className={`${inputCls} tabular-nums`}
                              />
                            </Field>
                          </div>
                          <button
                            type="button"
                            onClick={() => setVariants((arr) => arr.filter((_, i) => i !== idx))}
                            aria-label="Hapus varian"
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-rose-600 hover:bg-rose-50 rounded-xl shrink-0"
                          >
                            <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <Field label="HPP / Modal (Rp)">
                            <NumericInput
                              min={0}
                              value={v.hpp ?? 0}
                              onValueChange={(val) => {
                                setVariants((arr) =>
                                  arr.map((x, i) => (i === idx ? { ...x, hpp: val } : x))
                                );
                              }}
                              calcTitle={`HPP ${v.name || `Varian ${idx + 1}`} (Rp)`}
                            />
                          </Field>
                          <Field label="Harga Jual (Rp / % Markup)">
                            <PriceMarkupInput
                              value={v.price ?? 0}
                              costBasis={v.hpp ?? 0}
                              onValueChange={(val) => {
                                setVariants((arr) =>
                                  arr.map((x, i) => (i === idx ? { ...x, price: val } : x))
                                );
                              }}
                              calcTitle={`Harga Jual ${v.name || `Varian ${idx + 1}`}`}
                              showProfitHint={canViewHpp}
                            />
                          </Field>
                        </div>

                        {mode === 'direct' && (
                          <>
                            <div className="grid grid-cols-2 gap-3">
                              <Field label="Stok">
                                <NumericInput
                                  allowDecimal
                                  min={0}
                                  value={v.stock ?? 0}
                                  onValueChange={(val) => {
                                    setVariants((arr) =>
                                      arr.map((x, i) => (i === idx ? { ...x, stock: val } : x))
                                    );
                                  }}
                                  calcTitle={`Stok ${v.name || `Varian ${idx + 1}`}`}
                                />
                              </Field>
                              <Field label="Batas Stok">
                                <NumericInput
                                  allowDecimal
                                  min={0}
                                  value={v.minStock ?? 0}
                                  onValueChange={(val) => {
                                    setVariants((arr) =>
                                      arr.map((x, i) => (i === idx ? { ...x, minStock: val } : x))
                                    );
                                  }}
                                  calcTitle={`Batas Stok ${v.name || `Varian ${idx + 1}`}`}
                                />
                              </Field>
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-medium text-[#3c524f]">Supplier (Opsional)</span>
                                {onSaveSupplier && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setQuickSupName('');
                                      setQuickSupPhone('');
                                      setQuickSupTarget({ variantIdx: idx });
                                    }}
                                    className="text-xs font-semibold text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
                                  >
                                    + Supplier Baru
                                  </button>
                                )}
                              </div>
                              <select
                                value={v.supplierId ?? ''}
                                onChange={(e) => {
                                  const nextSupId = e.target.value;
                                  const nextSupName = suppliers.find((s) => s.id === nextSupId)?.name;
                                  setVariants((arr) =>
                                    arr.map((x, i) =>
                                      i === idx
                                        ? {
                                            ...x,
                                            supplierId: nextSupId || undefined,
                                            supplierName: nextSupName || undefined,
                                          }
                                        : x
                                    )
                                  );
                                }}
                                className={selectCls}
                                aria-label={`Supplier ${v.name || `Varian ${idx + 1}`}`}
                              >
                                <option value="">Tanpa supplier</option>
                                {suppliers.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </>
                        )}

                        <div className="pt-3 border-t border-[#102120]/7 space-y-3">
                          <div className="text-xs font-medium text-[#3c524f]">Multi-Harga Varian (Opsional)</div>
                          <div className="grid sm:grid-cols-2 gap-3">
                            <Field label="Harga Online / Ojol">
                              <PriceMarkupInput
                                allowEmpty
                                value={v.channelPrices?.online ?? ''}
                                costBasis={v.hpp ?? 0}
                                onValueChange={(num, raw) => {
                                  setVariants((arr) =>
                                    arr.map((x, i) =>
                                      i === idx
                                        ? {
                                            ...x,
                                            channelPrices: {
                                              ...x.channelPrices,
                                              online: raw === '' ? undefined : num,
                                            },
                                          }
                                        : x
                                    )
                                  );
                                }}
                                placeholder="Kosongkan jika sama"
                                calcTitle={`Harga Online ${v.name || `Varian ${idx + 1}`}`}
                                showProfitHint={canViewHpp}
                              />
                            </Field>
                            <Field label="Harga Member">
                              <PriceMarkupInput
                                allowEmpty
                                value={v.channelPrices?.member ?? ''}
                                costBasis={v.hpp ?? 0}
                                onValueChange={(num, raw) => {
                                  setVariants((arr) =>
                                    arr.map((x, i) =>
                                      i === idx
                                        ? {
                                            ...x,
                                            channelPrices: {
                                              ...x.channelPrices,
                                              member: raw === '' ? undefined : num,
                                            },
                                          }
                                        : x
                                    )
                                  );
                                }}
                                placeholder="Kosongkan jika sama"
                                calcTitle={`Harga Member ${v.name || `Varian ${idx + 1}`}`}
                                showProfitHint={canViewHpp}
                              />
                            </Field>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-2">
                            <span className="text-xs font-medium text-[#3c524f]">Harga Bertingkat (Grosir)</span>
                            <button
                              type="button"
                              onClick={() =>
                                setVariants((arr) =>
                                  arr.map((x, i) =>
                                    i === idx
                                      ? {
                                          ...x,
                                          priceTiers: [
                                            ...(x.priceTiers ?? []),
                                            { minQty: 10, price: x.price ?? 0 },
                                          ],
                                        }
                                      : x
                                  )
                                )
                              }
                              className="min-h-[36px] text-xs font-semibold text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
                            >
                              + Tambah Tingkat
                            </button>
                          </div>
                          {(v.priceTiers ?? []).map((t, tIdx) => (
                            <div key={tIdx} className="inset-surface rounded-xl p-3 space-y-3">
                              <div className="flex items-end gap-2">
                                <div className="flex-1 min-w-0">
                                  <Field label="Min. Qty">
                                    <NumericInput
                                      allowDecimal
                                      min={0}
                                      value={t.minQty}
                                      onValueChange={(val) => {
                                        setVariants((arr) =>
                                          arr.map((x, i) =>
                                            i === idx
                                              ? {
                                                  ...x,
                                                  priceTiers: (x.priceTiers ?? []).map((pt, j) =>
                                                    j === tIdx ? { ...pt, minQty: val } : pt
                                                  ),
                                                }
                                              : x
                                          )
                                        );
                                      }}
                                      placeholder="10"
                                      calcTitle="Min. Qty Grosir"
                                    />
                                  </Field>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setVariants((arr) =>
                                      arr.map((x, i) =>
                                        i === idx
                                          ? {
                                              ...x,
                                              priceTiers: (x.priceTiers ?? []).filter((_, j) => j !== tIdx),
                                            }
                                          : x
                                      )
                                    )
                                  }
                                  aria-label="Hapus tingkat grosir"
                                  className="min-h-[44px] min-w-[44px] flex items-center justify-center text-rose-600 hover:bg-rose-50 rounded-xl shrink-0"
                                >
                                  <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                                </button>
                              </div>
                              <Field label="Harga / Unit (Rp / %)">
                                <PriceMarkupInput
                                  value={t.price}
                                  costBasis={v.hpp ?? 0}
                                  onValueChange={(val) => {
                                    setVariants((arr) =>
                                      arr.map((x, i) =>
                                        i === idx
                                          ? {
                                              ...x,
                                              priceTiers: (x.priceTiers ?? []).map((pt, j) =>
                                                j === tIdx ? { ...pt, price: val } : pt
                                              ),
                                            }
                                          : x
                                      )
                                    );
                                  }}
                                  placeholder="0"
                                  calcTitle="Harga Grosir / Unit"
                                  showProfitHint={canViewHpp}
                                />
                              </Field>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Multi-price & Wholesale Tiers */}
              <div className="inset-surface rounded-xl p-4 space-y-3">
                <h4 className="text-xs font-semibold text-[#102120]">Multi-Harga (Kanal &amp; Grosir)</h4>
                {variants.length > 0 ? (
                  <div className="space-y-2 text-xs text-[#556b68] leading-relaxed">
                    <p>
                      <span className="font-semibold text-[#102120]">Harga Online, Member &amp; Grosir</span> diatur per varian di atas.
                    </p>
                    <p className="tabular-nums text-[#102120] font-medium">
                      {
                        variants.filter(
                          (v) =>
                            (v.channelPrices?.online ?? 0) > 0 ||
                            (v.channelPrices?.member ?? 0) > 0 ||
                            (v.channelPrices?.wholesale ?? 0) > 0 ||
                            (v.priceTiers?.length ?? 0) > 0
                        ).length
                      }{' '}
                      dari {variants.length} varian punya harga khusus.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="grid sm:grid-cols-2 gap-3">
                      <Field label="Harga Online / Ojol">
                        <PriceMarkupInput
                          allowEmpty
                          value={onlinePrice}
                          costBasis={activeBaseHpp}
                          onValueChange={(_, raw) => setOnlinePrice(raw)}
                          placeholder="Kosongkan jika sama"
                          calcTitle="Harga Online / Ojol"
                          showProfitHint={canViewHpp}
                        />
                      </Field>
                      <Field label="Harga Member">
                        <PriceMarkupInput
                          allowEmpty
                          value={memberPrice}
                          costBasis={activeBaseHpp}
                          onValueChange={(_, raw) => setMemberPrice(raw)}
                          placeholder="Kosongkan jika sama"
                          calcTitle="Harga Member"
                          showProfitHint={canViewHpp}
                        />
                      </Field>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#102120]/7">
                      <span className="text-xs font-medium text-[#3c524f]">Harga Bertingkat (Grosir)</span>
                      <button
                        type="button"
                        onClick={() => setPriceTiers((t) => [...t, { minQty: 10, price: Number(price) || 0 }])}
                        className="min-h-[36px] text-xs font-semibold text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
                      >
                        + Tambah Tingkat
                      </button>
                    </div>
                    {priceTiers.map((t, idx) => (
                      <div key={idx} className="bg-white border border-[#102120]/10 rounded-xl p-3 space-y-3">
                        <div className="flex items-end gap-2">
                          <div className="flex-1 min-w-0">
                            <Field label="Min. Qty">
                              <NumericInput
                                allowDecimal
                                min={0}
                                value={t.minQty}
                                onValueChange={(val) =>
                                  setPriceTiers((arr) =>
                                    arr.map((x, i) => (i === idx ? { ...x, minQty: val } : x))
                                  )
                                }
                                placeholder="10"
                                calcTitle="Min. Qty Grosir"
                              />
                            </Field>
                          </div>
                          <button
                            type="button"
                            onClick={() => setPriceTiers((arr) => arr.filter((_, i) => i !== idx))}
                            aria-label="Hapus tingkat grosir"
                            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-rose-600 hover:bg-rose-50 rounded-xl shrink-0"
                          >
                            <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                          </button>
                        </div>
                        <Field label="Harga / Unit (Rp / %)">
                          <PriceMarkupInput
                            value={t.price}
                            costBasis={activeBaseHpp}
                            onValueChange={(val) =>
                              setPriceTiers((arr) =>
                                arr.map((x, i) => (i === idx ? { ...x, price: val } : x))
                              )
                            }
                            placeholder="0"
                            calcTitle="Harga Grosir / Unit"
                            showProfitHint={canViewHpp}
                          />
                        </Field>
                      </div>
                    ))}
                  </>
                )}
              </div>

              {/* Tax & Accounting Flags */}
              <div className="inset-surface rounded-xl p-4 divide-y divide-[#102120]/7">
                {business.enablePassThrough && (
                  <SwitchRow
                    label="Biaya Titipan / Non-Omzet"
                    description="Contoh: materai, ongkir (bebas diskon & pajak)"
                    checked={isPassThrough}
                    onChange={setIsPassThrough}
                  />
                )}
                {!(business.enablePassThrough && isPassThrough) && (
                  <>
                    {business.taxEnabled && (
                      <SwitchRow
                        label={`Kena Pajak (${business.taxLabel || 'PPN / PB1'})`}
                        checked={taxable}
                        onChange={setTaxable}
                      />
                    )}
                    <SwitchRow label="Boleh Kena Diskon Nota" checked={discountable} onChange={setDiscountable} />
                    {business.pphEnabled && (
                      <SwitchRow
                        label={`Objek Potongan ${business.pphLabel || 'PPh'}`}
                        description="Untuk jasa profesional / transaksi B2B"
                        checked={pphApplicable}
                        onChange={setPphApplicable}
                      />
                    )}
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
      {(() => {
        const activeVar =
          stockItem?.variants && adjVariantId
            ? stockItem.variants.find((v) => v.id === adjVariantId) || null
            : null;
        const shownStock = activeVar
          ? activeVar.stock ?? 0
          : stockItem
          ? getItemTotalStock(stockItem)
          : 0;
        const shownHpp = activeVar
          ? typeof activeVar.hpp === 'number'
            ? activeVar.hpp
            : (stockItem?.hpp ?? 0) + (activeVar.hppDelta || 0)
          : stockItem?.hpp ?? 0;
        return (
      <Modal
        open={!!stockItem}
        onClose={() => setStockItem(null)}
        title={`Kelola Stok — ${stockItem?.name || ''}`}
        subtitle={`${activeVar ? `${activeVar.name} · ` : ''}Stok saat ini: ${formatQty(shownStock, !!stockItem?.allowDecimal)} ${stockItem?.unit || ''} · HPP: ${formatRupiah(shownHpp)}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleStockSubmit} className="space-y-4">
          {stockItem?.variants && stockItem.variants.length > 0 && (
            <Field label="Pilih Varian">
              <select
                value={adjVariantId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setAdjVariantId(nextId);
                  const matched = stockItem.variants?.find((v) => v.id === nextId);
                  if (matched) {
                    const mHpp =
                      typeof matched.hpp === 'number'
                        ? matched.hpp
                        : (stockItem.hpp ?? 0) + (matched.hppDelta || 0);
                    setAdjCost(String(mHpp));
                    setAdjSupplierId(matched.supplierId || stockItem.supplierId || '');
                  }
                }}
                className={selectCls}
              >
                {stockItem.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} (Stok {formatQty(v.stock ?? 0, !!stockItem.allowDecimal)})
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#102120]/6 h-[44px]">
            {(['restock', 'opname', 'waste'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setAdjType(t)}
                className={`h-[36px] rounded-lg text-xs font-medium transition-colors ${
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
            <NumericInput
              allowDecimal
              min={0}
              required
              value={adjQty}
              onValueChange={(_, raw) => setAdjQty(raw)}
              calcTitle="Qty Stok"
            />
          </Field>

          {adjType === 'restock' && (
            <>
              <Field label={`Harga Beli per ${stockItem?.unit} (Rp)`} hint="Otomatis hitung ulang HPP rata-rata.">
                <NumericInput
                  min={0}
                  value={adjCost}
                  onValueChange={(_, raw) => setAdjCost(raw)}
                  calcTitle={`Harga Beli / ${stockItem?.unit || 'unit'} (Rp)`}
                />
              </Field>
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#3c524f]">Supplier (Opsional)</span>
                  {onSaveSupplier && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickSupName('');
                        setQuickSupPhone('');
                        setQuickSupTarget('stock');
                      }}
                      className="text-xs font-semibold text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
                    >
                      + Supplier Baru
                    </button>
                  )}
                </div>
                <select
                  value={adjSupplierId}
                  onChange={(e) => setAdjSupplierId(e.target.value)}
                  className={selectCls}
                  aria-label="Supplier stok masuk"
                >
                  <option value="">Tanpa supplier</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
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
        );
      })()}

      {/* Quick-add Supplier Modal */}
      <Modal
        open={quickSupTarget !== null}
        onClose={() => setQuickSupTarget(null)}
        title="Tambah Supplier Baru"
        subtitle="Tersimpan ke daftar supplier dan langsung dipilih."
        maxWidth="max-w-sm"
      >
        <form onSubmit={handleQuickSaveSupplier} className="space-y-4">
          <Field label="Nama Supplier *">
            <input
              type="text"
              required
              value={quickSupName}
              onChange={(e) => setQuickSupName(e.target.value)}
              placeholder="Misal: PT Sumber Jaya / Agen Gas"
              className={inputCls}
            />
          </Field>
          <Field label="No. Telepon (Opsional)">
            <input
              type="text"
              value={quickSupPhone}
              onChange={(e) => setQuickSupPhone(e.target.value)}
              placeholder="0812-xxxx-xxxx"
              className={inputCls}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setQuickSupTarget(null)}
              className={secondaryBtnCls}
            >
              Batal
            </button>
            <button type="submit" disabled={savingQuickSup} className={primaryBtnCls}>
              {savingQuickSup ? 'Menyimpan...' : 'Simpan Supplier'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
