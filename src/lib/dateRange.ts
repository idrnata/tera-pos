import type { Expense, Transaction } from '../types/models';

export type DateRangePreset = '7d' | '1m' | '3m' | '6m' | '1y' | 'ytd' | 'all' | 'custom';

export const STANDARD_RANGE_PRESETS: readonly Exclude<DateRangePreset, 'custom'>[] = [
  '7d',
  '1m',
  '3m',
  '6m',
  '1y',
  'ytd',
  'all',
] as const;

export const RANGE_PRESET_OPTIONS: { key: Exclude<DateRangePreset, 'custom'>; label: string }[] = [
  { key: '7d', label: '7D' },
  { key: '1m', label: '1M' },
  { key: '3m', label: '3M' },
  { key: '6m', label: '6M' },
  { key: '1y', label: '1Y' },
  { key: 'ytd', label: 'YTD' },
  { key: 'all', label: 'All' },
];

export const RANGE_PRESET_LABEL: Record<DateRangePreset, string> = {
  '7d': '7 Hari',
  '1m': '1 Bulan',
  '3m': '3 Bulan',
  '6m': '6 Bulan',
  '1y': '1 Tahun',
  ytd: 'Tahun Ini (YTD)',
  all: 'Semua Waktu',
  custom: 'Rentang Tanggal',
};

export interface DateBounds {
  start: Date | null;
  end: Date | null;
}

