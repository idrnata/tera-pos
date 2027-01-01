import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Calculator,
  Clock,
  Package,
  Plus,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatDateTimeID, formatQty, formatRupiah } from '../lib/calculator';
import {
  buildTrendChartData,
  computeTodayVsYesterday,
  RANGE_PRESET_LABEL,
  RANGE_PRESET_OPTIONS,
  STANDARD_RANGE_PRESETS,
  type DateRangePreset,
  type TrendBucketPoint,
} from '../lib/dateRange';
import { readStoredEnum, VIEW_STATE_KEYS, writeStoredValue } from '../lib/viewState';
import type {
  AppTab,
  Business,
  CatalogItem,
  Expense,
  Quotation,
  Shift,
  Transaction,
} from '../types/models';
import { primaryBtnCls, secondaryBtnCls } from '../components/UI';

const TrendTooltip: React.FC<{
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: TrendBucketPoint }>;
  label?: string | number;
  bucketUnit: 'hari' | 'minggu' | 'bulan';
  canViewHpp: boolean;
  dailyCmp: { todayTotal: number; yesterdayTotal: number; deltaPct: number | null };
  activeShift: Shift | null;
}> = ({ active, payload, label, bucketUnit, canViewHpp, dailyCmp, activeShift }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;
  const aovPoint = point.count > 0 ? Math.round(point.total / point.count) : 0;

  return (
    <div className="liquid-glass-pill rounded-2xl p-3 text-xs text-[#102120] tabular-nums min-w-[216px] space-y-2">
      <div className="flex items-center justify-between gap-3 border-b border-[#102120]/10 pb-2">
        <span className="font-semibold text-[#102120]">{label || point.label}</span>
        <span className="text-[11px] text-[#556b68]">{point.count} trx</span>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-2 text-[#556b68]">
            <span className="w-2 h-2 rounded-xs bg-[#0F766E]" />
            Tunai
          </span>
          <span className="font-medium text-[#102120]">{formatRupiah(point.tunai)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-2 text-[#556b68]">
            <span className="w-2 h-2 rounded-xs bg-[#0284c7]" />
            QRIS / Transfer
          </span>
          <span className="font-medium text-[#102120]">{formatRupiah(point.nonTunai)}</span>
        </div>
        {point.unpaid > 0 && (
          <div className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-2 text-[#556b68]">
              <span className="w-2 h-2 rounded-xs bg-[#f59e0b]" />
              Belum Lunas
            </span>
            <span className="font-medium text-amber-700">{formatRupiah(point.unpaid)}</span>
          </div>
        )}
      </div>

      <div className="border-t border-[#102120]/10 pt-2 space-y-1">
        <div className="flex items-center justify-between gap-4 font-semibold">
          <span>Total</span>
          <span>{formatRupiah(point.total)}</span>
        </div>
        <div className="flex items-center justify-between gap-4 text-[11px] text-[#556b68]">
          <span>Rata-rata / Trx</span>
          <span className="font-medium text-[#102120]">{formatRupiah(aovPoint)}</span>
        </div>
        <div className="flex items-center justify-between gap-4 text-[11px] text-[#556b68]">
          <span>Rata-rata / {bucketUnit}</span>
          <span>{formatRupiah(point.avg)}</span>
        </div>
        {canViewHpp && (
          <div className="flex items-center justify-between gap-4 text-[11px]">
            <span className="inline-flex items-center gap-2 text-[#556b68]">
              <span className="w-3 border-t-2 border-[#16a34a]" />
              Laba Bersih
            </span>
            <span className={`font-semibold ${point.netProfit >= 0 ? 'text-[#0F766E]' : 'text-rose-700'}`}>
              {formatRupiah(point.netProfit)}
            </span>
          </div>
        )}
      </div>

      <div className="border-t border-[#102120]/10 pt-2 space-y-1 text-[11px]">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#556b68]">Hari Ini</span>
          <span className="font-medium text-[#102120]">
            {formatRupiah(dailyCmp.todayTotal)}
            {dailyCmp.deltaPct !== null && (
              <span className={`ml-1 ${dailyCmp.deltaPct >= 0 ? 'text-[#0F766E]' : 'text-rose-700'}`}>
                ({dailyCmp.deltaPct >= 0 ? '+' : ''}
                {dailyCmp.deltaPct}%)
              </span>
            )}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#556b68]">Shift</span>
          <span className={`font-medium ${activeShift ? 'text-[#0F766E]' : 'text-[#556b68]'}`}>
            {activeShift ? `Aktif · ${activeShift.cashierName || 'Kasir'}` : 'Belum Dibuka'}
          </span>
        </div>
      </div>
    </div>
  );
};

export const HomeView: React.FC<{
  business: Business;
  items: CatalogItem[];
  transactions: Transaction[];
  quotations: Quotation[];
  expenses: Expense[];
  activeShift: Shift | null;
  canViewHpp: boolean;
  onNavigate: (tab: AppTab) => void;
  onOpenSimulation: () => void;
}> = ({ business, items, transactions, quotations, expenses, activeShift, canViewHpp, onNavigate, onOpenSimulation }) => {
  const [trendRange, setTrendRange] = useState<Exclude<DateRangePreset, 'custom'>>(() =>
    readStoredEnum<Exclude<DateRangePreset, 'custom'>>(
      VIEW_STATE_KEYS.homeRangePreset,
      STANDARD_RANGE_PRESETS,
      '7d'
    )
  );

  const handleChangeTrendRange = (next: Exclude<DateRangePreset, 'custom'>) => {
    setTrendRange(next);
    writeStoredValue(VIEW_STATE_KEYS.homeRangePreset, next);
  };

  const stats = useMemo(() => {
    const valid = transactions.filter((t) => !t.voided);
    const totalRevenue = valid.reduce((s, t) => s + (t.summary.subtotalAfterDiscount + t.summary.serviceChargeAmount + t.summary.additionalRevenueCharges), 0);
    const totalHpp = valid.reduce((s, t) => s + t.summary.hppTotal, 0);
    const totalOpex = expenses.reduce((s, e) => s + e.amount, 0);
    const totalPassThrough = valid.reduce((s, t) => s + t.summary.passThroughTotal, 0);
    const totalReceivables = valid.reduce((s, t) => s + Math.max(0, t.balanceDue), 0);
    const grossProfit = totalRevenue - totalHpp;
    const netProfit = grossProfit - totalOpex;

    const unpaidCount = valid.filter((t) => t.balanceDue > 0).length;
    const activeOrders = valid.filter(
      (t) =>
        t.docType === 'order' &&
        t.orderStatus &&
        !['selesai', 'dibatalkan'].includes(t.orderStatus.toLowerCase())
    );
    const lowStock = items.filter(
      (i) => i.mode === 'direct' && (i.minStock ?? 0) > 0 && (i.stock ?? 0) <= (i.minStock ?? 0)
    );
    const draftQuotes = quotations.filter((q) => q.status === 'draft');

    const trend = buildTrendChartData(valid, trendRange, expenses);
    const dailyCmp = computeTodayVsYesterday(valid);

    return {
      count: valid.length,
      totalRevenue,
      grossProfit,
      netProfit,
      totalPassThrough,
      totalReceivables,
      unpaidCount,
      activeOrders,
      lowStock,
      draftQuotes,
      trend,
      dailyCmp,
    };
  }, [transactions, items, quotations, expenses, trendRange]);

  const recentTx = transactions.slice(0, 6);

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-end md:justify-between gap-4">
        <div className="hidden md:block">
          <p className="text-xs font-medium text-[#59706d]">
            {business.category || 'Usaha Universal'}
            {business.taxEnabled ? ` · ${business.taxLabel} ${business.taxRate}%` : ''}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#102120] mt-1">
            {business.name}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onOpenSimulation} className={secondaryBtnCls}>
            <Calculator className="w-4 h-4 text-[#556b68]" strokeWidth={1.75} />
            <span>Simulasi Tagihan</span>
          </button>
          <button type="button" onClick={() => onNavigate('pos')} className={primaryBtnCls}>
            <Plus className="w-4 h-4" strokeWidth={1.75} />
            <span>Transaksi Baru</span>
          </button>
        </div>
      </div>

      {/* KPI Strip — Full width */}
      <div className={`grid grid-cols-2 gap-4 ${business.enablePassThrough ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
        <div className="solid-card rounded-2xl p-4">
          <div className="text-xs text-[#556b68] font-medium">Omzet Bersih</div>
          <div className="mt-2 text-lg sm:text-2xl font-bold text-[#102120] tabular-nums truncate">
            {formatRupiah(stats.totalRevenue)}
          </div>
          <div className="mt-1 text-xs text-[#556b68] tabular-nums">
            {stats.count} transaksi aktif
          </div>
        </div>

        {canViewHpp ? (
          <div className="solid-card rounded-2xl p-4">
            <div className="text-xs text-[#556b68] font-medium">Laba Bersih</div>
            <div
              className={`mt-2 text-lg sm:text-2xl font-bold tabular-nums truncate ${
                stats.netProfit >= 0 ? 'text-[#0F766E]' : 'text-rose-700'
              }`}
            >
              {formatRupiah(stats.netProfit)}
            </div>
            <div className="mt-1 text-xs text-[#556b68] tabular-nums">
              Laba kotor {formatRupiah(stats.grossProfit)}
            </div>
          </div>
        ) : (
          <div className="solid-card rounded-2xl p-4">
            <div className="text-xs text-[#556b68] font-medium">Item Aktif</div>
            <div className="mt-2 text-lg sm:text-2xl font-bold text-[#102120] tabular-nums">
              {items.filter((i) => i.active).length}
            </div>
            <div className="mt-1 text-xs text-[#556b68]">Siap ditransaksikan</div>
          </div>
        )}

        <div className="solid-card rounded-2xl p-4">
          <div className="text-xs text-[#556b68] font-medium">Piutang / Belum Lunas</div>
          <div
            className={`mt-2 text-lg sm:text-2xl font-bold tabular-nums truncate ${
              stats.totalReceivables > 0 ? 'text-amber-700' : 'text-[#102120]'
            }`}
          >
            {formatRupiah(stats.totalReceivables)}
          </div>
          <div className="mt-1 text-xs text-[#556b68] tabular-nums">
            {stats.unpaidCount} nota menunggu pelunasan
          </div>
        </div>

        {business.enablePassThrough && (
          <div className="solid-card rounded-2xl p-4">
            <div className="text-xs text-[#556b68] font-medium">Titipan / Non-Omzet</div>
            <div className="mt-2 text-lg sm:text-2xl font-bold text-[#102120] tabular-nums truncate">
              {formatRupiah(stats.totalPassThrough)}
            </div>
            <div className="mt-1 text-xs text-[#556b68]">
              {activeShift ? 'Shift kasir terbuka' : 'Shift belum dibuka'}
            </div>
          </div>
        )}
      </div>

      {/* Main 2-column split */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 solid-card rounded-2xl p-4 sm:p-6 flex flex-col">
          <div className="flex flex-col gap-3 mb-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#102120] flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
                  <span>Tren Penjualan · {RANGE_PRESET_LABEL[trendRange]}</span>
                </h2>
                <p className="text-xs text-[#556b68] mt-1 tabular-nums">
                  {formatRupiah(stats.trend.totalAmount)} · {stats.trend.count} transaksi aktif
                  {canViewHpp ? ` · Laba bersih ${formatRupiah(stats.trend.netProfitTotal)}` : ''}
                </p>
              </div>
            </div>
            <div
              className="inline-flex items-center p-1 rounded-xl bg-[#102120]/6 gap-1 overflow-x-auto no-scrollbar max-w-full self-start h-[44px]"
              role="group"
              aria-label="Filter rentang tren penjualan"
            >
              {RANGE_PRESET_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleChangeTrendRange(opt.key)}
                  className={`h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    trendRange === opt.key
                      ? 'bg-white text-[#102120] shadow-xs'
                      : 'text-[#556b68] hover:text-[#102120]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={stats.trend.data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#697f7c' }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={20}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#697f7c' }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                  tickFormatter={(v) => {
                    const num = Number(v) || 0;
                    const abs = Math.abs(num);
                    const prefix = num < 0 ? '-' : '';
                    if (abs >= 1000000) return `${prefix}${(abs / 1000000).toFixed(1)}jt`;
                    if (abs >= 1000) return `${prefix}${Math.round(abs / 1000)}rb`;
                    return String(num);
                  }}
                />
                {stats.trend.hasNegativeProfit && canViewHpp && (
                  <ReferenceLine y={0} stroke="rgba(16,33,32,0.2)" />
                )}
                <Tooltip
                  wrapperStyle={{ outline: 'none', zIndex: 20 }}
                  cursor={{ fill: 'rgba(15, 118, 110, 0.06)' }}
                  content={
                    <TrendTooltip
                      bucketUnit={stats.trend.bucketUnit}
                      canViewHpp={canViewHpp}
                      dailyCmp={stats.dailyCmp}
                      activeShift={activeShift}
                    />
                  }
                />
                <Bar dataKey="tunai" name="Tunai" stackId="pay" fill="#0F766E" maxBarSize={36} />
                <Bar dataKey="nonTunai" name="QRIS / Transfer" stackId="pay" fill="#0284c7" maxBarSize={36} />
                <Bar dataKey="unpaid" name="Belum Lunas" stackId="pay" fill="#f59e0b" maxBarSize={36} radius={[4, 4, 0, 0]} />
                <Line
                  type="monotone"
                  dataKey="avg"
                  name={`Rata-rata / ${stats.trend.bucketUnit}`}
                  stroke="#102120"
                  strokeDasharray="4 4"
                  strokeWidth={1.75}
                  dot={false}
                />
                {canViewHpp && (
                  <Line
                    type="monotone"
                    dataKey="netProfit"
                    name="Laba Bersih"
                    stroke="#16a34a"
                    strokeWidth={2}
                    dot={false}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <div className="flex flex-wrap items-center gap-3 mt-3 text-[11px] text-[#556b68]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-xs bg-[#0F766E]" />
              Tunai
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-xs bg-[#0284c7]" />
              QRIS / Transfer
            </span>
            {stats.trend.unpaidTotal > 0 && (
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-xs bg-[#f59e0b]" />
                Belum Lunas
              </span>
            )}
            <span className="inline-flex items-center gap-1">
              <span className="w-3 border-t-2 border-dashed border-[#102120]" />
              Rata-rata /{stats.trend.bucketUnit}
            </span>
            {canViewHpp && (
              <span className="inline-flex items-center gap-1">
                <span className="w-3 border-t-2 border-[#16a34a]" />
                Laba Bersih
              </span>
            )}
          </div>
        </div>

        {/* Perlu Perhatian Hari Ini */}
        <div className="lg:col-span-5 solid-card rounded-2xl p-4 sm:p-6 space-y-4">
          <h2 className="text-sm font-semibold text-[#102120] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#556b68]" strokeWidth={1.75} />
            <span>Perlu Perhatian Hari Ini</span>
          </h2>

          <div className="divide-y divide-[#102120]/7">
            <button
              type="button"
              onClick={() => onNavigate('pos')}
              className="w-full min-h-[48px] py-3 flex items-center justify-between gap-3 text-left hover:bg-[#f4f8f7] rounded-xl px-2 -mx-2 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Clock
                  className={`w-4 h-4 shrink-0 ${stats.activeOrders.length > 0 ? 'text-amber-600' : 'text-[#556b68]'}`}
                  strokeWidth={1.75}
                />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#102120]">Order dalam Pengerjaan</div>
                  <div className="text-xs text-[#556b68] truncate">
                    {stats.activeOrders.length > 0
                      ? `${stats.activeOrders.length} pesanan aktif menunggu diselesaikan`
                      : 'Tidak ada antrean order aktif'}
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#556b68] shrink-0" strokeWidth={1.75} />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('catalog')}
              className="w-full min-h-[48px] py-3 flex items-center justify-between gap-3 text-left hover:bg-[#f4f8f7] rounded-xl px-2 -mx-2 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Package
                  className={`w-4 h-4 shrink-0 ${stats.lowStock.length > 0 ? 'text-rose-600' : 'text-[#556b68]'}`}
                  strokeWidth={1.75}
                />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#102120]">Peringatan Stok Menipis</div>
                  <div className="text-xs text-[#556b68] truncate">
                    {stats.lowStock.length > 0
                      ? stats.lowStock.map((i) => `${i.name} (${formatQty(i.stock ?? 0)} ${i.unit})`).slice(0, 2).join(', ')
                      : 'Seluruh stok barang aman'}
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#556b68] shrink-0" strokeWidth={1.75} />
            </button>

            <button
              type="button"
              onClick={onOpenSimulation}
              className="w-full min-h-[48px] py-3 flex items-center justify-between gap-3 text-left hover:bg-[#f4f8f7] rounded-xl px-2 -mx-2 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Calculator className="w-4 h-4 text-[#556b68] shrink-0" strokeWidth={1.75} />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#102120]">Draft Penawaran</div>
                  <div className="text-xs text-[#556b68] tabular-nums">
                    {stats.draftQuotes.length} draft siap dikonversi menjadi transaksi
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#556b68] shrink-0" strokeWidth={1.75} />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="w-full min-h-[48px] py-3 flex items-center justify-between gap-3 text-left hover:bg-[#f4f8f7] rounded-xl px-2 -mx-2 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <ShoppingBag className="w-4 h-4 text-[#556b68] shrink-0" strokeWidth={1.75} />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#102120]">Invoice &amp; Piutang</div>
                  <div className="text-xs text-[#556b68] tabular-nums">
                    {stats.unpaidCount} nota belum lunas · {formatRupiah(stats.totalReceivables)}
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#556b68] shrink-0" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </div>

      {/* Recent transactions */}
      <div className="solid-card rounded-2xl p-4 sm:p-6">
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="text-sm font-semibold text-[#102120]">Transaksi Terbaru</h2>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="text-xs font-medium text-[#0F766E] hover:underline"
          >
            Lihat Laporan
          </button>
        </div>
        {recentTx.length === 0 ? (
          <p className="text-xs text-[#556b68] py-6 text-center">
            Belum ada transaksi. Mulai dari tab Kasir atau konversi dari Draft Simulasi.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#102120]/8 text-xs text-[#556b68]">
                  <th className="py-3 text-left font-medium">Item</th>
                  <th className="py-3 text-left font-medium">Qty</th>
                  <th className="py-3 text-left font-medium">Status</th>
                  <th className="py-3 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#102120]/6">
                {recentTx.map((tx) => {
                  const firstLine = tx.lines[0];
                  const itemTitle = firstLine
                    ? `${firstLine.name}${firstLine.variantName ? ` — ${firstLine.variantName}` : ''}${
                        tx.lines.length > 1 ? ` +${tx.lines.length - 1}` : ''
                      }`
                    : 'Transaksi';
                  const totalQty = tx.lines.reduce((s, l) => s + (Number(l.qty) || 0), 0);
                  const qtyText =
                    tx.lines.length === 1 && firstLine
                      ? `${formatQty(firstLine.qty, true)} ${firstLine.unit}`
                      : `${formatQty(totalQty, true)} item`;
                  return (
                    <tr key={tx.id} className="hover:bg-[#f4f8f7]">
                      <td className="py-3 pr-3 min-w-[160px]">
                        <div className="font-medium text-[#102120]">{itemTitle}</div>
                        <div className="text-xs text-[#697f7c] tabular-nums">
                          {formatDateTimeID(tx.createdAt, business.timezone)}
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-[#3c524f] tabular-nums whitespace-nowrap">
                        {qtyText}
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${
                            tx.voided
                              ? 'text-rose-700'
                              : tx.paymentStatus === 'paid'
                              ? 'text-[#0F766E]'
                              : 'text-amber-700'
                          }`}
                        >
                          {tx.voided
                            ? 'Void'
                            : tx.paymentStatus === 'paid'
                            ? 'Lunas'
                            : tx.paymentStatus === 'partial'
                            ? 'DP / Sebagian'
                            : 'Belum Bayar'}
                          {tx.orderStatus && !tx.voided ? ` · ${tx.orderStatus}` : ''}
                        </span>
                      </td>
                      <td className="py-3 text-right font-semibold tabular-nums text-[#102120] whitespace-nowrap">
                        {formatRupiah(tx.summary.grandTotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
