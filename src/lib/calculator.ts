import type {
  BatchAllocation,
  BillingLine,
  BillingSettings,
  BillingSummary,
  Business,
  CatalogItem,
  Channel,
  ChargeItem,
  ComputedCharge,
  ComputedLine,
  CustomerTier,
  ItemVariant,
  RecipeComponent,
  StockCostBatch,
} from '../types/models';

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value);
}

export function roundQty(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 1000) / 1000;
}

export function formatRupiah(value: number): string {
  const num = Number.isFinite(value) ? Math.round(value) : 0;
  const sign = num < 0 ? '-' : '';
  return `${sign}Rp ${Math.abs(num).toLocaleString('id-ID')}`;
}

export function formatQty(value: number, allowDecimal = true): string {
  if (!Number.isFinite(value)) return '0';
  if (!allowDecimal) return String(Math.round(value));
  const rounded = roundQty(value);
  return rounded.toLocaleString('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
}

export function formatDateTimeID(input: unknown, timezone = 'Asia/Jakarta'): string {
  if (!input) return '-';
  let date: Date;
  if (typeof input === 'object' && input !== null && 'toDate' in input && typeof (input as { toDate: () => Date }).toDate === 'function') {
    date = (input as { toDate: () => Date }).toDate();
  } else if (typeof input === 'string' || typeof input === 'number') {
    date = new Date(input);
  } else if (input instanceof Date) {
    date = input;
  } else {
    return '-';
  }
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('id-ID', {
    timeZone: timezone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function todayDateInput(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function defaultBillingSettingsFromBusiness(business: Business | null): BillingSettings {
  return {
    notaDiscountType: 'percent',
    notaDiscountValue: 0,
    allowStackDiscount: business?.allowStackDiscount ?? true,
    taxEnabled: business?.taxEnabled ?? false,
    taxLabel: business?.taxLabel || 'PPN',
    taxRate: business?.taxRate ?? 11,
    taxMode: business?.taxMode ?? 'exclusive',
    serviceEnabled: business?.serviceEnabled ?? false,
    serviceLabel: business?.serviceLabel || 'Biaya Layanan',
    serviceRate: business?.serviceRate ?? 0,
    serviceTaxable: business?.serviceTaxable ?? true,
    pphEnabled: business?.pphEnabled ?? false,
    pphLabel: business?.pphLabel || 'PPh 23',
    pphRate: business?.pphRate ?? 2,
    roundingEnabled: business?.roundingEnabled ?? false,
    roundingStep: business?.roundingStep ?? 100,
  };
}

/**
 * Computes HPP for recipe/component items factoring per-component yield/waste and direct cost.
 */
export function calcRecipeHpp(recipe: RecipeComponent[] = [], directCost = 0, itemYieldPercent = 100): number {
  const componentsTotal = recipe.reduce((sum, comp) => {
    const qty = Math.max(0, Number(comp.qty) || 0);
    const unitCost = Math.max(0, Number(comp.unitCost) || 0);
    const y = Math.min(100, Math.max(1, Number(comp.yieldPercent) || 100));
    const effectiveCost = (qty * unitCost) / (y / 100);
    return sum + effectiveCost;
  }, 0);
  const safeYield = Math.min(100, Math.max(1, Number(itemYieldPercent) || 100));
  return roundMoney((componentsTotal + Math.max(0, directCost || 0)) / (safeYield / 100));
}

/**
 * Moving Average Cost recalculation on restock (kept for legacy fallback/compatibility).
 */
export function calcMovingAverageHpp(
  currentStock: number,
  currentHpp: number,
  incomingQty: number,
  incomingUnitCost: number
): number {
  const safeStock = Math.max(0, currentStock || 0);
  const safeQty = Math.max(0, incomingQty || 0);
  if (safeQty <= 0) return roundMoney(currentHpp);
  const totalQty = safeStock + safeQty;
  if (totalQty <= 0) return roundMoney(incomingUnitCost);
  const totalValue = safeStock * Math.max(0, currentHpp || 0) + safeQty * Math.max(0, incomingUnitCost || 0);
  return roundMoney(totalValue / totalQty);
}

const MAX_FIFO_BATCHES = 50;

function makeBatchId(): string {
  return `bat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function compactFifoBatches(
  batches: StockCostBatch[],
  maxBatches = MAX_FIFO_BATCHES
): StockCostBatch[] {
  if (batches.length <= maxBatches) return batches;
  const overflowCount = batches.length - maxBatches + 1;
  const overflow = batches.slice(0, overflowCount);
  const tail = batches.slice(overflowCount);
  const sumQty = roundQty(overflow.reduce((s, b) => s + Math.max(0, b.qtyRemaining || 0), 0));
  if (sumQty <= 0) return tail;
  const sumVal = overflow.reduce(
    (s, b) => s + Math.max(0, b.qtyRemaining || 0) * Math.max(0, b.unitCost || 0),
    0
  );
  const merged: StockCostBatch = {
    id: overflow[0]?.id || makeBatchId(),
    qtyRemaining: sumQty,
    unitCost: roundMoney(sumVal / sumQty),
    receivedAt: overflow[0]?.receivedAt || '',
    ...(overflow[0]?.supplierId ? { supplierId: overflow[0].supplierId } : {}),
    ...(overflow[0]?.supplierName ? { supplierName: overflow[0].supplierName } : {}),
    ...(overflow[0]?.referenceDoc ? { referenceDoc: overflow[0].referenceDoc } : {}),
  };
  return [merged, ...tail];
}

export function normalizeFifoBatches(
  batches: StockCostBatch[] | undefined,
  currentStock: number,
  fallbackHpp: number
): StockCostBatch[] {
  const safeStock = roundQty(Math.max(0, Number(currentStock) || 0));
  const safeFallback = Math.max(0, roundMoney(Number(fallbackHpp) || 0));
  if (safeStock <= 0) return [];

  const cleaned: StockCostBatch[] = (Array.isArray(batches) ? batches : [])
    .filter((b) => b && Number.isFinite(Number(b.qtyRemaining)) && Number(b.qtyRemaining) > 0.0005)
    .map((b) => ({
      id: b.id || makeBatchId(),
      qtyRemaining: roundQty(Number(b.qtyRemaining)),
      unitCost: Math.max(0, roundMoney(Number(b.unitCost) || 0)),
      receivedAt: typeof b.receivedAt === 'string' ? b.receivedAt : '',
      ...(b.supplierId ? { supplierId: b.supplierId } : {}),
      ...(b.supplierName ? { supplierName: b.supplierName } : {}),
      ...(b.referenceDoc ? { referenceDoc: b.referenceDoc } : {}),
    }));

  if (cleaned.length === 0) {
    return [
      {
        id: 'bat_init',
        qtyRemaining: safeStock,
        unitCost: safeFallback,
        receivedAt: '',
      },
    ];
  }

  const sumBatches = roundQty(cleaned.reduce((s, b) => s + b.qtyRemaining, 0));
  if (sumBatches > safeStock + 0.0005) {
    // Trim excess from oldest batches so newest purchase layers stay accurate
    let excess = roundQty(sumBatches - safeStock);
    const trimmed: StockCostBatch[] = [];
    for (const b of cleaned) {
      if (excess <= 0.0005) {
        trimmed.push(b);
        continue;
      }
      if (b.qtyRemaining <= excess + 0.0005) {
        excess = roundQty(excess - b.qtyRemaining);
      } else {
        trimmed.push({ ...b, qtyRemaining: roundQty(b.qtyRemaining - excess) });
        excess = 0;
      }
    }
    return compactFifoBatches(trimmed);
  }

  if (sumBatches < safeStock - 0.0005) {
    const missing = roundQty(safeStock - sumBatches);
    const last = cleaned[cleaned.length - 1];
    if (last && last.unitCost === safeFallback && !last.supplierId && !last.referenceDoc) {
      last.qtyRemaining = roundQty(last.qtyRemaining + missing);
    } else {
      cleaned.push({
        id: makeBatchId(),
        qtyRemaining: missing,
        unitCost: safeFallback,
        receivedAt: '',
      });
    }
  }

  return compactFifoBatches(cleaned);
}

export function appendFifoBatch(params: {
  batches?: StockCostBatch[];
  currentStock: number;
  currentHpp: number;
  incomingQty: number;
  unitCost: number;
  batchId?: string;
  receivedAt?: string;
  supplierId?: string;
  supplierName?: string;
  referenceDoc?: string;
  manualHpp?: boolean;
  previousLastPurchaseCost?: number;
}): {
  nextStock: number;
  nextBatches: StockCostBatch[];
  nextActiveHpp: number;
  lastPurchaseCost: number;
  previousPurchaseCost?: number;
} {
  const safeStock = roundQty(Math.max(0, Number(params.currentStock) || 0));
  const safeHpp = Math.max(0, roundMoney(Number(params.currentHpp) || 0));
  const safeQty = roundQty(Math.max(0, Number(params.incomingQty) || 0));
  const safeCost = Math.max(0, roundMoney(Number(params.unitCost) || 0));

  const base = normalizeFifoBatches(params.batches, safeStock, safeHpp);
  const prevCost =
    typeof params.previousLastPurchaseCost === 'number' && Number.isFinite(params.previousLastPurchaseCost)
      ? Math.max(0, roundMoney(params.previousLastPurchaseCost))
      : base.length > 0
      ? base[base.length - 1].unitCost
      : safeHpp > 0
      ? safeHpp
      : undefined;

  if (safeQty <= 0) {
    return {
      nextStock: safeStock,
      nextBatches: base,
      nextActiveHpp: params.manualHpp ? safeHpp : base[0]?.unitCost ?? safeHpp,
      lastPurchaseCost: prevCost ?? safeCost,
      previousPurchaseCost: prevCost,
    };
  }

  const newBatch: StockCostBatch = {
    id: params.batchId || makeBatchId(),
    qtyRemaining: safeQty,
    unitCost: safeCost,
    receivedAt: params.receivedAt || new Date().toISOString(),
    ...(params.supplierId ? { supplierId: params.supplierId } : {}),
    ...(params.supplierName ? { supplierName: params.supplierName } : {}),
    ...(params.referenceDoc ? { referenceDoc: params.referenceDoc } : {}),
  };
  const nextBatches = compactFifoBatches([...base, newBatch]);
  const nextStock = roundQty(safeStock + safeQty);
  const nextActiveHpp = params.manualHpp ? safeHpp : nextBatches[0]?.unitCost ?? safeCost;

  return {
    nextStock,
    nextBatches,
    nextActiveHpp,
    lastPurchaseCost: safeCost,
    previousPurchaseCost: prevCost,
  };
}

export function consumeFifoBatches(params: {
  batches?: StockCostBatch[];
  currentStock: number;
  fallbackHpp: number;
  qtyNeeded: number;
  manualHpp?: boolean;
}): {
  nextStock: number;
  nextBatches: StockCostBatch[];
  allocations: BatchAllocation[];
  totalCost: number;
  weightedUnitHpp: number;
  nextActiveHpp: number;
} {
  const safeStock = roundQty(Math.max(0, Number(params.currentStock) || 0));
  const safeFallback = Math.max(0, roundMoney(Number(params.fallbackHpp) || 0));
  const safeQty = roundQty(Math.max(0, Number(params.qtyNeeded) || 0));
  const base = normalizeFifoBatches(params.batches, safeStock, safeFallback);
  const lastCost = base.length > 0 ? base[base.length - 1].unitCost : safeFallback;

  if (safeQty <= 0) {
    return {
      nextStock: safeStock,
      nextBatches: base,
      allocations: [],
      totalCost: 0,
      weightedUnitHpp: params.manualHpp ? safeFallback : base[0]?.unitCost ?? safeFallback,
      nextActiveHpp: params.manualHpp ? safeFallback : base[0]?.unitCost ?? safeFallback,
    };
  }

  let remaining = safeQty;
  let rawCost = 0;
  const allocations: BatchAllocation[] = [];
  const nextBatches: StockCostBatch[] = [];

  for (const b of base) {
    if (remaining <= 0.0005) {
      nextBatches.push(b);
      continue;
    }
    const take = roundQty(Math.min(b.qtyRemaining, remaining));
    const effUnitCost = params.manualHpp ? safeFallback : b.unitCost;
    if (take > 0) {
      allocations.push({ batchId: b.id, qty: take, unitCost: effUnitCost });
      rawCost += take * effUnitCost;
    }
    const left = roundQty(b.qtyRemaining - take);
    remaining = roundQty(remaining - take);
    if (left > 0.0005) {
      nextBatches.push({ ...b, qtyRemaining: left });
    }
  }

  if (remaining > 0.0005) {
    const shortCost = params.manualHpp ? safeFallback : lastCost;
    allocations.push({ qty: remaining, unitCost: shortCost });
    rawCost += remaining * shortCost;
  }

  const totalCost = roundMoney(rawCost);
  const weightedUnitHpp = safeQty > 0 ? roundMoney(rawCost / safeQty) : safeFallback;
  const nextStock = Math.max(0, roundQty(safeStock - safeQty));
  const nextActiveHpp = params.manualHpp
    ? safeFallback
    : nextBatches[0]?.unitCost ?? lastCost ?? safeFallback;

  return {
    nextStock,
    nextBatches,
    allocations,
    totalCost,
    weightedUnitHpp,
    nextActiveHpp,
  };
}

export function restoreFifoBatches(params: {
  batches?: StockCostBatch[];
  currentStock: number;
  fallbackHpp: number;
  qtyToRestore: number;
  allocations?: BatchAllocation[];
  fallbackUnitCost?: number;
  manualHpp?: boolean;
}): {
  nextStock: number;
  nextBatches: StockCostBatch[];
  nextActiveHpp: number;
} {
  const safeStock = roundQty(Math.max(0, Number(params.currentStock) || 0));
  const safeFallback = Math.max(0, roundMoney(Number(params.fallbackHpp) || 0));
  const safeRestore = roundQty(Math.max(0, Number(params.qtyToRestore) || 0));
  const nextBatches = normalizeFifoBatches(params.batches, safeStock, safeFallback).map((b) => ({
    ...b,
  }));

  if (safeRestore <= 0) {
    return {
      nextStock: safeStock,
      nextBatches,
      nextActiveHpp: params.manualHpp ? safeFallback : nextBatches[0]?.unitCost ?? safeFallback,
    };
  }

  const prepended: StockCostBatch[] = [];
  if (Array.isArray(params.allocations) && params.allocations.length > 0) {
    for (const alloc of params.allocations) {
      const q = roundQty(Math.max(0, Number(alloc.qty) || 0));
      const uc = Math.max(0, roundMoney(Number(alloc.unitCost) ?? safeFallback));
      if (q <= 0) continue;
      if (alloc.batchId) {
        const existingInTail = nextBatches.find((b) => b.id === alloc.batchId);
        if (existingInTail) {
          existingInTail.qtyRemaining = roundQty(existingInTail.qtyRemaining + q);
          continue;
        }
        const existingInPrep = prepended.find((b) => b.id === alloc.batchId);
        if (existingInPrep) {
          existingInPrep.qtyRemaining = roundQty(existingInPrep.qtyRemaining + q);
          continue;
        }
        prepended.push({ id: alloc.batchId, qtyRemaining: q, unitCost: uc, receivedAt: '' });
      } else {
        prepended.push({ id: makeBatchId(), qtyRemaining: q, unitCost: uc, receivedAt: '' });
      }
    }
  } else {
    const restoreCost = Math.max(0, roundMoney(params.fallbackUnitCost ?? safeFallback));
    prepended.push({
      id: makeBatchId(),
      qtyRemaining: safeRestore,
      unitCost: restoreCost,
      receivedAt: '',
    });
  }

  const combined = compactFifoBatches([...prepended, ...nextBatches]);
  const nextStock = roundQty(safeStock + safeRestore);
  const nextActiveHpp = params.manualHpp ? safeFallback : combined[0]?.unitCost ?? safeFallback;

  return {
    nextStock,
    nextBatches: combined,
    nextActiveHpp,
  };
}

export function adjustFifoStockToTarget(params: {
  batches?: StockCostBatch[];
  currentStock: number;
  currentHpp: number;
  targetStock: number;
  manualHpp?: boolean;
}): {
  nextStock: number;
  nextBatches: StockCostBatch[];
  nextActiveHpp: number;
  consumedCost: number;
} {
  const safeCurrent = roundQty(Math.max(0, Number(params.currentStock) || 0));
  const safeHpp = Math.max(0, roundMoney(Number(params.currentHpp) || 0));
  const safeTarget = roundQty(Math.max(0, Number(params.targetStock) || 0));

  if (safeTarget < safeCurrent - 0.0005) {
    const diff = roundQty(safeCurrent - safeTarget);
    const res = consumeFifoBatches({
      batches: params.batches,
      currentStock: safeCurrent,
      fallbackHpp: safeHpp,
      qtyNeeded: diff,
      manualHpp: params.manualHpp,
    });
    return {
      nextStock: safeTarget,
      nextBatches: res.nextBatches,
      nextActiveHpp: res.nextActiveHpp,
      consumedCost: res.totalCost,
    };
  }

  if (safeTarget > safeCurrent + 0.0005) {
    const diff = roundQty(safeTarget - safeCurrent);
    const base = normalizeFifoBatches(params.batches, safeCurrent, safeHpp);
    const addCost = base[base.length - 1]?.unitCost ?? safeHpp;
    const nextBatches = compactFifoBatches([
      ...base,
      {
        id: makeBatchId(),
        qtyRemaining: diff,
        unitCost: addCost,
        receivedAt: new Date().toISOString(),
      },
    ]);
    return {
      nextStock: safeTarget,
      nextBatches,
      nextActiveHpp: params.manualHpp ? safeHpp : nextBatches[0]?.unitCost ?? safeHpp,
      consumedCost: roundMoney(diff * addCost),
    };
  }

  const normalized = normalizeFifoBatches(params.batches, safeTarget, safeHpp);
  return {
    nextStock: safeTarget,
    nextBatches: normalized,
    nextActiveHpp: params.manualHpp ? safeHpp : normalized[0]?.unitCost ?? safeHpp,
    consumedCost: 0,
  };
}

export function getFifoCostTrend(target?: {
  lastPurchaseCost?: number;
  previousPurchaseCost?: number;
}): {
  lastCost: number;
  prevCost: number;
  diff: number;
  pct: number;
  direction: 'up' | 'down' | 'same';
} | null {
  if (
    !target ||
    typeof target.lastPurchaseCost !== 'number' ||
    typeof target.previousPurchaseCost !== 'number' ||
    !Number.isFinite(target.lastPurchaseCost) ||
    !Number.isFinite(target.previousPurchaseCost)
  ) {
    return null;
  }
  const lastCost = Math.max(0, roundMoney(target.lastPurchaseCost));
  const prevCost = Math.max(0, roundMoney(target.previousPurchaseCost));
  const diff = lastCost - prevCost;
  const pct = prevCost > 0 ? Math.round((diff / prevCost) * 1000) / 10 : 0;
  return {
    lastCost,
    prevCost,
    diff,
    pct,
    direction: diff > 0 ? 'up' : diff < 0 ? 'down' : 'same',
  };
}

/**
 * Resolves effective unit price considering channel, customer tier, wholesale qty tiers, and variant overrides.
 */
export function resolveEffectiveUnitPrice(
  item: CatalogItem,
  qty: number,
  channel: Channel = 'takeaway',
  customerTier: CustomerTier = 'retail',
  variant?: ItemVariant | null
): number {
  const usesVariantPricing =
    !!variant && typeof variant.price === 'number' && Number.isFinite(variant.price);

  let base = usesVariantPricing
    ? Math.max(0, variant.price as number)
    : Math.max(0, Number(item.price) || 0);

  const cp = usesVariantPricing ? variant.channelPrices : item.channelPrices;
  if (cp) {
    if (channel === 'online' && cp.online !== undefined && cp.online > 0) base = cp.online;
    else if (channel === 'dine_in' && cp.dine_in !== undefined && cp.dine_in > 0) base = cp.dine_in;
    else if (channel === 'takeaway' && cp.takeaway !== undefined && cp.takeaway > 0) base = cp.takeaway;

    if (customerTier === 'member' && cp.member !== undefined && cp.member > 0) base = Math.min(base, cp.member);
    if (customerTier === 'wholesale' && cp.wholesale !== undefined && cp.wholesale > 0) base = Math.min(base, cp.wholesale);
  }

  // Wholesale tiered pricing by qty
  const tiers = usesVariantPricing ? variant.priceTiers : item.priceTiers;
  if (tiers && tiers.length > 0) {
    const matched = [...tiers]
      .filter((t) => qty >= t.minQty && t.price >= 0)
      .sort((a, b) => b.minQty - a.minQty)[0];
    if (matched) base = matched.price;
  }

  if (usesVariantPricing) {
    return Math.max(0, roundMoney(base));
  }
  const delta = variant ? Number(variant.priceDelta) || 0 : 0;
  return Math.max(0, roundMoney(base + delta));
}

export function resolveEffectiveUnitHpp(item: CatalogItem, variant?: ItemVariant | null): number {
  if (variant) {
    if (
      item.mode === 'direct' &&
      !item.manualHpp &&
      Array.isArray(variant.costBatches) &&
      variant.costBatches.length > 0 &&
      (variant.stock ?? 0) > 0
    ) {
      const firstBatch = variant.costBatches.find((b) => (b.qtyRemaining ?? 0) > 0);
      if (firstBatch) return Math.max(0, roundMoney(firstBatch.unitCost));
    }
    if (typeof variant.hpp === 'number' && Number.isFinite(variant.hpp)) {
      return Math.max(0, roundMoney(variant.hpp));
    }
  }
  if (
    item.mode === 'direct' &&
    !item.manualHpp &&
    !variant &&
    Array.isArray(item.costBatches) &&
    item.costBatches.length > 0 &&
    (item.stock ?? 0) > 0
  ) {
    const firstBatch = item.costBatches.find((b) => (b.qtyRemaining ?? 0) > 0);
    if (firstBatch) return Math.max(0, roundMoney(firstBatch.unitCost));
  }
  const baseHpp = Math.max(0, Number(item.hpp) || 0);
  const delta = variant ? Number(variant.hppDelta) || 0 : 0;
  return Math.max(0, roundMoney(baseHpp + delta));
}

export function previewLineFifoHpp(
  item: CatalogItem,
  variant: ItemVariant | null | undefined,
  qty: number
): { unitHpp: number; batchAllocations?: BatchAllocation[] } {
  const fallbackHpp = resolveEffectiveUnitHpp(item, variant);
  const safeQty = roundQty(Math.max(0, qty || 0));
  if (item.mode !== 'direct' || item.manualHpp || safeQty <= 0) {
    return { unitHpp: fallbackHpp };
  }
  const tracksVariant = !!variant && typeof variant.stock === 'number';
  const stock = tracksVariant ? Number(variant?.stock ?? 0) : Number(item.stock ?? 0);
  const batches = tracksVariant ? variant?.costBatches : item.costBatches;
  if (!Array.isArray(batches) || batches.length === 0) {
    return { unitHpp: fallbackHpp };
  }
  const res = consumeFifoBatches({
    batches,
    currentStock: stock,
    fallbackHpp,
    qtyNeeded: safeQty,
    manualHpp: item.manualHpp,
  });
  return {
    unitHpp: res.weightedUnitHpp,
    batchAllocations: res.allocations,
  };
}

export interface FifoMovementEntry {
  itemId: string;
  variantId?: string;
  itemName: string;
  qty: number;
  unit: string;
  unitCost: number;
  totalCost: number;
  newActiveHpp: number;
  newStock: number;
}

function cloneCatalogItemForFifo(item: CatalogItem): CatalogItem {
  return {
    ...item,
    costBatches: Array.isArray(item.costBatches)
      ? item.costBatches.map((b) => ({ ...b }))
      : undefined,
    variants: Array.isArray(item.variants)
      ? item.variants.map((v) => ({
          ...v,
          costBatches: Array.isArray(v.costBatches)
            ? v.costBatches.map((b) => ({ ...b }))
            : undefined,
        }))
      : undefined,
  };
}

export function applyFifoSaleToItems(
  catalogItems: CatalogItem[],
  lines: BillingLine[]
): {
  updatedLines: BillingLine[];
  touchedItems: CatalogItem[];
  movements: FifoMovementEntry[];
} {
  const workMap = new Map<string, CatalogItem>();
  const movMap = new Map<string, FifoMovementEntry>();
  const updatedLines: BillingLine[] = [];

  const getWorkItem = (itemId: string): CatalogItem | undefined => {
    const existing = workMap.get(itemId);
    if (existing) return existing;
    const src = catalogItems.find((i) => i.id === itemId);
    if (!src) return undefined;
    const cloned = cloneCatalogItemForFifo(src);
    workMap.set(itemId, cloned);
    return cloned;
  };

  for (const line of lines) {
    if (!line.itemId || line.isPassThrough) {
      updatedLines.push(line);
      continue;
    }
    const it = getWorkItem(line.itemId);
    if (!it || it.mode !== 'direct') {
      updatedLines.push(line);
      continue;
    }

    const safeQty = roundQty(Math.max(0, Number(line.effectiveQty) || 0));
    const matchedVar =
      line.variantId && Array.isArray(it.variants)
        ? it.variants.find((v) => v.id === line.variantId)
        : undefined;
    const tracksVariant = !!matchedVar && typeof matchedVar.stock === 'number';

    if (tracksVariant && matchedVar) {
      const fallbackHpp =
        typeof matchedVar.hpp === 'number' && Number.isFinite(matchedVar.hpp)
          ? Math.max(0, roundMoney(matchedVar.hpp))
          : Math.max(0, roundMoney((Number(it.hpp) || 0) + (Number(matchedVar.hppDelta) || 0)));
      const res = consumeFifoBatches({
        batches: matchedVar.costBatches,
        currentStock: Number(matchedVar.stock ?? 0),
        fallbackHpp,
        qtyNeeded: safeQty,
        manualHpp: it.manualHpp,
      });
      matchedVar.stock = res.nextStock;
      matchedVar.costBatches = res.nextBatches;
      matchedVar.hpp = res.nextActiveHpp;
      matchedVar.hppDelta = Math.round(res.nextActiveHpp - (Number(it.hpp) || 0));
      it.stock = roundQty(
        (it.variants ?? []).reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0)
      );

      updatedLines.push({
        ...line,
        unitHpp: res.weightedUnitHpp,
        batchAllocations: res.allocations,
      });

      if (safeQty > 0) {
        const key = `${it.id}::${matchedVar.id}`;
        const prevMov = movMap.get(key);
        const totalQty = roundQty((prevMov?.qty ?? 0) + safeQty);
        const totalCost = roundMoney((prevMov?.totalCost ?? 0) + res.totalCost);
        movMap.set(key, {
          itemId: it.id,
          variantId: matchedVar.id,
          itemName: `${it.name} (${matchedVar.name})`,
          qty: totalQty,
          unit: it.unit,
          unitCost: totalQty > 0 ? roundMoney(totalCost / totalQty) : res.weightedUnitHpp,
          totalCost,
          newActiveHpp: res.nextActiveHpp,
          newStock: res.nextStock,
        });
      }
    } else {
      const fallbackHpp = Math.max(0, roundMoney(Number(it.hpp) || 0));
      const res = consumeFifoBatches({
        batches: it.costBatches,
        currentStock: Number(it.stock ?? 0),
        fallbackHpp,
        qtyNeeded: safeQty,
        manualHpp: it.manualHpp,
      });
      it.stock = res.nextStock;
      it.costBatches = res.nextBatches;
      it.hpp = res.nextActiveHpp;

      updatedLines.push({
        ...line,
        unitHpp: res.weightedUnitHpp,
        batchAllocations: res.allocations,
      });

      if (safeQty > 0) {
        const key = `${it.id}::`;
        const prevMov = movMap.get(key);
        const totalQty = roundQty((prevMov?.qty ?? 0) + safeQty);
        const totalCost = roundMoney((prevMov?.totalCost ?? 0) + res.totalCost);
        movMap.set(key, {
          itemId: it.id,
          itemName: it.name,
          qty: totalQty,
          unit: it.unit,
          unitCost: totalQty > 0 ? roundMoney(totalCost / totalQty) : res.weightedUnitHpp,
          totalCost,
          newActiveHpp: res.nextActiveHpp,
          newStock: res.nextStock,
        });
      }
    }
  }

  return {
    updatedLines,
    touchedItems: Array.from(workMap.values()),
    movements: Array.from(movMap.values()),
  };
}

export function restoreFifoSaleToItems(
  catalogItems: CatalogItem[],
  lines: BillingLine[]
): {
  touchedItems: CatalogItem[];
  movements: FifoMovementEntry[];
} {
  const workMap = new Map<string, CatalogItem>();
  const movMap = new Map<string, FifoMovementEntry>();

  const getWorkItem = (itemId: string): CatalogItem | undefined => {
    const existing = workMap.get(itemId);
    if (existing) return existing;
    const src = catalogItems.find((i) => i.id === itemId);
    if (!src) return undefined;
    const cloned = cloneCatalogItemForFifo(src);
    workMap.set(itemId, cloned);
    return cloned;
  };

  for (const line of lines) {
    if (!line.itemId || line.isPassThrough) continue;
    const it = getWorkItem(line.itemId);
    if (!it || it.mode !== 'direct') continue;

    const safeQty = roundQty(Math.max(0, Number(line.effectiveQty) || 0));
    if (safeQty <= 0) continue;

    const matchedVar =
      line.variantId && Array.isArray(it.variants)
        ? it.variants.find((v) => v.id === line.variantId)
        : undefined;
    const tracksVariant = !!matchedVar && typeof matchedVar.stock === 'number';
    const lineCostTotal =
      Array.isArray(line.batchAllocations) && line.batchAllocations.length > 0
        ? roundMoney(
            line.batchAllocations.reduce(
              (s, a) => s + Math.max(0, Number(a.qty) || 0) * Math.max(0, Number(a.unitCost) || 0),
              0
            )
          )
        : roundMoney(safeQty * Math.max(0, Number(line.unitHpp) || 0));

    if (tracksVariant && matchedVar) {
      const fallbackHpp =
        typeof matchedVar.hpp === 'number' && Number.isFinite(matchedVar.hpp)
          ? Math.max(0, roundMoney(matchedVar.hpp))
          : Math.max(0, roundMoney((Number(it.hpp) || 0) + (Number(matchedVar.hppDelta) || 0)));
      const res = restoreFifoBatches({
        batches: matchedVar.costBatches,
        currentStock: Number(matchedVar.stock ?? 0),
        fallbackHpp,
        qtyToRestore: safeQty,
        allocations: line.batchAllocations,
        fallbackUnitCost: line.unitHpp,
        manualHpp: it.manualHpp,
      });
      matchedVar.stock = res.nextStock;
      matchedVar.costBatches = res.nextBatches;
      matchedVar.hpp = res.nextActiveHpp;
      matchedVar.hppDelta = Math.round(res.nextActiveHpp - (Number(it.hpp) || 0));
      it.stock = roundQty(
        (it.variants ?? []).reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0)
      );

      const key = `${it.id}::${matchedVar.id}`;
      const prevMov = movMap.get(key);
      const totalQty = roundQty((prevMov?.qty ?? 0) + safeQty);
      const totalCost = roundMoney((prevMov?.totalCost ?? 0) + lineCostTotal);
      movMap.set(key, {
        itemId: it.id,
        variantId: matchedVar.id,
        itemName: `${it.name} (${matchedVar.name})`,
        qty: totalQty,
        unit: it.unit,
        unitCost: totalQty > 0 ? roundMoney(totalCost / totalQty) : res.nextActiveHpp,
        totalCost,
        newActiveHpp: res.nextActiveHpp,
        newStock: res.nextStock,
      });
    } else {
      const fallbackHpp = Math.max(0, roundMoney(Number(it.hpp) || 0));
      const res = restoreFifoBatches({
        batches: it.costBatches,
        currentStock: Number(it.stock ?? 0),
        fallbackHpp,
        qtyToRestore: safeQty,
        allocations: line.batchAllocations,
        fallbackUnitCost: line.unitHpp,
        manualHpp: it.manualHpp,
      });
      it.stock = res.nextStock;
      it.costBatches = res.nextBatches;
      it.hpp = res.nextActiveHpp;

      const key = `${it.id}::`;
      const prevMov = movMap.get(key);
      const totalQty = roundQty((prevMov?.qty ?? 0) + safeQty);
      const totalCost = roundMoney((prevMov?.totalCost ?? 0) + lineCostTotal);
      movMap.set(key, {
        itemId: it.id,
        itemName: it.name,
        qty: totalQty,
        unit: it.unit,
        unitCost: totalQty > 0 ? roundMoney(totalCost / totalQty) : res.nextActiveHpp,
        totalCost,
        newActiveHpp: res.nextActiveHpp,
        newStock: res.nextStock,
      });
    }
  }

  return {
    touchedItems: Array.from(workMap.values()),
    movements: Array.from(movMap.values()),
  };
}

export function reconcileFifoEditToItems(
  catalogItems: CatalogItem[],
  oldLines: BillingLine[],
  newLines: BillingLine[]
): {
  updatedNewLines: BillingLine[];
  touchedItems: CatalogItem[];
} {
  const restored = restoreFifoSaleToItems(catalogItems, oldLines);
  const restoredMap = new Map(restored.touchedItems.map((it) => [it.id, it]));
  const workingCatalog = catalogItems.map((it) => restoredMap.get(it.id) || it);
  const applied = applyFifoSaleToItems(workingCatalog, newLines);
  const finalMap = new Map<string, CatalogItem>();
  restored.touchedItems.forEach((it) => finalMap.set(it.id, it));
  applied.touchedItems.forEach((it) => finalMap.set(it.id, it));
  return {
    updatedNewLines: applied.updatedLines,
    touchedItems: Array.from(finalMap.values()),
  };
}

export function hasVariantStock(item: CatalogItem): boolean {
  return (
    item.mode === 'direct' &&
    Array.isArray(item.variants) &&
    item.variants.length > 0 &&
    item.variants.some((v) => typeof v.stock === 'number' && Number.isFinite(v.stock))
  );
}

export function getItemTotalStock(item: CatalogItem): number {
  if (hasVariantStock(item)) {
    return roundQty(
      (item.variants ?? []).reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0)
    );
  }
  return Math.max(0, Number(item.stock) || 0);
}

export function isItemLowStock(item: CatalogItem): boolean {
  if (item.mode !== 'direct') return false;
  if (hasVariantStock(item)) {
    return (item.variants ?? []).some(
      (v) => (v.minStock ?? 0) > 0 && (v.stock ?? 0) <= (v.minStock ?? 0)
    );
  }
  return (item.minStock ?? 0) > 0 && (item.stock ?? 0) <= (item.minStock ?? 0);
}

export function getItemPriceRange(
  item: CatalogItem,
  channel: Channel = 'takeaway',
  customerTier: CustomerTier = 'retail'
): { min: number; max: number; isRange: boolean } {
  if (item.variants && item.variants.length > 0) {
    const prices = item.variants.map((v) =>
      resolveEffectiveUnitPrice(item, item.minOrder ?? 1, channel, customerTier, v)
    );
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    return { min, max, isRange: min !== max };
  }
  const single = resolveEffectiveUnitPrice(item, item.minOrder ?? 1, channel, customerTier, null);
  return { min: single, max: single, isRange: false };
}

/**
 * Authoritative PRD §3 Billing Waterfall Calculation Engine.
 */
export function calculateBilling(
  lines: BillingLine[],
  charges: ChargeItem[],
  settings: BillingSettings
): BillingSummary {
  let grossSubtotal = 0;
  let revenueGrossSubtotal = 0;
  let passThroughSubtotal = 0;
  let itemDiscountTotal = 0;
  let hppTotal = 0;

  const lineWork = lines.map((line) => {
    const safeQty = Math.max(0, Number(line.qty) || 0);
    const minOrder = Math.max(0, Number(line.minOrder) || 0);
    const effectiveQty = minOrder > 0 && safeQty > 0 && safeQty < minOrder ? minOrder : safeQty;
    const unitPrice = Math.max(0, Number(line.unitPrice) || 0);
    const unitHpp = Math.max(0, Number(line.unitHpp) || 0);
    const hasExactTarget =
      line.entryMode === 'amount' &&
      typeof line.targetAmount === 'number' &&
      line.targetAmount > 0 &&
      unitPrice > 0;
    const grossTotal = hasExactTarget
      ? roundMoney(line.targetAmount as number)
      : roundMoney(unitPrice * effectiveQty);

    let itemDiscountAmount = 0;
    if (!line.isPassThrough && line.discountValue > 0) {
      if (line.discountType === 'percent') {
        itemDiscountAmount = roundMoney(grossTotal * (Math.min(100, Math.max(0, line.discountValue)) / 100));
      } else {
        itemDiscountAmount = Math.min(grossTotal, roundMoney(Math.max(0, line.discountValue)));
      }
    }

    const netAfterItemDiscount = Math.max(0, grossTotal - itemDiscountAmount);
    let lineHppTotal = 0;
    if (!line.isPassThrough) {
      if (Array.isArray(line.batchAllocations) && line.batchAllocations.length > 0) {
        const allocQty = roundQty(
          line.batchAllocations.reduce((s, a) => s + Math.max(0, Number(a.qty) || 0), 0)
        );
        if (Math.abs(allocQty - effectiveQty) <= 0.002) {
          lineHppTotal = roundMoney(
            line.batchAllocations.reduce(
              (s, a) => s + Math.max(0, Number(a.qty) || 0) * Math.max(0, Number(a.unitCost) || 0),
              0
            )
          );
        } else {
          lineHppTotal = roundMoney(unitHpp * effectiveQty);
        }
      } else {
        lineHppTotal = roundMoney(unitHpp * effectiveQty);
      }
    }

    grossSubtotal += grossTotal;
    if (line.isPassThrough) passThroughSubtotal += grossTotal;
    else revenueGrossSubtotal += grossTotal;
    itemDiscountTotal += itemDiscountAmount;
    hppTotal += lineHppTotal;

    return {
      line,
      grossTotal,
      itemDiscountAmount,
      netAfterItemDiscount,
      lineHppTotal,
    };
  });

  // Nota-level discount applies ONLY to discountable non-pass-through lines
  const eligibleForNotaDiscount = lineWork.reduce((sum, w) => {
    if (w.line.isPassThrough || !w.line.discountable) return sum;
    if (!settings.allowStackDiscount && w.itemDiscountAmount > 0) return sum;
    return sum + w.netAfterItemDiscount;
  }, 0);

  let notaDiscountTotal = 0;
  if (settings.notaDiscountValue > 0 && eligibleForNotaDiscount > 0) {
    if (settings.notaDiscountType === 'percent') {
      notaDiscountTotal = roundMoney(
        eligibleForNotaDiscount * (Math.min(100, Math.max(0, settings.notaDiscountValue)) / 100)
      );
    } else {
      notaDiscountTotal = Math.min(eligibleForNotaDiscount, roundMoney(Math.max(0, settings.notaDiscountValue)));
    }
  }

  // Distribute nota discount proportionally across eligible lines for accurate DPP & PPh bases
  let allocatedNotaDiscount = 0;
  const lineResults: ComputedLine[] = lineWork.map((w, idx) => {
    const isEligible =
      !w.line.isPassThrough &&
      w.line.discountable &&
      (settings.allowStackDiscount || w.itemDiscountAmount === 0) &&
      eligibleForNotaDiscount > 0 &&
      notaDiscountTotal > 0;

    let share = 0;
    if (isEligible) {
      const isLastEligible = !lineWork.slice(idx + 1).some(
        (nx) =>
          !nx.line.isPassThrough &&
          nx.line.discountable &&
          (settings.allowStackDiscount || nx.itemDiscountAmount === 0)
      );
      if (isLastEligible) {
        share = Math.max(0, notaDiscountTotal - allocatedNotaDiscount);
      } else {
        share = roundMoney((w.netAfterItemDiscount / eligibleForNotaDiscount) * notaDiscountTotal);
        allocatedNotaDiscount += share;
      }
    }

    return {
      id: w.line.id,
      grossTotal: w.grossTotal,
      itemDiscountAmount: w.itemDiscountAmount,
      netAfterItemDiscount: w.netAfterItemDiscount,
      notaDiscountShare: share,
      netAfterAllDiscounts: Math.max(0, w.netAfterItemDiscount - share),
      lineHppTotal: w.lineHppTotal,
    };
  });

  const discountTotal = itemDiscountTotal + notaDiscountTotal;
  const revenueNetAfterDiscount = lineWork.reduce((sum, w, idx) => {
    if (w.line.isPassThrough) return sum;
    return sum + lineResults[idx].netAfterAllDiscounts;
  }, 0);

  const subtotalAfterDiscount = revenueNetAfterDiscount;

  // Service charge (calculated on net revenue subtotal)
  const serviceChargeAmount =
    settings.serviceEnabled && settings.serviceRate > 0
      ? roundMoney(subtotalAfterDiscount * (Math.min(100, Math.max(0, settings.serviceRate)) / 100))
      : 0;

  // Custom additional charges
  let additionalRevenueCharges = 0;
  let passThroughCharges = 0;
  let taxableAdditionalCharges = 0;

  const computedCharges: ComputedCharge[] = charges
    .filter((c) => c.label.trim().length > 0 && c.value > 0)
    .map((c) => {
      const amt =
        c.type === 'percent'
          ? roundMoney(subtotalAfterDiscount * (Math.min(100, Math.max(0, c.value)) / 100))
          : roundMoney(Math.max(0, c.value));
      if (c.isPassThrough) {
        passThroughCharges += amt;
      } else {
        additionalRevenueCharges += amt;
        if (c.taxable) taxableAdditionalCharges += amt;
      }
      return {
        id: c.id,
        label: c.label.trim(),
        amount: amt,
        taxable: !c.isPassThrough && c.taxable,
        isPassThrough: c.isPassThrough,
      };
    });

  // DPP (Dasar Pengenaan Pajak)
  const taxableItemsBase = lineWork.reduce((sum, w, idx) => {
    if (w.line.isPassThrough || !w.line.taxable) return sum;
    return sum + lineResults[idx].netAfterAllDiscounts;
  }, 0);

  const rawTaxableBase =
    taxableItemsBase +
    (settings.serviceEnabled && settings.serviceTaxable ? serviceChargeAmount : 0) +
    taxableAdditionalCharges;

  let dpp = rawTaxableBase;
  let taxAmount = 0;
  if (settings.taxEnabled && settings.taxRate > 0 && rawTaxableBase > 0) {
    const rate = Math.min(100, Math.max(0, settings.taxRate)) / 100;
    if (settings.taxMode === 'exclusive') {
      dpp = rawTaxableBase;
      taxAmount = roundMoney(dpp * rate);
    } else {
      // Inclusive: extract DPP and tax from price
      dpp = roundMoney(rawTaxableBase / (1 + rate));
      taxAmount = rawTaxableBase - dpp;
    }
  }

  // PPh withholding (computed on net PPh-applicable items before PPN, excluding pass-through)
  const pphBase = lineWork.reduce((sum, w, idx) => {
    if (w.line.isPassThrough || !w.line.pphApplicable) return sum;
    const net = lineResults[idx].netAfterAllDiscounts;
    if (settings.taxEnabled && settings.taxMode === 'inclusive' && w.line.taxable && settings.taxRate > 0) {
      return sum + roundMoney(net / (1 + settings.taxRate / 100));
    }
    return sum + net;
  }, 0);

  const pphAmount =
    settings.pphEnabled && settings.pphRate > 0 && pphBase > 0
      ? roundMoney(pphBase * (Math.min(100, Math.max(0, settings.pphRate)) / 100))
      : 0;

  const passThroughTotal = passThroughSubtotal + passThroughCharges;

  // Total before rounding
  const taxContribution = settings.taxMode === 'exclusive' ? taxAmount : 0;
  const totalBeforeRounding =
    subtotalAfterDiscount +
    serviceChargeAmount +
    additionalRevenueCharges +
    taxContribution -
    pphAmount +
    passThroughTotal;

  let grandTotal = totalBeforeRounding;
  let roundingDiff = 0;
  if (settings.roundingEnabled && settings.roundingStep > 1) {
    const step = settings.roundingStep;
    grandTotal = Math.round(totalBeforeRounding / step) * step;
    roundingDiff = grandTotal - totalBeforeRounding;
  }

  // Net revenue (excluding tax & pass-through) for gross profit & margin
  const netRevenueForProfit =
    (settings.taxEnabled && settings.taxMode === 'inclusive'
      ? subtotalAfterDiscount - taxAmount
      : subtotalAfterDiscount) +
    serviceChargeAmount +
    additionalRevenueCharges;

  const grossProfit = roundMoney(netRevenueForProfit - hppTotal);
  const marginPercent =
    netRevenueForProfit > 0 ? Math.round((grossProfit / netRevenueForProfit) * 1000) / 10 : 0;

  return {
    grossSubtotal,
    revenueGrossSubtotal,
    passThroughSubtotal,
    itemDiscountTotal,
    notaDiscountTotal,
    discountTotal,
    subtotalAfterDiscount,
    serviceChargeAmount,
    additionalRevenueCharges,
    passThroughCharges,
    computedCharges,
    dpp,
    taxAmount,
    pphBase,
    pphAmount,
    passThroughTotal,
    totalBeforeRounding,
    roundingDiff,
    grandTotal,
    hppTotal,
    grossProfit,
    marginPercent,
    lineResults,
  };
}

/**
 * Generates clean WhatsApp-ready client summary text WITHOUT any HPP or margin figures.
 */
export function buildWhatsAppSummary(params: {
  businessName: string;
  docNumber: string;
  docLabel: string;
  customerName?: string;
  dueDate?: string;
  orderStatus?: string;
  estimatedFinish?: string;
  lines: BillingLine[];
  settings: BillingSettings;
  summary: BillingSummary;
  paidTotal?: number;
  balanceDue?: number;
  notes?: string;
  bankInfo?: string;
}): string {
  const {
    businessName,
    docNumber,
    docLabel,
    customerName,
    dueDate,
    orderStatus,
    estimatedFinish,
    lines,
    settings,
    summary,
    paidTotal,
    balanceDue,
    notes,
    bankInfo,
  } = params;

  const rows: string[] = [];
  rows.push(`*${businessName}*`);
  rows.push(`${docLabel}: ${docNumber}`);
  if (customerName) rows.push(`Pelanggan/Klien: ${customerName}`);
  if (orderStatus) rows.push(`Status: ${orderStatus}`);
  if (estimatedFinish) rows.push(`Estimasi Selesai: ${estimatedFinish}`);
  if (dueDate) rows.push(`Jatuh Tempo: ${dueDate}`);
  rows.push('----------------------------');

  const regularLines = lines.filter((l) => !l.isPassThrough);
  const titipanLines = lines.filter((l) => l.isPassThrough);

  if (regularLines.length > 0) {
    regularLines.forEach((l) => {
      const idx = lines.findIndex((x) => x.id === l.id);
      const res = summary.lineResults[idx];
      const v = l.variantName ? ` (${l.variantName})` : '';
      rows.push(`${l.name}${v} — ${formatQty(l.effectiveQty)} ${l.unit} x ${formatRupiah(l.unitPrice)} = ${formatRupiah(res?.grossTotal ?? 0)}`);
      if (res && res.itemDiscountAmount > 0) {
        rows.push(`  Diskon item: -${formatRupiah(res.itemDiscountAmount)}`);
      }
    });
  }

  rows.push('----------------------------');
  rows.push(`Subtotal: ${formatRupiah(summary.revenueGrossSubtotal - summary.itemDiscountTotal)}`);
  if (summary.notaDiscountTotal > 0) rows.push(`Diskon Nota: -${formatRupiah(summary.notaDiscountTotal)}`);
  if (summary.serviceChargeAmount > 0) {
    rows.push(`${settings.serviceLabel} (${settings.serviceRate}%): ${formatRupiah(summary.serviceChargeAmount)}`);
  }
  summary.computedCharges
    .filter((c) => !c.isPassThrough)
    .forEach((c) => rows.push(`${c.label}: ${formatRupiah(c.amount)}`));
  if (settings.taxEnabled && summary.taxAmount > 0) {
    const modeNote = settings.taxMode === 'inclusive' ? 'termasuk harga' : 'eksklusif';
    rows.push(`${settings.taxLabel} (${settings.taxRate}%, ${modeNote}): ${formatRupiah(summary.taxAmount)}`);
  }
  if (settings.pphEnabled && summary.pphAmount > 0) {
    rows.push(`Potongan ${settings.pphLabel} (${settings.pphRate}%): -${formatRupiah(summary.pphAmount)}`);
  }

  if (titipanLines.length > 0 || summary.computedCharges.some((c) => c.isPassThrough)) {
    rows.push('Biaya Titipan / Non-Omzet:');
    titipanLines.forEach((l) => {
      const idx = lines.findIndex((x) => x.id === l.id);
      const res = summary.lineResults[idx];
      rows.push(`  ${l.name}: ${formatRupiah(res?.grossTotal ?? 0)}`);
    });
    summary.computedCharges
      .filter((c) => c.isPassThrough)
      .forEach((c) => rows.push(`  ${c.label}: ${formatRupiah(c.amount)}`));
  }

  if (summary.roundingDiff !== 0) {
    rows.push(`Pembulatan: ${summary.roundingDiff > 0 ? '+' : ''}${formatRupiah(summary.roundingDiff)}`);
  }
  rows.push(`*TOTAL TAGIHAN: ${formatRupiah(summary.grandTotal)}*`);

  if ((balanceDue ?? 0) > 0) {
    rows.push(`Status Pembayaran: ${paidTotal && paidTotal > 0 ? 'Belum Lunas (DP)' : 'Belum Dibayar'}`);
    rows.push(`Sudah Dibayar: ${formatRupiah(paidTotal ?? 0)}`);
    rows.push(`Sisa Tagihan: ${formatRupiah(Math.max(0, balanceDue ?? 0))}`);
  } else if (paidTotal !== undefined && paidTotal > 0) {
    rows.push('Status Pembayaran: Lunas');
  }
  if (bankInfo) rows.push(`\nRekening Pembayaran:\n${bankInfo}`);
  if (notes) rows.push(`\nCatatan: ${notes}`);
  return rows.join('\n');
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
