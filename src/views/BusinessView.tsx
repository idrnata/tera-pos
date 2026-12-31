import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Download,
  Plus,
  QrCode,
  Settings,
  Shield,
  Store,
  Trash2,
  Upload,
  Users,
  Wallet,
} from 'lucide-react';
import { NumericInput } from '../components/NumericInput';
import { QRISModal } from '../components/QRISModal';
import {
  downloadCsv,
  formatDateTimeID,
  formatRupiah,
  todayDateInput,
} from '../lib/calculator';
import { hashPin } from '../lib/crypto';
import { decodeQRFromImageFile, validateQRIS } from '../lib/qris';
import { SAMPLE_TEMPLATES, type SampleSeedTemplate } from '../lib/sampleData';
import type {
  Business,
  CatalogItem,
  Customer,
  CustomerTier,
  Expense,
  InventoryMovement,
  Shift,
  StaffMember,
  StaffRole,
  Supplier,
  Transaction,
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
  textareaCls,
} from '../components/UI';

const ROLE_LABELS: Record<StaffRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  cashier: 'Kasir',
  staff: 'Staf',
  customer: 'Pelanggan',
};

export const BusinessView: React.FC<{
  business: Business;
  businesses: Business[];
  items: CatalogItem[];
  customers: Customer[];
  suppliers: Supplier[];
  transactions: Transaction[];
  movements: InventoryMovement[];
  expenses: Expense[];
  shifts: Shift[];
  staff: StaffMember[];
  activeRole: StaffRole;
  canViewHpp: boolean;
  onChangeActiveRole: (role: StaffRole) => void;
  onSwitchBusiness: (businessId: string) => void;
  onCreateBusiness: (name: string, category: string) => Promise<void>;
  onLoadTemplate: (tpl: SampleSeedTemplate, customName?: string, customCategory?: string) => Promise<void>;
  onUpdateBusiness: (patch: Partial<Omit<Business, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>) => Promise<void>;
  onDeleteBusiness: (businessId: string) => Promise<void>;
  onSaveCustomer: (payload: Omit<Customer, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteCustomer: (id: string) => Promise<void>;
  onSaveSupplier: (payload: Omit<Supplier, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteSupplier: (id: string) => Promise<void>;
  onSaveExpense: (payload: Omit<Expense, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteExpense: (id: string) => Promise<void>;
  onSaveStaff: (payload: Omit<StaffMember, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteStaff: (id: string) => Promise<void>;
  onSignOut: () => void;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}> = ({
  business,
  businesses,
  items,
  customers,
  suppliers,
  transactions,
  movements,
  expenses,
  shifts,
  staff,
  activeRole,
  canViewHpp,
  onChangeActiveRole,
  onSwitchBusiness,
  onCreateBusiness,
  onLoadTemplate,
  onUpdateBusiness,
  onDeleteBusiness,
  onSaveCustomer,
  onDeleteCustomer,
  onSaveSupplier,
  onDeleteSupplier,
  onSaveExpense,
  onDeleteExpense,
  onSaveStaff,
  onDeleteStaff,
  onSignOut,
  onToast,
}) => {
  const [subTab, setSubTab] = useState<'reports' | 'contacts' | 'expenses' | 'shifts' | 'settings'>('reports');

  // Contacts form
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cTaxId, setCTaxId] = useState('');
  const [cTier, setCTier] = useState<CustomerTier>('retail');
  const [sName, setSName] = useState('');
  const [sPhone, setSPhone] = useState('');

  // Expense form
  const [eTitle, setETitle] = useState('');
  const [eCat, setECat] = useState('Operasional');
  const [eAmt, setEAmt] = useState('');
  const [eDate, setEDate] = useState(todayDateInput());

  // Settings form
  const [cfg, setCfg] = useState<Business>(business);
  const [newPin, setNewPin] = useState('');
  const [qrisPreviewOpen, setQrisPreviewOpen] = useState(false);
  const [qrisScanBusy, setQrisScanBusy] = useState(false);
  const [statusesText, setStatusesText] = useState((business.orderStatuses || ['Masuk', 'Proses', 'Siap Ambil', 'Selesai']).join(', '));
  const [newBizModal, setNewBizModal] = useState(false);
  const [newBizName, setNewBizName] = useState('');
  const [newBizCat, setNewBizCat] = useState('');
  const [selectedTpl, setSelectedTpl] = useState<SampleSeedTemplate | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplCat, setTplCat] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [deleteBizOpen, setDeleteBizOpen] = useState(false);
  const [deletingBiz, setDeletingBiz] = useState(false);

  // Staff form
  const [stName, setStName] = useState('');
  const [stRole, setStRole] = useState<StaffRole>('cashier');
  const [stMaxDisc, setStMaxDisc] = useState('10');

  // Sync cfg when switching business
  React.useEffect(() => {
    setCfg(business);
    setStatusesText((business.orderStatuses || ['Masuk', 'Proses', 'Siap Ambil', 'Selesai']).join(', '));
  }, [business]);

  const report = useMemo(() => {
    const valid = transactions.filter((t) => !t.voided);
    const voided = transactions.filter((t) => t.voided);
    const grossSales = valid.reduce((s, t) => s + t.summary.revenueGrossSubtotal, 0);
    const discounts = valid.reduce((s, t) => s + t.summary.discountTotal, 0);
    const netRevenue = valid.reduce(
      (s, t) => s + t.summary.subtotalAfterDiscount + t.summary.serviceChargeAmount + t.summary.additionalRevenueCharges,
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
    downloadCsv(
      `laporan-${business.name.toLowerCase().replace(/\s+/g, '-')}.csv`,
      ['No Dokumen', 'Jenis', 'Pelanggan', 'Omzet Bersih', 'Pajak', 'PPh', 'Titipan', 'Pembulatan', 'Total', 'HPP', 'Status'],
      transactions.map((t) => [
        t.docNumber,
        t.docType,
        t.customerName || 'Umum',
        t.summary.subtotalAfterDiscount,
        t.summary.taxAmount,
        t.summary.pphAmount,
        t.summary.passThroughTotal,
        t.summary.roundingDiff,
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

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const orderStatuses = statusesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);
    const patch: Partial<Omit<Business, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>> = {
      name: cfg.name.trim() || business.name,
      category: (cfg.category || '').trim(),
      address: (cfg.address || '').trim(),
      phone: (cfg.phone || '').trim(),
      npwp: (cfg.npwp || '').trim(),
      receiptFooter: (cfg.receiptFooter || '').trim(),
      timezone: cfg.timezone || 'Asia/Jakarta',
      taxEnabled: cfg.taxEnabled,
      taxLabel: cfg.taxLabel.trim() || 'PPN',
      taxRate: Math.min(100, Math.max(0, Number(cfg.taxRate) || 0)),
      taxMode: cfg.taxMode,
      serviceEnabled: cfg.serviceEnabled,
      serviceLabel: (cfg.serviceLabel || '').trim() || 'Biaya Layanan',
      serviceRate: Math.min(100, Math.max(0, Number(cfg.serviceRate) || 0)),
      serviceTaxable: cfg.serviceTaxable,
      pphEnabled: cfg.pphEnabled,
      pphLabel: (cfg.pphLabel || '').trim() || 'PPh 23',
      pphRate: Math.min(100, Math.max(0, Number(cfg.pphRate) || 0)),
      roundingEnabled: cfg.roundingEnabled,
      roundingStep: Number(cfg.roundingStep) || 100,
      allowStackDiscount: cfg.allowStackDiscount,
      enableOrderStatus: cfg.enableOrderStatus,
      enableInvoices: cfg.enableInvoices,
      enableShifts: cfg.enableShifts,
      orderStatuses: orderStatuses.length > 0 ? orderStatuses : ['Masuk', 'Proses', 'Selesai'],
      prefixSale: (cfg.prefixSale || '').trim() || 'SL',
      prefixOrder: (cfg.prefixOrder || '').trim() || 'ORD',
      prefixInvoice: (cfg.prefixInvoice || '').trim() || 'INV',
      prefixQuotation: (cfg.prefixQuotation || '').trim() || 'QUO',
      qrisFeeEnabled: !!cfg.qrisFeeEnabled,
      qrisFeeType: cfg.qrisFeeType || 'fixed',
      qrisFeeValue: Math.max(0, Number(cfg.qrisFeeValue) || 0),
    };
    const rawQris = (cfg.qrisStaticPayload || '').trim();
    if (rawQris) {
      const check = validateQRIS(rawQris);
      if (!check.valid) {
        onToast(check.errors[0] || 'Format QRIS statis tidak valid.', 'error');
        return;
      }
      patch.qrisStaticPayload = rawQris;
      patch.qrisMerchantName = check.parsed?.merchantName || cfg.name;
      patch.qrisMerchantCity = check.parsed?.merchantCity || '';
    } else {
      patch.qrisStaticPayload = '';
      patch.qrisMerchantName = '';
      patch.qrisMerchantCity = '';
    }
    setSavingSettings(true);
    try {
      if (newPin.trim().length >= 4) {
        patch.managerPinHash = await hashPin(newPin.trim());
        setNewPin('');
      }
      await onUpdateBusiness(patch);
    } catch {
      onToast('Gagal menyimpan pengaturan usaha. Periksa koneksi lalu coba lagi.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleConfirmDeleteBusiness = async () => {
    setDeletingBiz(true);
    try {
      await onDeleteBusiness(business.id);
      setDeleteBizOpen(false);
    } catch {
      onToast('Gagal menghapus usaha. Periksa koneksi lalu coba lagi.', 'error');
    } finally {
      setDeletingBiz(false);
    }
  };

  const qrisCheck = useMemo(() => {
    const raw = (cfg.qrisStaticPayload || '').trim();
    if (!raw) return null;
    return validateQRIS(raw);
  }, [cfg.qrisStaticPayload]);

  const handleUploadQrisImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setQrisScanBusy(true);
    try {
      const decoded = await decodeQRFromImageFile(file);
      const check = validateQRIS(decoded);
      if (!check.valid) {
        onToast(check.errors[0] || 'Gambar QR bukan format QRIS valid.', 'error');
        return;
      }
      setCfg((prev) => ({
        ...prev,
        qrisStaticPayload: decoded,
        qrisMerchantName: check.parsed?.merchantName || prev.name,
        qrisMerchantCity: check.parsed?.merchantCity || '',
      }));
      onToast(`QRIS terbaca: ${check.parsed?.merchantName || 'Merchant'}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal membaca gambar QRIS.', 'error');
    } finally {
      setQrisScanBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#102120]">Manajemen Bisnis</h1>
          <p className="text-xs text-[#556b68] mt-1">
            Laporan laba bersih, pajak, pelanggan, supplier, beban operasional, shift, dan pengaturan usaha.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setNewBizModal(true)} className={secondaryBtnCls}>
            <Store className="w-4 h-4 text-[#556b68]" strokeWidth={1.75} />
            <span>Usaha Baru</span>
          </button>
          <button type="button" onClick={onSignOut} className={secondaryBtnCls}>
            Keluar
          </button>
        </div>
      </div>

      {/* Sub tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-[#102120]/6 overflow-x-auto no-scrollbar max-w-full">
        {(
          [
            ['reports', 'Laporan', BarChart3],
            ['contacts', 'Pelanggan & Supplier', Users],
            ['expenses', 'Pengeluaran', Wallet],
            ['shifts', 'Shift & Log', Shield],
            ['settings', 'Pengaturan', Settings],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              subTab === key ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68] hover:text-[#102120]'
            }`}
          >
            <Icon className="w-4 h-4" strokeWidth={1.75} />
            {label}
          </button>
        ))}
      </div>

      {subTab === 'reports' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" onClick={handleExportCsv} className={secondaryBtnCls}>
              <Download className="w-4 h-4" strokeWidth={1.75} />
              Export CSV
            </button>
            <button type="button" onClick={handleBackupJson} className={secondaryBtnCls}>
              <Download className="w-4 h-4" strokeWidth={1.75} />
              Backup JSON
            </button>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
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

            <div className="solid-card rounded-2xl p-4 sm:p-6 space-y-2 text-sm tabular-nums">
              <h3 className="text-xs font-semibold text-[#556b68]">Pajak, Service &amp; Non-Omzet</h3>
              <div className="flex justify-between"><span>DPP</span><span>{formatRupiah(report.totalDpp)}</span></div>
              <div className="flex justify-between"><span>{business.taxLabel}</span><span>{formatRupiah(report.totalTax)}</span></div>
              <div className="flex justify-between"><span>Potongan {business.pphLabel || 'PPh'}</span><span>-{formatRupiah(report.totalPph)}</span></div>
              <div className="flex justify-between"><span>{business.serviceLabel || 'Service Charge'}</span><span>{formatRupiah(report.totalService)}</span></div>
              <div className="flex justify-between text-amber-800"><span>Titipan (Non-Omzet)</span><span>{formatRupiah(report.totalPassThrough)}</span></div>
              <div className="flex justify-between pt-2 border-t border-[#102120]/10"><span>Selisih Pembulatan</span><span>{formatRupiah(report.totalRounding)}</span></div>
            </div>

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
        </div>
      )}

      {subTab === 'contacts' && (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="solid-card rounded-2xl p-4 sm:p-6 space-y-4">
            <h3 className="text-sm font-semibold text-[#102120]">Pelanggan &amp; Klien</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!cName.trim()) return;
                await onSaveCustomer({
                  name: cName.trim(),
                  phone: cPhone.trim(),
                  taxId: cTaxId.trim(),
                  tier: cTier,
                  receivableBalance: 0,
                });
                setCName('');
                setCPhone('');
                setCTaxId('');
              }}
              className="space-y-3"
            >
              <div className="grid sm:grid-cols-2 gap-3">
                <input type="text" required placeholder="Nama pelanggan / klien" value={cName} onChange={(e) => setCName(e.target.value)} className={inputCls} />
                <input type="text" placeholder="No. HP / WhatsApp" value={cPhone} onChange={(e) => setCPhone(e.target.value)} className={inputCls} />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <input type="text" placeholder="NIK / NPWP (opsional)" value={cTaxId} onChange={(e) => setCTaxId(e.target.value)} className={inputCls} />
                <select value={cTier} onChange={(e) => setCTier(e.target.value as CustomerTier)} className={selectCls}>
                  <option value="retail">Eceran / Reguler</option>
                  <option value="member">Member</option>
                  <option value="wholesale">Grosir / B2B</option>
                </select>
              </div>
              <button type="submit" className={primaryBtnCls}>
                <Plus className="w-4 h-4" strokeWidth={1.75} />
                Tambah Pelanggan
              </button>
            </form>
            <div className="divide-y divide-[#102120]/7">
              {customers.map((c) => (
                <div key={c.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-[#102120]">{c.name}</div>
                    <div className="text-xs text-[#556b68] tabular-nums">
                      {c.tier} {c.phone ? `· ${c.phone}` : ''}
                      {c.receivableBalance > 0 ? ` · Piutang ${formatRupiah(c.receivableBalance)}` : ''}
                    </div>
                  </div>
                  <button type="button" onClick={() => onDeleteCustomer(c.id)} className="min-h-[36px] w-9 flex items-center justify-center text-rose-600 rounded-lg hover:bg-rose-50">
                    <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="solid-card rounded-2xl p-4 sm:p-6 space-y-4">
            <h3 className="text-sm font-semibold text-[#102120]">Supplier</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!sName.trim()) return;
                await onSaveSupplier({ name: sName.trim(), phone: sPhone.trim() });
                setSName('');
                setSPhone('');
              }}
              className="space-y-3"
            >
              <input type="text" required placeholder="Nama supplier" value={sName} onChange={(e) => setSName(e.target.value)} className={inputCls} />
              <input type="text" placeholder="No. telepon" value={sPhone} onChange={(e) => setSPhone(e.target.value)} className={inputCls} />
              <button type="submit" className={primaryBtnCls}>
                <Plus className="w-4 h-4" strokeWidth={1.75} />
                Tambah Supplier
              </button>
            </form>
            <div className="divide-y divide-[#102120]/7">
              {suppliers.map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-[#102120]">{s.name}</div>
                    <div className="text-xs text-[#556b68]">{s.phone || '-'}</div>
                  </div>
                  <button type="button" onClick={() => onDeleteSupplier(s.id)} className="min-h-[36px] w-9 flex items-center justify-center text-rose-600 rounded-lg hover:bg-rose-50">
                    <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {subTab === 'expenses' && (
        <div className="solid-card rounded-2xl p-4 sm:p-6 space-y-4">
          <h3 className="text-sm font-semibold text-[#102120]">Catat Beban Operasional (OpEx)</h3>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!eTitle.trim() || !eAmt) return;
              await onSaveExpense({
                title: eTitle.trim(),
                category: eCat,
                amount: Math.max(0, Number(eAmt) || 0),
                date: eDate,
              });
              setETitle('');
              setEAmt('');
            }}
            className="grid sm:grid-cols-5 gap-3 items-end"
          >
            <Field label="Keterangan">
              <input type="text" required value={eTitle} onChange={(e) => setETitle(e.target.value)} placeholder="Listrik, Sewa, Gaji" className={inputCls} />
            </Field>
            <Field label="Kategori">
              <select value={eCat} onChange={(e) => setECat(e.target.value)} className={selectCls}>
                <option>Operasional</option>
                <option>Sewa Tempat</option>
                <option>Gaji Tetap</option>
                <option>Listrik &amp; Air</option>
                <option>Promosi</option>
                <option>Lainnya</option>
              </select>
            </Field>
            <Field label="Nominal (Rp)">
              <NumericInput
                required
                min={0}
                value={eAmt}
                onValueChange={(_, raw) => setEAmt(raw)}
                calcTitle="Nominal Pengeluaran (Rp)"
              />
            </Field>
            <Field label="Tanggal">
              <input type="date" value={eDate} onChange={(e) => setEDate(e.target.value)} className={inputCls} />
            </Field>
            <button type="submit" className={primaryBtnCls}>Simpan</button>
          </form>

          {expenses.length === 0 ? (
            <EmptyState
              icon={<Wallet className="w-6 h-6" strokeWidth={1.75} />}
              title="Belum ada pengeluaran"
              description="Catat sewa, listrik, gaji, atau promosi untuk menghitung Laba Bersih otomatis."
            />
          ) : (
            <div className="divide-y divide-[#102120]/7">
              {expenses.map((exp) => (
                <div key={exp.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-[#102120]">{exp.title}</div>
                    <div className="text-xs text-[#556b68] tabular-nums">{exp.category} · {exp.date}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-semibold tabular-nums text-[#102120]">{formatRupiah(exp.amount)}</span>
                    <button type="button" onClick={() => onDeleteExpense(exp.id)} className="min-h-[36px] w-9 flex items-center justify-center text-rose-600 rounded-lg hover:bg-rose-50">
                      <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'shifts' && (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="solid-card rounded-2xl p-4 sm:p-6 space-y-3">
            <h3 className="text-sm font-semibold text-[#102120]">Riwayat Shift Kasir</h3>
            {shifts.length === 0 ? (
              <p className="text-xs text-[#556b68] py-4">Belum ada riwayat shift.</p>
            ) : (
              <div className="divide-y divide-[#102120]/7 text-sm tabular-nums">
                {shifts.map((s) => (
                  <div key={s.id} className="py-3 flex justify-between gap-3">
                    <div>
                      <div className="font-medium text-[#102120]">{s.cashierName} · {s.status === 'open' ? 'Aktif' : 'Tutup'}</div>
                      <div className="text-xs text-[#556b68]">{formatDateTimeID(s.createdAt, business.timezone)}</div>
                    </div>
                    <div className="text-right">
                      <div>Ekspektasi {formatRupiah(s.expectedCash ?? s.openingCash)}</div>
                      {s.status === 'closed' && (
                        <div className={`text-xs font-medium ${(s.difference ?? 0) === 0 ? 'text-[#0F766E]' : 'text-amber-700'}`}>
                          Selisih {formatRupiah(s.difference ?? 0)}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="solid-card rounded-2xl p-4 sm:p-6 space-y-3">
            <h3 className="text-sm font-semibold text-[#102120]">Log Mutasi Stok &amp; Void</h3>
            {movements.length === 0 ? (
              <p className="text-xs text-[#556b68] py-4">Belum ada aktivitas stok.</p>
            ) : (
              <div className="divide-y divide-[#102120]/7 text-xs tabular-nums">
                {movements.slice(0, 25).map((m) => (
                  <div key={m.id} className="py-3 flex justify-between gap-2">
                    <div>
                      <div className="font-medium text-[#102120]">{m.itemName}</div>
                      <div className="text-[#556b68]">{m.type} {m.referenceDoc ? `· ${m.referenceDoc}` : ''} {m.notes ? `· ${m.notes}` : ''}</div>
                    </div>
                    <div className={`font-semibold shrink-0 ${m.qtyDelta >= 0 ? 'text-[#0F766E]' : 'text-rose-700'}`}>
                      {m.qtyDelta > 0 ? '+' : ''}{m.qtyDelta} {m.unit}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'settings' && (
        <div className="space-y-4">
          {/* Switch business & Role preview */}
          <div className="solid-card rounded-2xl p-4 sm:p-6 grid sm:grid-cols-2 gap-4">
            <Field label="Pindah Usaha Aktif">
              <select value={business.id} onChange={(e) => onSwitchBusiness(e.target.value)} className={selectCls}>
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Simulasi Tampilan Role" hint="Uji tampilan Kasir (tanpa HPP) atau Staf (hanya antrean order).">
              <select value={activeRole} onChange={(e) => onChangeActiveRole(e.target.value as StaffRole)} className={selectCls}>
                {(Object.keys(ROLE_LABELS) as StaffRole[]).map((r) => (
                  <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                ))}
              </select>
            </Field>
          </div>

          <form onSubmit={handleSaveSettings} className="solid-card rounded-2xl p-4 sm:p-6 space-y-6">
            <h3 className="text-sm font-semibold text-[#102120]">Identitas, Pajak, Pembulatan &amp; Modul</h3>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Nama Usaha"><input type="text" required value={cfg.name} onChange={(e) => setCfg({ ...cfg, name: e.target.value })} className={inputCls} /></Field>
              <Field label="Bidang / Kategori Usaha"><input type="text" value={cfg.category || ''} onChange={(e) => setCfg({ ...cfg, category: e.target.value })} placeholder="F&B, Retail, Jasa, dll." className={inputCls} /></Field>
              <Field label="Telepon"><input type="text" value={cfg.phone || ''} onChange={(e) => setCfg({ ...cfg, phone: e.target.value })} className={inputCls} /></Field>
              <Field label="Zona Waktu">
                <select value={cfg.timezone || 'Asia/Jakarta'} onChange={(e) => setCfg({ ...cfg, timezone: e.target.value as Business['timezone'] })} className={selectCls}>
                  <option value="Asia/Jakarta">WIB (Asia/Jakarta)</option>
                  <option value="Asia/Makassar">WITA (Asia/Makassar)</option>
                  <option value="Asia/Jayapura">WIT (Asia/Jayapura)</option>
                </select>
              </Field>
              <Field label="Alamat"><input type="text" value={cfg.address || ''} onChange={(e) => setCfg({ ...cfg, address: e.target.value })} className={inputCls} /></Field>
              <Field label="NPWP (Opsional)"><input type="text" value={cfg.npwp || ''} onChange={(e) => setCfg({ ...cfg, npwp: e.target.value })} className={inputCls} /></Field>
              <div className="sm:col-span-2">
                <Field label="Footer Struk"><input type="text" value={cfg.receiptFooter || ''} onChange={(e) => setCfg({ ...cfg, receiptFooter: e.target.value })} className={inputCls} /></Field>
              </div>
            </div>

            {/* QRIS Statis (Pengganti Info Rekening Bank) */}
            <div className="pt-4 border-t border-[#102120]/10 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-[#102120] flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
                    <span>QRIS Statis (Pembayaran Utama)</span>
                  </h4>
                  <p className="text-xs text-[#556b68] mt-1">
                    Tempel string EMVCo atau unggah gambar standee QRIS statis. Nominal belanja otomatis terisi saat pelanggan scan.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className={`${secondaryBtnCls} cursor-pointer`}>
                    <Upload className="w-4 h-4" strokeWidth={1.75} />
                    <span>{qrisScanBusy ? 'Membaca...' : 'Unggah Gambar QRIS'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleUploadQrisImage}
                      disabled={qrisScanBusy}
                      className="sr-only"
                    />
                  </label>
                  {qrisCheck?.valid && (
                    <button type="button" onClick={() => setQrisPreviewOpen(true)} className={secondaryBtnCls}>
                      <QrCode className="w-4 h-4" strokeWidth={1.75} />
                      <span>Uji Rp 10.000</span>
                    </button>
                  )}
                </div>
              </div>

              <Field
                label="String Payload QRIS Statis"
                hint="Diproses langsung di perangkat tanpa server luar. Tidak termasuk verifikasi otomatis — cek dana masuk tetap manual dari aplikasi atau soundbox merchant."
              >
                <textarea
                  rows={2}
                  value={cfg.qrisStaticPayload || ''}
                  onChange={(e) => setCfg({ ...cfg, qrisStaticPayload: e.target.value })}
                  placeholder="00020101021126..."
                  className={`${textareaCls} text-xs break-all`}
                />
              </Field>

              {qrisCheck && (
                <div
                  className={`rounded-xl px-4 py-3 text-xs border ${
                    qrisCheck.valid
                      ? 'inset-surface text-[#0F766E]'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}
                >
                  {qrisCheck.valid && qrisCheck.parsed ? (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
                      <span className="font-semibold">QRIS Valid ({qrisCheck.parsed.type === 'static' ? 'Statis' : 'Dinamis'})</span>
                      <span>Merchant: {qrisCheck.parsed.merchantName}</span>
                      {qrisCheck.parsed.merchantCity && <span>Kota: {qrisCheck.parsed.merchantCity}</span>}
                      {qrisCheck.parsed.nmid && <span>NMID: {qrisCheck.parsed.nmid}</span>}
                    </div>
                  ) : (
                    <span>{qrisCheck.errors.join(' ')}</span>
                  )}
                </div>
              )}

              <SwitchRow
                label="Tambahkan Biaya Layanan QRIS (Opsional, Default Nonaktif)"
                checked={!!cfg.qrisFeeEnabled}
                onChange={(v) => setCfg({ ...cfg, qrisFeeEnabled: v })}
              />
              {cfg.qrisFeeEnabled && (
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="Tipe Biaya QRIS">
                    <select
                      value={cfg.qrisFeeType || 'fixed'}
                      onChange={(e) => setCfg({ ...cfg, qrisFeeType: e.target.value as 'fixed' | 'percentage' })}
                      className={selectCls}
                    >
                      <option value="fixed">Nominal Tetap (Rp)</option>
                      <option value="percentage">Persentase (%)</option>
                    </select>
                  </Field>
                  <Field label={cfg.qrisFeeType === 'percentage' ? 'Nilai Persen (%)' : 'Nilai Nominal (Rp)'}>
                    <NumericInput
                      allowDecimal={cfg.qrisFeeType === 'percentage'}
                      maxDecimals={2}
                      min={0}
                      value={cfg.qrisFeeValue ?? 0}
                      onValueChange={(num) => setCfg({ ...cfg, qrisFeeValue: num })}
                      calcTitle={cfg.qrisFeeType === 'percentage' ? 'Biaya QRIS (%)' : 'Biaya QRIS (Rp)'}
                    />
                  </Field>
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-[#102120]/8 grid sm:grid-cols-3 gap-4">
              <Field label="Label Pajak"><input type="text" value={cfg.taxLabel} onChange={(e) => setCfg({ ...cfg, taxLabel: e.target.value })} className={inputCls} /></Field>
              <Field label="Tarif Pajak (%)">
                <NumericInput
                  allowDecimal
                  maxDecimals={2}
                  min={0}
                  max={100}
                  value={cfg.taxRate}
                  onValueChange={(num) => setCfg({ ...cfg, taxRate: num })}
                  calcTitle="Tarif Pajak (%)"
                />
              </Field>
              <Field label="Mode Pajak">
                <select value={cfg.taxMode} onChange={(e) => setCfg({ ...cfg, taxMode: e.target.value as 'exclusive' | 'inclusive' })} className={selectCls}>
                  <option value="exclusive">Eksklusif</option>
                  <option value="inclusive">Inklusif</option>
                </select>
              </Field>
              <Field label="Label Biaya Layanan"><input type="text" value={cfg.serviceLabel || ''} onChange={(e) => setCfg({ ...cfg, serviceLabel: e.target.value })} className={inputCls} /></Field>
              <Field label="Tarif Layanan (%)">
                <NumericInput
                  allowDecimal
                  maxDecimals={2}
                  min={0}
                  max={100}
                  value={cfg.serviceRate ?? 0}
                  onValueChange={(num) => setCfg({ ...cfg, serviceRate: num })}
                  calcTitle="Tarif Layanan (%)"
                />
              </Field>
              <Field label="Tarif PPh (%)">
                <NumericInput
                  allowDecimal
                  maxDecimals={2}
                  min={0}
                  max={100}
                  value={cfg.pphRate ?? 2}
                  onValueChange={(num) => setCfg({ ...cfg, pphRate: num })}
                  calcTitle="Tarif PPh (%)"
                />
              </Field>
            </div>

            <div className="pt-4 border-t border-[#102120]/8 divide-y divide-[#102120]/7">
              <SwitchRow label="Aktifkan Pajak Default" checked={cfg.taxEnabled} onChange={(v) => setCfg({ ...cfg, taxEnabled: v })} />
              <SwitchRow label="Aktifkan Biaya Layanan Default" checked={!!cfg.serviceEnabled} onChange={(v) => setCfg({ ...cfg, serviceEnabled: v })} />
              <SwitchRow label="Biaya Layanan Ikut Kena Pajak" checked={!!cfg.serviceTaxable} onChange={(v) => setCfg({ ...cfg, serviceTaxable: v })} />
              <SwitchRow label="Aktifkan Potongan PPh Default" checked={!!cfg.pphEnabled} onChange={(v) => setCfg({ ...cfg, pphEnabled: v })} />
              <SwitchRow label="Aktifkan Pembulatan di Struk" checked={!!cfg.roundingEnabled} onChange={(v) => setCfg({ ...cfg, roundingEnabled: v })} />
              <SwitchRow label="Modul Order Berstatus" checked={!!cfg.enableOrderStatus} onChange={(v) => setCfg({ ...cfg, enableOrderStatus: v })} />
              <SwitchRow label="Modul Invoice & Termin" checked={!!cfg.enableInvoices} onChange={(v) => setCfg({ ...cfg, enableInvoices: v })} />
              <SwitchRow label="Modul Shift & Kas Kasir" checked={!!cfg.enableShifts} onChange={(v) => setCfg({ ...cfg, enableShifts: v })} />
            </div>

            <div className="grid sm:grid-cols-2 gap-4 pt-2">
              <Field label="Kelipatan Pembulatan">
                <select value={cfg.roundingStep ?? 100} onChange={(e) => setCfg({ ...cfg, roundingStep: Number(e.target.value) })} className={selectCls}>
                  <option value={100}>Rp 100</option>
                  <option value={500}>Rp 500</option>
                  <option value={1000}>Rp 1.000</option>
                </select>
              </Field>
              <Field label="Urutan Status Order (pisah koma)">
                <input type="text" value={statusesText} onChange={(e) => setStatusesText(e.target.value)} className={inputCls} />
              </Field>
              <Field label="Prefix Struk / Order / Invoice / Quotation">
                <div className="grid grid-cols-4 gap-2">
                  <input type="text" value={cfg.prefixSale || 'SL'} onChange={(e) => setCfg({ ...cfg, prefixSale: e.target.value })} className={inputCls} />
                  <input type="text" value={cfg.prefixOrder || 'ORD'} onChange={(e) => setCfg({ ...cfg, prefixOrder: e.target.value })} className={inputCls} />
                  <input type="text" value={cfg.prefixInvoice || 'INV'} onChange={(e) => setCfg({ ...cfg, prefixInvoice: e.target.value })} className={inputCls} />
                  <input type="text" value={cfg.prefixQuotation || 'QUO'} onChange={(e) => setCfg({ ...cfg, prefixQuotation: e.target.value })} className={inputCls} />
                </div>
              </Field>
              <Field label="PIN Otorisasi Manager/Owner (min 4 digit)" hint={business.managerPinHash ? 'PIN sudah aktif — isi hanya untuk mengganti.' : 'Kosongkan jika belum diperlukan.'}>
                <input type="password" inputMode="numeric" value={newPin} onChange={(e) => setNewPin(e.target.value)} placeholder="****" className={inputCls} />
              </Field>
            </div>

            <button type="submit" disabled={savingSettings} className={primaryBtnCls}>
              {savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan Usaha'}
            </button>
          </form>

          <QRISModal
            open={qrisPreviewOpen}
            onClose={() => setQrisPreviewOpen(false)}
            business={cfg}
            amount={10000}
            title="Pratinjau QRIS Dinamis"
            isPreview
          />

          {/* Staff / Role management */}
          <div className="solid-card rounded-2xl p-4 sm:p-6 space-y-4">
            <h3 className="text-sm font-semibold text-[#102120]">Tim &amp; Role (Owner, Admin, Kasir, Staf, Pelanggan)</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!stName.trim()) return;
                await onSaveStaff({
                  name: stName.trim(),
                  role: stRole,
                  maxDiscountPercent: Math.min(100, Math.max(0, Number(stMaxDisc) || 0)),
                  canViewHpp: stRole === 'owner' || stRole === 'admin',
                  active: true,
                });
                setStName('');
              }}
              className="grid sm:grid-cols-4 gap-3 items-end"
            >
              <Field label="Nama"><input type="text" required value={stName} onChange={(e) => setStName(e.target.value)} className={inputCls} /></Field>
              <Field label="Role">
                <select value={stRole} onChange={(e) => setStRole(e.target.value as StaffRole)} className={selectCls}>
                  {(Object.keys(ROLE_LABELS) as StaffRole[]).map((r) => (
                    <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                  ))}
                </select>
              </Field>
              <Field label="Batas Diskon (%)">
                <NumericInput
                  allowDecimal
                  maxDecimals={2}
                  min={0}
                  max={100}
                  value={stMaxDisc}
                  onValueChange={(_, raw) => setStMaxDisc(raw)}
                  calcTitle="Batas Diskon (%)"
                />
              </Field>
              <button type="submit" className={primaryBtnCls}>Tambah Staf</button>
            </form>
            <div className="divide-y divide-[#102120]/7">
              {staff.map((m) => (
                <div key={m.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <div className="font-medium text-[#102120]">{m.name}</div>
                    <div className="text-xs text-[#556b68]">{ROLE_LABELS[m.role]} · Maks diskon {m.maxDiscountPercent}% · {m.canViewHpp ? 'Boleh lihat HPP' : 'Tanpa HPP'}</div>
                  </div>
                  <button type="button" onClick={() => onDeleteStaff(m.id)} className="min-h-[36px] w-9 flex items-center justify-center text-rose-600 rounded-lg hover:bg-rose-50">
                    <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                </div>
              ))}
            </div>
          </div>
          {/* Delete Business Zone */}
          <div className="solid-card rounded-2xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#102120]">Hapus Usaha</h3>
              <p className="text-xs text-[#556b68] max-w-xl leading-relaxed">
                Hapus usaha <span className="font-semibold text-[#102120]">{business.name}</span> beserta daftar item, kontak, pengeluaran, dan timnya dari daftar usahamu. Tindakan ini tidak bisa dibatalkan.
              </p>
            </div>
            <button type="button" onClick={() => setDeleteBizOpen(true)} className={dangerBtnCls}>
              <Trash2 className="w-4 h-4" strokeWidth={1.75} />
              <span>Hapus Usaha</span>
            </button>
          </div>
        </div>
      )}

      {/* Delete Business Confirmation Modal */}
      <Modal
        open={deleteBizOpen}
        onClose={() => !deletingBiz && setDeleteBizOpen(false)}
        title="Konfirmasi Hapus Usaha"
        subtitle={business.name}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-xl p-4 bg-rose-50 border border-rose-200 text-xs text-rose-800 leading-relaxed">
            Usaha <span className="font-semibold">{business.name}</span> akan dihapus dari daftar usahamu. Katalog item, pelanggan, supplier, pengeluaran, draft penawaran, dan daftar tim di usaha ini juga akan ikut terhapus secara permanen.
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" disabled={deletingBiz} onClick={() => setDeleteBizOpen(false)} className={secondaryBtnCls}>
              Batal
            </button>
            <button type="button" disabled={deletingBiz} onClick={handleConfirmDeleteBusiness} className={dangerBtnCls}>
              <Trash2 className="w-4 h-4" strokeWidth={1.75} />
              <span>{deletingBiz ? 'Menghapus...' : 'Ya, Hapus Usaha'}</span>
            </button>
          </div>
        </div>
      </Modal>

      {/* Create New Business Modal */}
      <Modal
        open={newBizModal}
        onClose={() => {
          setNewBizModal(false);
          setSelectedTpl(null);
        }}
        title={selectedTpl ? `Sesuaikan ${selectedTpl.label}` : 'Tambah Usaha Baru'}
        maxWidth="max-w-lg"
      >
        {selectedTpl ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await onLoadTemplate(
                selectedTpl,
                tplName.trim() || selectedTpl.business.name,
                tplCat.trim() || selectedTpl.business.category
              );
              setSelectedTpl(null);
              setNewBizModal(false);
            }}
            className="space-y-4"
          >
            <Field label="Nama Usaha">
              <input type="text" required value={tplName} onChange={(e) => setTplName(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Bidang / Kategori Usaha">
              <input type="text" value={tplCat} onChange={(e) => setTplCat(e.target.value)} className={inputCls} />
            </Field>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSelectedTpl(null)} className={secondaryBtnCls}>
                Kembali
              </button>
              <button type="submit" disabled={!tplName.trim()} className={primaryBtnCls}>
                Buat dari Template
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newBizName.trim()) return;
                await onCreateBusiness(newBizName.trim(), newBizCat.trim() || 'Umum');
                setNewBizName('');
                setNewBizCat('');
                setNewBizModal(false);
              }}
              className="space-y-3"
            >
              <Field label="Nama Usaha"><input type="text" required value={newBizName} onChange={(e) => setNewBizName(e.target.value)} className={inputCls} /></Field>
              <Field label="Bidang / Keterangan"><input type="text" value={newBizCat} onChange={(e) => setNewBizCat(e.target.value)} className={inputCls} /></Field>
              <button type="submit" className={`${primaryBtnCls} w-full`}>Buat Usaha Kosong</button>
            </form>

            <div className="pt-3 border-t border-[#102120]/10 space-y-2">
              <div className="text-xs font-semibold text-[#59706d]">Atau Muat Contoh Usaha</div>
              <div className="grid grid-cols-2 gap-2">
                {SAMPLE_TEMPLATES.map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => {
                      setSelectedTpl(t);
                      setTplName(t.business.name);
                      setTplCat(t.business.category || 'Umum');
                    }}
                    className="p-3 rounded-xl border border-[#102120]/10 text-left text-xs font-medium text-[#102120] hover:border-[#0F766E] bg-white"
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
