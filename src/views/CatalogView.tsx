import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDownToLine,
  Boxes,
  Edit3,
  FileSpreadsheet,
  ImagePlus,
  LayoutGrid,
  Link2,
  List,
  MoreVertical,
  Package,
  PackagePlus,
  Plus,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wrench,
  X,
} from 'lucide-react';
import {
  adjustFifoStockToTarget,
  calcRecipeHpp,
  formatQty,
  formatRupiah,
  getFifoCostTrend,
  getItemPriceRange,
  getItemTotalStock,
  isItemLowStock,
  normalizeFifoBatches,
} from '../lib/calculator';
import { makeId } from '../lib/crypto';
import type { RestockPaymentInput } from '../lib/store';
import type {
  Business,
  CatalogItem,
  ItemMode,
  ItemVariant,
  PaymentStatus,
  PriceTier,
  RecipeComponent,
  StockCostBatch,
  Supplier,
} from '../types/models';
import { readStoredEnum, VIEW_STATE_KEYS, writeStoredValue } from '../lib/viewState';
import {
  compressImageFileToDataUrl,
  DEFAULT_VARIANT_IMAGE_MAX_DIM,
  estimateEmbeddedImagesSize,
  isValidImageUrlInput,
  MAX_ITEM_EMBEDDED_IMAGES_BYTES,
  MAX_VARIANT_IMAGE_DATA_URL_LENGTH,
} from '../lib/imageUtils';
import { CatalogCsvModal } from '../components/CatalogCsvModal';
import { collectLowStockEntries, LowStockPoModal } from '../components/LowStockPoModal';
import { VariantImageCarousel } from '../components/VariantImageCarousel';
import { NumericInput } from '../components/NumericInput';
import { PriceMarkupInput } from '../components/PriceMarkupInput';
import { SearchableSelect } from '../components/SearchableSelect';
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
  textareaCls,
} from '../components/UI';

const PURCHASE_PAY_METHODS = ['Tunai', 'Transfer', 'QRIS', 'Debit/Kredit'];

