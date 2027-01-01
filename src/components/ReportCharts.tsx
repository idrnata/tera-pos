import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Clock, PieChart as PieChartIcon, TrendingDown } from 'lucide-react';
import { formatQty, formatRupiah } from '../lib/calculator';
import { parseRecordDate } from '../lib/dateRange';
import type { CatalogItem, Expense, Transaction } from '../types/models';

const DONUT_COLORS = ['#0F766E', '#0284c7', '#f59e0b', '#64748b', '#e11d48', '#0ea5e9'];
const WEEKDAY_ORDER = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function formatCompactRp(v: number): string {
  const num = Number(v) || 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1).replace(/\.0$/, '')}jt`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}rb`;
  return String(Math.round(num));
}

function truncateLabel(label: string, maxLen = 14): string {
  if (label.length <= maxLen) return label;
  return `${label.slice(0, maxLen - 1)}…`;
}

interface WaterfallPoint {
  name: string;
  shortName: string;
  range: [number, number];
  value: number;
  isDeduction: boolean;
  isTotal: boolean;
  color: string;
  pctOfGross: number;
}

interface DonutDatum {
  name: string;
  value: number;
  pct: number;
  color: string;
}

interface TopItemDatum {
  name: string;
  fullName: string;
  revenue: number;
  profit: number;
  qty: number;
  marginPct: number;
}

interface TimeBucketDatum {
  label: string;
  count: number;
  revenue: number;
  isPeak: boolean;
}

const WaterfallTooltip: React.FC<{
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: WaterfallPoint }>;
}> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0]?.payload;
  if (!p) return null;
  return (
    <div className="liquid-glass-pill rounded-2xl p-3 text-xs text-[#102120] tabular-nums min-w-[168px] space-y-1">
      <div className="font-semibold text-[#102120]">{p.name}</div>
      <div
        className={`text-sm font-bold ${
          p.isDeduction
            ? 'text-rose-700'
            : p.name === 'Laba Bersih' && p.value < 0
            ? 'text-rose-700'
            : 'text-[#0F766E]'
        }`}
      >
        {p.isDeduction && p.value > 0 ? '-' : ''}
        {formatRupiah(p.value)}
      </div>
      <div className="text-[11px] text-[#556b68]">
        {p.pctOfGross.toFixed(1).replace('.', ',')}% dari omzet kotor
      </div>
    </div>
  );
};

const DonutTooltip: React.FC<{
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: DonutDatum }>;
}> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  return (
    <div className="liquid-glass-pill rounded-2xl p-3 text-xs text-[#102120] tabular-nums min-w-[160px] space-y-1">
      <div className="flex items-center gap-2 font-semibold">
        <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: d.color }} />
        <span className="truncate">{d.name}</span>
      </div>
      <div className="font-bold text-[#102120]">{formatRupiah(d.value)}</div>
      <div className="text-[11px] text-[#556b68]">
        {d.pct.toFixed(1).replace('.', ',')}% dari total
      </div>
    </div>
  );
};

