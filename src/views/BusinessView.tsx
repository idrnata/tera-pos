import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Pencil,
  Plus,
  Search,
  Shield,
  Trash2,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { NumericInput } from '../components/NumericInput';
import { SearchableSelect } from '../components/SearchableSelect';
import { useTabSwipe } from '../hooks/useTabSwipe';
import type { PrintableDocument } from '../components/DocumentModal';
import {
  formatDateTimeID,
  formatQty,
  formatRupiah,
  todayDateInput,
} from '../lib/calculator';
import { makeId } from '../lib/crypto';
import type {
  Business,
  CatalogItem,
  Customer,
  CustomerTier,
  Expense,
  InventoryMovement,
  PaymentEntry,
  Quotation,
  Shift,
  Supplier,
  SupplierPurchase,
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
} from '../components/UI';
import { SimulationView } from './SimulationView';
import { readStoredEnum, VIEW_STATE_KEYS, writeStoredValue } from '../lib/viewState';

export type BusinessSubTab = 'contacts' | 'expenses' | 'shifts' | 'simulation';
const BUSINESS_SUB_TABS: readonly BusinessSubTab[] = ['contacts', 'expenses', 'shifts', 'simulation'];

export const BusinessView: React.FC<{
  business: Business;
  items: CatalogItem[];
  customers: Customer[];
  suppliers: Supplier[];
  quotations: Quotation[];
  movements: InventoryMovement[];
  purchases?: SupplierPurchase[];
  expenses: Expense[];
  shifts: Shift[];
  canViewHpp: boolean;
  canDeleteLogs?: boolean;
  requestedSubTab?: BusinessSubTab;
  requestedSubTabTick?: number;
  onSubTabChange?: (next: BusinessSubTab) => void;
  onSaveCustomer: (
    payload: Omit<Customer, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onDeleteCustomer: (id: string) => Promise<void>;
  onSaveSupplier: (
    payload: Omit<Supplier, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onDeleteSupplier: (id: string) => Promise<void>;
  onAddPurchasePayment?: (purchase: SupplierPurchase, payment: PaymentEntry) => Promise<void>;
  onDeletePurchase?: (purchaseId: string) => Promise<void>;
  onSaveExpense: (payload: Omit<Expense, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteExpense: (id: string) => Promise<void>;
  onSaveQuotation: (
    payload: Omit<Quotation, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onDeleteQuotation: (id: string) => Promise<void>;
  onConvertToTransaction: (q: Quotation) => Promise<void>;
  onApplyPriceToItem: (itemId: string, newPrice: number) => Promise<void>;
  onDeleteShift?: (shiftId: string) => Promise<void>;
  onDeleteMovement?: (movementId: string) => Promise<void>;
  onPreviewDoc: (docData: PrintableDocument) => void;
}> = ({
  business,
  items,
  customers,
  suppliers,
  quotations,
  movements,
  purchases = [],
  expenses,
  shifts,
  canViewHpp,
  canDeleteLogs = false,
  requestedSubTab,
  requestedSubTabTick,
  onSubTabChange,
  onSaveCustomer,
  onDeleteCustomer,
  onSaveSupplier,
  onDeleteSupplier,
  onAddPurchasePayment,
  onDeletePurchase,
  onSaveExpense,
  onDeleteExpense,
  onSaveQuotation,
  onDeleteQuotation,
  onConvertToTransaction,
  onApplyPriceToItem,
  onDeleteShift,
  onDeleteMovement,
  onPreviewDoc,
}) => {
  const [subTab, setSubTab] = useState<BusinessSubTab>(() =>
    readStoredEnum<BusinessSubTab>(
      VIEW_STATE_KEYS.businessSubTab,
      BUSINESS_SUB_TABS,
      requestedSubTab || 'contacts'
    )
  );

  const handleChangeSubTab = (next: BusinessSubTab) => {
    setSubTab(next);
    writeStoredValue(VIEW_STATE_KEYS.businessSubTab, next);
    onSubTabChange?.(next);
  };
  const tabSwipeHandlers = useTabSwipe({
    tabs: BUSINESS_SUB_TABS,
    activeTab: subTab,
    onChangeTab: handleChangeSubTab,
  });

  useEffect(() => {
    if (requestedSubTab) {
      setSubTab(requestedSubTab);
      writeStoredValue(VIEW_STATE_KEYS.businessSubTab, requestedSubTab);
    }
  }, [requestedSubTab, requestedSubTabTick]);

  // Contacts search, add popup & modal form
  const [contactSearch, setContactSearch] = useState('');
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addMenuAnchorRef = useRef<HTMLDivElement>(null);
  const [contactModalKind, setContactModalKind] = useState<'customer' | 'supplier' | null>(null);
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [editingCustomerName, setEditingCustomerName] = useState('');
  const [editingReceivable, setEditingReceivable] = useState(0);
  const [savingContact, setSavingContact] = useState(false);
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cTaxId, setCTaxId] = useState('');
  const [cTier, setCTier] = useState<CustomerTier>('retail');
  const [cNotes, setCNotes] = useState('');
  const [sName, setSName] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sAddress, setSAddress] = useState('');
  const [sNotes, setSNotes] = useState('');

  useEffect(() => {
    if (!addMenuOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (addMenuAnchorRef.current && addMenuAnchorRef.current.contains(target)) return;
      setAddMenuOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAddMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [addMenuOpen]);

  // Expense form
  const [eTitle, setETitle] = useState('');
  const [eCat, setECat] = useState('Operasional');
  const [eAmt, setEAmt] = useState('');
  const [eDate, setEDate] = useState(todayDateInput());

  // Owner log / purchase deletion confirmation
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'shift'; id: string; label: string }
    | { kind: 'movement'; id: string; label: string }
    | { kind: 'purchase'; id: string; label: string }
    | null
  >(null);
  const [deletingLog, setDeletingLog] = useState(false);

  // Supplier purchase debt filter & payment modal
  const [purchaseFilter, setPurchaseFilter] = useState<'unpaid' | 'all'>('unpaid');
  const [purchaseSupplierFilter, setPurchaseSupplierFilter] = useState('');
  const [payingPurchase, setPayingPurchase] = useState<SupplierPurchase | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Tunai');
  const [payNote, setPayNote] = useState('');
  const [savingPay, setSavingPay] = useState(false);

  const todayStr = todayDateInput();

  const supplierDebtMap = useMemo(() => {
    const map = new Map<string, number>();
    purchases.forEach((p) => {
      if (p.supplierId && p.balanceDue > 0) {
        map.set(p.supplierId, (map.get(p.supplierId) ?? 0) + p.balanceDue);
      }
    });
    return map;
  }, [purchases]);

  const purchaseStats = useMemo(() => {
    let totalDebt = 0;
    let overdueDebt = 0;
    let overdueCount = 0;
    purchases.forEach((p) => {
      if (p.balanceDue > 0) {
        totalDebt += p.balanceDue;
        if (p.dueDate && p.dueDate < todayStr) {
          overdueDebt += p.balanceDue;
          overdueCount += 1;
        }
      }
    });
    return { totalDebt, overdueDebt, overdueCount };
  }, [purchases, todayStr]);

  const filteredPurchases = useMemo(() => {
    return purchases.filter((p) => {
      if (purchaseFilter === 'unpaid' && p.balanceDue <= 0) return false;
      if (purchaseSupplierFilter && p.supplierId !== purchaseSupplierFilter) return false;
      return true;
    });
  }, [purchases, purchaseFilter, purchaseSupplierFilter]);

  const filteredCustomers = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.taxId || '').toLowerCase().includes(q)
    );
  }, [customers, contactSearch]);

  const filteredSuppliers = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.phone || '').toLowerCase().includes(q) ||
        (s.address || '').toLowerCase().includes(q)
    );
  }, [suppliers, contactSearch]);

  const totalCustomerReceivable = useMemo(
    () => customers.reduce((s, c) => s + Math.max(0, c.receivableBalance || 0), 0),
    [customers]
  );

  const openContactModal = (kind: 'customer' | 'supplier') => {
    setAddMenuOpen(false);
    setEditingContactId(null);
    setEditingCustomerName('');
    setEditingReceivable(0);
    setCName('');
    setCPhone('');
    setCAddress('');
    setCTaxId('');
    setCTier('retail');
    setCNotes('');
    setSName('');
    setSPhone('');
    setSAddress('');
    setSNotes('');
    setContactModalKind(kind);
  };

  const openEditCustomer = (c: Customer) => {
    setAddMenuOpen(false);
    setEditingContactId(c.id);
    setEditingCustomerName(c.name);
    setEditingReceivable(c.receivableBalance || 0);
    setCName(c.name);
    setCPhone(c.phone || '');
    setCAddress(c.address || '');
    setCTaxId(c.taxId || '');
    setCTier(c.tier || 'retail');
    setCNotes(c.notes || '');
    setContactModalKind('customer');
  };

  const openEditSupplier = (s: Supplier) => {
    setAddMenuOpen(false);
    setEditingContactId(s.id);
    setEditingCustomerName(s.name);
    setEditingReceivable(0);
    setSName(s.name);
    setSPhone(s.phone || '');
    setSAddress(s.address || '');
    setSNotes(s.notes || '');
    setContactModalKind('supplier');
  };

  const handleSaveContactModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactModalKind) return;
    setSavingContact(true);
    try {
      const targetId = editingContactId || undefined;
      if (contactModalKind === 'customer') {
        if (!cName.trim()) return;
        await onSaveCustomer(
          {
            name: cName.trim(),
            phone: cPhone.trim(),
            address: cAddress.trim(),
            taxId: cTaxId.trim(),
            tier: cTier,
            notes: cNotes.trim(),
            receivableBalance: targetId ? editingReceivable : 0,
          },
          targetId
        );
      } else {
        if (!sName.trim()) return;
        await onSaveSupplier(
          {
            name: sName.trim(),
            phone: sPhone.trim(),
            address: sAddress.trim(),
            notes: sNotes.trim(),
          },
          targetId
        );
      }
      setContactModalKind(null);
      setEditingContactId(null);
    } finally {
      setSavingContact(false);
    }
  };

  const handleConfirmDeleteLog = async () => {
    if (!deleteTarget) return;
    setDeletingLog(true);
    try {
      if (deleteTarget.kind === 'shift' && onDeleteShift) {
        await onDeleteShift(deleteTarget.id);
      } else if (deleteTarget.kind === 'movement' && onDeleteMovement) {
        await onDeleteMovement(deleteTarget.id);
      } else if (deleteTarget.kind === 'purchase' && onDeletePurchase) {
        await onDeletePurchase(deleteTarget.id);
      }
      setDeleteTarget(null);
    } finally {
      setDeletingLog(false);
    }
  };

  const handleSubmitPurchasePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingPurchase || !onAddPurchasePayment) return;
    const amt = Math.min(payingPurchase.balanceDue, Math.max(0, Math.round(Number(payAmount) || 0)));
    if (amt <= 0) return;
    setSavingPay(true);
    try {
      await onAddPurchasePayment(payingPurchase, {
        id: makeId('ppay'),
        method: payMethod,
        amount: amt,
        paidAt: new Date().toISOString(),
        ...(payNote.trim() ? { note: payNote.trim() } : {}),
      });
      setPayingPurchase(null);
      setPayAmount('');
      setPayNote('');
    } finally {
      setSavingPay(false);
    }
  };

  return (
    <div {...tabSwipeHandlers} className="space-y-6 min-h-[65dvh]">
      <div className="hidden md:block">
        <h1 className="text-2xl font-bold tracking-tight text-[#102120]">Bisnis &amp; Operasional</h1>
        <p className="text-xs text-[#556b68] mt-1">
          Kontak, pengeluaran, log shift, serta simulasi tagihan &amp; HPP.
        </p>
      </div>

      {/* Sub tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-[#102120]/6 overflow-x-auto no-scrollbar max-w-full">
        {(
          [
            ['contacts', 'Pelanggan & Supplier', Users],
            ['expenses', 'Pengeluaran', Wallet],
            ['shifts', 'Shift & Log', Shield],
            ['simulation', 'Simulasi & HPP', Calculator],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            data-tab-active={subTab === key ? 'true' : undefined}
            onClick={() => handleChangeSubTab(key)}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              subTab === key ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68] hover:text-[#102120]'
            }`}
          >
            <Icon className="w-4 h-4" strokeWidth={1.75} />
            {label}
          </button>
        ))}
      </div>

      {subTab === 'contacts' && (
        <div className="space-y-4">
          {/* Toolbar: Search + Single Icon Add Button with Choice Popup */}
          <div className="flex items-center justify-between gap-2">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-4 h-4 text-[#697f7c] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.75}
              />
              <input
                type="search"
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
                placeholder="Cari pelanggan atau supplier..."
                className={`${inputCls} pl-9`}
              />
            </div>

            <div ref={addMenuAnchorRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setAddMenuOpen((prev) => !prev)}
                aria-label="Tambah pelanggan atau supplier"
                aria-expanded={addMenuOpen}
                title="Tambah Pelanggan / Supplier"
                className="h-[44px] w-[44px] rounded-xl bg-[#0F766E] text-white inline-flex items-center justify-center shrink-0 hover:bg-[#0D625C] transition-colors shadow-xs"
              >
                <Plus className="w-5 h-5" strokeWidth={2} />
              </button>

              {addMenuOpen && (
                <div
                  role="menu"
                  aria-label="Pilih jenis kontak"
                  className="absolute right-0 top-full mt-2 z-40 w-[200px] rounded-2xl bg-white border border-[#102120]/12 shadow-xl p-2 space-y-1"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => openContactModal('customer')}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center gap-2 text-left hover:bg-[#f2f6f5] transition-colors"
                  >
                    <Users className="w-4 h-4 text-[#0F766E] shrink-0" strokeWidth={1.75} />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#102120]">Pelanggan</div>
                      <div className="text-[11px] text-[#556b68] truncate">Tambah klien / member</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => openContactModal('supplier')}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl flex items-center gap-2 text-left hover:bg-[#f2f6f5] transition-colors"
                  >
                    <Truck className="w-4 h-4 text-[#0284c7] shrink-0" strokeWidth={1.75} />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#102120]">Supplier</div>
                      <div className="text-[11px] text-[#556b68] truncate">Tambah pemasok barang</div>
                    </div>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Section: Pelanggan */}
          <section className="solid-card rounded-2xl overflow-hidden">
            <div className="px-4 py-2 bg-[#f4f8f7] border-b border-[#102120]/8 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#556b68] truncate">Pelanggan &amp; Klien</h3>
              <span className="text-xs font-medium text-[#556b68] tabular-nums whitespace-nowrap shrink-0">
                {filteredCustomers.length} kontak
                {totalCustomerReceivable > 0 ? ` · Piutang ${formatRupiah(totalCustomerReceivable)}` : ''}
              </span>
            </div>
            {filteredCustomers.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-[#556b68]">
                {contactSearch.trim()
                  ? 'Tidak ada pelanggan yang cocok.'
                  : 'Belum ada pelanggan. Tekan tombol + di kanan atas untuk menambah.'}
              </div>
            ) : (
              <div className="divide-y divide-[#102120]/6">
                {filteredCustomers.map((c) => {
                  const tierLabel =
                    c.tier === 'member' ? 'Member' : c.tier === 'wholesale' ? 'Grosir' : 'Reguler';
                  const metaParts = [tierLabel, c.phone || '', c.address || '', c.taxId || ''].filter(Boolean);
                  return (
                    <div
                      key={c.id}
                      className="px-4 py-3 flex items-center justify-between gap-2 hover:bg-[#f4f8f7] transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-sm font-medium text-[#102120] truncate">{c.name}</div>
                        <div className="text-xs text-[#697f7c] tabular-nums truncate">
                          {metaParts.join(' · ')}
                        </div>
                      </div>
                      <div className="shrink-0 flex items-center gap-1 tabular-nums">
                        {c.receivableBalance > 0 && (
                          <div className="text-right pr-1">
                            <div className="text-xs font-semibold text-amber-800 whitespace-nowrap">
                              {formatRupiah(c.receivableBalance)}
                            </div>
                            <div className="text-[11px] text-[#697f7c]">Piutang</div>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditCustomer(c)}
                          aria-label={`Edit pelanggan ${c.name}`}
                          title="Edit pelanggan"
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#556b68] hover:text-[#0F766E] rounded-xl hover:bg-[#e6f4f2] transition-colors"
                        >
                          <Pencil className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteCustomer(c.id)}
                          aria-label={`Hapus pelanggan ${c.name}`}
                          title="Hapus pelanggan"
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center text-rose-600 rounded-xl hover:bg-rose-50 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section: Supplier */}
          <section className="solid-card rounded-2xl overflow-hidden">
            <div className="px-4 py-2 bg-[#f4f8f7] border-b border-[#102120]/8 flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#556b68] truncate">Supplier</h3>
              <span className="text-xs font-medium text-[#556b68] tabular-nums whitespace-nowrap shrink-0">
                {filteredSuppliers.length} kontak
                {purchaseStats.totalDebt > 0 ? ` · Hutang ${formatRupiah(purchaseStats.totalDebt)}` : ''}
              </span>
            </div>
            {filteredSuppliers.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-[#556b68]">
                {contactSearch.trim()
                  ? 'Tidak ada supplier yang cocok.'
                  : 'Belum ada supplier. Tekan tombol + di kanan atas untuk menambah.'}
              </div>
            ) : (
              <div className="divide-y divide-[#102120]/6">
                {filteredSuppliers.map((s) => {
                  const debt = supplierDebtMap.get(s.id) ?? 0;
                  const metaParts = [s.phone || '-', s.address || ''].filter(Boolean);
                  return (
                    <div
                      key={s.id}
                      className="px-4 py-3 flex items-center justify-between gap-2 hover:bg-[#f4f8f7] transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-sm font-medium text-[#102120] truncate">{s.name}</div>
                        <div className="text-xs text-[#697f7c] tabular-nums truncate">
                          {metaParts.join(' · ')}
                        </div>
                      </div>
                      <div className="shrink-0 flex items-center gap-1 tabular-nums">
                        {debt > 0 && (
                          <div className="text-right pr-1">
                            <div className="text-xs font-semibold text-rose-700 whitespace-nowrap">
                              {formatRupiah(debt)}
                            </div>
                            <div className="text-[11px] text-[#697f7c]">Hutang</div>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditSupplier(s)}
                          aria-label={`Edit supplier ${s.name}`}
                          title="Edit supplier"
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#556b68] hover:text-[#0F766E] rounded-xl hover:bg-[#e6f4f2] transition-colors"
                        >
                          <Pencil className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSupplier(s.id)}
                          aria-label={`Hapus supplier ${s.name}`}
                          title="Hapus supplier"
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center text-rose-600 rounded-xl hover:bg-rose-50 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Compact Section: Pembelian & Hutang Supplier */}
          <section className="solid-card rounded-2xl overflow-hidden">
            <div className="px-4 py-3 bg-[#f4f8f7] border-b border-[#102120]/8 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#556b68]">Pembelian &amp; Hutang Supplier</h3>
                <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                  <span className={`font-semibold ${purchaseStats.totalDebt > 0 ? 'text-amber-800' : 'text-[#0F766E]'}`}>
                    Hutang {formatRupiah(purchaseStats.totalDebt)}
                  </span>
                  {purchaseStats.overdueCount > 0 && (
                    <span className="font-semibold text-rose-700">
                      · Tempo ({purchaseStats.overdueCount}) {formatRupiah(purchaseStats.overdueDebt)}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="inline-flex items-center p-1 rounded-xl bg-[#102120]/6 gap-1 h-[44px] shrink-0">
                  {(
                    [
                      ['unpaid', 'Belum Lunas'],
                      ['all', 'Semua'],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setPurchaseFilter(k)}
                      className={`h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        purchaseFilter === k ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                {suppliers.length > 0 && (
                  <SearchableSelect
                    value={purchaseSupplierFilter}
                    onChange={setPurchaseSupplierFilter}
                    options={suppliers.map((s) => ({ value: s.id, label: s.name }))}
                    emptyOptionLabel="Semua Supplier"
                    searchPlaceholder="Cari supplier..."
                    ariaLabel="Filter supplier pembelian"
                    wrapperClassName="flex-1 min-w-0 max-w-[240px]"
                    align="right"
                  />
                )}
              </div>
            </div>

            {filteredPurchases.length === 0 ? (
              <p className="px-4 py-6 text-xs text-[#556b68] text-center">
                {purchaseFilter === 'unpaid'
                  ? 'Tidak ada hutang supplier yang belum lunas.'
                  : 'Belum ada riwayat pembelian stok dari supplier.'}
              </p>
            ) : (
              <div className="divide-y divide-[#102120]/6">
                {filteredPurchases.map((p) => {
                  const isOverdue = p.balanceDue > 0 && Boolean(p.dueDate) && (p.dueDate || '') < todayStr;
                  const statusLabel =
                    p.paymentStatus === 'paid'
                      ? 'Lunas'
                      : isOverdue
                      ? 'Lewat Tempo'
                      : p.paymentStatus === 'partial'
                      ? 'DP'
                      : 'Hutang';
                  const linesPreview = (p.lines || [])
                    .slice(0, 2)
                    .map((l) => `${l.itemName} (${formatQty(l.qty)} ${l.unit || ''})`.trim())
                    .join(', ');
                  const extraLines = (p.lines || []).length > 2 ? ` +${p.lines.length - 2}` : '';
                  const subMeta = [
                    formatDateTimeID(p.createdAt, business.timezone),
                    `${linesPreview}${extraLines}`,
                    p.dueDate && p.balanceDue > 0 ? `Tempo ${p.dueDate}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <div
                      key={p.id}
                      className="px-4 py-3 flex items-center justify-between gap-2 hover:bg-[#f4f8f7] transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-sm font-medium text-[#102120] truncate">
                          {p.purchaseNumber}
                          <span className="text-xs font-normal text-[#556b68]">
                            {' · '}
                            {p.supplierName || 'Tanpa supplier'}
                          </span>
                          <span
                            className={`text-xs font-semibold ${
                              p.paymentStatus === 'paid'
                                ? 'text-[#0F766E]'
                                : isOverdue
                                ? 'text-rose-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {' · '}
                            {statusLabel}
                          </span>
                        </div>
                        <div className="text-xs text-[#697f7c] tabular-nums truncate">
                          {subMeta}
                        </div>
                      </div>

                      <div className="shrink-0 flex items-center gap-2 tabular-nums">
                        <div className="text-right">
                          {p.balanceDue > 0 ? (
                            <>
                              <div className={`text-sm font-semibold whitespace-nowrap ${isOverdue ? 'text-rose-700' : 'text-amber-800'}`}>
                                {formatRupiah(p.balanceDue)}
                              </div>
                              <div className="text-[11px] text-[#697f7c] whitespace-nowrap">
                                {p.paidTotal > 0 ? `Sisa dr ${formatRupiah(p.totalAmount)}` : 'Belum bayar'}
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="text-sm font-semibold text-[#102120] whitespace-nowrap">
                                {formatRupiah(p.totalAmount)}
                              </div>
                              <div className="text-[11px] font-medium text-[#0F766E]">Lunas</div>
                            </>
                          )}
                        </div>
                        {p.balanceDue > 0 && onAddPurchasePayment && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayingPurchase(p);
                              setPayAmount(String(p.balanceDue));
                              setPayMethod('Tunai');
                              setPayNote('');
                            }}
                            className="min-h-[36px] px-3 rounded-lg bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D625C] transition-colors whitespace-nowrap"
                          >
                            Bayar
                          </button>
                        )}
                        {canDeleteLogs && onDeletePurchase && (
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                kind: 'purchase',
                                id: p.id,
                                label: `Catatan pembelian ${p.purchaseNumber} (${p.supplierName || 'Tanpa supplier'})`,
                              })
                            }
                            aria-label={`Hapus catatan pembelian ${p.purchaseNumber}`}
                            title="Hapus catatan pembelian"
                            className="min-h-[36px] w-9 flex items-center justify-center text-rose-600 rounded-lg hover:bg-rose-50 transition-colors shrink-0"
                          >
                            <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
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
              <SearchableSelect
                value={eCat}
                onChange={setECat}
                options={[
                  'Operasional',
                  'Sewa Tempat',
                  'Gaji Tetap',
                  'Listrik & Air',
                  'Promosi',
                  'Lainnya',
                ].map((cat) => ({ value: cat, label: cat }))}
                searchPlaceholder="Cari kategori..."
                ariaLabel="Kategori beban operasional"
              />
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
              description="Catat sewa, listrik, gaji, atau biaya operasional lain."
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
                  <div key={s.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-[#102120]">{s.cashierName} · {s.status === 'open' ? 'Aktif' : 'Tutup'}</div>
                      <div className="text-xs text-[#556b68]">{formatDateTimeID(s.createdAt, business.timezone)}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <div>Ekspektasi {formatRupiah(s.expectedCash ?? s.openingCash)}</div>
                        {s.status === 'closed' && (
                          <div className={`text-xs font-medium ${(s.difference ?? 0) === 0 ? 'text-[#0F766E]' : 'text-amber-700'}`}>
                            Selisih {formatRupiah(s.difference ?? 0)}
                          </div>
                        )}
                      </div>
                      {canDeleteLogs && onDeleteShift && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              kind: 'shift',
                              id: s.id,
                              label: `Shift ${s.cashierName} (${formatDateTimeID(s.createdAt, business.timezone)})`,
                            })
                          }
                          aria-label={`Hapus riwayat shift ${s.cashierName}`}
                          title="Hapus riwayat shift"
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center text-rose-600 rounded-xl hover:bg-rose-50 transition-colors shrink-0"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                        </button>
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
                  <div key={m.id} className="py-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-[#102120]">{m.itemName}</div>
                      <div className="text-[#556b68]">{m.type} {m.referenceDoc ? `· ${m.referenceDoc}` : ''} {m.notes ? `· ${m.notes}` : ''}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className={`font-semibold shrink-0 ${m.qtyDelta >= 0 ? 'text-[#0F766E]' : 'text-rose-700'}`}>
                        {m.qtyDelta > 0 ? '+' : ''}{m.qtyDelta} {m.unit}
                      </div>
                      {canDeleteLogs && onDeleteMovement && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              kind: 'movement',
                              id: m.id,
                              label: `Log ${m.type} ${m.itemName} (${m.qtyDelta > 0 ? '+' : ''}${m.qtyDelta} ${m.unit || ''})`,
                            })
                          }
                          aria-label={`Hapus log mutasi ${m.itemName}`}
                          title="Hapus log mutasi"
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center text-rose-600 rounded-xl hover:bg-rose-50 transition-colors shrink-0"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'simulation' && (
        <SimulationView
          embedded
          business={business}
          items={items}
          customers={customers}
          quotations={quotations}
          canViewHpp={canViewHpp}
          onSaveQuotation={onSaveQuotation}
          onDeleteQuotation={onDeleteQuotation}
          onConvertToTransaction={onConvertToTransaction}
          onApplyPriceToItem={onApplyPriceToItem}
          onPreviewDoc={onPreviewDoc}
          onBoundarySwipe={(dir) => {
            if (dir === 'prev') handleChangeSubTab('shifts');
          }}
        />
      )}

      {/* Add / Edit Customer / Supplier Modal */}
      <Modal
        open={!!contactModalKind}
        onClose={() => {
          if (savingContact) return;
          setContactModalKind(null);
          setEditingContactId(null);
        }}
        title={
          editingContactId
            ? contactModalKind === 'supplier'
              ? 'Edit Supplier'
              : 'Edit Pelanggan'
            : contactModalKind === 'supplier'
            ? 'Tambah Supplier'
            : 'Tambah Pelanggan'
        }
        subtitle={
          editingContactId
            ? editingCustomerName
            : contactModalKind === 'supplier'
            ? 'Masukkan data pemasok barang'
            : 'Masukkan data pelanggan atau klien'
        }
        maxWidth="max-w-md"
      >
        {contactModalKind && (
          <form onSubmit={handleSaveContactModal} className="space-y-4">
            {contactModalKind === 'customer' ? (
              <>
                <Field label="Nama Pelanggan / Klien">
                  <input
                    type="text"
                    required
                    autoFocus
                    placeholder="Contoh: Budi Santoso / PT Maju"
                    value={cName}
                    onChange={(e) => setCName(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field label="No. HP / WhatsApp">
                    <input
                      type="text"
                      placeholder="0812..."
                      value={cPhone}
                      onChange={(e) => setCPhone(e.target.value)}
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Kategori Harga">
                    <select
                      value={cTier}
                      onChange={(e) => setCTier(e.target.value as CustomerTier)}
                      className={selectCls}
                    >
                      <option value="retail">Eceran / Reguler</option>
                      <option value="member">Member</option>
                      <option value="wholesale">Grosir / B2B</option>
                    </select>
                  </Field>
                </div>
                <Field label="Alamat (Opsional)">
                  <input
                    type="text"
                    placeholder="Alamat pengiriman atau domisili"
                    value={cAddress}
                    onChange={(e) => setCAddress(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <Field label="NIK / NPWP (Opsional)">
                  <input
                    type="text"
                    placeholder="Opsional untuk faktur / B2B"
                    value={cTaxId}
                    onChange={(e) => setCTaxId(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <Field label="Catatan (Opsional)">
                  <input
                    type="text"
                    placeholder="Catatan khusus pelanggan"
                    value={cNotes}
                    onChange={(e) => setCNotes(e.target.value)}
                    className={inputCls}
                  />
                </Field>
              </>
            ) : (
              <>
                <Field label="Nama Supplier">
                  <input
                    type="text"
                    required
                    autoFocus
                    placeholder="Contoh: CV Sumber Makmur"
                    value={sName}
                    onChange={(e) => setSName(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <Field label="No. Telepon / WhatsApp">
                  <input
                    type="text"
                    placeholder="0812..."
                    value={sPhone}
                    onChange={(e) => setSPhone(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <Field label="Alamat (Opsional)">
                  <input
                    type="text"
                    placeholder="Alamat toko / gudang supplier"
                    value={sAddress}
                    onChange={(e) => setSAddress(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <Field label="Catatan (Opsional)">
                  <input
                    type="text"
                    placeholder="Misal: Jadwal kirim Senin & Kamis"
                    value={sNotes}
                    onChange={(e) => setSNotes(e.target.value)}
                    className={inputCls}
                  />
                </Field>
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={savingContact}
                onClick={() => {
                  setContactModalKind(null);
                  setEditingContactId(null);
                }}
                className={secondaryBtnCls}
              >
                Batal
              </button>
              <button type="submit" disabled={savingContact} className={primaryBtnCls}>
                {savingContact
                  ? 'Menyimpan...'
                  : editingContactId
                  ? 'Simpan Perubahan'
                  : contactModalKind === 'supplier'
                  ? 'Simpan Supplier'
                  : 'Simpan Pelanggan'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Settle Supplier Debt Modal */}
      <Modal
        open={!!payingPurchase}
        onClose={() => !savingPay && setPayingPurchase(null)}
        title={`Bayar Hutang — ${payingPurchase?.purchaseNumber || ''}`}
        subtitle={`${payingPurchase?.supplierName || 'Supplier'} · Sisa ${formatRupiah(payingPurchase?.balanceDue || 0)}`}
        maxWidth="max-w-md"
      >
        {payingPurchase && (
          <form onSubmit={handleSubmitPurchasePayment} className="space-y-4">
            <div className="inset-surface rounded-xl p-3 space-y-1 text-xs tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#556b68]">Total Tagihan</span>
                <span className="font-medium text-[#102120]">{formatRupiah(payingPurchase.totalAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#556b68]">Sudah Dibayar</span>
                <span className="font-medium text-[#102120]">{formatRupiah(payingPurchase.paidTotal)}</span>
              </div>
              <div className="flex justify-between pt-1 border-t border-[#102120]/10 font-bold text-amber-800">
                <span>Sisa Hutang</span>
                <span>{formatRupiah(payingPurchase.balanceDue)}</span>
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#3c524f]">Nominal Bayar (Rp)</span>
                <button
                  type="button"
                  onClick={() => setPayAmount(String(payingPurchase.balanceDue))}
                  className="text-xs font-semibold text-[#0F766E] hover:underline"
                >
                  Lunasi Penuh
                </button>
              </div>
              <NumericInput
                min={1}
                required
                value={payAmount}
                onValueChange={(_, raw) => setPayAmount(raw)}
                calcTitle="Nominal Pembayaran Hutang (Rp)"
              />
            </div>

            <Field label="Metode Pembayaran">
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
                className={selectCls}
              >
                {['Tunai', 'Transfer', 'QRIS', 'Debit/Kredit'].map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Catatan (Opsional)">
              <input
                type="text"
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                placeholder="Misal: Pelunasan transfer BCA"
                className={inputCls}
              />
            </Field>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={savingPay}
                onClick={() => setPayingPurchase(null)}
                className={secondaryBtnCls}
              >
                Batal
              </button>
              <button type="submit" disabled={savingPay} className={primaryBtnCls}>
                {savingPay ? 'Menyimpan...' : 'Simpan Pembayaran'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        open={!!deleteTarget}
        onClose={() => !deletingLog && setDeleteTarget(null)}
        title={
          deleteTarget?.kind === 'shift'
            ? 'Hapus Riwayat Shift'
            : deleteTarget?.kind === 'purchase'
            ? 'Hapus Catatan Pembelian'
            : 'Hapus Log Mutasi'
        }
        subtitle={deleteTarget?.label}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-xl p-4 bg-rose-50 border border-rose-200 text-xs text-rose-800 leading-relaxed">
            {deleteTarget?.kind === 'shift'
              ? 'Riwayat shift ini akan dihapus permanen tanpa mengubah transaksi yang sudah tercatat.'
              : deleteTarget?.kind === 'purchase'
              ? 'Catatan tagihan pembelian ini akan dihapus permanen tanpa mengubah jumlah stok barang saat ini.'
              : 'Catatan log mutasi ini akan dihapus permanen tanpa mengubah jumlah stok barang saat ini.'}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={deletingLog}
              onClick={() => setDeleteTarget(null)}
              className={secondaryBtnCls}
            >
              Batal
            </button>
            <button
              type="button"
              disabled={deletingLog}
              onClick={handleConfirmDeleteLog}
              className={dangerBtnCls}
            >
              <Trash2 className="w-4 h-4" strokeWidth={1.75} />
              <span>{deletingLog ? 'Menghapus...' : 'Ya, Hapus'}</span>
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
