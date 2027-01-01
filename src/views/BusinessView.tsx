import React, { useEffect, useState } from 'react';
import {
  Calculator,
  Plus,
  Shield,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import { NumericInput } from '../components/NumericInput';
import type { PrintableDocument } from '../components/DocumentModal';
import {
  formatDateTimeID,
  formatRupiah,
  todayDateInput,
} from '../lib/calculator';
import type {
  Business,
  CatalogItem,
  Customer,
  CustomerTier,
  Expense,
  InventoryMovement,
  Quotation,
  Shift,
  Supplier,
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
  expenses: Expense[];
  shifts: Shift[];
  canViewHpp: boolean;
  canDeleteLogs?: boolean;
  requestedSubTab?: BusinessSubTab;
  requestedSubTabTick?: number;
  onSubTabChange?: (next: BusinessSubTab) => void;
  onSaveCustomer: (payload: Omit<Customer, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteCustomer: (id: string) => Promise<void>;
  onSaveSupplier: (payload: Omit<Supplier, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteSupplier: (id: string) => Promise<void>;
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

  useEffect(() => {
    if (requestedSubTab) {
      setSubTab(requestedSubTab);
      writeStoredValue(VIEW_STATE_KEYS.businessSubTab, requestedSubTab);
    }
  }, [requestedSubTab, requestedSubTabTick]);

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

  // Owner log deletion confirmation
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'shift'; id: string; label: string }
    | { kind: 'movement'; id: string; label: string }
    | null
  >(null);
  const [deletingLog, setDeletingLog] = useState(false);

  const handleConfirmDeleteLog = async () => {
    if (!deleteTarget) return;
    setDeletingLog(true);
    try {
      if (deleteTarget.kind === 'shift' && onDeleteShift) {
        await onDeleteShift(deleteTarget.id);
      } else if (deleteTarget.kind === 'movement' && onDeleteMovement) {
        await onDeleteMovement(deleteTarget.id);
      }
      setDeleteTarget(null);
    } finally {
      setDeletingLog(false);
    }
  };

  return (
    <div className="space-y-6">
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
        />
      )}

      <Modal
        open={!!deleteTarget}
        onClose={() => !deletingLog && setDeleteTarget(null)}
        title={deleteTarget?.kind === 'shift' ? 'Hapus Riwayat Shift' : 'Hapus Log Mutasi'}
        subtitle={deleteTarget?.label}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-xl p-4 bg-rose-50 border border-rose-200 text-xs text-rose-800 leading-relaxed">
            {deleteTarget?.kind === 'shift'
              ? 'Riwayat shift ini akan dihapus permanen tanpa mengubah transaksi yang sudah tercatat.'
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