const TopBarTooltip: React.FC<{
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: TopItemDatum }>;
  canViewHpp: boolean;
}> = ({ active, payload, canViewHpp }) => {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  return (
    <div className="liquid-glass-pill rounded-2xl p-3 text-xs text-[#102120] tabular-nums min-w-[192px] space-y-1">
      <div className="font-semibold text-[#102120] break-words">{d.fullName}</div>
      <div className="text-[11px] text-[#556b68]">Terjual: {formatQty(d.qty)} unit</div>
      <div className="flex items-center justify-between gap-4 pt-1 border-t border-[#102120]/10">
        <span className="text-[#556b68]">Omzet</span>
        <span className="font-semibold text-[#0F766E]">{formatRupiah(d.revenue)}</span>
      </div>
      {canViewHpp && (
        <>
          <div className="flex items-center justify-between gap-4">
            <span className="text-[#556b68]">Laba Kotor</span>
            <span className={`font-semibold ${d.profit < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
              {formatRupiah(d.profit)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 text-[11px] text-[#556b68]">
            <span>Margin</span>
            <span>{d.marginPct.toFixed(1).replace('.', ',')}%</span>
          </div>
        </>
      )}
    </div>
  );
};

const TimeTooltip: React.FC<{
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: TimeBucketDatum }>;
  mode: 'day' | 'hour';
}> = ({ active, payload, mode }) => {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  return (
    <div className="liquid-glass-pill rounded-2xl p-3 text-xs text-[#102120] tabular-nums min-w-[160px] space-y-1">
      <div className="font-semibold text-[#102120]">
        {mode === 'hour' ? `Pukul ${d.label}:00` : `Hari ${d.label}`}
      </div>
      <div className="font-bold text-[#0F766E]">{d.count} transaksi</div>
      <div className="text-[11px] text-[#556b68]">Omzet: {formatRupiah(d.revenue)}</div>
    </div>
  );
};

const CompactDonutPanel: React.FC<{
  title: string;
  centerLabel: string;
  data: DonutDatum[];
  total: number;
  emptyText: string;
}> = ({ title, centerLabel, data, total, emptyText }) => (
  <div className="inset-surface rounded-xl p-3 flex flex-col gap-2 min-w-0">
    <div className="text-[11px] font-semibold text-[#556b68] truncate">{title}</div>
    {data.length === 0 ? (
      <div className="h-[132px] flex items-center justify-center text-center text-[11px] text-[#556b68] px-2">
        {emptyText}
      </div>
    ) : (
      <>
        <div className="relative h-[124px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={data}
                dataKey="value"
                nameKey="name"
                innerRadius={38}
                outerRadius={54}
                paddingAngle={2}
                stroke="none"
              >
                {data.map((entry) => (
                  <Cell key={entry.name} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip
                wrapperStyle={{ outline: 'none', zIndex: 20 }}
                content={<DonutTooltip />}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center tabular-nums">
            <span className="text-[10px] text-[#556b68] leading-tight">{centerLabel}</span>
            <span className="text-xs font-bold text-[#102120] leading-tight">
              {formatCompactRp(total)}
            </span>
          </div>
        </div>
        <div className="space-y-1 text-[11px] tabular-nums min-w-0">
          {data.slice(0, 4).map((d) => (
            <div key={d.name} className="flex items-center justify-between gap-2 min-w-0">
              <span className="inline-flex items-center gap-1 min-w-0 text-[#102120]">
                <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: d.color }} />
                <span className="truncate">{d.name}</span>
              </span>
              <span className="text-[#556b68] whitespace-nowrap shrink-0">
                {d.pct.toFixed(0)}%
              </span>
            </div>
          ))}
        </div>
      </>
    )}
  </div>
);

export const ReportCharts: React.FC<{
  validTransactions: Transaction[];
  filteredExpenses: Expense[];
  catalogItems: CatalogItem[];
  canViewHpp: boolean;
  grossSales: number;
  discounts: number;
  netRevenue: number;
  hpp: number;
  opex: number;
  netProfit: number;
  byMethod: [string, number][];
  totalReceivables: number;
}> = ({
  validTransactions,
  filteredExpenses,
  catalogItems,
  canViewHpp,
  grossSales,
  discounts,
  netRevenue,
  hpp,
  opex,
  netProfit,
  byMethod,
  totalReceivables,
}) => {
  const [topMode, setTopMode] = useState<'item' | 'category'>('item');
  const [timeMode, setTimeMode] = useState<'day' | 'hour'>('day');

  // 1. Waterfall Profit & Loss data
  const waterfallData = useMemo<WaterfallPoint[]>(() => {
    const baseGross = grossSales > 0 ? grossSales : 1;
    const pts: WaterfallPoint[] = [
      {
        name: 'Omzet Kotor',
        shortName: 'Kotor',
        range: [0, Math.max(0, grossSales)],
        value: grossSales,
        isDeduction: false,
        isTotal: true,
        color: '#0F766E',
        pctOfGross: grossSales > 0 ? 100 : 0,
      },
      {
        name: 'Diskon',
        shortName: 'Diskon',
        range: [Math.max(0, grossSales - discounts), Math.max(0, grossSales)],
        value: discounts,
        isDeduction: true,
        isTotal: false,
        color: '#f59e0b',
        pctOfGross: (discounts / baseGross) * 100,
      },
      {
        name: 'Omzet Bersih',
        shortName: 'Bersih',
        range: [0, Math.max(0, netRevenue)],
        value: netRevenue,
        isDeduction: false,
        isTotal: true,
        color: '#0284c7',
        pctOfGross: (netRevenue / baseGross) * 100,
      },
    ];
    if (canViewHpp) {
      const afterHpp = netRevenue - hpp;
      pts.push(
        {
          name: 'HPP',
          shortName: 'HPP',
          range: [Math.min(netRevenue, afterHpp), Math.max(netRevenue, afterHpp)],
          value: hpp,
          isDeduction: true,
          isTotal: false,
          color: '#e11d48',
          pctOfGross: (hpp / baseGross) * 100,
        },
        {
          name: 'Biaya OpEx',
          shortName: 'OpEx',
          range: [Math.min(afterHpp, netProfit), Math.max(afterHpp, netProfit)],
          value: opex,
          isDeduction: true,
          isTotal: false,
          color: '#f97316',
          pctOfGross: (opex / baseGross) * 100,
        },
        {
          name: 'Laba Bersih',
          shortName: 'Laba',
          range: netProfit >= 0 ? [0, netProfit] : [netProfit, 0],
          value: netProfit,
          isDeduction: false,
          isTotal: true,
          color: netProfit >= 0 ? '#16a34a' : '#e11d48',
          pctOfGross: (netProfit / baseGross) * 100,
        }
      );
    }
    return pts;
  }, [grossSales, discounts, netRevenue, hpp, opex, netProfit, canViewHpp]);

  const hasWaterfallData = grossSales > 0 || discounts > 0 || opex > 0;
  const hasNegativeWaterfall = waterfallData.some((p) => p.range[0] < 0);

  // 2a. Expense category donut
  const expenseDonut = useMemo<{ data: DonutDatum[]; total: number }>(() => {
    const map = new Map<string, number>();
    filteredExpenses.forEach((e) => {
      if (e.amount <= 0) return;
      const cat = (e.category || 'Lainnya').trim() || 'Lainnya';
      map.set(cat, (map.get(cat) ?? 0) + e.amount);
    });
    const sorted = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
    const total = sorted.reduce((s, [, v]) => s + v, 0);
    if (total <= 0) return { data: [], total: 0 };

    const top = sorted.slice(0, 5);
    const rest = sorted.slice(5).reduce((s, [, v]) => s + v, 0);
    if (rest > 0) top.push(['Lainnya', rest]);

    return {
      total,
      data: top.map(([name, value], idx) => ({
        name,
        value,
        pct: (value / total) * 100,
        color: DONUT_COLORS[idx % DONUT_COLORS.length],
      })),
    };
  }, [filteredExpenses]);

  // 2b. Payment method donut (includes Piutang Belum Lunas if > 0)
  const paymentDonut = useMemo<{ data: DonutDatum[]; total: number }>(() => {
    const entries: [string, number][] = byMethod.filter(([, amt]) => amt > 0);
    if (totalReceivables > 0) {
      entries.push(['Piutang', totalReceivables]);
    }
    const sorted = entries.sort((a, b) => b[1] - a[1]);
    const total = sorted.reduce((s, [, v]) => s + v, 0);
    if (total <= 0) return { data: [], total: 0 };

    const top = sorted.slice(0, 5);
    const rest = sorted.slice(5).reduce((s, [, v]) => s + v, 0);
    if (rest > 0) top.push(['Lainnya', rest]);

    return {
      total,
      data: top.map(([name, value], idx) => ({
        name,
        value,
        pct: (value / total) * 100,
        color: name === 'Piutang' ? '#f59e0b' : DONUT_COLORS[idx % DONUT_COLORS.length],
      })),
    };
  }, [byMethod, totalReceivables]);

  // 3. Top 5 Products / Categories horizontal bar
  const topData = useMemo<TopItemDatum[]>(() => {
    const itemCatMap = new Map<string, string>();
    catalogItems.forEach((it) => {
      if (it.id) itemCatMap.set(it.id, (it.category || '').trim() || 'Tanpa Kategori');
    });

    const agg = new Map<string, { revenue: number; profit: number; qty: number }>();
    validTransactions.forEach((tx) => {
      tx.lines.forEach((line) => {
        if (line.isPassThrough) return;
        const hasExactTarget =
          line.entryMode === 'amount' &&
          typeof line.targetAmount === 'number' &&
          line.targetAmount > 0 &&
          line.unitPrice > 0;
        const gross = hasExactTarget
          ? Math.round(line.targetAmount as number)
          : Math.round(line.effectiveQty * line.unitPrice);
        const disc =
          line.discountValue > 0
            ? line.discountType === 'percent'
              ? Math.round(gross * (Math.min(100, Math.max(0, line.discountValue)) / 100))
              : Math.min(gross, Math.round(Math.max(0, line.discountValue)))
            : 0;
        const rev = Math.max(0, gross - disc);
        const cost = Math.round(line.effectiveQty * (line.unitHpp || 0));
        const profit = rev - cost;

        const key =
          topMode === 'category'
            ? (line.itemId ? itemCatMap.get(line.itemId) : undefined) || 'Tanpa Kategori'
            : line.name || 'Item';

        const prev = agg.get(key) || { revenue: 0, profit: 0, qty: 0 };
        agg.set(key, {
          revenue: prev.revenue + rev,
          profit: prev.profit + profit,
          qty: prev.qty + (line.effectiveQty || 0),
        });
      });
    });

    return Array.from(agg.entries())
      .sort((a, b) => b[1].revenue - a[1].revenue)
      .slice(0, 5)
      .map(([fullName, v]) => ({
        name: truncateLabel(fullName, 14),
        fullName,
        revenue: v.revenue,
        profit: v.profit,
        qty: v.qty,
        marginPct: v.revenue > 0 ? (v.profit / v.revenue) * 100 : 0,
      }));
  }, [validTransactions, catalogItems, topMode]);

  // 4. Busy Day / Hour bar chart
  const timeChart = useMemo<{ data: TimeBucketDatum[]; peakLabel: string; peakCount: number }>(() => {
    if (timeMode === 'day') {
      const buckets = WEEKDAY_ORDER.map((label) => ({ label, count: 0, revenue: 0 }));
      validTransactions.forEach((tx) => {
        const d = parseRecordDate(tx.createdAt);
        if (!d) return;
        const idx = (d.getDay() + 6) % 7;
        buckets[idx].count += 1;
        buckets[idx].revenue += tx.summary.grandTotal || 0;
      });
      const maxCount = Math.max(0, ...buckets.map((b) => b.count));
      const peak = buckets.find((b) => b.count === maxCount && maxCount > 0);
      return {
        peakLabel: peak ? peak.label : '-',
        peakCount: maxCount,
        data: buckets.map((b) => ({ ...b, isPeak: maxCount > 0 && b.count === maxCount })),
      };
    }

    const hourBuckets = Array.from({ length: 24 }, (_, h) => ({
      hour: h,
      label: `${String(h).padStart(2, '0')}:00`,
      count: 0,
      revenue: 0,
    }));
    let minActive = 23;
    let maxActive = 0;
    let hasAny = false;
    validTransactions.forEach((tx) => {
      const d = parseRecordDate(tx.createdAt);
      if (!d) return;
      const h = d.getHours();
      hasAny = true;
      if (h < minActive) minActive = h;
      if (h > maxActive) maxActive = h;
      hourBuckets[h].count += 1;
      hourBuckets[h].revenue += tx.summary.grandTotal || 0;
    });

    const startH = hasAny ? Math.min(8, minActive) : 8;
    const endH = hasAny ? Math.max(21, maxActive) : 21;
    const sliced = hourBuckets.slice(startH, endH + 1);
    const maxCount = Math.max(0, ...sliced.map((b) => b.count));
    const peak = sliced.find((b) => b.count === maxCount && maxCount > 0);

    return {
      peakLabel: peak ? peak.label : '-',
      peakCount: maxCount,
      data: sliced.map((b) => ({
        label: b.label.slice(0, 2),
        count: b.count,
        revenue: b.revenue,
        isPeak: maxCount > 0 && b.count === maxCount,
      })),
    };
  }, [validTransactions, timeMode]);

  const netMarginPct = grossSales > 0 ? (netProfit / grossSales) * 100 : 0;
  const discountPct = grossSales > 0 ? (discounts / grossSales) * 100 : 0;
  const topChartHeight = Math.max(176, topData.length * 32 + 16);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Chart 1: Waterfall Profit & Loss */}
      <div className="solid-card rounded-2xl p-4 flex flex-col gap-3 min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <h3 className="text-sm font-semibold text-[#102120] flex items-center gap-2 min-w-0 truncate">
            <TrendingDown className="w-4 h-4 text-[#0F766E] shrink-0" strokeWidth={1.75} />
            <span className="truncate">Alur Laba &amp; Rugi</span>
          </h3>
          {hasWaterfallData && (
            <span
              className={`text-xs font-bold tabular-nums whitespace-nowrap shrink-0 ${
                canViewHpp
                  ? netMarginPct < 0
                    ? 'text-rose-700'
                    : 'text-[#0F766E]'
                  : 'text-amber-700'
              }`}
            >
              {canViewHpp ? 'Margin' : 'Diskon'}{' '}
              {(canViewHpp ? netMarginPct : discountPct).toFixed(1).replace('.', ',')}%
            </span>
          )}
        </div>

        {!hasWaterfallData ? (
          <div className="inset-surface rounded-xl flex-1 min-h-[188px] flex items-center justify-center text-center text-xs text-[#556b68] px-4">
            Belum ada data transaksi atau pengeluaran.
          </div>
        ) : (
          <div className="flex-1 flex flex-col justify-between gap-2 min-w-0">
            <div className="h-[196px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={waterfallData} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(16,33,32,0.08)" vertical={false} />
                  <XAxis
                    dataKey="shortName"
                    tick={{ fontSize: 11, fill: '#556b68' }}
                    axisLine={{ stroke: 'rgba(16,33,32,0.1)' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#556b68' }}
                    axisLine={false}
                    tickLine={false}
                    width={44}
                    tickFormatter={formatCompactRp}
                  />
                  {hasNegativeWaterfall && (
                    <ReferenceLine y={0} stroke="rgba(16,33,32,0.25)" />
                  )}
                  <Tooltip
                    wrapperStyle={{ outline: 'none', zIndex: 20 }}
                    cursor={{ fill: 'rgba(15, 118, 110, 0.05)' }}
                    content={<WaterfallTooltip />}
                  />
                  <Bar dataKey="range" maxBarSize={36} radius={[6, 6, 6, 6]}>
                    {waterfallData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#556b68]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-[#0F766E]" />
                Kotor
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-[#0284c7]" />
                Bersih
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-[#f59e0b]" />
                Diskon
              </span>
              {canViewHpp && (
                <>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-xs bg-[#e11d48]" />
                    HPP
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-xs bg-[#f97316]" />
                    OpEx
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-xs bg-[#16a34a]" />
                    Laba
                  </span>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Chart 2: Dual Compact Donuts (Expenses & Payment Methods) */}
      <div className="solid-card rounded-2xl p-4 flex flex-col gap-3 min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <h3 className="text-sm font-semibold text-[#102120] flex items-center gap-2 min-w-0 truncate">
            <PieChartIcon className="w-4 h-4 text-[#0284c7] shrink-0" strokeWidth={1.75} />
            <span className="truncate">Komposisi &amp; Pembayaran</span>
          </h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
          <CompactDonutPanel
            title="Pengeluaran"
            centerLabel="OpEx"
            data={expenseDonut.data}
            total={expenseDonut.total}
            emptyText="Belum ada pengeluaran."
          />
          <CompactDonutPanel
            title="Metode Bayar"
            centerLabel="Total"
            data={paymentDonut.data}
            total={paymentDonut.total}
            emptyText="Belum ada pembayaran."
          />
        </div>
      </div>

      {/* Chart 3: Top 5 Products / Categories */}
      <div className="solid-card rounded-2xl p-4 flex flex-col gap-3 min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <h3 className="text-sm font-semibold text-[#102120] flex items-center gap-2 min-w-0 truncate">
            <BarChart3 className="w-4 h-4 text-[#0F766E] shrink-0" strokeWidth={1.75} />
            <span className="truncate">Top {topMode === 'item' ? 'Produk' : 'Kategori'}</span>
          </h3>
          <div
            className="inline-flex items-center p-1 rounded-xl bg-[#102120]/6 gap-1 h-[36px] shrink-0"
            role="group"
            aria-label="Mode ranking penjualan"
          >
            <button
              type="button"
              onClick={() => setTopMode('item')}
              className={`h-[28px] px-3 rounded-lg text-xs font-medium whitespace-nowrap leading-none transition-colors ${
                topMode === 'item'
                  ? 'bg-white text-[#102120] shadow-xs'
                  : 'text-[#556b68] hover:text-[#102120]'
              }`}
            >
              Produk
            </button>
            <button
              type="button"
              onClick={() => setTopMode('category')}
              className={`h-[28px] px-3 rounded-lg text-xs font-medium whitespace-nowrap leading-none transition-colors ${
                topMode === 'category'
                  ? 'bg-white text-[#102120] shadow-xs'
                  : 'text-[#556b68] hover:text-[#102120]'
              }`}
            >
              Kategori
            </button>
          </div>
        </div>

        {topData.length === 0 ? (
          <div className="inset-surface rounded-xl flex-1 min-h-[176px] flex items-center justify-center text-center text-xs text-[#556b68] px-4">
            Belum ada item terjual pada periode ini.
          </div>
        ) : (
          <div className="flex-1 flex flex-col justify-between gap-2 min-w-0">
            <div className="w-full" style={{ height: topChartHeight }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={topData}
                  layout="vertical"
                  margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(16,33,32,0.08)" horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 11, fill: '#556b68' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={formatCompactRp}
                  />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={96}
                    tick={{ fontSize: 11, fill: '#102120' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    wrapperStyle={{ outline: 'none', zIndex: 20 }}
                    cursor={{ fill: 'rgba(15, 118, 110, 0.05)' }}
                    content={<TopBarTooltip canViewHpp={canViewHpp} />}
                  />
                  <Bar dataKey="revenue" name="Omzet" fill="#0F766E" radius={[0, 6, 6, 0]} maxBarSize={12} />
                  {canViewHpp && (
                    <Bar dataKey="profit" name="Laba Kotor" fill="#16a34a" radius={[0, 6, 6, 0]} maxBarSize={12} />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#556b68]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-[#0F766E]" />
                Omzet
              </span>
              {canViewHpp && (
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-xs bg-[#16a34a]" />
                  Laba Kotor
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Chart 4: Peak Day / Hour */}
      <div className="solid-card rounded-2xl p-4 flex flex-col gap-3 min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[#102120] flex items-center gap-2 min-w-0 truncate">
              <Clock className="w-4 h-4 text-[#0F766E] shrink-0" strokeWidth={1.75} />
              <span className="truncate">Waktu Tersibuk</span>
            </h3>
          </div>
          <div
            className="inline-flex items-center p-1 rounded-xl bg-[#102120]/6 gap-1 h-[36px] shrink-0"
            role="group"
            aria-label="Mode pola waktu ramai"
          >
            <button
              type="button"
              onClick={() => setTimeMode('day')}
              className={`h-[28px] px-3 rounded-lg text-xs font-medium whitespace-nowrap leading-none transition-colors ${
                timeMode === 'day'
                  ? 'bg-white text-[#102120] shadow-xs'
                  : 'text-[#556b68] hover:text-[#102120]'
              }`}
            >
              Hari
            </button>
            <button
              type="button"
              onClick={() => setTimeMode('hour')}
              className={`h-[28px] px-3 rounded-lg text-xs font-medium whitespace-nowrap leading-none transition-colors ${
                timeMode === 'hour'
                  ? 'bg-white text-[#102120] shadow-xs'
                  : 'text-[#556b68] hover:text-[#102120]'
              }`}
            >
              Jam
            </button>
          </div>
        </div>

        {validTransactions.length === 0 ? (
          <div className="inset-surface rounded-xl flex-1 min-h-[176px] flex items-center justify-center text-center text-xs text-[#556b68] px-4">
            Belum ada transaksi aktif pada periode ini.
          </div>
        ) : (
          <div className="flex-1 flex flex-col justify-between gap-2 min-w-0">
            <div className="h-[176px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={timeChart.data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(16,33,32,0.08)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#556b68' }}
                    axisLine={{ stroke: 'rgba(16,33,32,0.1)' }}
                    tickLine={false}
                    interval={timeMode === 'hour' ? 1 : 0}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#556b68' }}
                    axisLine={false}
                    tickLine={false}
                    width={28}
                  />
                  <Tooltip
                    wrapperStyle={{ outline: 'none', zIndex: 20 }}
                    cursor={{ fill: 'rgba(15, 118, 110, 0.05)' }}
                    content={<TimeTooltip mode={timeMode} />}
                  />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={24}>
                    {timeChart.data.map((entry) => (
                      <Cell
                        key={entry.label}
                        fill={entry.isPeak ? '#0F766E' : 'rgba(15, 118, 110, 0.28)'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="text-[11px] text-[#556b68] tabular-nums truncate">
              {timeChart.peakCount > 0
                ? `Paling ramai: ${timeMode === 'hour' ? `pukul ${timeChart.peakLabel}` : timeChart.peakLabel} (${timeChart.peakCount} trx)`
                : 'Belum ada transaksi tercatat.'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
