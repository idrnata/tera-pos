import type {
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
 * Moving Average Cost recalculation on restock.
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
  if (variant && typeof variant.hpp === 'number' && Number.isFinite(variant.hpp)) {
    return Math.max(0, roundMoney(variant.hpp));
  }
  const baseHpp = Math.max(0, Number(item.hpp) || 0);
  const delta = variant ? Number(variant.hppDelta) || 0 : 0;
  return Math.max(0, roundMoney(baseHpp + delta));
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
    const lineHppTotal = line.isPassThrough ? 0 : roundMoney(unitHpp * effectiveQty);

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
