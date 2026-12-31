import React, { useMemo } from 'react';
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
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatDateTimeID, formatQty, formatRupiah } from '../lib/calculator';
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

    // Daily trend (last 7 dates)
    const buckets = new Map<string, number>();
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const key = d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
      buckets.set(key, 0);
    }
    valid.forEach((tx) => {
      let d: Date | null = null;
      if (tx.createdAt && typeof tx.createdAt === 'object' && 'toDate' in tx.createdAt) {
        d = (tx.createdAt as { toDate: () => Date }).toDate();
      } else if (typeof tx.createdAt === 'string') {
        d = new Date(tx.createdAt);
      }
      if (!d || Number.isNaN(d.getTime())) return;
      const key = d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
      if (buckets.has(key)) {
        buckets.set(key, (buckets.get(key) ?? 0) + tx.summary.grandTotal);
      }
    });
    const chartData = Array.from(buckets.entries()).map(([label, total]) => ({ label, total }));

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
      chartData,
    };
  }, [transactions, items, quotations, expenses]);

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
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#102120] flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
                <span>Tren Penjualan 7 Hari</span>
              </h2>
              <p className="text-xs text-[#556b68] mt-1">Nilai total tagihan transaksi aktif</p>
            </div>
          </div>
          <div className="h-[224px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats.chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="tealGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0F766E" stopOpacity={0.24} />
                    <stop offset="95%" stopColor="#0F766E" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#697f7c' }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#697f7c' }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                  tickFormatter={(v) => (v >= 1000000 ? `${(v / 1000000).toFixed(1)}jt` : v >= 1000 ? `${Math.round(v / 1000)}rb` : String(v))}
                />
                <Tooltip
                  formatter={(v) => formatRupiah(Number(v))}
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid rgba(16,33,32,0.08)',
                    boxShadow: '0 8px 24px -10px rgba(15,45,43,0.18)',
                    fontSize: 12,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="total"
                  stroke="#0F766E"
                  strokeWidth={2}
                  fill="url(#tealGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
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
                  <th className="py-3 text-left font-medium">Dokumen</th>
                  <th className="py-3 text-left font-medium">Pelanggan</th>
                  <th className="py-3 text-left font-medium">Status</th>
                  <th className="py-3 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#102120]/6">
                {recentTx.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[#f4f8f7]">
                    <td className="py-3 pr-3">
                      <div className="font-medium text-[#102120] tabular-nums">{tx.docNumber}</div>
                      <div className="text-xs text-[#697f7c]">
                        {tx.docType === 'sale' ? 'Kasir Cepat' : tx.docType === 'order' ? 'Order' : 'Invoice'} ·{' '}
                        {formatDateTimeID(tx.createdAt, business.timezone)}
                      </div>
                    </td>
                    <td className="py-3 pr-3 text-[#3c524f]">{tx.customerName || 'Umum'}</td>
                    <td className="py-3 pr-3">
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
                    <td className="py-3 text-right font-semibold tabular-nums text-[#102120]">
                      {formatRupiah(tx.summary.grandTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