function defaultDueDateInput(daysAhead = 7): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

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
    purchasePayment?: RestockPaymentInput;
  }) => Promise<void>;
  onReceivePurchase?: (params: {
    lines: {
      item: CatalogItem;
      variantId?: string;
      qty: number;
      unitCost: number;
    }[];
    supplierId?: string;
    supplierName?: string;
    notes?: string;
    purchasePayment: RestockPaymentInput;
  }) => Promise<void>;
  onToast?: (msg: string, tone?: 'success' | 'error' | 'info') => void;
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
  onReceivePurchase,
  onToast = () => {},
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
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [lowStockModalOpen, setLowStockModalOpen] = useState(false);
  const lowStockEntries = useMemo(
    () => collectLowStockEntries(items, suppliers),
    [items, suppliers]
  );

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
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageInputMode, setImageInputMode] = useState<'upload' | 'url'>('upload');
  const [imageProcessing, setImageProcessing] = useState(false);
  const [imageError, setImageError] = useState('');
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
  const [variantImgProcessingId, setVariantImgProcessingId] = useState('');
  const [variantImgUrlMode, setVariantImgUrlMode] = useState<Record<string, boolean>>({});
  const [variantImgErrors, setVariantImgErrors] = useState<Record<string, string>>({});
  const [priceTiers, setPriceTiers] = useState<PriceTier[]>([]);
  const [recipe, setRecipe] = useState<RecipeComponent[]>([]);
  const [onlinePrice, setOnlinePrice] = useState('');
  const [memberPrice, setMemberPrice] = useState('');
  const [supplierId, setSupplierId] = useState('');

  // Quick-add supplier modal state
  const [quickSupTarget, setQuickSupTarget] = useState<'item' | 'stock' | 'receive' | { variantIdx: number } | null>(null);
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
  const [adjPayStatus, setAdjPayStatus] = useState<PaymentStatus>('paid');
  const [adjPayMethod, setAdjPayMethod] = useState('Tunai');
  const [adjDpAmount, setAdjDpAmount] = useState('');
  const [adjDueDate, setAdjDueDate] = useState(() => defaultDueDateInput(7));
  const [adjDocRef, setAdjDocRef] = useState('');
  const [adjError, setAdjError] = useState('');

  // Multi-item Receive Goods ("Terima Barang") modal state
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [recSupplierId, setRecSupplierId] = useState('');
  const [recDocRef, setRecDocRef] = useState('');
  const [recNotes, setRecNotes] = useState('');
  const [recPayStatus, setRecPayStatus] = useState<PaymentStatus>('paid');
  const [recPayMethod, setRecPayMethod] = useState('Tunai');
  const [recDpAmount, setRecDpAmount] = useState('');
  const [recDueDate, setRecDueDate] = useState(() => defaultDueDateInput(7));
  const [recLines, setRecLines] = useState<
    { rowId: string; itemId: string; variantId: string; qty: string; unitCost: string }[]
  >([]);
  const [recError, setRecError] = useState('');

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
    setDescription('');
    setImageUrl('');
    setImageInputMode('upload');
    setImageError('');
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
    setVariantImgProcessingId('');
    setVariantImgUrlMode({});
    setVariantImgErrors({});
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
    setDescription(item.description || '');
    setImageUrl(item.imageUrl || '');
    setImageInputMode(item.imageUrl && !item.imageUrl.startsWith('data:') ? 'url' : 'upload');
    setImageError('');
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
        id: v.id || makeId('var'),
        barcode: v.barcode || '',
        price: typeof v.price === 'number' ? v.price : Math.max(0, (item.price || 0) + (v.priceDelta || 0)),
        hpp: typeof v.hpp === 'number' ? v.hpp : Math.max(0, (item.hpp || 0) + (v.hppDelta || 0)),
        stock: item.mode === 'direct' ? (typeof v.stock === 'number' ? v.stock : 0) : undefined,
        minStock: item.mode === 'direct' ? (typeof v.minStock === 'number' ? v.minStock : 0) : undefined,
        channelPrices: v.channelPrices ? { ...v.channelPrices } : undefined,
        priceTiers: v.priceTiers ? v.priceTiers.map((t) => ({ ...t })) : [],
        imageUrl: v.imageUrl || '',
      }))
    );
    setVariantImgProcessingId('');
    setVariantImgUrlMode({});
    setVariantImgErrors({});
    setPriceTiers(item.priceTiers ?? []);
    setRecipe(item.recipe ?? []);
    setOnlinePrice(item.channelPrices?.online ? String(item.channelPrices.online) : '');
    setMemberPrice(item.channelPrices?.member ? String(item.channelPrices.member) : '');
    setSupplierId(item.mode === 'direct' ? item.supplierId || '' : '');
    setEditorOpen(true);
  };

  const handleImageFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImageError('');
    setImageProcessing(true);
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setImageUrl(compressed);
      setImageInputMode('upload');
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Gagal memproses foto produk.');
    } finally {
      setImageProcessing(false);
    }
  };

  const handleVariantImageFileSelect = async (
    variantId: string,
    variantIdx: number,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setVariantImgErrors((prev) => ({ ...prev, [variantId]: '' }));
    setVariantImgProcessingId(variantId);
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxDim: DEFAULT_VARIANT_IMAGE_MAX_DIM,
        maxLength: MAX_VARIANT_IMAGE_DATA_URL_LENGTH,
      });
      const projectedTotal = estimateEmbeddedImagesSize(
        imageUrl.trim(),
        variants.map((x, i) => (i === variantIdx ? compressed : x.imageUrl))
      );
      if (projectedTotal > MAX_ITEM_EMBEDDED_IMAGES_BYTES) {
        setVariantImgErrors((prev) => ({
          ...prev,
          [variantId]: 'Total ukuran foto produk & varian melebihi batas ringan (~450 KB). Gunakan link URL https:// untuk varian tambahan.',
        }));
        return;
      }
      setVariants((arr) =>
        arr.map((x, i) => (i === variantIdx ? { ...x, imageUrl: compressed } : x))
      );
      setVariantImgUrlMode((prev) => ({ ...prev, [variantId]: false }));
    } catch (err) {
      setVariantImgErrors((prev) => ({
        ...prev,
        [variantId]: err instanceof Error ? err.message : 'Gagal memproses foto varian.',
      }));
    } finally {
      setVariantImgProcessingId('');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !unit.trim()) return;
    const cleanImg = imageUrl.trim();
    if (cleanImg && !isValidImageUrlInput(cleanImg)) {
      setImageError('Link foto harus diawali https:// atau http:// dan ukuran data foto tidak melebihi batas.');
      return;
    }
    const nextVarErrors: Record<string, string> = {};
    for (const v of variants) {
      if (!v.name.trim()) continue;
      const vImg = (v.imageUrl || '').trim();
      if (vImg && !isValidImageUrlInput(vImg)) {
        nextVarErrors[v.id] = 'Link foto varian harus diawali https:// atau http:// dan tidak melebihi batas ukuran.';
      }
    }
    if (Object.keys(nextVarErrors).length > 0) {
      setVariantImgErrors(nextVarErrors);
      return;
    }
    const totalEmbeddedBytes = estimateEmbeddedImagesSize(
      cleanImg,
      variants.filter((v) => v.name.trim()).map((v) => v.imageUrl?.trim())
    );
    if (totalEmbeddedBytes > MAX_ITEM_EMBEDDED_IMAGES_BYTES) {
      setImageError('Total ukuran foto upload (utama + varian) melebihi batas ringan (~450 KB). Hapus sebagian foto upload atau gunakan link URL https://.');
      return;
    }
    setImageError('');
    setVariantImgErrors({});
    setSaving(true);
    try {
      const basePrice = Math.max(0, Number(price) || 0);
      const baseHpp =
        mode === 'recipe' && recipe.length > 0 && !manualHpp
          ? computedRecipeHpp
          : Math.max(0, Number(hpp) || 0);
      const nowIso = new Date().toISOString();
      const cleanedVariants = variants
        .filter((v) => v.name.trim())
        .map((v) => {
          const origVar = editing?.variants?.find((ov) => ov.id === v.id);
          const vPrice = typeof v.price === 'number' ? Math.max(0, v.price) : Math.max(0, basePrice + (v.priceDelta || 0));
          const vHpp = typeof v.hpp === 'number' ? Math.max(0, v.hpp) : Math.max(0, baseHpp + (v.hppDelta || 0));
          const vStock = mode === 'direct' ? Math.max(0, Number(v.stock) || 0) : undefined;
          let vBatches: StockCostBatch[] | undefined;
          if (mode === 'direct' && typeof vStock === 'number') {
            if (origVar?.costBatches && origVar.costBatches.length > 0) {
              if (vStock !== (origVar.stock ?? 0)) {
                vBatches = adjustFifoStockToTarget({
                  batches: origVar.costBatches,
                  currentStock: Number(origVar.stock ?? 0),
                  currentHpp: vHpp,
                  targetStock: vStock,
                  manualHpp,
                }).nextBatches;
              } else if (origVar.costBatches.length === 1 && vHpp !== (origVar.hpp ?? 0)) {
                vBatches = [{ ...origVar.costBatches[0], unitCost: vHpp }];
              } else {
                vBatches = origVar.costBatches;
              }
            } else {
              vBatches =
                vStock > 0
                  ? [{ id: makeId('bat'), qtyRemaining: vStock, unitCost: vHpp, receivedAt: nowIso }]
                  : [];
            }
          }
          const vLastCost =
            mode === 'direct'
              ? origVar?.lastPurchaseCost ?? (vStock && vStock > 0 && vHpp > 0 ? vHpp : undefined)
              : undefined;
          const vPrevCost = mode === 'direct' ? origVar?.previousPurchaseCost : undefined;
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
            stock: vStock,
            minStock: mode === 'direct' ? Math.max(0, Number(v.minStock) || 0) : undefined,
            costBatches: vBatches,
            lastPurchaseCost: vLastCost,
            previousPurchaseCost: vPrevCost,
            supplierId: vSup?.id || (mode === 'direct' ? v.supplierId || undefined : undefined),
            supplierName: vSup?.name || (mode === 'direct' ? v.supplierName || undefined : undefined),
            channelPrices: hasAnyCp ? cleanedCp : undefined,
            priceTiers: cleanedTiers.length > 0 ? cleanedTiers : undefined,
            imageUrl: v.imageUrl?.trim() || undefined,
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

      let itemCostBatches: StockCostBatch[] | undefined;
      let itemLastPurchaseCost: number | undefined;
      let itemPreviousPurchaseCost: number | undefined;
      if (mode === 'direct' && syncedVariants.length === 0) {
        if (editing && editing.costBatches && editing.costBatches.length > 0) {
          if (finalStock !== (editing.stock ?? 0)) {
            itemCostBatches = adjustFifoStockToTarget({
              batches: editing.costBatches,
              currentStock: Number(editing.stock ?? 0),
              currentHpp: effectiveBaseHpp,
              targetStock: finalStock,
              manualHpp,
            }).nextBatches;
          } else if (editing.costBatches.length === 1 && effectiveBaseHpp !== (editing.hpp ?? 0)) {
            itemCostBatches = [{ ...editing.costBatches[0], unitCost: effectiveBaseHpp }];
          } else {
            itemCostBatches = editing.costBatches;
          }
        } else {
          itemCostBatches =
            finalStock > 0
              ? [{ id: makeId('bat'), qtyRemaining: finalStock, unitCost: effectiveBaseHpp, receivedAt: nowIso }]
              : [];
        }
        itemLastPurchaseCost =
          editing?.lastPurchaseCost ?? (finalStock > 0 && effectiveBaseHpp > 0 ? effectiveBaseHpp : undefined);
        itemPreviousPurchaseCost = editing?.previousPurchaseCost;
      }

      const effectivePassThrough = !!business.enablePassThrough && isPassThrough;

      await onSaveItem(
        {
          name: name.trim(),
          category: category.trim(),
          description: description.trim() ? description.trim().slice(0, 600) : undefined,
          imageUrl: cleanImg || undefined,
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
          costBatches: itemCostBatches,
          lastPurchaseCost: itemLastPurchaseCost,
          previousPurchaseCost: itemPreviousPurchaseCost,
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

  const directItems = useMemo(
    () => items.filter((it) => it.mode === 'direct'),
    [items]
  );

  const openReceiveModal = () => {
    const firstItem = directItems[0];
    const firstVar = firstItem?.variants?.[0];
    const initCost = firstVar
      ? typeof firstVar.hpp === 'number'
        ? firstVar.hpp
        : (firstItem?.hpp ?? 0) + (firstVar.hppDelta || 0)
      : firstItem?.hpp ?? 0;
    setRecSupplierId(firstVar?.supplierId || firstItem?.supplierId || '');
    setRecDocRef('');
    setRecNotes('');
    setRecPayStatus('paid');
    setRecPayMethod('Tunai');
    setRecDpAmount('');
    setRecDueDate(defaultDueDateInput(7));
    setRecError('');
    setRecLines(
      firstItem
        ? [
            {
              rowId: makeId('rl'),
              itemId: firstItem.id,
              variantId: firstVar ? firstVar.id : '',
              qty: '1',
              unitCost: String(initCost),
            },
          ]
        : []
    );
    setReceiveOpen(true);
  };

  const handleStockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockItem) return;
    const val = Number(adjQty);
    if (!Number.isFinite(val) || val < 0) return;

    const sup = suppliers.find((s) => s.id === adjSupplierId);
    const resolvedUnitCost = adjType === 'restock' ? Math.max(0, Number(adjCost) || 0) : undefined;
    const totalCost = adjType === 'restock' ? Math.round(val * (resolvedUnitCost ?? 0)) : 0;

    if (adjType === 'restock' && totalCost > 0 && adjPayStatus !== 'paid') {
      if (!sup) {
        setAdjError('Pilih atau tambahkan Supplier terlebih dahulu untuk mencatat DP/Hutang.');
        return;
      }
      if (adjPayStatus === 'partial') {
        const dpVal = Math.round(Number(adjDpAmount) || 0);
        if (dpVal <= 0) {
          setAdjError('Masukkan nominal DP yang dibayar (atau pilih Hutang jika belum bayar).');
          return;
        }
      }
    }

    setAdjError('');
    setSaving(true);
    try {
      await onAdjustStock({
        item: stockItem,
        variantId: adjVariantId || undefined,
        type: adjType,
        qtyInput: val,
        unitCost: resolvedUnitCost,
        supplierId: sup?.id,
        supplierName: sup?.name,
        notes: adjNotes.trim(),
        purchasePayment:
          adjType === 'restock'
            ? {
                paymentStatus: adjPayStatus,
                paidAmount: adjPayStatus === 'partial' ? Math.round(Number(adjDpAmount) || 0) : undefined,
                paymentMethod: adjPayMethod,
                dueDate: adjPayStatus !== 'paid' ? adjDueDate : undefined,
                purchaseNumber: adjDocRef.trim() || undefined,
              }
            : undefined,
      });
      setStockItem(null);
      setAdjQty('');
      setAdjNotes('');
      setAdjDpAmount('');
      setAdjDocRef('');
      setAdjError('');
    } finally {
      setSaving(false);
    }
  };

  const handleReceiveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onReceivePurchase) return;
    const validRows = recLines
      .map((r) => {
        const item = directItems.find((it) => it.id === r.itemId);
        const qty = Number(r.qty) || 0;
        const unitCost = Math.max(0, Number(r.unitCost) || 0);
        return { item, variantId: r.variantId || undefined, qty, unitCost };
      })
      .filter((r): r is { item: CatalogItem; variantId: string | undefined; qty: number; unitCost: number } => Boolean(r.item && r.qty > 0));

    if (validRows.length === 0) {
      setRecError('Tambahkan minimal satu barang dengan qty lebih dari 0.');
      return;
    }

    const totalCost = validRows.reduce((s, r) => s + Math.round(r.qty * r.unitCost), 0);
    const sup = suppliers.find((s) => s.id === recSupplierId);

    if (totalCost > 0 && recPayStatus !== 'paid') {
      if (!sup) {
        setRecError('Pilih atau tambahkan Supplier terlebih dahulu untuk mencatat DP/Hutang.');
        return;
      }
      if (recPayStatus === 'partial') {
        const dpVal = Math.round(Number(recDpAmount) || 0);
        if (dpVal <= 0) {
          setRecError('Masukkan nominal DP yang dibayar (atau pilih Hutang jika belum bayar).');
          return;
        }
      }
    }

    setRecError('');
    setSaving(true);
    try {
      await onReceivePurchase({
        lines: validRows,
        supplierId: sup?.id,
        supplierName: sup?.name,
        notes: recNotes.trim(),
        purchasePayment: {
          paymentStatus: recPayStatus,
          paidAmount: recPayStatus === 'partial' ? Math.round(Number(recDpAmount) || 0) : undefined,
          paymentMethod: recPayMethod,
          dueDate: recPayStatus !== 'paid' ? recDueDate : undefined,
          purchaseNumber: recDocRef.trim() || undefined,
        },
      });
      setReceiveOpen(false);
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
      } else if (quickSupTarget === 'receive') {
        setRecSupplierId(newId);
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
          {lowStockEntries.length > 0 && canManageCatalog && (
            <button
              type="button"
              onClick={() => setLowStockModalOpen(true)}
              aria-label="Stok menipis dan PO supplier"
              title="Stok Menipis & PO Supplier"
              className="h-[44px] px-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100 text-xs font-semibold inline-flex items-center gap-2 shrink-0 transition-colors whitespace-nowrap"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              <span className="tabular-nums">{lowStockEntries.length}</span>
            </button>
          )}
          {canManageCatalog && (
            <button
              type="button"
              onClick={() => setCsvModalOpen(true)}
              aria-label="Impor atau ekspor katalog CSV"
              title="Impor / Ekspor CSV (Excel)"
              className="h-[44px] w-11 rounded-xl bg-white border border-[#102120]/12 text-[#102120] hover:bg-[#f4f8f7] flex items-center justify-center shrink-0 transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#556b68]" strokeWidth={1.75} />
            </button>
          )}
          {canManageCatalog && onReceivePurchase && directItems.length > 0 && (
            <button
              type="button"
              onClick={openReceiveModal}
              aria-label="Terima barang dari supplier"
              title="Terima Barang (Stok Masuk Multi-Item)"
              className="h-[44px] px-3 rounded-xl bg-white border border-[#102120]/12 text-[#102120] hover:bg-[#f4f8f7] text-xs font-semibold inline-flex items-center gap-2 shrink-0 transition-colors whitespace-nowrap"
            >
              <PackagePlus className="w-4 h-4 text-[#0F766E] shrink-0" strokeWidth={1.75} />
              <span className="hidden sm:inline">Terima Barang</span>
            </button>
          )}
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
            const trend =
              canViewHpp && item.mode === 'direct'
                ? hasVars
                  ? (item.variants ?? [])
                      .map((v) => getFifoCostTrend(v))
                      .filter((t): t is NonNullable<typeof t> => !!t && t.diff !== 0)
                      .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))[0] || null
                  : getFifoCostTrend(item)
                : null;
            return (
              <div
                key={item.id}
                onClick={canManageCatalog ? () => openEdit(item) : undefined}
                className={`px-3 py-2 sm:px-4 flex items-center justify-between gap-3 hover:bg-[#f4f8f7]/70 transition-colors ${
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
                    {trend && trend.diff !== 0 && (
                      <span
                        className={`inline-flex items-center gap-1 shrink-0 font-medium ${
                          trend.diff > 0 ? 'text-amber-700' : 'text-[#0F766E]'
                        }`}
                      >
                        <span>·</span>
                        {trend.diff > 0 ? (
                          <TrendingUp className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                        ) : (
                          <TrendingDown className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                        )}
                        <span>
                          {trend.diff > 0 ? '+' : '-'}{formatRupiah(Math.abs(trend.diff))}
                        </span>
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
            const trend =
              canViewHpp && item.mode === 'direct'
                ? hasVars
                  ? (item.variants ?? [])
                      .map((v) => getFifoCostTrend(v))
                      .filter((t): t is NonNullable<typeof t> => !!t && t.diff !== 0)
                      .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))[0] || null
                  : getFifoCostTrend(item)
                : null;
            return (
              <div
                key={item.id}
                onClick={canManageCatalog ? () => openEdit(item) : undefined}
                className={`solid-card rounded-2xl p-3 relative flex flex-col justify-between gap-2 transition-colors ${
                  canManageCatalog ? 'cursor-pointer hover:bg-[#f4f8f7]/40' : ''
                }`}
              >
                <div className="min-w-0 space-y-1">
                  {(item.imageUrl || (item.variants ?? []).some((v) => !!v.imageUrl)) && (
                    <div className="mb-2">
                      <VariantImageCarousel
                        seedId={item.id}
                        alt={item.name}
                        parentImageUrl={item.imageUrl}
                        variants={item.variants}
                      />
                    </div>
                  )}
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
                  {trend && trend.diff !== 0 && (
                    <div
                      className={`inline-flex items-center gap-1 text-[11px] font-medium tabular-nums truncate max-w-full ${
                        trend.diff > 0 ? 'text-amber-700' : 'text-[#0F766E]'
                      }`}
                    >
                      {trend.diff > 0 ? (
                        <TrendingUp className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                      ) : (
                        <TrendingDown className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                      )}
                      <span className="truncate">
                        HPP {trend.diff > 0 ? `+${formatRupiah(trend.diff)}` : `-${formatRupiah(Math.abs(trend.diff))}`}
                      </span>
                    </div>
                  )}
                </div>

                {canManageCatalog && (
                  <div
                    className="absolute right-2 bottom-2"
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
                      className={`inline-flex items-center justify-center h-8 w-8 rounded-xl transition-colors ${
                        catalogActionMenu?.item.id === item.id
                          ? 'bg-[#102120]/10 text-[#102120]'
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
                    setAdjPayStatus('paid');
                    setAdjPayMethod('Tunai');
                    setAdjDpAmount('');
                    setAdjDueDate(defaultDueDateInput(7));
                    setAdjDocRef('');
                    setAdjError('');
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

          {/* Foto Produk (Maks 1) & Deskripsi untuk Katalog Publik */}
          <div className="inset-surface rounded-xl p-3 space-y-3">
            <div className="text-xs font-semibold text-[#102120]">
              Foto &amp; Deskripsi Produk (Opsional)
            </div>
            <div className="flex flex-col sm:flex-row items-start gap-3">
              <div className="w-20 h-20 rounded-xl overflow-hidden bg-white border border-[#102120]/10 flex items-center justify-center shrink-0">
                {imageUrl ? (
                  <img
                    src={imageUrl}
                    alt={name || 'Preview produk'}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Package className="w-6 h-6 text-[#556b68]" strokeWidth={1.75} />
                )}
              </div>
              <div className="flex-1 min-w-0 w-full space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="h-[36px] px-3 rounded-lg bg-white border border-[#102120]/12 text-xs font-semibold text-[#102120] hover:bg-[#f4f8f7] inline-flex items-center gap-2 cursor-pointer transition-colors">
                    <ImagePlus className="w-4 h-4 text-[#0F766E] shrink-0" strokeWidth={1.75} />
                    <span>{imageProcessing ? 'Memproses...' : imageUrl ? 'Ganti Foto' : 'Upload Foto'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={imageProcessing}
                      onChange={handleImageFileSelect}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setImageInputMode((m) => (m === 'url' ? 'upload' : 'url'))
                    }
                    className={`h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-2 border transition-colors ${
                      imageInputMode === 'url'
                        ? 'bg-[#0F766E]/10 border-[#0F766E]/30 text-[#0F766E]'
                        : 'bg-white border-[#102120]/12 text-[#556b68] hover:text-[#102120]'
                    }`}
                  >
                    <Link2 className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                    <span>Pakai Link</span>
                  </button>
                  {imageUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setImageUrl('');
                        setImageError('');
                      }}
                      className="h-[36px] px-3 rounded-lg text-xs font-medium text-rose-700 hover:bg-rose-50 inline-flex items-center gap-1 transition-colors"
                    >
                      <X className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
                {imageInputMode === 'url' && (
                  <input
                    type="url"
                    value={imageUrl.startsWith('data:') ? '' : imageUrl}
                    onChange={(e) => {
                      setImageUrl(e.target.value);
                      setImageError('');
                    }}
                    placeholder="https://contoh.com/foto-produk.jpg"
                    className={inputCls}
                  />
                )}
                <p className="text-[11px] text-[#556b68]">
                  Cukup 1 foto untuk pratinjau katalog publik. Foto upload dikompresi otomatis.
                </p>
                {imageError && <p className="text-xs text-rose-700">{imageError}</p>}
              </div>
            </div>
            <Field label="Deskripsi Produk" hint="Tampil di detail produk katalog publik (maks. 600 karakter).">
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={600}
                placeholder="Ceritakan keunggulan, ukuran, rasa, atau catatan produk..."
                className={textareaCls}
              />
            </Field>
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
                  <>
                    {canViewHpp && editing && editing.mode === 'direct' && (() => {
                      const activeBatches = normalizeFifoBatches(
                        editing.costBatches,
                        Number(stock) || 0,
                        Number(hpp) || 0
                      );
                      const trend = getFifoCostTrend(editing);
                      if (activeBatches.length <= 1 && (!trend || trend.diff === 0)) return null;
                      return (
                        <div className="bg-white border border-[#102120]/10 rounded-xl p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#102120]">
                              Antrean Batch Modal (FIFO)
                            </span>
                            {trend && trend.diff !== 0 && (
                              <span
                                className={`inline-flex items-center gap-1 text-xs font-medium tabular-nums ${
                                  trend.diff > 0 ? 'text-amber-700' : 'text-[#0F766E]'
                                }`}
                              >
                                {trend.diff > 0 ? (
                                  <TrendingUp className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                                ) : (
                                  <TrendingDown className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                                )}
                                <span>
                                  Beli terakhir {trend.diff > 0 ? 'naik' : 'turun'} {trend.diff > 0 ? '+' : '-'}
                                  {formatRupiah(Math.abs(trend.diff))} ({trend.diff > 0 ? '+' : ''}{trend.pct}%)
                                </span>
                              </span>
                            )}
                          </div>
                          {activeBatches.length > 0 && (
                            <div className="space-y-1">
                              {activeBatches.map((b, bIdx) => (
                                <div
                                  key={b.id}
                                  className="flex items-center justify-between gap-2 text-xs tabular-nums"
                                >
                                  <span className="text-[#556b68] truncate">
                                    {bIdx === 0 ? 'Aktif (Dipakai dulu)' : `Antrean #${bIdx + 1}`}
                                    {b.supplierName ? ` · ${b.supplierName}` : ''}
                                  </span>
                                  <span className="font-medium text-[#102120] whitespace-nowrap shrink-0">
                                    {formatQty(b.qtyRemaining, allowDecimal)} {unit} × {formatRupiah(b.unitCost)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()}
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
                      <SearchableSelect
                        value={supplierId}
                        onChange={setSupplierId}
                        emptyOptionLabel="Tanpa supplier"
                        searchPlaceholder="Cari supplier..."
                        ariaLabel="Supplier default barang"
                        options={suppliers.map((s) => ({
                          value: s.id,
                          label: s.name,
                          sublabel: s.phone || undefined,
                        }))}
                        quickAction={
                          onSaveSupplier
                            ? {
                                label: 'Supplier Baru',
                                onSelect: () => {
                                  setQuickSupName('');
                                  setQuickSupPhone('');
                                  setQuickSupTarget('item');
                                },
                              }
                            : undefined
                        }
                      />
                      <p className="text-xs text-[#697f7c]">
                        Otomatis dipilih saat Stok Masuk.
                      </p>
                    </div>
                  </>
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
                {editing && variants.length < (editing.variants?.length ?? 0) && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
                    Varian dihapus dari draf. Klik <span className="font-semibold">Simpan Item</span> di bawah agar perubahan tersimpan.
                  </div>
                )}
                {variants.length === 0 ? (
                  <p className="text-xs text-[#697f7c]">Contoh: 3 Kg, 12 Kg atau Regular, Large.</p>
                ) : (
                  <div className="space-y-3">
                    {variants.map((v, idx) => (
                      <div key={v.id} className="bg-white border border-[#102120]/10 rounded-xl p-3 space-y-3">
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#102120]/8">
                          <div className="text-xs font-semibold text-[#102120] truncate">
                            Varian {idx + 1}{v.name.trim() ? ` — ${v.name.trim()}` : ''}
                          </div>
                          <button
                            type="button"
                            onClick={() => setVariants((arr) => arr.filter((_, i) => i !== idx))}
                            aria-label={`Hapus varian ${v.name.trim() || idx + 1}`}
                            title="Hapus varian"
                            className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                          >
                            <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                            <span>Hapus</span>
                          </button>
                        </div>
                        <div className="grid sm:grid-cols-2 gap-3">
                          <Field label="Nama Varian">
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

                        {/* Foto Varian (kompresi ringan ~35–50 KB agar katalog tetap cepat) */}
                        <div className="inset-surface rounded-xl p-3 space-y-2">
                          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                            <div className="w-14 h-14 rounded-xl overflow-hidden bg-white border border-[#102120]/10 flex items-center justify-center shrink-0">
                              {v.imageUrl ? (
                                <img
                                  src={v.imageUrl}
                                  alt={v.name || `Foto varian ${idx + 1}`}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <Package className="w-5 h-5 text-[#556b68]" strokeWidth={1.75} />
                              )}
                            </div>
                            <div className="flex-1 min-w-0 w-full space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <label className="h-[36px] px-3 rounded-lg bg-white border border-[#102120]/12 text-xs font-semibold text-[#102120] hover:bg-[#f4f8f7] inline-flex items-center gap-2 cursor-pointer transition-colors">
                                  <ImagePlus className="w-4 h-4 text-[#0F766E] shrink-0" strokeWidth={1.75} />
                                  <span>
                                    {variantImgProcessingId === v.id
                                      ? 'Memproses...'
                                      : v.imageUrl
                                        ? 'Ganti Foto'
                                        : 'Foto Varian'}
                                  </span>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    disabled={variantImgProcessingId === v.id}
                                    onChange={(e) => handleVariantImageFileSelect(v.id, idx, e)}
                                    className="sr-only"
                                  />
                                </label>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setVariantImgUrlMode((prev) => ({ ...prev, [v.id]: !prev[v.id] }))
                                  }
                                  className={`h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1 border transition-colors ${
                                    variantImgUrlMode[v.id]
                                      ? 'bg-[#0F766E]/10 border-[#0F766E]/30 text-[#0F766E]'
                                      : 'bg-white border-[#102120]/12 text-[#556b68] hover:text-[#102120]'
                                  }`}
                                >
                                  <Link2 className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                                  <span>Link</span>
                                </button>
                                {v.imageUrl && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setVariants((arr) =>
                                        arr.map((x, i) => (i === idx ? { ...x, imageUrl: '' } : x))
                                      );
                                      setVariantImgErrors((prev) => ({ ...prev, [v.id]: '' }));
                                    }}
                                    className="h-[36px] px-3 rounded-lg text-xs font-medium text-rose-700 hover:bg-rose-50 inline-flex items-center gap-1 transition-colors"
                                  >
                                    <X className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                                    <span>Hapus</span>
                                  </button>
                                )}
                              </div>
                              {variantImgUrlMode[v.id] && (
                                <input
                                  type="url"
                                  value={(v.imageUrl || '').startsWith('data:') ? '' : (v.imageUrl || '')}
                                  onChange={(e) => {
                                    const nextUrl = e.target.value;
                                    setVariants((arr) =>
                                      arr.map((x, i) => (i === idx ? { ...x, imageUrl: nextUrl } : x))
                                    );
                                    setVariantImgErrors((prev) => ({ ...prev, [v.id]: '' }));
                                  }}
                                  placeholder="https://contoh.com/foto-varian.jpg"
                                  className={inputCls}
                                />
                              )}
                              <p className="text-[11px] text-[#556b68]">
                                Kompresi otomatis ringan (~35–50 KB) untuk slide otomatis di kartu katalog.
                              </p>
                              {variantImgErrors[v.id] && (
                                <p className="text-xs text-rose-700">{variantImgErrors[v.id]}</p>
                              )}
                            </div>
                          </div>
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
                            {canViewHpp && (() => {
                              const vBatches = normalizeFifoBatches(
                                v.costBatches,
                                Number(v.stock) || 0,
                                Number(v.hpp) || 0
                              );
                              const vTrend = getFifoCostTrend(v);
                              if (vBatches.length <= 1 && (!vTrend || vTrend.diff === 0)) return null;
                              return (
                                <div className="inset-surface rounded-xl p-3 space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-[#102120]">
                                      Antrean Batch Modal (FIFO)
                                    </span>
                                    {vTrend && vTrend.diff !== 0 && (
                                      <span
                                        className={`inline-flex items-center gap-1 text-xs font-medium tabular-nums ${
                                          vTrend.diff > 0 ? 'text-amber-700' : 'text-[#0F766E]'
                                        }`}
                                      >
                                        {vTrend.diff > 0 ? (
                                          <TrendingUp className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                                        ) : (
                                          <TrendingDown className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                                        )}
                                        <span>
                                          {vTrend.diff > 0 ? '+' : '-'}
                                          {formatRupiah(Math.abs(vTrend.diff))} ({vTrend.diff > 0 ? '+' : ''}{vTrend.pct}%)
                                        </span>
                                      </span>
                                    )}
                                  </div>
                                  {vBatches.length > 0 && (
                                    <div className="space-y-1">
                                      {vBatches.map((b, bIdx) => (
                                        <div
                                          key={b.id}
                                          className="flex items-center justify-between gap-2 text-xs tabular-nums"
                                        >
                                          <span className="text-[#556b68] truncate">
                                            {bIdx === 0 ? 'Aktif (Dipakai dulu)' : `Antrean #${bIdx + 1}`}
                                            {b.supplierName ? ` · ${b.supplierName}` : ''}
                                          </span>
                                          <span className="font-medium text-[#102120] whitespace-nowrap shrink-0">
                                            {formatQty(b.qtyRemaining, allowDecimal)} {unit} × {formatRupiah(b.unitCost)}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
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
                              <SearchableSelect
                                value={v.supplierId ?? ''}
                                onChange={(nextSupId) => {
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
                                emptyOptionLabel="Tanpa supplier"
                                searchPlaceholder="Cari supplier..."
                                ariaLabel={`Supplier ${v.name || `Varian ${idx + 1}`}`}
                                options={suppliers.map((s) => ({
                                  value: s.id,
                                  label: s.name,
                                  sublabel: s.phone || undefined,
                                }))}
                                quickAction={
                                  onSaveSupplier
                                    ? {
                                        label: 'Supplier Baru',
                                        onSelect: () => {
                                          setQuickSupName('');
                                          setQuickSupPhone('');
                                          setQuickSupTarget({ variantIdx: idx });
                                        },
                                      }
                                    : undefined
                                }
                              />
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
              <SearchableSelect
                value={adjVariantId}
                onChange={(nextId) => {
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
                searchPlaceholder="Cari varian..."
                ariaLabel="Pilih Varian"
                options={stockItem.variants.map((v) => ({
                  value: v.id,
                  label: `${v.name} (Stok ${formatQty(v.stock ?? 0, !!stockItem.allowDecimal)})`,
                }))}
              />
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
              <Field
                label={`Harga Beli per ${stockItem?.unit} (Rp)`}
                hint="Menambah batch FIFO baru. Penjualan memakai modal batch tertua dulu."
              >
                <NumericInput
                  min={0}
                  value={adjCost}
                  onValueChange={(_, raw) => setAdjCost(raw)}
                  calcTitle={`Harga Beli / ${stockItem?.unit || 'unit'} (Rp)`}
                />
              </Field>
              {canViewHpp && stockItem && (() => {
                const refCost = activeVar
                  ? activeVar.lastPurchaseCost ?? shownHpp
                  : stockItem.lastPurchaseCost ?? shownHpp;
                const enteredCost = Math.max(0, Math.round(Number(adjCost) || 0));
                if (refCost <= 0 || enteredCost <= 0 || enteredCost === refCost) return null;
                const diff = enteredCost - refCost;
                const pct = Math.round((diff / refCost) * 1000) / 10;
                return (
                  <div
                    className={`inline-flex items-center gap-1 text-xs font-medium tabular-nums ${
                      diff > 0 ? 'text-amber-700' : 'text-[#0F766E]'
                    }`}
                  >
                    {diff > 0 ? (
                      <TrendingUp className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                    ) : (
                      <TrendingDown className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                    )}
                    <span>
                      HPP {diff > 0 ? 'naik' : 'turun'} {diff > 0 ? '+' : '-'}
                      {formatRupiah(Math.abs(diff))} ({diff > 0 ? '+' : ''}{pct}%) dari modal terakhir {formatRupiah(refCost)}
                    </span>
                  </div>
                );
              })()}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#3c524f]">
                    Supplier {adjPayStatus === 'paid' ? '(Opsional)' : '(Wajib untuk DP/Hutang)'}
                  </span>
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
                <SearchableSelect
                  value={adjSupplierId}
                  onChange={(val) => {
                    setAdjSupplierId(val);
                    if (adjError) setAdjError('');
                  }}
                  emptyOptionLabel="Tanpa supplier"
                  searchPlaceholder="Cari supplier..."
                  ariaLabel="Supplier stok masuk"
                  options={suppliers.map((s) => ({
                    value: s.id,
                    label: s.name,
                    sublabel: s.phone || undefined,
                  }))}
                  quickAction={
                    onSaveSupplier
                      ? {
                          label: 'Supplier Baru',
                          onSelect: () => {
                            setQuickSupName('');
                            setQuickSupPhone('');
                            setQuickSupTarget('stock');
                          },
                        }
                      : undefined
                  }
                />
              </div>

              {/* Payment & Due Date Tracking */}
              {(() => {
                const qtyNum = Math.max(0, Number(adjQty) || 0);
                const costNum = Math.max(0, Number(adjCost) || 0);
                const totalTagihan = Math.round(qtyNum * costNum);
                const dpNum = adjPayStatus === 'partial' ? Math.min(totalTagihan, Math.max(0, Math.round(Number(adjDpAmount) || 0))) : 0;
                const sisaHutang =
                  adjPayStatus === 'paid'
                    ? 0
                    : adjPayStatus === 'partial'
                    ? Math.max(0, totalTagihan - dpNum)
                    : totalTagihan;
                return (
                  <div className="inset-surface rounded-2xl p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#102120]">Pembayaran Pembelian</span>
                      <span className="text-xs font-bold text-[#0F766E] tabular-nums">
                        Total: {formatRupiah(totalTagihan)}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#102120]/6 h-[44px]">
                      {(
                        [
                          ['paid', 'Lunas'],
                          ['partial', 'DP'],
                          ['unpaid', 'Hutang'],
                        ] as const
                      ).map(([st, lbl]) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => {
                            setAdjPayStatus(st);
                            setAdjError('');
                          }}
                          className={`h-[36px] rounded-lg text-xs font-medium transition-colors ${
                            adjPayStatus === st
                              ? 'bg-white text-[#102120] shadow-xs'
                              : 'text-[#556b68] hover:text-[#102120]'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>

                    {adjPayStatus !== 'unpaid' && (
                      <div className={`grid gap-3 ${adjPayStatus === 'partial' ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
                        {adjPayStatus === 'partial' && (
                          <Field label="Nominal DP (Rp)">
                            <NumericInput
                              min={0}
                              value={adjDpAmount}
                              onValueChange={(_, raw) => {
                                setAdjDpAmount(raw);
                                if (adjError) setAdjError('');
                              }}
                              calcTitle="Nominal DP (Rp)"
                            />
                          </Field>
                        )}
                        <Field label="Metode Pembayaran">
                          <select
                            value={adjPayMethod}
                            onChange={(e) => setAdjPayMethod(e.target.value)}
                            className={selectCls}
                          >
                            {PURCHASE_PAY_METHODS.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        </Field>
                      </div>
                    )}

                    <div className={`grid gap-3 ${adjPayStatus !== 'paid' ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
                      {adjPayStatus !== 'paid' && (
                        <Field label="Jatuh Tempo">
                          <input
                            type="date"
                            value={adjDueDate}
                            onChange={(e) => setAdjDueDate(e.target.value)}
                            className={inputCls}
                          />
                        </Field>
                      )}
                      <Field label="No. Nota / Surat Jalan">
                        <input
                          type="text"
                          value={adjDocRef}
                          onChange={(e) => setAdjDocRef(e.target.value)}
                          placeholder="Otomatis jika kosong"
                          className={inputCls}
                        />
                      </Field>
                    </div>

                    {adjPayStatus !== 'paid' && totalTagihan > 0 && (
                      <div className="flex items-center justify-between text-xs pt-2 border-t border-[#102120]/10 tabular-nums">
                        <span className="text-[#556b68]">Sisa Hutang ke Supplier</span>
                        <span className="font-bold text-amber-800">{formatRupiah(sisaHutang)}</span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </>
          )}

          {canViewHpp && stockItem && shownStock > 0 && (() => {
            const modalBatches = normalizeFifoBatches(
              activeVar ? activeVar.costBatches : stockItem.costBatches,
              shownStock,
              shownHpp
            );
            if (modalBatches.length === 0) return null;
            return (
              <div className="inset-surface rounded-xl p-3 space-y-2">
                <div className="text-xs font-semibold text-[#102120]">Antrean Batch Modal (FIFO)</div>
                <div className="space-y-1">
                  {modalBatches.map((b, bIdx) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between gap-2 text-xs tabular-nums"
                    >
                      <span className="text-[#556b68] truncate">
                        {bIdx === 0 ? 'Aktif (Dipakai dulu)' : `Antrean #${bIdx + 1}`}
                        {b.supplierName ? ` · ${b.supplierName}` : ''}
                        {b.referenceDoc ? ` · ${b.referenceDoc}` : ''}
                      </span>
                      <span className="font-medium text-[#102120] whitespace-nowrap shrink-0">
                        {formatQty(b.qtyRemaining, !!stockItem.allowDecimal)} {stockItem.unit} × {formatRupiah(b.unitCost)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          <Field label="Catatan">
            <input
              type="text"
              value={adjNotes}
              onChange={(e) => setAdjNotes(e.target.value)}
              placeholder="Opsional"
              className={inputCls}
            />
          </Field>

          {adjError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
              {adjError}
            </div>
          )}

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

      {/* Multi-item Receive Goods Modal */}
      <Modal
        open={receiveOpen}
        onClose={() => setReceiveOpen(false)}
        title="Terima Barang dari Supplier"
        subtitle="Catat beberapa barang datang sekaligus beserta status lunas, DP, atau hutang."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleReceiveSubmit} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#3c524f]">
                  Supplier {recPayStatus === 'paid' ? '(Opsional)' : '(Wajib untuk DP/Hutang)'}
                </span>
                {onSaveSupplier && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuickSupName('');
                      setQuickSupPhone('');
                      setQuickSupTarget('receive');
                    }}
                    className="text-xs font-semibold text-[#0F766E] hover:underline whitespace-nowrap shrink-0"
                  >
                    + Supplier Baru
                  </button>
                )}
              </div>
              <SearchableSelect
                value={recSupplierId}
                onChange={(val) => {
                  setRecSupplierId(val);
                  if (recError) setRecError('');
                }}
                emptyOptionLabel="Tanpa supplier"
                searchPlaceholder="Cari supplier..."
                ariaLabel="Supplier penerimaan barang"
                options={suppliers.map((s) => ({
                  value: s.id,
                  label: s.name,
                  sublabel: s.phone || undefined,
                }))}
                quickAction={
                  onSaveSupplier
                    ? {
                        label: 'Supplier Baru',
                        onSelect: () => {
                          setQuickSupName('');
                          setQuickSupPhone('');
                          setQuickSupTarget('receive');
                        },
                      }
                    : undefined
                }
              />
            </div>
            <Field label="No. Nota / Surat Jalan">
              <input
                type="text"
                value={recDocRef}
                onChange={(e) => setRecDocRef(e.target.value)}
                placeholder="Otomatis jika kosong"
                className={inputCls}
              />
            </Field>
          </div>

          <div className="inset-surface rounded-2xl p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#102120]">Daftar Barang Masuk</span>
              <button
                type="button"
                onClick={() => {
                  const first = directItems[0];
                  if (!first) return;
                  const firstVar = first.variants?.[0];
                  const initCost = firstVar
                    ? typeof firstVar.hpp === 'number'
                      ? firstVar.hpp
                      : (first.hpp ?? 0) + (firstVar.hppDelta || 0)
                    : first.hpp ?? 0;
                  setRecLines((prev) => [
                    ...prev,
                    {
                      rowId: makeId('rl'),
                      itemId: first.id,
                      variantId: firstVar ? firstVar.id : '',
                      qty: '1',
                      unitCost: String(initCost),
                    },
                  ]);
                }}
                className="text-xs font-semibold text-[#0F766E] hover:underline inline-flex items-center gap-1"
              >
                <Plus className="w-4 h-4" strokeWidth={1.75} />
                <span>Tambah Baris</span>
              </button>
            </div>

            <div className="space-y-2">
              {recLines.map((row) => {
                const it = directItems.find((x) => x.id === row.itemId);
                const vars = it?.variants ?? [];
                const lineTotal = Math.round((Number(row.qty) || 0) * (Number(row.unitCost) || 0));
                return (
                  <div
                    key={row.rowId}
                    className="bg-white border border-[#102120]/10 rounded-xl p-3 space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0 grid sm:grid-cols-2 gap-2">
                        <SearchableSelect
                          value={row.itemId}
                          onChange={(nextItemId) => {
                            const nextIt = directItems.find((x) => x.id === nextItemId);
                            const nextVar = nextIt?.variants?.[0];
                            const nextCost = nextVar
                              ? typeof nextVar.hpp === 'number'
                                ? nextVar.hpp
                                : (nextIt?.hpp ?? 0) + (nextVar.hppDelta || 0)
                              : nextIt?.hpp ?? 0;
                            setRecLines((prev) =>
                              prev.map((x) =>
                                x.rowId === row.rowId
                                  ? {
                                      ...x,
                                      itemId: nextItemId,
                                      variantId: nextVar ? nextVar.id : '',
                                      unitCost: String(nextCost),
                                    }
                                  : x
                              )
                            );
                          }}
                          searchPlaceholder="Cari barang..."
                          ariaLabel="Pilih barang"
                          options={directItems.map((d) => ({
                            value: d.id,
                            label: `${d.name} (${d.unit})`,
                            sublabel: d.category || undefined,
                          }))}
                        />
                        {vars.length > 0 && (
                          <SearchableSelect
                            value={row.variantId}
                            onChange={(nextVarId) => {
                              const nextVar = vars.find((v) => v.id === nextVarId);
                              const nextCost = nextVar
                                ? typeof nextVar.hpp === 'number'
                                  ? nextVar.hpp
                                  : (it?.hpp ?? 0) + (nextVar.hppDelta || 0)
                                : it?.hpp ?? 0;
                              setRecLines((prev) =>
                                prev.map((x) =>
                                  x.rowId === row.rowId
                                    ? { ...x, variantId: nextVarId, unitCost: String(nextCost) }
                                    : x
                                )
                              );
                            }}
                            searchPlaceholder="Cari varian..."
                            ariaLabel="Pilih varian barang"
                            options={vars.map((v) => ({
                              value: v.id,
                              label: `${v.name} (Stok ${formatQty(v.stock ?? 0, !!it?.allowDecimal)})`,
                            }))}
                          />
                        )}
                      </div>
                      {recLines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setRecLines((prev) => prev.filter((x) => x.rowId !== row.rowId))}
                          aria-label="Hapus baris barang"
                          className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 items-end">
                      <Field label={`Qty (${it?.unit || 'unit'})`}>
                        <NumericInput
                          allowDecimal
                          min={0}
                          value={row.qty}
                          onValueChange={(_, raw) =>
                            setRecLines((prev) =>
                              prev.map((x) => (x.rowId === row.rowId ? { ...x, qty: raw } : x))
                            )
                          }
                          calcTitle={`Qty ${it?.name || ''}`}
                        />
                      </Field>
                      <Field label="Harga Beli / Unit (Rp)">
                        <NumericInput
                          min={0}
                          value={row.unitCost}
                          onValueChange={(_, raw) =>
                            setRecLines((prev) =>
                              prev.map((x) => (x.rowId === row.rowId ? { ...x, unitCost: raw } : x))
                            )
                          }
                          calcTitle="Harga Beli / Unit"
                        />
                      </Field>
                      <div className="col-span-2 sm:col-span-1 flex items-center justify-between sm:block rounded-xl bg-[#f2f6f5] px-3 py-2 text-xs tabular-nums">
                        <span className="text-[#556b68] block text-[11px]">Subtotal</span>
                        <span className="font-semibold text-[#102120]">{formatRupiah(lineTotal)}</span>
                      </div>
                    </div>
                    {canViewHpp && it && (() => {
                      const activeRowVar = row.variantId ? vars.find((v) => v.id === row.variantId) : undefined;
                      const refCost = activeRowVar
                        ? activeRowVar.lastPurchaseCost ??
                          (typeof activeRowVar.hpp === 'number'
                            ? activeRowVar.hpp
                            : (it.hpp ?? 0) + (activeRowVar.hppDelta || 0))
                        : it.lastPurchaseCost ?? it.hpp ?? 0;
                      const enteredCost = Math.max(0, Math.round(Number(row.unitCost) || 0));
                      if (refCost <= 0 || enteredCost <= 0 || enteredCost === refCost) return null;
                      const diff = enteredCost - refCost;
                      const pct = Math.round((diff / refCost) * 1000) / 10;
                      return (
                        <div
                          className={`inline-flex items-center gap-1 text-xs font-medium tabular-nums ${
                            diff > 0 ? 'text-amber-700' : 'text-[#0F766E]'
                          }`}
                        >
                          {diff > 0 ? (
                            <TrendingUp className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                          ) : (
                            <TrendingDown className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                          )}
                          <span>
                            HPP {diff > 0 ? 'naik' : 'turun'} {diff > 0 ? '+' : '-'}
                            {formatRupiah(Math.abs(diff))} ({diff > 0 ? '+' : ''}{pct}%) dari {formatRupiah(refCost)}
                          </span>
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
          </div>

          {(() => {
            const totalTagihan = recLines.reduce(
              (s, r) => s + Math.round((Number(r.qty) || 0) * (Number(r.unitCost) || 0)),
              0
            );
            const dpNum =
              recPayStatus === 'partial'
                ? Math.min(totalTagihan, Math.max(0, Math.round(Number(recDpAmount) || 0)))
                : 0;
            const sisaHutang =
              recPayStatus === 'paid'
                ? 0
                : recPayStatus === 'partial'
                ? Math.max(0, totalTagihan - dpNum)
                : totalTagihan;
            return (
              <div className="inset-surface rounded-2xl p-3 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#102120]">Pembayaran Pembelian</span>
                  <span className="text-sm font-bold text-[#0F766E] tabular-nums">
                    Total: {formatRupiah(totalTagihan)}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#102120]/6 h-[44px]">
                  {(
                    [
                      ['paid', 'Lunas'],
                      ['partial', 'DP'],
                      ['unpaid', 'Hutang'],
                    ] as const
                  ).map(([st, lbl]) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setRecPayStatus(st);
                        setRecError('');
                      }}
                      className={`h-[36px] rounded-lg text-xs font-medium transition-colors ${
                        recPayStatus === st
                          ? 'bg-white text-[#102120] shadow-xs'
                          : 'text-[#556b68] hover:text-[#102120]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                {recPayStatus !== 'unpaid' && (
                  <div className={`grid gap-3 ${recPayStatus === 'partial' ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
                    {recPayStatus === 'partial' && (
                      <Field label="Nominal DP (Rp)">
                        <NumericInput
                          min={0}
                          value={recDpAmount}
                          onValueChange={(_, raw) => {
                            setRecDpAmount(raw);
                            if (recError) setRecError('');
                          }}
                          calcTitle="Nominal DP (Rp)"
                        />
                      </Field>
                    )}
                    <Field label="Metode Pembayaran">
                      <select
                        value={recPayMethod}
                        onChange={(e) => setRecPayMethod(e.target.value)}
                        className={selectCls}
                      >
                        {PURCHASE_PAY_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                )}

                <div className={`grid gap-3 ${recPayStatus !== 'paid' ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
                  {recPayStatus !== 'paid' && (
                    <Field label="Jatuh Tempo">
                      <input
                        type="date"
                        value={recDueDate}
                        onChange={(e) => setRecDueDate(e.target.value)}
                        className={inputCls}
                      />
                    </Field>
                  )}
                  <Field label="Catatan">
                    <input
                      type="text"
                      value={recNotes}
                      onChange={(e) => setRecNotes(e.target.value)}
                      placeholder="Opsional"
                      className={inputCls}
                    />
                  </Field>
                </div>

                {recPayStatus !== 'paid' && totalTagihan > 0 && (
                  <div className="flex items-center justify-between text-xs pt-2 border-t border-[#102120]/10 tabular-nums">
                    <span className="text-[#556b68]">Sisa Hutang ke Supplier</span>
                    <span className="font-bold text-amber-800">{formatRupiah(sisaHutang)}</span>
                  </div>
                )}
              </div>
            );
          })()}

          {recError && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
              {recError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setReceiveOpen(false)} className={secondaryBtnCls}>
              Batal
            </button>
            <button type="submit" disabled={saving} className={primaryBtnCls}>
              {saving ? 'Menyimpan...' : 'Simpan Penerimaan'}
            </button>
          </div>
        </form>
      </Modal>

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

      <CatalogCsvModal
        open={csvModalOpen}
        onClose={() => setCsvModalOpen(false)}
        business={business}
        items={items}
        onSaveItem={onSaveItem}
        onToast={onToast}
      />

      <LowStockPoModal
        open={lowStockModalOpen}
        onClose={() => setLowStockModalOpen(false)}
        business={business}
        entries={lowStockEntries}
        suppliers={suppliers}
        onToast={onToast}
      />
    </div>
  );
};
