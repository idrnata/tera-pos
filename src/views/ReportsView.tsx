import React, { useMemo } from 'react';
import { Download } from 'lucide-react';
import { downloadCsv, formatRupiah, todayDateInput } from '../lib/calculator';
import type {
  Business,
  CatalogItem,
  Customer,
  Expense,
  InventoryMovement,
  Shift,
  StaffMember,
  Supplier,
  Transaction,
} from '../types/models';
import { secondaryBtnCls } from '../components/UI';

export const ReportsView: React.FC<{
  business: Business;
  items: CatalogItem[];
  customers: Customer[];
  suppliers: Supplier[];
  transactions: Transaction[];
  movements: InventoryMovement[];
  expenses: Expense[];
  shifts: Shift[];
  staff: StaffMember[];
  canViewHpp: boolean;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}> = ({
  business,
  items,
  customers,
  suppliers,
  transactions,
  movements,
  expenses,
  shifts,
  staff,
  canViewHpp,
  onToast,
}) => {
  const report = useMemo(() => {
    const valid = transactions.filter((t) => !t.voided);
    const voided = transactions.filter((t) => t.voided);
    const grossSales = valid.reduce((s, t) => s + t.summary.revenueGrossSubtotal, 0);
    const discounts = valid.reduce((s, t) => s + t.summary.discountTotal, 0);
    const netRevenue = valid.reduce(
      (s, t) =>
        s +
        t.summary.subtotalAfterDiscount +
        t.summary.serviceChargeAmount +
        t.summary.additionalRevenueCharges,
      0
    );
    const hpp = valid.reduce((s, t) => s + t.summary.hppTotal, 0);
    const grossProfit = netRevenue - hpp;
    const opex = expenses.reduce((s, e) => s + e.amount, 0);
    const netProfit = grossProfit - opex;
    const totalDpp = valid.reduce((s, t) => s + t.summary.dpp, 0);
    const totalTax = valid.reduce((s, t) => s + t.summary.taxAmount, 0);
    const totalPph = valid.reduce((s, t) => s + t.summary.pphAmount, 0);
    const totalService = valid.reduce((s, t) => s + t.summary.serviceChargeAmount, 0);
    const totalPassThrough = valid.reduce((s, t) => s + t.summary.passThroughTotal, 0);
    const totalRounding = valid.reduce((s, t) => s + t.summary.roundingDiff, 0);
    const totalReceivables = valid.reduce((s, t) => s + Math.max(0, t.balanceDue), 0);

    const byMethod = new Map<string, number>();
    valid.forEach((t) =>
      t.payments.forEach((p) => byMethod.set(p.method, (byMethod.get(p.method) ?? 0) + p.amount))
    );

    return {
      validCount: valid.length,
      voided,
      grossSales,
      discounts,
      netRevenue,
      hpp,
      grossProfit,
      opex,
      netProfit,
      totalDpp,
      totalTax,
      totalPph,
      totalService,
      totalPassThrough,
      totalRounding,
      totalReceivables,
      byMethod: Array.from(byMethod.entries()),
    };
  }, [transactions, expenses]);

  const handleExportCsv = () => {
    const headers = [
      'No Dokumen',
      'Jenis',
      'Pelanggan',
      'Omzet Bersih',
      ...(business.taxEnabled ? ['Pajak'] : []),
      ...(business.pphEnabled ? ['PPh'] : []),
      ...(business.enablePassThrough ? ['Titipan'] : []),
      ...(business.roundingEnabled ? ['Pembulatan'] : []),
      'Total',
      'HPP',
      'Status',
    ];
    downloadCsv(
      `laporan-${business.name.toLowerCase().replace(/\s+/g, '-')}.csv`,
      headers,
      transactions.map((t) => [
        t.docNumber,
        t.docType,
        t.customerName || 'Umum',
        t.summary.subtotalAfterDiscount,
        ...(business.taxEnabled ? [t.summary.taxAmount] : []),
        ...(business.pphEnabled ? [t.summary.pphAmount] : []),
        ...(business.enablePassThrough ? [t.summary.passThroughTotal] : []),
        ...(business.roundingEnabled ? [t.summary.roundingDiff] : []),
        t.summary.grandTotal,
        canViewHpp ? t.summary.hppTotal : 0,
        t.voided ? 'Void' : t.paymentStatus,
      ])
    );
    onToast('Laporan CSV berhasil diunduh.');
  };

  const handleBackupJson = () => {
    const blob = new Blob(
      [JSON.stringify({ business, items, customers, suppliers, transactions, expenses, movements, shifts, staff }, null, 2)],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backup-${business.name.toLowerCase().replace(/\s+/g, '-')}-${todayDateInput()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('Backup JSON berhasil diunduh.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-end md:justify-between gap-4">
        <div className="hidden md:block">
          <h1 className="text-2xl font-bold tracking-tight text-[#102120]">Laporan Keuangan</h1>
          <p className="text-xs text-[#556b68] mt-1">
            Ringkasan laba rugi, pajak, arus bayar, dan piutang.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={handleExportCsv} className={secondaryBtnCls}>
            <Download className="w-4 h-4" strokeWidth={1.75} />
            <span>Export CSV</span>
          </button>
          <button type="button" onClick={handleBackupJson} className={secondaryBtnCls}>
            <Download className="w-4 h-4" strokeWidth={1.75} />
            <span>Backup JSON</span>
          </button>
        </div>
      </div>

      {(() => {
        const showTax = business.taxEnabled;
        const showPph = !!business.pphEnabled;
        const showService = !!business.serviceEnabled;
        const showPassThrough = !!business.enablePassThrough;
        const showRounding = !!business.roundingEnabled;
        const showMiddleCard = showTax || showPph || showService || showPassThrough || showRounding;
        return (
          <div className={`grid sm:grid-cols-2 gap-4 ${showMiddleCard ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
            <div className="solid-card rounded-2xl p-4 sm:p-6 space-y-2 text-sm tabular-nums">
              <h3 className="text-xs font-semibold text-[#556b68]">Laba &amp; Rugi</h3>
              <div className="flex justify-between"><span>Omzet Kotor</span><span>{formatRupiah(report.grossSales)}</span></div>
              <div className="flex justify-between text-[#556b68]"><span>Diskon</span><span>-{formatRupiah(report.discounts)}</span></div>
              <div className="flex justify-between font-medium"><span>Omzet Bersih</span><span>{formatRupiah(report.netRevenue)}</span></div>
              {canViewHpp && (
                <>
                  <div className="flex justify-between text-[#556b68]"><span>Total HPP (Snapshot)</span><span>-{formatRupiah(report.hpp)}</span></div>
                  <div className="flex justify-between font-medium"><span>Laba Kotor</span><span>{formatRupiah(report.grossProfit)}</span></div>
                  <div className="flex justify-between text-[#556b68]"><span>Beban Operasional</span><span>-{formatRupiah(report.opex)}</span></div>
                  <div className="flex justify-between pt-2 border-t border-[#102120]/10 font-bold text-base text-[#0F766E]">
                    <span>Laba Bersih</span>
                    <span>{formatRupiah(report.netProfit)}</span>
                  </div>
                </>
              )}
            </div>

            {showMiddleCard && (
              <div className="solid-card rounded-2xl p-4 sm:p-6 space-y-2 text-sm tabular-nums">
                <h3 className="text-xs font-semibold text-[#556b68]">Pajak, Service &amp; Non-Omzet</h3>
                {showTax && (
                  <>
                    <div className="flex justify-between"><span>DPP</span><span>{formatRupiah(report.totalDpp)}</span></div>
                    <div className="flex justify-between"><span>{business.taxLabel}</span><span>{formatRupiah(report.totalTax)}</span></div>
                  </>
                )}
                {showPph && (
                  <div className="flex justify-between"><span>Potongan {business.pphLabel || 'PPh'}</span><span>-{formatRupiah(report.totalPph)}</span></div>
                )}
                {showService && (
                  <div className="flex justify-between"><span>{business.serviceLabel || 'Service Charge'}</span><span>{formatRupiah(report.totalService)}</span></div>
                )}
                {showPassThrough && (
                  <div className="flex justify-between text-amber-800"><span>Titipan (Non-Omzet)</span><span>{formatRupiah(report.totalPassThrough)}</span></div>
                )}
                {showRounding && (
                  <div className="flex justify-between pt-2 border-t border-[#102120]/10"><span>Selisih Pembulatan</span><span>{formatRupiah(report.totalRounding)}</span></div>
                )}
              </div>
            )}

        <div className="solid-card rounded-2xl p-4 sm:p-6 space-y-2 text-sm tabular-nums">
          <h3 className="text-xs font-semibold text-[#556b68]">Arus Pembayaran &amp; Piutang</h3>
          {report.byMethod.length === 0 ? (
            <p className="text-xs text-[#556b68]">Belum ada pembayaran tercatat.</p>
          ) : (
            report.byMethod.map(([method, amt]) => (
              <div key={method} className="flex justify-between">
                <span>{method}</span>
                <span className="font-medium">{formatRupiah(amt)}</span>
              </div>
            ))
          )}
          <div className="flex justify-between pt-2 border-t border-[#102120]/10 text-amber-800 font-semibold">
            <span>Piutang Belum Lunas</span>
            <span>{formatRupiah(report.totalReceivables)}</span>
          </div>
          <div className="flex justify-between text-xs text-[#697f7c]">
            <span>Transaksi Void</span>
            <span>{report.voided.length} nota</span>
          </div>
        </div>
      </div>
        );
      })()}
    </div>
  );
};