export function toLocalDateInput(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseRecordDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'object' && value !== null) {
    if ('toDate' in value && typeof (value as { toDate?: unknown }).toDate === 'function') {
      const d = (value as { toDate: () => Date }).toDate();
      return Number.isNaN(d.getTime()) ? null : d;
    }
    if ('seconds' in value && typeof (value as { seconds?: unknown }).seconds === 'number') {
      const d = new Date((value as { seconds: number }).seconds * 1000);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  if (typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    // Local parse for YYYY-MM-DD so timezone shifts never push an expense into adjacent day
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (dateOnly) {
      const d = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 12, 0, 0, 0);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

function endOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

export function getPresetBounds(preset: Exclude<DateRangePreset, 'custom'>, now = new Date()): DateBounds {
  if (preset === 'all') {
    return { start: null, end: null };
  }
  const end = endOfDay(now);
  const start = startOfDay(now);
  if (preset === '7d') {
    start.setDate(start.getDate() - 6);
  } else if (preset === '1m') {
    start.setMonth(start.getMonth() - 1);
  } else if (preset === '3m') {
    start.setMonth(start.getMonth() - 3);
  } else if (preset === '6m') {
    start.setMonth(start.getMonth() - 6);
  } else if (preset === '1y') {
    start.setFullYear(start.getFullYear() - 1);
  } else if (preset === 'ytd') {
    start.setMonth(0, 1);
  }
  return { start, end };
}

export function getCustomBounds(dateFrom: string, dateTo: string): DateBounds {
  const fromMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateFrom.trim());
  const toMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateTo.trim());
  const start = fromMatch
    ? new Date(Number(fromMatch[1]), Number(fromMatch[2]) - 1, Number(fromMatch[3]), 0, 0, 0, 0)
    : null;
  const end = toMatch
    ? new Date(Number(toMatch[1]), Number(toMatch[2]) - 1, Number(toMatch[3]), 23, 59, 59, 999)
    : null;
  return { start, end };
}

export function isWithinBounds(date: Date | null, bounds: DateBounds): boolean {
  if (!bounds.start && !bounds.end) return true;
  if (!date) return false;
  if (bounds.start && date.getTime() < bounds.start.getTime()) return false;
  if (bounds.end && date.getTime() > bounds.end.getTime()) return false;
  return true;
}

export function formatPeriodText(preset: DateRangePreset, dateFrom: string, dateTo: string): string {
  if (preset !== 'custom') return RANGE_PRESET_LABEL[preset];
  const fmt = (raw: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
    if (!m) return '';
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };
  const f = fmt(dateFrom);
  const t = fmt(dateTo);
  if (f && t) return `${f} – ${t}`;
  if (f) return `Sejak ${f}`;
  if (t) return `Hingga ${t}`;
  return 'Semua Waktu';
}

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function dayKey(d: Date): string {
  return toLocalDateInput(d);
}

function weekStart(d: Date): Date {
  const res = startOfDay(d);
  const day = res.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day; // Monday start
  res.setDate(res.getDate() + diff);
  return res;
}

export interface TrendBucketPoint {
  label: string;
  total: number;
  tunai: number;
  nonTunai: number;
  unpaid: number;
  avg: number;
  netProfit: number;
  count: number;
}

export interface TrendSummary {
  data: TrendBucketPoint[];
  count: number;
  totalAmount: number;
  cashTotal: number;
  nonCashTotal: number;
  unpaidTotal: number;
  netProfitTotal: number;
  avgPerBucket: number;
  aov: number;
  bucketUnit: 'hari' | 'minggu' | 'bulan';
  hasNegativeProfit: boolean;
}

function isCashMethod(method: string): boolean {
  const m = method.toLowerCase();
  return m.includes('tunai') || m.includes('cash');
}

function splitTxAmounts(tx: Transaction): { tunai: number; nonTunai: number; unpaid: number } {
  const grand = Math.max(0, Math.round(tx.summary.grandTotal || 0));
  const unpaid = Math.min(grand, Math.max(0, Math.round(tx.balanceDue || 0)));
  const maxPaid = Math.max(0, grand - unpaid);
  let cashRaw = 0;
  let nonCashRaw = 0;
  for (const p of tx.payments ?? []) {
    const amt = Math.max(0, Math.round(p.amount || 0));
    if (isCashMethod(p.method || '')) cashRaw += amt;
    else nonCashRaw += amt;
  }
  const paidSum = cashRaw + nonCashRaw;
  if (paidSum <= 0) {
    return { tunai: 0, nonTunai: 0, unpaid: grand };
  }
  if (paidSum <= maxPaid) {
    // Remaining difference (if any) treated as unpaid
    const remUnpaid = Math.max(unpaid, grand - paidSum);
    return { tunai: cashRaw, nonTunai: nonCashRaw, unpaid: remUnpaid };
  }
  // Cap overpayment/change from cash first
  const excess = paidSum - maxPaid;
  const tunai = Math.max(0, cashRaw - excess);
  const nonTunai = Math.max(0, maxPaid - tunai);
  return { tunai, nonTunai, unpaid };
}

function txGrossProfit(tx: Transaction): number {
  const netRev =
    (tx.summary.subtotalAfterDiscount || 0) +
    (tx.summary.serviceChargeAmount || 0) +
    (tx.summary.additionalRevenueCharges || 0);
  return Math.round(netRev - (tx.summary.hppTotal || 0));
}

export function computeTodayVsYesterday(
  validTxs: Transaction[],
  now = new Date()
): { todayTotal: number; yesterdayTotal: number; todayCount: number; deltaPct: number | null } {
  const todayKey = dayKey(now);
  const yest = new Date(now);
  yest.setDate(yest.getDate() - 1);
  const yesterdayKey = dayKey(yest);
  let todayTotal = 0;
  let yesterdayTotal = 0;
  let todayCount = 0;
  for (const tx of validTxs) {
    const d = parseRecordDate(tx.createdAt);
    if (!d) continue;
    const k = dayKey(d);
    if (k === todayKey) {
      todayTotal += tx.summary.grandTotal;
      todayCount += 1;
    } else if (k === yesterdayKey) {
      yesterdayTotal += tx.summary.grandTotal;
    }
  }
  const deltaPct =
    yesterdayTotal > 0 ? Math.round(((todayTotal - yesterdayTotal) / yesterdayTotal) * 100) : null;
  return { todayTotal, yesterdayTotal, todayCount, deltaPct };
}

export function buildTrendChartData(
  validTxs: Transaction[],
  preset: Exclude<DateRangePreset, 'custom'>,
  expenses: Expense[] = [],
  now = new Date()
): TrendSummary {
  const bounds = getPresetBounds(preset, now);
  const filteredTx = validTxs
    .map((tx) => ({ tx, date: parseRecordDate(tx.createdAt) }))
    .filter(({ date }) => isWithinBounds(date, bounds));
  const filteredExp = expenses
    .map((exp) => ({ exp, date: parseRecordDate(exp.date || exp.createdAt) }))
    .filter(({ date }) => isWithinBounds(date, bounds));

  const bucketUnit: 'hari' | 'minggu' | 'bulan' =
    preset === '7d' || preset === '1m' ? 'hari' : preset === '3m' ? 'minggu' : 'bulan';

  const makeEmpty = (label: string): TrendBucketPoint => ({
    label,
    total: 0,
    tunai: 0,
    nonTunai: 0,
    unpaid: 0,
    avg: 0,
    netProfit: 0,
    count: 0,
  });

  const buckets = new Map<string, TrendBucketPoint>();
  const keyForDate = (d: Date) =>
    bucketUnit === 'hari' ? dayKey(d) : bucketUnit === 'minggu' ? dayKey(weekStart(d)) : monthKey(d);

  if (bucketUnit === 'hari') {
    const cursor = startOfDay(bounds.start ?? now);
    const end = startOfDay(bounds.end ?? now);
    while (cursor.getTime() <= end.getTime()) {
      buckets.set(
        dayKey(cursor),
        makeEmpty(cursor.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }))
      );
      cursor.setDate(cursor.getDate() + 1);
    }
  } else if (bucketUnit === 'minggu') {
    const cursor = weekStart(bounds.start ?? now);
    const end = weekStart(bounds.end ?? now);
    while (cursor.getTime() <= end.getTime()) {
      buckets.set(
        dayKey(cursor),
        makeEmpty(cursor.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }))
      );
      cursor.setDate(cursor.getDate() + 7);
    }
  } else {
    let startMonth: Date;
    const endMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    if (preset === '6m') {
      startMonth = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    } else if (preset === '1y') {
      startMonth = new Date(now.getFullYear(), now.getMonth() - 11, 1);
    } else if (preset === 'ytd') {
      startMonth = new Date(now.getFullYear(), 0, 1);
    } else {
      const dates = [
        ...filteredTx.map((x) => x.date),
        ...filteredExp.map((x) => x.date),
      ].filter((d): d is Date => !!d);
      if (dates.length > 0) {
        const earliest = new Date(Math.min(...dates.map((d) => d.getTime())));
        startMonth = new Date(earliest.getFullYear(), earliest.getMonth(), 1);
      } else {
        startMonth = new Date(now.getFullYear(), now.getMonth() - 5, 1);
      }
    }
    const cursor = new Date(startMonth);
    while (cursor.getTime() <= endMonth.getTime()) {
      buckets.set(
        monthKey(cursor),
        makeEmpty(cursor.toLocaleDateString('id-ID', { month: 'short', year: '2-digit' }))
      );
      cursor.setMonth(cursor.getMonth() + 1);
    }
  }

  let totalAmount = 0;
  let cashTotal = 0;
  let nonCashTotal = 0;
  let unpaidTotal = 0;
  let netProfitTotal = 0;

  for (const { tx, date } of filteredTx) {
    const split = splitTxAmounts(tx);
    const gp = txGrossProfit(tx);
    totalAmount += tx.summary.grandTotal;
    cashTotal += split.tunai;
    nonCashTotal += split.nonTunai;
    unpaidTotal += split.unpaid;
    netProfitTotal += gp;

    if (!date) continue;
    const b = buckets.get(keyForDate(date));
    if (b) {
      b.total += tx.summary.grandTotal;
      b.tunai += split.tunai;
      b.nonTunai += split.nonTunai;
      b.unpaid += split.unpaid;
      b.netProfit += gp;
      b.count += 1;
    }
  }

  for (const { exp, date } of filteredExp) {
    const amt = Math.round(exp.amount || 0);
    netProfitTotal -= amt;
    if (!date) continue;
    const b = buckets.get(keyForDate(date));
    if (b) {
      b.netProfit -= amt;
    }
  }

  const bucketCount = Math.max(1, buckets.size);
  const avgPerBucket = Math.round(totalAmount / bucketCount);
  const aov = filteredTx.length > 0 ? Math.round(totalAmount / filteredTx.length) : 0;
  let hasNegativeProfit = false;

  const data = Array.from(buckets.values()).map((b) => {
    if (b.netProfit < 0) hasNegativeProfit = true;
    return { ...b, avg: avgPerBucket };
  });

  return {
    data,
    count: filteredTx.length,
    totalAmount,
    cashTotal,
    nonCashTotal,
    unpaidTotal,
    netProfitTotal,
    avgPerBucket,
    aov,
    bucketUnit,
    hasNegativeProfit,
  };
}
