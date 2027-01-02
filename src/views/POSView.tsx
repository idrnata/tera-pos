import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Ban,
  CheckCircle2,
  Clock,
  CreditCard,
  LayoutGrid,
  List,
  MapPin,
  MessageCircle,
  Minus,
  MoreVertical,
  PauseCircle,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Search,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  Truck,
  Wallet,
} from 'lucide-react';
import { EditTransactionModal, type TransactionEditPatch } from '../components/EditTransactionModal';
import { InlineQRISCard } from '../components/InlineQRISCard';
import { NumericInput } from '../components/NumericInput';
import { QRISModal } from '../components/QRISModal';
import { SearchableSelect } from '../components/SearchableSelect';
import { useTabSwipe } from '../hooks/useTabSwipe';
import { parseRecordDate } from '../lib/dateRange';
import { formatFirestoreErrorMessage } from '../lib/firebase';
import { evaluateNumericExpression } from '../lib/numberInput';
import { readStoredEnum, VIEW_STATE_KEYS, writeStoredValue } from '../lib/viewState';
import { buildOnlineOrderMerchantReplyMessage, buildWhatsAppLink } from '../lib/whatsapp';
import {
  calculateBilling,
  defaultBillingSettingsFromBusiness,
  formatQty,
  formatRupiah,
  getItemPriceRange,
  getItemTotalStock,
  isItemLowStock,
  previewLineFifoHpp,
  resolveEffectiveUnitPrice,
  roundQty,
} from '../lib/calculator';
import { formatDocNumber, hashPin, makeId } from '../lib/crypto';
import type {
  BillingLine,
  BillingSettings,
  Business,
  CatalogItem,
  Channel,
  ChargeItem,
  Customer,
  CustomerTier,
  DocType,
  ItemVariant,
  PaymentEntry,
  PublicOrder,
  Shift,
  StaffMember,
  StaffRole,
  Transaction,
} from '../types/models';
import type { PrintableDocument } from '../components/DocumentModal';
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
} from '../components/UI';

interface HeldCart {
  id: string;
  label: string;
  lines: BillingLine[];
  channel: Channel;
  customerId: string;
}

const PAYMENT_METHODS = ['Tunai', 'QRIS', 'Transfer', 'Debit/Kredit'];

function formatEstimatedFinishValue(dateStr: string, timeStr: string): string {
  const parts: string[] = [];
  if (dateStr) {
    const parsed = new Date(`${dateStr}T00:00:00`);
    if (!Number.isNaN(parsed.getTime())) {
      parts.push(
        parsed.toLocaleDateString('id-ID', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      );
    } else {
      parts.push(dateStr);
    }
  }
  if (timeStr) {
    parts.push(timeStr);
  }
  return parts.join(', ');
}

function resolveCashierUserId(
  name: string | undefined,
  opts: {
    staff?: StaffMember[];
    ownerDisplayName?: string;
    sessionUsername?: string;
    sessionName?: string;
  }
): string {
  const raw = (name || '').trim();
  if (!raw) return 'owner';
  const lower = raw.toLowerCase();

  // Map all owner labels/names to "owner"
  if (
    lower === 'owner' ||
    lower === 'pemilik' ||
    lower === 'pemilik utama' ||
    lower === 'tester owner'
  ) {
    return 'owner';
  }
  const ownerDisp = (opts.ownerDisplayName || '').trim().toLowerCase();
  if (ownerDisp && lower === ownerDisp) {
    return 'owner';
  }

  // Match against staff list (covers historical transactions storing full name)
  if (opts.staff && opts.staff.length > 0) {
    const byUsername = opts.staff.find(
      (s) => s.username && s.username.trim().toLowerCase() === lower
    );
    if (byUsername) {
      return byUsername.role === 'owner'
        ? 'owner'
        : (byUsername.username || '').trim().toLowerCase();
    }
    const byName = opts.staff.find(
      (s) => s.name && s.name.trim().toLowerCase() === lower
    );
    if (byName) {
      if (byName.role === 'owner') return 'owner';
      if (byName.username && byName.username.trim()) {
        return byName.username.trim().toLowerCase();
      }
    }
  }

  // Match current staff session if staff list is unavailable for non-admin roles
  const sessUser = (opts.sessionUsername || '').trim().toLowerCase();
  const sessName = (opts.sessionName || '').trim().toLowerCase();
  if (sessUser && (lower === sessUser || (sessName && lower === sessName))) {
    return sessUser;
  }

  if (raw.includes('@')) {
    return raw.split('@')[0].toLowerCase();
  }
  return lower;
}

function shortPaymentMethod(method: string): string {
  const m = method.trim().toLowerCase();
  if (m.includes('tunai') || m.includes('cash')) return 'Tunai';
  if (m.includes('qris')) return 'QRIS';
  if (m.includes('transfer')) return 'Trf';
  if (m.includes('debit') || m.includes('kredit')) return 'Kartu';
  return method.trim().slice(0, 8);
}

function formatDayKey(input: unknown, timezone?: string): string {
  const d = parseRecordDate(input);
  if (!d) return 'unknown';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: timezone || 'Asia/Jakarta',
    }).format(d);
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  }
}

function formatTimeOnly(input: unknown, timezone?: string): string {
  const d = parseRecordDate(input);
  if (!d) return '';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: timezone || 'Asia/Jakarta',
    })
      .format(d)
      .replace('.', ':');
  } catch {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

function formatDateSectionLabel(dayKey: string, input: unknown, timezone?: string): string {
  const d = parseRecordDate(input);
  if (!d || dayKey === 'unknown') return 'Tanpa Tanggal';
  const todayKey = formatDayKey(new Date(), timezone);
  const yest = new Date();
  yest.setDate(yest.getDate() - 1);
  const yestKey = formatDayKey(yest, timezone);
  let shortDate = '';
  try {
    shortDate = new Intl.DateTimeFormat('id-ID', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: dayKey.slice(0, 4) !== todayKey.slice(0, 4) ? 'numeric' : undefined,
      timeZone: timezone || 'Asia/Jakarta',
    }).format(d);
  } catch {
    shortDate = dayKey;
  }
  if (dayKey === todayKey) return `Hari Ini · ${shortDate}`;
  if (dayKey === yestKey) return `Kemarin · ${shortDate}`;
  return shortDate;
}

export const POSView: React.FC<{
  business: Business;
  items: CatalogItem[];
  customers: Customer[];
  transactions: Transaction[];
  publicOrders?: PublicOrder[];
  activeShift: Shift | null;
  activeRole: StaffRole;
  maxDiscountPct: number;
  staff?: StaffMember[];
  ownerDisplayName?: string;
  sessionUsername?: string;
  sessionName?: string;
  onSaveCustomer?: (
    payload: Omit<Customer, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<string>;
  onCreateTransaction: (params: {
    payload: Omit<Transaction, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>;
    customer?: Customer | null;
  }) => Promise<string>;
  onConfirmPublicOrder?: (order: PublicOrder) => Promise<string>;
  onCancelPublicOrder?: (order: PublicOrder) => Promise<void>;
  onUpdateOrderStatus: (txId: string, orderStatus: string) => Promise<void>;
  onAddPayment: (tx: Transaction, payment: PaymentEntry, customer?: Customer | null) => Promise<void>;
  onVoidTransaction: (tx: Transaction, reason: string, customer?: Customer | null) => Promise<void>;
  onUpdateTransaction?: (
    oldTx: Transaction,
    patch: TransactionEditPatch,
    oldCustomer: Customer | null,
    newCustomer: Customer | null
  ) => Promise<void>;
  onDeleteTransaction?: (tx: Transaction, customer?: Customer | null) => Promise<void>;
  onOpenShift: (openingCash: number) => Promise<void>;
  onAddCashLog: (shift: Shift, type: 'in' | 'out', amount: number, reason: string) => Promise<void>;
  onCloseShift: (shift: Shift, actualCash: number, notes?: string) => Promise<void>;
  onPreviewDoc: (doc: PrintableDocument) => void;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}> = ({
  business,
  items,
  customers,
  transactions,
  publicOrders = [],
  activeShift,
  activeRole,
  maxDiscountPct,
  staff,
  ownerDisplayName,
  sessionUsername,
  sessionName,
  onSaveCustomer,
  onCreateTransaction,
  onConfirmPublicOrder,
  onCancelPublicOrder,
  onUpdateOrderStatus,
  onAddPayment,
  onVoidTransaction,
  onUpdateTransaction,
  onDeleteTransaction,
  onOpenShift,
  onAddCashLog,
  onCloseShift,
  onPreviewDoc,
  onToast,
}) => {
  const isSimpleMode = business.posSimpleMode !== false;
  const [subTab, setSubTab] = useState<'register' | 'online_orders' | 'history'>(() =>
    activeRole === 'staff'
      ? 'history'
      : readStoredEnum<'register' | 'online_orders' | 'history'>(
          VIEW_STATE_KEYS.posSubTab,
          ['register', 'online_orders', 'history'],
          'register'
        )
  );
  const handleChangeSubTab = (next: 'register' | 'online_orders' | 'history') => {
    setSubTab(next);
    writeStoredValue(VIEW_STATE_KEYS.posSubTab, next);
  };
  const posSwipeTabs = useMemo(
    () =>
      activeRole === 'staff'
        ? (['history'] as const)
        : (['register', 'online_orders', 'history'] as const),
    [activeRole]
  );
  const tabSwipeHandlers = useTabSwipe({
    tabs: posSwipeTabs,
    activeTab: subTab,
    onChangeTab: handleChangeSubTab,
    disabled: activeRole === 'staff',
  });
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
    try {
      return localStorage.getItem('tera_pos_view_mode') === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const handleChangeViewMode = (next: 'grid' | 'list') => {
    setViewMode(next);
    try {
      localStorage.setItem('tera_pos_view_mode', next);
    } catch {
      // ignore storage errors
    }
  };
  const [channel, setChannel] = useState<Channel>('takeaway');
  const [customerId, setCustomerId] = useState('');
  const [lines, setLines] = useState<BillingLine[]>([]);
  const [charges, setCharges] = useState<ChargeItem[]>([]);
  const [settings, setSettings] = useState<BillingSettings>(() =>
    defaultBillingSettingsFromBusiness(business)
  );
  const [heldCarts, setHeldCarts] = useState<HeldCart[]>([]);
  const [variantModalItem, setVariantModalItem] = useState<CatalogItem | null>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // Checkout state
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [docType, setDocType] = useState<DocType>('sale');
  const [tableOrRef, setTableOrRef] = useState('');
  const [estimatedFinishDate, setEstimatedFinishDate] = useState('');
  const [estimatedFinishTime, setEstimatedFinishTime] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [payments, setPayments] = useState<{ id: string; method: string; amount: string }[]>([
    { id: makeId('pay'), method: 'Tunai', amount: '' },
  ]);
  const [pinInput, setPinInput] = useState('');
  const [busy, setBusy] = useState(false);

  // Quick-add Customer modal state
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [quickCustName, setQuickCustName] = useState('');
  const [quickCustPhone, setQuickCustPhone] = useState('');
  const [quickCustTier, setQuickCustTier] = useState<CustomerTier>('retail');
  const [savingQuickCust, setSavingQuickCust] = useState(false);

  // History / Order / Void / Shift modals
  const [historyFilter, setHistoryFilter] = useState<'all' | 'active_order' | 'unpaid' | 'voided'>(() =>
    readStoredEnum<'all' | 'active_order' | 'unpaid' | 'voided'>(
      VIEW_STATE_KEYS.posHistoryFilter,
      ['all', 'active_order', 'unpaid', 'voided'],
      'all'
    )
  );
  const handleChangeHistoryFilter = (next: 'all' | 'active_order' | 'unpaid' | 'voided') => {
    setHistoryFilter(next);
    writeStoredValue(VIEW_STATE_KEYS.posHistoryFilter, next);
  };
  const [payTx, setPayTx] = useState<Transaction | null>(null);
  const [payMethod, setPayMethod] = useState('Tunai');
  const [payAmount, setPayAmount] = useState('');
  const [voidTx, setVoidTx] = useState<Transaction | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidPin, setVoidPin] = useState('');
  const [editTx, setEditTx] = useState<Transaction | null>(null);
  const [deleteTx, setDeleteTx] = useState<Transaction | null>(null);
  const [actionMenu, setActionMenu] = useState<{
    tx: Transaction;
    right: number;
    top?: number;
    bottom?: number;
  } | null>(null);
  const [historySearch, setHistorySearch] = useState('');

  useEffect(() => {
    if (!actionMenu) return;
    const close = () => setActionMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [actionMenu]);
  const [shiftModalOpen, setShiftModalOpen] = useState(false);
  const [openingCash, setOpeningCash] = useState('200000');
  const [actualCash, setActualCash] = useState('');
  const [cashLogType, setCashLogType] = useState<'in' | 'out'>('out');
  const [cashLogAmount, setCashLogAmount] = useState('');
  const [cashLogReason, setCashLogReason] = useState('');
  const [qrisTarget, setQrisTarget] = useState<{ amount: number; title: string } | null>(null);
  const [busyPublicOrderId, setBusyPublicOrderId] = useState('');
  const [cancelPublicOrderTarget, setCancelPublicOrderTarget] = useState<PublicOrder | null>(null);
  const [showProcessedPublicOrders, setShowProcessedPublicOrders] = useState(false);

  const pendingPublicOrders = useMemo(
    () => (publicOrders || []).filter((o) => o.status === 'pending'),
    [publicOrders]
  );
  const processedPublicOrders = useMemo(
    () => (publicOrders || []).filter((o) => o.status !== 'pending'),
    [publicOrders]
  );

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === customerId) || null,
    [customers, customerId]
  );

  const summary = useMemo(
    () => calculateBilling(lines, charges, settings),
    [lines, charges, settings]
  );

  const activeItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (!it.active) return false;
      if (!q) return true;
      return (
        it.name.toLowerCase().includes(q) ||
        (it.barcode || '').toLowerCase().includes(q) ||
        (it.category || '').toLowerCase().includes(q) ||
        (it.variants ?? []).some((v) => (v.barcode || '').toLowerCase().includes(q))
      );
    });
  }, [items, search]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (historyFilter === 'voided' && !tx.voided) return false;
      if (historyFilter === 'unpaid' && (tx.voided || tx.balanceDue <= 0)) return false;
      if (historyFilter === 'active_order') {
        const isActive =
          !tx.voided &&
          tx.docType === 'order' &&
          tx.orderStatus &&
          !['selesai', 'dibatalkan'].includes(tx.orderStatus.toLowerCase());
        if (!isActive) return false;
      }
      if (!q) return true;
      const inItems = tx.lines.some(
        (l) =>
          l.name.toLowerCase().includes(q) ||
          (l.variantName && l.variantName.toLowerCase().includes(q))
      );
      const resolvedUser = resolveCashierUserId(tx.cashierName, {
        staff,
        ownerDisplayName,
        sessionUsername,
        sessionName,
      });
      return (
        inItems ||
        tx.docNumber.toLowerCase().includes(q) ||
        (tx.customerName && tx.customerName.toLowerCase().includes(q)) ||
        (tx.tableOrRef && tx.tableOrRef.toLowerCase().includes(q)) ||
        (tx.cashierName && tx.cashierName.toLowerCase().includes(q)) ||
        resolvedUser.includes(q)
      );
    });
  }, [transactions, historyFilter, historySearch, staff, ownerDisplayName, sessionUsername, sessionName]);

  const groupedHistory = useMemo(() => {
    const groups: {
      dayKey: string;
      label: string;
      items: Transaction[];
      dayTotal: number;
    }[] = [];
    const map = new Map<string, (typeof groups)[number]>();
    for (const tx of filteredHistory) {
      const key = formatDayKey(tx.createdAt, business.timezone);
      let g = map.get(key);
      if (!g) {
        g = {
          dayKey: key,
          label: formatDateSectionLabel(key, tx.createdAt, business.timezone),
          items: [],
          dayTotal: 0,
        };
        map.set(key, g);
        groups.push(g);
      }
      g.items.push(tx);
      if (!tx.voided) g.dayTotal += tx.summary.grandTotal;
    }
    return groups;
  }, [filteredHistory, business.timezone]);

  const pushItemToCart = (item: CatalogItem, variant?: ItemVariant | null) => {
    const minOrd = item.minOrder ?? 1;
    const defaultQty = minOrd > 0 ? minOrd : 1;
    setLines((prev) => {
      const idx = prev.findIndex(
        (l) => l.itemId === item.id && (l.variantId || '') === (variant?.id || '')
      );
      if (idx >= 0) {
        const nextQty = Math.round((prev[idx].qty + (item.allowDecimal ? 0.5 : 1)) * 1000) / 1000;
        const effectiveQty = prev[idx].minOrder > 0 && nextQty < prev[idx].minOrder ? prev[idx].minOrder : nextQty;
        const unitPrice = resolveEffectiveUnitPrice(
          item,
          nextQty,
          channel,
          selectedCustomer?.tier || 'retail',
          variant
        );
        const fifo = previewLineFifoHpp(item, variant, effectiveQty);
        return prev.map((x, i) =>
          i === idx
            ? {
                ...x,
                entryMode: 'qty',
                targetAmount: undefined,
                qty: nextQty,
                effectiveQty,
                unitPrice,
                unitHpp: fifo.unitHpp,
                batchAllocations: fifo.batchAllocations,
              }
            : x
        );
      }
      const unitPrice = resolveEffectiveUnitPrice(
        item,
        defaultQty,
        channel,
        selectedCustomer?.tier || 'retail',
        variant
      );
      const fifo = previewLineFifoHpp(item, variant, defaultQty);
      const isPass = !!business.enablePassThrough && !!item.isPassThrough;
      return [
        ...prev,
        {
          id: makeId('ln'),
          itemId: item.id,
          name: item.name,
          mode: item.mode,
          unit: item.unit,
          qty: defaultQty,
          minOrder: minOrd,
          effectiveQty: defaultQty,
          variantId: variant?.id,
          variantName: variant?.name,
          unitPrice,
          unitHpp: fifo.unitHpp,
          batchAllocations: fifo.batchAllocations,
          discountType: 'percent',
          discountValue: 0,
          taxable: isPass ? false : (item.taxable ?? true),
          discountable: isPass ? false : (item.discountable ?? true),
          pphApplicable: isPass ? false : !!item.pphApplicable,
          isPassThrough: isPass,
        },
      ];
    });
  };

  const handleItemClick = (item: CatalogItem) => {
    if (item.variants && item.variants.length > 0) {
      setVariantModalItem(item);
      return;
    }
    pushItemToCart(item, null);
  };

  const repriceCartLines = (nextChannel: Channel, nextCustomerId: string) => {
    const nextTier = customers.find((c) => c.id === nextCustomerId)?.tier || 'retail';
    setLines((prev) =>
      prev.map((l) => {
        const item = items.find((i) => i.id === l.itemId);
        if (!item) return l;
        const variant = item.variants?.find((v) => v.id === l.variantId) || null;
        const nextUnitPrice = resolveEffectiveUnitPrice(item, l.qty, nextChannel, nextTier, variant);
        if (l.entryMode === 'amount' && typeof l.targetAmount === 'number' && l.targetAmount > 0 && nextUnitPrice > 0) {
          const nextQty = roundQty(l.targetAmount / nextUnitPrice);
          const fifo = previewLineFifoHpp(item, variant, nextQty);
          return {
            ...l,
            unitPrice: nextUnitPrice,
            qty: nextQty,
            effectiveQty: nextQty,
            unitHpp: fifo.unitHpp,
            batchAllocations: fifo.batchAllocations,
          };
        }
        return {
          ...l,
          unitPrice: nextUnitPrice,
        };
      })
    );
  };

  const updateLineQty = (id: string, qtyRaw: number) => {
    const qty = Math.max(0, qtyRaw);
    setLines((prev) =>
      prev
        .map((l) => {
          if (l.id !== id) return l;
          if (qty <= 0) return null;
          const item = items.find((i) => i.id === l.itemId);
          const variant = item?.variants?.find((v) => v.id === l.variantId) || null;
          const effectiveQty = l.minOrder > 0 && qty < l.minOrder ? l.minOrder : qty;
          const unitPrice = item
            ? resolveEffectiveUnitPrice(item, qty, channel, selectedCustomer?.tier || 'retail', variant)
            : l.unitPrice;
          const fifo = item ? previewLineFifoHpp(item, variant, effectiveQty) : null;
          return {
            ...l,
            entryMode: 'qty',
            targetAmount: undefined,
            qty,
            effectiveQty,
            unitPrice,
            ...(fifo ? { unitHpp: fifo.unitHpp, batchAllocations: fifo.batchAllocations } : {}),
          };
        })
        .filter(Boolean) as BillingLine[]
    );
  };

  const setLineEntryMode = (id: string, nextMode: 'qty' | 'amount') => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.id !== id) return l;
        const item = items.find((i) => i.id === l.itemId);
        const variant = item?.variants?.find((v) => v.id === l.variantId) || null;
        if (nextMode === 'amount') {
          if (l.unitPrice <= 0) return l;
          const currentAmount =
            l.entryMode === 'amount' && typeof l.targetAmount === 'number'
              ? l.targetAmount
              : Math.round(l.unitPrice * l.effectiveQty);
          const nextQty = roundQty(currentAmount / l.unitPrice);
          const fifo = item ? previewLineFifoHpp(item, variant, nextQty) : null;
          return {
            ...l,
            entryMode: 'amount',
            targetAmount: currentAmount,
            qty: nextQty,
            effectiveQty: nextQty,
            ...(fifo ? { unitHpp: fifo.unitHpp, batchAllocations: fifo.batchAllocations } : {}),
          };
        }
        const safeQty = Math.max(0, l.qty);
        const effectiveQty = l.minOrder > 0 && safeQty > 0 && safeQty < l.minOrder ? l.minOrder : safeQty;
        const fifo = item ? previewLineFifoHpp(item, variant, effectiveQty) : null;
        return {
          ...l,
          entryMode: 'qty',
          targetAmount: undefined,
          qty: safeQty,
          effectiveQty,
          ...(fifo ? { unitHpp: fifo.unitHpp, batchAllocations: fifo.batchAllocations } : {}),
        };
      })
    );
  };

  const updateLineAmount = (id: string, amountRaw: number) => {
    const targetAmount = Math.max(0, Math.round(amountRaw));
    setLines((prev) =>
      prev.map((l) => {
        if (l.id !== id) return l;
        const nextQty = l.unitPrice > 0 && targetAmount > 0 ? roundQty(targetAmount / l.unitPrice) : 0;
        const item = items.find((i) => i.id === l.itemId);
        const variant = item?.variants?.find((v) => v.id === l.variantId) || null;
        const fifo = item ? previewLineFifoHpp(item, variant, nextQty) : null;
        return {
          ...l,
          entryMode: 'amount',
          targetAmount,
          qty: nextQty,
          effectiveQty: nextQty,
          ...(fifo ? { unitHpp: fifo.unitHpp, batchAllocations: fifo.batchAllocations } : {}),
        };
      })
    );
  };

  const handleBarcodeEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const code = search.trim();
    if (!code) return;
    // Match exact variant barcode first so scanning adds the exact variant directly
    for (const it of items) {
      if (!it.active) continue;
      const matchedVar = it.variants?.find((v) => (v.barcode || '').trim() === code);
      if (matchedVar) {
        e.preventDefault();
        pushItemToCart(it, matchedVar);
        setSearch('');
        onToast(`${it.name} (${matchedVar.name}) ditambahkan.`);
        return;
      }
    }
    const exact = items.find((i) => i.active && (i.barcode || '').trim() === code);
    if (exact) {
      e.preventDefault();
      handleItemClick(exact);
      setSearch('');
      onToast(`${exact.name} ditambahkan.`);
    }
  };

  const holdCurrentCart = () => {
    if (lines.length === 0) return;
    setHeldCarts((prev) => [
      ...prev,
      {
        id: makeId('hld'),
        label: selectedCustomer?.name || `Antrean ${prev.length + 1}`,
        lines,
        channel,
        customerId,
      },
    ]);
    setLines([]);
    setCharges([]);
    setCustomerId('');
    setMobileCartOpen(false);
    onToast('Transaksi ditahan sementara.', 'info');
  };

  const restoreHeldCart = (cart: HeldCart) => {
    setLines(cart.lines);
    setChannel(cart.channel);
    setCustomerId(cart.customerId);
    setHeldCarts((prev) => prev.filter((c) => c.id !== cart.id));
  };

  const openCheckout = () => {
    if (lines.length === 0) return;
    if (isSimpleMode) {
      setDocType('sale');
    }
    setPayments([{ id: makeId('pay'), method: 'Tunai', amount: String(summary.grandTotal) }]);
    setPinInput('');
    setMobileCartOpen(false);
    setCheckoutOpen(true);
  };

  const totalEnteredPay = payments.reduce(
    (s, p) => s + Math.max(0, Math.round(evaluateNumericExpression(p.amount) ?? 0)),
    0
  );
  const changeAmount = Math.max(0, totalEnteredPay - summary.grandTotal);
  const balanceDuePreview = Math.max(0, summary.grandTotal - totalEnteredPay);

  const checkDiscountExceedsLimit = () => {
    if (activeRole === 'owner' || activeRole === 'admin') return false;
    if (settings.notaDiscountType === 'percent' && settings.notaDiscountValue > maxDiscountPct) return true;
    const gross = summary.revenueGrossSubtotal;
    if (gross > 0 && (summary.discountTotal / gross) * 100 > maxDiscountPct) return true;
    return false;
  };

  const submitCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lines.length === 0) return;
    if (lines.some((l) => l.qty <= 0)) {
      onToast('Isi jumlah item atau nominal harga lebih dari 0.', 'error');
      return;
    }
    if (balanceDuePreview > 0 && !selectedCustomer && docType === 'sale') {
      onToast('Pilih pelanggan/klien untuk mencatat pembayaran DP / kasbon.', 'error');
      return;
    }

    if (checkDiscountExceedsLimit() && business.managerPinHash) {
      const h = await hashPin(pinInput);
      if (h !== business.managerPinHash) {
        onToast(`Diskon melebihi batas kasir (${maxDiscountPct}%). Masukkan PIN otorisasi.`, 'error');
        return;
      }
    }

    setBusy(true);
    try {
      const prefix =
        docType === 'order'
          ? business.prefixOrder || 'ORD'
          : docType === 'invoice'
          ? business.prefixInvoice || 'INV'
          : business.prefixSale || 'SL';
      const docNumber = formatDocNumber(prefix, business.nextSequence ?? 1);

      const finalPayments: PaymentEntry[] = payments
        .map((p) => {
          const amt = Math.max(0, Math.round(evaluateNumericExpression(p.amount) ?? 0));
          return { id: p.id, method: p.method, amount: amt, paidAt: new Date().toISOString() };
        })
        .filter((p) => p.amount > 0);

      // Cap paidTotal at grandTotal for bookkeeping (change is returned to buyer)
      const rawPaid = finalPayments.reduce((s, p) => s + p.amount, 0);
      const effectivePaid = Math.min(summary.grandTotal, rawPaid);
      const adjustedPayments =
        rawPaid > summary.grandTotal && finalPayments.length > 0
          ? finalPayments.map((p, i) =>
              i === finalPayments.length - 1
                ? { ...p, amount: Math.max(0, p.amount - (rawPaid - summary.grandTotal)) }
                : p
            )
          : finalPayments;

      const balanceDue = Math.max(0, summary.grandTotal - effectivePaid);
      const paymentStatus = balanceDue <= 0 ? 'paid' : effectivePaid > 0 ? 'partial' : 'unpaid';
      const firstStatus = (business.orderStatuses && business.orderStatuses[0]) || 'Masuk';

      const payload: Omit<Transaction, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
        docNumber,
        docType,
        channel,
        customerId: selectedCustomer?.id,
        customerName: selectedCustomer?.name || 'Umum',
        customerPhone: selectedCustomer?.phone,
        customerTaxId: selectedCustomer?.taxId,
        tableOrRef: tableOrRef.trim(),
        orderStatus: docType === 'order' ? firstStatus : undefined,
        estimatedFinish:
          docType === 'order'
            ? formatEstimatedFinishValue(estimatedFinishDate, estimatedFinishTime) || undefined
            : undefined,
        dueDate: docType === 'invoice' ? dueDate : undefined,
        lines,
        charges,
        settings,
        summary,
        payments: adjustedPayments,
        paidTotal: effectivePaid,
        balanceDue,
        paymentStatus,
        notes: notes.trim(),
        shiftId: activeShift?.id,
        cashierName: activeRole === 'owner' ? 'owner' : sessionUsername || activeRole,
        voided: false,
      };

      await onCreateTransaction({ payload, customer: selectedCustomer });
      setCheckoutOpen(false);
      setLines([]);
      setCharges([]);
      setSettings(defaultBillingSettingsFromBusiness(business));
      setTableOrRef('');
      setEstimatedFinishDate('');
      setEstimatedFinishTime('');
      setDueDate('');
      setNotes('');
      onPreviewDoc({
        docNumber,
        docLabel: docType === 'invoice' ? 'Invoice' : docType === 'order' ? 'Nota Order' : 'Struk Penjualan',
        createdAt: new Date(),
        customerName: payload.customerName,
        customerPhone: payload.customerPhone,
        customerTaxId: payload.customerTaxId,
        tableOrRef: payload.tableOrRef,
        orderStatus: payload.orderStatus,
        estimatedFinish: payload.estimatedFinish,
        dueDate: payload.dueDate,
        lines,
        settings,
        summary,
        payments: adjustedPayments,
        paidTotal: effectivePaid,
        balanceDue,
        notes: payload.notes,
      });
    } catch (err) {
      onToast(formatFirestoreErrorMessage(err, 'Gagal menyimpan transaksi baru.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTx || !voidReason.trim()) return;
    if (activeRole === 'cashier' && business.managerPinHash) {
      const h = await hashPin(voidPin);
      if (h !== business.managerPinHash) {
        onToast('PIN otorisasi salah.', 'error');
        return;
      }
    }
    setBusy(true);
    try {
      const cust = customers.find((c) => c.id === voidTx.customerId) || null;
      await onVoidTransaction(voidTx, voidReason.trim(), cust);
      setVoidTx(null);
      setVoidReason('');
      setVoidPin('');
    } catch (err) {
      onToast(formatFirestoreErrorMessage(err, 'Gagal membatalkan (void) transaksi.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTx || !onDeleteTransaction) return;
    setBusy(true);
    try {
      const cust = customers.find((c) => c.id === deleteTx.customerId) || null;
      await onDeleteTransaction(deleteTx, cust);
      setDeleteTx(null);
    } catch (err) {
      onToast(formatFirestoreErrorMessage(err, 'Gagal menghapus transaksi.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const cartPanelContent = (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#102120]/8">
        <div>
          <h3 className="text-sm font-semibold text-[#102120]">Keranjang</h3>
          <p className="text-xs text-[#556b68] tabular-nums">{lines.length} baris item</p>
        </div>
        {lines.length > 0 && (
          <button
            type="button"
            onClick={holdCurrentCart}
            className="min-h-[36px] px-3 rounded-lg text-xs font-medium text-[#3c524f] hover:bg-[#f4f8f7] inline-flex items-center gap-1"
          >
            <PauseCircle className="w-4 h-4" strokeWidth={1.75} />
            <span>Tahan</span>
          </button>
        )}
      </div>

      {/* Customer & channel selectors (hidden in Mode Simpel) */}
      {!isSimpleMode && (
        <div className="grid grid-cols-2 gap-2 py-3 border-b border-[#102120]/8">
          <Field label="Pelanggan">
            <SearchableSelect
              value={customerId}
              onChange={(nextId) => {
                setCustomerId(nextId);
                repriceCartLines(channel, nextId);
              }}
              emptyOptionLabel="Umum"
              searchPlaceholder="Cari nama atau no. HP pelanggan..."
              ariaLabel="Pilih pelanggan"
              options={customers.map((c) => ({
                value: c.id,
                label: `${c.name}${c.tier !== 'retail' ? ` (${c.tier === 'member' ? 'Member' : 'Grosir'})` : ''}`,
                sublabel: c.phone || undefined,
              }))}
              quickAction={
                onSaveCustomer
                  ? {
                      label: 'Pelanggan Baru',
                      onSelect: () => {
                        setQuickCustName('');
                        setQuickCustPhone('');
                        setQuickCustTier('retail');
                        setQuickCustOpen(true);
                      },
                    }
                  : undefined
              }
            />
          </Field>
          <Field label="Kanal Jual">
            <select
              value={channel}
              onChange={(e) => {
                const nextChannel = e.target.value as Channel;
                setChannel(nextChannel);
                repriceCartLines(nextChannel, customerId);
              }}
              className={selectCls}
              aria-label="Kanal jual"
            >
              <option value="takeaway">Reguler / Takeaway</option>
              <option value="dine_in">Dine-in</option>
              <option value="online">Online / Ojol</option>
            </select>
          </Field>
        </div>
      )}

      {/* Line items */}
      <div className="flex-1 overflow-y-auto py-3 space-y-2 min-h-[120px]">
        {lines.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center py-8 text-[#556b68]">
            <ShoppingCart className="w-7 h-7 opacity-40 mb-2" strokeWidth={1.5} />
            <p className="text-xs">Ketuk item di sebelah kiri untuk menambahkan ke keranjang.</p>
          </div>
        ) : (
          lines.map((l, idx) => {
            const res = summary.lineResults[idx];
            const isAmountMode = l.entryMode === 'amount';
            return (
              <div key={l.id} className="p-3 rounded-xl inset-surface space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#102120] truncate">
                      {l.name}
                      {l.variantName ? ` — ${l.variantName}` : ''}
                    </div>
                    <div className="text-xs text-[#556b68] tabular-nums">
                      {formatRupiah(l.unitPrice)} / {l.unit}
                      {!isAmountMode && l.minOrder > 0 && l.qty < l.minOrder ? ` · Ditagih min ${l.minOrder}` : ''}
                    </div>
                  </div>
                  <div className="text-sm font-semibold text-[#102120] tabular-nums shrink-0">
                    {formatRupiah(res?.netAfterItemDiscount ?? 0)}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  {l.unitPrice > 0 && !l.isPassThrough ? (
                    <div
                      className="inline-flex items-center p-1 rounded-xl bg-[#102120]/6 gap-1"
                      role="group"
                      aria-label={`Mode input ${l.name}`}
                    >
                      <button
                        type="button"
                        onClick={() => setLineEntryMode(l.id, 'qty')}
                        className={`h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                          !isAmountMode ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68] hover:text-[#102120]'
                        }`}
                      >
                        Item
                      </button>
                      <button
                        type="button"
                        onClick={() => setLineEntryMode(l.id, 'amount')}
                        className={`h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                          isAmountMode ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68] hover:text-[#102120]'
                        }`}
                      >
                        Harga
                      </button>
                    </div>
                  ) : (
                    <div />
                  )}
                  <button
                    type="button"
                    onClick={() => setLines((arr) => arr.filter((x) => x.id !== l.id))}
                    aria-label={`Hapus ${l.name}`}
                    className="h-[36px] w-9 rounded-lg flex items-center justify-center text-rose-600 hover:bg-rose-50 shrink-0"
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                </div>
                {isAmountMode ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1 min-w-[160px]">
                      <span className="text-xs font-medium text-[#556b68] shrink-0">Rp</span>
                      <NumericInput
                        compact
                        min={0}
                        value={l.targetAmount ?? 0}
                        onValueChange={(amt) => updateLineAmount(l.id, amt)}
                        calcTitle={`Nominal ${l.name}`}
                        wrapperClassName="flex-1 min-w-0"
                        ariaLabel={`Nominal harga ${l.name}`}
                      />
                    </div>
                    <span className="text-xs font-medium text-[#0F766E] tabular-nums whitespace-nowrap">
                      = {formatQty(l.qty, true)} {l.unit}
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => updateLineQty(l.id, l.qty - 1)}
                        className="h-[36px] w-9 rounded-lg bg-white border border-[#102120]/10 flex items-center justify-center text-[#102120]"
                      >
                        <Minus className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                      <NumericInput
                        allowDecimal
                        compact
                        min={0}
                        value={l.qty}
                        onValueChange={(qty) => updateLineQty(l.id, qty)}
                        hideCalcButton
                        wrapperClassName="w-16"
                        className="px-1 text-center"
                        ariaLabel={`Qty ${l.name}`}
                      />
                      <button
                        type="button"
                        onClick={() => updateLineQty(l.id, l.qty + 1)}
                        className="h-[36px] w-9 rounded-lg bg-white border border-[#102120]/10 flex items-center justify-center text-[#102120]"
                      >
                        <Plus className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                    </div>
                    <span className="text-xs text-[#556b68] truncate">{l.unit}</span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Summary & CTA */}
      <div className="pt-3 border-t border-[#102120]/10 space-y-2 tabular-nums">
        <div className="flex justify-between text-xs text-[#59706d]">
          <span>Subtotal</span>
          <span>{formatRupiah(summary.subtotalAfterDiscount)}</span>
        </div>
        {settings.serviceEnabled && summary.serviceChargeAmount > 0 && (
          <div className="flex justify-between text-xs text-[#59706d]">
            <span>{settings.serviceLabel}</span>
            <span>{formatRupiah(summary.serviceChargeAmount)}</span>
          </div>
        )}
        {settings.taxEnabled && summary.taxAmount > 0 && (
          <div className="flex justify-between text-xs text-[#59706d]">
            <span>
              {settings.taxLabel} ({settings.taxMode === 'inclusive' ? 'incl.' : 'excl.'})
            </span>
            <span>{formatRupiah(summary.taxAmount)}</span>
          </div>
        )}
        {settings.pphEnabled && summary.pphAmount > 0 && (
          <div className="flex justify-between text-xs text-[#59706d]">
            <span>Potongan {settings.pphLabel}</span>
            <span>-{formatRupiah(summary.pphAmount)}</span>
          </div>
        )}
        {business.enablePassThrough && summary.passThroughTotal > 0 && (
          <div className="flex justify-between text-xs text-amber-800">
            <span>Titipan / Non-Omzet</span>
            <span>{formatRupiah(summary.passThroughTotal)}</span>
          </div>
        )}
        <div className="flex justify-between items-baseline text-lg font-bold text-[#102120] pt-1">
          <span>Total</span>
          <span>{formatRupiah(summary.grandTotal)}</span>
        </div>
        <button
          type="button"
          disabled={lines.length === 0}
          onClick={openCheckout}
          className={`${primaryBtnCls} w-full min-h-[48px] text-sm font-semibold`}
        >
          <CreditCard className="w-4 h-4" strokeWidth={1.75} />
          <span>{isSimpleMode ? 'Bayar' : 'Bayar / Proses'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div {...tabSwipeHandlers} className="space-y-4 min-h-[65dvh]">
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-xl bg-[#102120]/6 gap-1 overflow-x-auto no-scrollbar max-w-full">
          {activeRole !== 'staff' && (
            <button
              type="button"
              data-tab-active={subTab === 'register' ? 'true' : undefined}
              onClick={() => handleChangeSubTab('register')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                subTab === 'register' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
              }`}
            >
              Kasir Cepat
            </button>
          )}
          {activeRole !== 'staff' && (
            <button
              type="button"
              data-tab-active={subTab === 'online_orders' ? 'true' : undefined}
              onClick={() => handleChangeSubTab('online_orders')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap inline-flex items-center gap-2 ${
                subTab === 'online_orders' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
              }`}
            >
              <span>Pending Order</span>
              {pendingPublicOrders.length > 0 && (
                <span className="px-2 py-1 rounded-md text-[11px] font-bold leading-none bg-[#0F766E] text-white tabular-nums">
                  {pendingPublicOrders.length}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            data-tab-active={subTab === 'history' ? 'true' : undefined}
            onClick={() => handleChangeSubTab('history')}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'history' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
            }`}
          >
            Order &amp; Riwayat
          </button>
        </div>

        {business.enableShifts && activeRole !== 'staff' && (
          <button
            type="button"
            onClick={() => setShiftModalOpen(true)}
            className={secondaryBtnCls}
          >
            <Wallet className="w-4 h-4 text-[#556b68]" strokeWidth={1.75} />
            <span>{activeShift ? 'Shift Aktif' : 'Buka Shift'}</span>
          </button>
        )}
      </div>

      {/* Held carts */}
      {subTab === 'register' && heldCarts.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {heldCarts.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => restoreHeldCart(c)}
              className="min-h-[44px] px-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium whitespace-nowrap shrink-0"
            >
              Lanjutkan: {c.label} ({c.lines.length} item)
            </button>
          ))}
        </div>
      )}

      {subTab === 'register' && activeRole !== 'staff' ? (
        <div className="grid md:grid-cols-12 gap-4 items-start">
          {/* Left catalog grid */}
          <div className="md:col-span-7 lg:col-span-8 space-y-4">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-[#556b68] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.75} />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={handleBarcodeEnter}
                  placeholder="Cari nama item atau scan barcode lalu Enter..."
                  className={`${inputCls} pl-10`}
                />
              </div>
              <div
                className="inline-flex items-center p-1 rounded-xl bg-[#102120]/6 gap-1 shrink-0 h-[44px]"
                role="group"
                aria-label="Mode tampilan kasir"
              >
                <button
                  type="button"
                  onClick={() => handleChangeViewMode('grid')}
                  aria-label="Tampilan grid"
                  aria-pressed={viewMode === 'grid'}
                  title="Grid"
                  className={`h-[36px] min-w-[36px] rounded-lg flex items-center justify-center transition-colors ${
                    viewMode === 'grid' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68] hover:text-[#102120]'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => handleChangeViewMode('list')}
                  aria-label="Tampilan list"
                  aria-pressed={viewMode === 'list'}
                  title="List"
                  className={`h-[36px] min-w-[36px] rounded-lg flex items-center justify-center transition-colors ${
                    viewMode === 'list' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68] hover:text-[#102120]'
                  }`}
                >
                  <List className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            {activeItems.length === 0 ? (
              <EmptyState
                icon={<ShoppingCart className="w-6 h-6" strokeWidth={1.75} />}
                title="Tidak ada item"
                description="Tambahkan item di tab Katalog dahulu."
              />
            ) : viewMode === 'list' ? (
              <div className="solid-card rounded-2xl divide-y divide-[#102120]/7 overflow-hidden mb-20 md:mb-0">
                {activeItems.map((it) => {
                  const range = getItemPriceRange(it, channel, selectedCustomer?.tier || 'retail');
                  const totalStock = getItemTotalStock(it);
                  const low = isItemLowStock(it);
                  const hasCategory = Boolean(it.category);
                  const hasPassThrough = Boolean(business.enablePassThrough && it.isPassThrough);
                  const hasStock = it.mode === 'direct';
                  const hasVariants = Boolean(it.variants && it.variants.length > 0);
                  const hasMeta = hasCategory || hasPassThrough || hasStock || hasVariants;
                  return (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => handleItemClick(it)}
                      className="w-full min-h-[48px] p-4 text-left hover:bg-[#f4f8f7] active:bg-[#e6f4f2] transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#102120] truncate">
                          {it.name}
                        </div>
                        {hasMeta && (
                          <div className="text-xs text-[#556b68] truncate tabular-nums">
                            {hasCategory ? it.category : ''}
                            {hasPassThrough ? `${hasCategory ? ' · ' : ''}Titipan` : ''}
                            {hasStock && (
                              <span className={low ? 'text-rose-700 font-medium' : ''}>
                                {`${hasCategory || hasPassThrough ? ' · ' : ''}Stok ${formatQty(totalStock, !!it.allowDecimal)} ${it.unit}`}
                              </span>
                            )}
                            {hasVariants ? `${hasCategory || hasPassThrough || hasStock ? ' · ' : ''}${it.variants!.length} var` : ''}
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-sm font-bold text-[#0F766E]">
                          {range.isRange
                            ? `${formatRupiah(range.min)} – ${formatRupiah(range.max)}`
                            : formatRupiah(range.min)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 pb-20 md:pb-0">
                {activeItems.map((it) => {
                  const range = getItemPriceRange(it, channel, selectedCustomer?.tier || 'retail');
                  const totalStock = getItemTotalStock(it);
                  const low = isItemLowStock(it);
                  const hasCategory = Boolean(it.category);
                  const hasPassThrough = Boolean(business.enablePassThrough && it.isPassThrough);
                  const hasTopMeta = hasCategory || hasPassThrough;
                  const hasStock = it.mode === 'direct';
                  const hasVariants = Boolean(it.variants && it.variants.length > 0);
                  return (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => handleItemClick(it)}
                      className="solid-card rounded-2xl p-4 text-left hover:border-[#0F766E]/40 active:scale-[0.98] transition-all flex flex-col justify-between min-h-[112px]"
                    >
                      <div>
                        {hasTopMeta && (
                          <div className="text-xs text-[#556b68] truncate">
                            {hasCategory ? it.category : ''}
                            {hasPassThrough ? `${hasCategory ? ' · ' : ''}Titipan` : ''}
                          </div>
                        )}
                        <div className={`text-sm font-semibold text-[#102120] line-clamp-2 ${hasTopMeta ? 'mt-1' : ''}`}>
                          {it.name}
                        </div>
                        {(hasStock || hasVariants) && (
                          <div className="text-xs mt-1 tabular-nums text-[#556b68] truncate">
                            {hasStock && (
                              <span className={low ? 'text-rose-700 font-medium' : ''}>
                                Stok {formatQty(totalStock, !!it.allowDecimal)} {it.unit}
                              </span>
                            )}
                            {hasVariants && (
                              <span>
                                {hasStock ? ' · ' : ''}
                                {it.variants!.length} var
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="mt-3 flex items-baseline justify-between gap-2 tabular-nums">
                        <span className="text-sm font-bold text-[#0F766E] truncate">
                          {range.isRange
                            ? `${formatRupiah(range.min)}+`
                            : formatRupiah(range.min)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Cart panel (Tablet Portrait/Landscape & Desktop) */}
          <div className="hidden md:block md:col-span-5 lg:col-span-4 solid-card rounded-2xl p-4 md:sticky md:top-20 max-h-[calc(100dvh-6.5rem)]">
            {cartPanelContent}
          </div>

          {/* Smartphone floating cart trigger */}
          {lines.length > 0 && (
            <div className="md:hidden fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-4 right-4 z-30">
              <button
                type="button"
                onClick={() => setMobileCartOpen(true)}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#0F766E] text-white shadow-lg flex items-center justify-between gap-3 tabular-nums"
              >
                <span className="flex items-center gap-2 text-sm font-medium">
                  <ShoppingCart className="w-4 h-4" strokeWidth={1.75} />
                  {lines.length} item
                </span>
                <span className="text-sm font-bold">{formatRupiah(summary.grandTotal)}</span>
              </button>
            </div>
          )}
        </div>
      ) : subTab === 'online_orders' && activeRole !== 'staff' ? (
        /* Antrean Pesanan (Katalog Publik / kanal eksternal) */
        <div className="space-y-4">
          <div className="solid-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[#102120]">
              Antrean Pesanan ({pendingPublicOrders.length})
            </h2>
            {processedPublicOrders.length > 0 && (
              <button
                type="button"
                onClick={() => setShowProcessedPublicOrders((v) => !v)}
                className={secondaryBtnCls}
              >
                {showProcessedPublicOrders
                  ? 'Sembunyikan Riwayat'
                  : `Riwayat Diproses (${processedPublicOrders.length})`}
              </button>
            )}
          </div>

          {pendingPublicOrders.length === 0 ? (
            <EmptyState
              icon={<ShoppingBag className="w-6 h-6" strokeWidth={1.75} />}
              title="Belum ada pesanan masuk"
              description="Pesanan baru dari Katalog Publik atau kanal pesanan lainnya akan muncul di sini."
            />
          ) : (
            <div className="space-y-3">
              {pendingPublicOrders.map((order) => {
                const waUrl = buildWhatsAppLink(
                  order.customerPhone,
                  buildOnlineOrderMerchantReplyMessage(business.name, order)
                );
                const dayKey = formatDayKey(order.createdAt, business.timezone);
                const dateLabel = formatDateSectionLabel(dayKey, order.createdAt, business.timezone);
                const timeLabel = formatTimeOnly(order.createdAt, business.timezone);

                const stockWarnings: string[] = [];
                for (const line of order.lines) {
                  if (line.mode !== 'direct') continue;
                  const cat = items.find((it) => it.id === line.itemId);
                  if (!cat) {
                    stockWarnings.push(`${line.name} (tidak ditemukan di katalog)`);
                    continue;
                  }
                  const matchedVar = line.variantId
                    ? cat.variants?.find((v) => v.id === line.variantId)
                    : undefined;
                  const availStock = Number(
                    matchedVar
                      ? typeof matchedVar.stock === 'number'
                        ? matchedVar.stock
                        : cat.stock ?? 0
                      : cat.stock ?? 0
                  );
                  if (availStock < line.effectiveQty) {
                    stockWarnings.push(
                      `${line.name}${line.variantName ? ` — ${line.variantName}` : ''} (stok saat ini ${formatQty(availStock, !!cat.allowDecimal)} ${line.unit}, diminta ${formatQty(line.effectiveQty, !!cat.allowDecimal)} ${line.unit})`
                    );
                  }
                }

                const isBusyOrder = busyPublicOrderId === order.id;

                return (
                  <article key={order.id} className="solid-card rounded-2xl p-4 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#102120] tabular-nums">
                            {order.orderCode}
                          </span>
                          <span className="px-2 py-1 rounded-lg text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200">
                            Menunggu Konfirmasi
                          </span>
                          <span
                            className={`px-2 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1 ${
                              order.fulfillment === 'delivery'
                                ? 'bg-[#0F766E]/10 text-[#0F766E]'
                                : 'bg-[#f4f8f7] text-[#3c524f]'
                            }`}
                          >
                            {order.fulfillment === 'delivery' ? (
                              <>
                                <Truck className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                                <span>Diantar ke Alamat</span>
                              </>
                            ) : (
                              <>
                                <ShoppingBag className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                                <span>Ambil di Toko</span>
                              </>
                            )}
                          </span>
                        </div>
                        <div className="text-xs text-[#556b68]">
                          {dateLabel}
                          {timeLabel ? ` · ${timeLabel}` : ''}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="text-xs text-[#556b68]">Subtotal Produk</div>
                        <div className="text-base font-bold text-[#102120]">
                          {formatRupiah(order.subtotal)}
                        </div>
                      </div>
                    </div>

                    <div className="inset-surface rounded-xl p-3 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#102120] text-sm">
                          {order.customerName}
                        </span>
                        <span className="text-[#3c524f] tabular-nums font-medium">
                          {order.customerPhone}
                        </span>
                      </div>
                      {order.fulfillment === 'delivery' && order.customerAddress && (
                        <div className="flex items-start gap-2 text-[#3c524f]">
                          <MapPin className="w-4 h-4 text-[#0F766E] shrink-0 mt-1" strokeWidth={1.75} />
                          <span>{order.customerAddress}</span>
                        </div>
                      )}
                      {order.notes && (
                        <div className="text-[#556b68]">
                          Catatan: <span className="text-[#102120]">{order.notes}</span>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      {order.lines.map((line, idx) => (
                        <div
                          key={`${order.id}-ln-${idx}`}
                          className="flex items-start justify-between gap-3 py-2 border-b border-[#102120]/6 last:border-b-0"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="text-sm font-medium text-[#102120]">
                              {line.name}
                              {line.variantName ? ` — ${line.variantName}` : ''}
                            </div>
                            <div className="text-xs text-[#556b68] tabular-nums">
                              {formatQty(line.qty, true)} {line.unit} × {formatRupiah(line.unitPrice)}
                              {line.notes ? ` · ${line.notes}` : ''}
                            </div>
                          </div>
                          <div className="text-sm font-semibold text-[#102120] tabular-nums shrink-0">
                            {formatRupiah(Math.round(line.unitPrice * line.effectiveQty))}
                          </div>
                        </div>
                      ))}
                    </div>

                    {stockWarnings.length > 0 && (
                      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-1">
                        <div className="font-semibold">Periksa ketersediaan stok FIFO sebelum konfirmasi:</div>
                        <ul className="list-disc pl-4 space-y-1">
                          {stockWarnings.map((w, i) => (
                            <li key={i}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="rounded-xl bg-[#f4f8f7] p-3 text-xs text-[#455b58]">
                      {order.fulfillment === 'delivery'
                        ? 'Ongkos kirim & metode pembayaran belum dicatat. Setelah konfirmasi, Anda dapat Edit nota di Order & Riwayat untuk menambah biaya kirim dan mencatat pembayaran.'
                        : 'Metode pembayaran belum dicatat. Setelah konfirmasi, catat pembayaran atau ubah status order di tab Order & Riwayat.'}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={secondaryBtnCls}
                        >
                          <MessageCircle className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
                          <span>Chat WA Pelanggan</span>
                        </a>
                      )}
                      {onCancelPublicOrder && (
                        <button
                          type="button"
                          disabled={isBusyOrder}
                          onClick={() => setCancelPublicOrderTarget(order)}
                          className={`${dangerBtnCls} px-3`}
                        >
                          <Ban className="w-4 h-4" strokeWidth={1.75} />
                          <span>Batalkan</span>
                        </button>
                      )}
                      {onConfirmPublicOrder && (
                        <button
                          type="button"
                          disabled={isBusyOrder}
                          onClick={async () => {
                            setBusyPublicOrderId(order.id);
                            try {
                              await onConfirmPublicOrder(order);
                              handleChangeSubTab('history');
                            } catch (err) {
                              onToast(
                                formatFirestoreErrorMessage(
                                  err,
                                  'Gagal mengonfirmasi pesanan online.'
                                ),
                                'error'
                              );
                            } finally {
                              setBusyPublicOrderId('');
                            }
                          }}
                          className={primaryBtnCls}
                        >
                          <CheckCircle2 className="w-4 h-4" strokeWidth={1.75} />
                          <span>{isBusyOrder ? 'Memproses...' : 'Konfirmasi & Proses'}</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {showProcessedPublicOrders && processedPublicOrders.length > 0 && (
            <div className="solid-card rounded-2xl overflow-hidden">
              <div className="px-4 py-3 bg-[#f4f8f7] border-b border-[#102120]/8">
                <h3 className="text-xs font-semibold text-[#556b68]">
                  Riwayat Pesanan Diproses ({processedPublicOrders.length})
                </h3>
              </div>
              <div className="divide-y divide-[#102120]/6">
                {processedPublicOrders.map((order) => {
                  const isConfirmed = order.status === 'confirmed';
                  const timeText = formatTimeOnly(order.createdAt, business.timezone);
                  const dayKey = formatDayKey(order.createdAt, business.timezone);
                  const dateText = formatDateSectionLabel(dayKey, order.createdAt, business.timezone);
                  return (
                    <div
                      key={order.id}
                      className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-[#102120] tabular-nums">
                            {order.orderCode}
                          </span>
                          <span className="text-sm text-[#3c524f] truncate">
                            {order.customerName}
                          </span>
                        </div>
                        <div className="text-xs text-[#556b68] tabular-nums">
                          {dateText}
                          {timeText ? ` · ${timeText}` : ''} · {order.lines.length} baris item
                        </div>
                      </div>
                      <div className="text-right space-y-1">
                        <div className="text-sm font-semibold text-[#102120] tabular-nums">
                          {formatRupiah(order.subtotal)}
                        </div>
                        <div
                          className={`text-xs font-medium ${
                            isConfirmed ? 'text-[#0F766E]' : 'text-rose-700'
                          }`}
                        >
                          {isConfirmed ? 'Dikonfirmasi' : 'Dibatalkan'}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* History & Status Orders */
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex items-center p-1 rounded-xl bg-[#102120]/6 gap-1 overflow-x-auto no-scrollbar max-w-full h-[44px] self-start">
              {(
                [
                  ['all', 'Semua'],
                  ['active_order', 'Order Aktif'],
                  ['unpaid', 'Belum Lunas'],
                  ['voided', 'Void'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleChangeHistoryFilter(key)}
                  className={`h-[36px] px-3 rounded-lg text-xs font-medium whitespace-nowrap ${
                    historyFilter === key ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search
                className="w-4 h-4 text-[#697f7c] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.75}
              />
              <input
                type="search"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Cari item, pelanggan, no. nota..."
                className={`${inputCls} pl-9`}
              />
            </div>
          </div>

          {filteredHistory.length === 0 ? (
            <EmptyState
              icon={<Clock className="w-6 h-6" strokeWidth={1.75} />}
              title="Belum ada transaksi"
              description="Transaksi, order, dan invoice akan tampil di sini."
            />
          ) : (
            <div className="space-y-4">
              {groupedHistory.map((group) => (
                <section key={group.dayKey} className="solid-card rounded-2xl overflow-hidden">
                  <div className="px-4 py-2 bg-[#f4f8f7] border-b border-[#102120]/8 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[#556b68] truncate">{group.label}</h3>
                    <span className="text-xs font-medium text-[#556b68] tabular-nums whitespace-nowrap shrink-0">
                      {activeRole !== 'staff'
                        ? `${group.items.length} trx · ${formatRupiah(group.dayTotal)}`
                        : `${group.items.length} order`}
                    </span>
                  </div>
                  <div className="divide-y divide-[#102120]/6">
                    {group.items.map((tx) => {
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
                      const timeText = formatTimeOnly(tx.createdAt, business.timezone);
                      const uniqueMethods = Array.from(
                        new Set(
                          (tx.payments || [])
                            .map((p) => (p.method ? shortPaymentMethod(p.method) : ''))
                            .filter(Boolean)
                        )
                      );
                      const methodShort = uniqueMethods.length > 0 ? uniqueMethods.join('+') : '';
                      const userShort = resolveCashierUserId(tx.cashierName, {
                        staff,
                        ownerDisplayName,
                        sessionUsername,
                        sessionName,
                      });
                      const extraCustomer =
                        tx.customerName && tx.customerName !== 'Umum' ? tx.customerName : '';
                      const line2Parts =
                        activeRole !== 'staff'
                          ? [
                              timeText,
                              qtyText,
                              methodShort || 'Belum bayar',
                              userShort,
                              extraCustomer,
                              tx.tableOrRef || '',
                            ].filter(Boolean)
                          : [timeText, qtyText, extraCustomer, tx.tableOrRef || ''].filter(Boolean);

                      const statusShort = tx.voided
                        ? 'Void'
                        : tx.paymentStatus === 'paid'
                        ? 'Lunas'
                        : tx.paymentStatus === 'partial'
                        ? 'DP'
                        : 'Belum';
                      const orderSuffix =
                        !tx.voided && tx.docType === 'order' && tx.orderStatus
                          ? ` · ${tx.orderStatus}`
                          : '';

                      return (
                        <div
                          key={tx.id}
                          className="px-4 py-3 flex items-center justify-between gap-2 hover:bg-[#f4f8f7] transition-colors"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="text-sm font-medium text-[#102120] truncate">
                              {itemTitle}
                            </div>
                            <div className="text-xs text-[#697f7c] tabular-nums truncate">
                              {line2Parts.join(' · ')}
                            </div>
                          </div>

                          {activeRole !== 'staff' ? (
                            <div className="shrink-0 flex items-center gap-1">
                              <div className="text-right tabular-nums space-y-1">
                                <div className="text-sm font-semibold text-[#102120] whitespace-nowrap">
                                  {formatRupiah(tx.summary.grandTotal)}
                                </div>
                                <div
                                  className={`text-xs font-medium whitespace-nowrap ${
                                    tx.voided
                                      ? 'text-rose-700'
                                      : tx.paymentStatus === 'paid'
                                      ? 'text-[#0F766E]'
                                      : 'text-amber-700'
                                  }`}
                                >
                                  {statusShort}
                                  {orderSuffix}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (actionMenu?.tx.id === tx.id) {
                                    setActionMenu(null);
                                    return;
                                  }
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const right = Math.max(12, window.innerWidth - rect.right);
                                  const hasOrders =
                                    !tx.voided &&
                                    tx.docType === 'order' &&
                                    (business.orderStatuses?.length ?? 0) > 0;
                                  const estimatedHeight = (hasOrders ? 88 : 0) + 216;
                                  const spaceBelow = window.innerHeight - rect.bottom - 84;
                                  if (spaceBelow >= estimatedHeight) {
                                    setActionMenu({ tx, right, top: rect.bottom + 4 });
                                  } else {
                                    setActionMenu({ tx, right, bottom: window.innerHeight - rect.top + 4 });
                                  }
                                }}
                                aria-label={`Aksi untuk ${itemTitle}`}
                                aria-expanded={actionMenu?.tx.id === tx.id}
                                className={`inline-flex items-center justify-center min-h-[44px] min-w-[44px] -mr-2 rounded-xl transition-colors ${
                                  actionMenu?.tx.id === tx.id
                                    ? 'bg-[#102120]/8 text-[#102120]'
                                    : 'text-[#556b68] hover:text-[#102120] hover:bg-[#102120]/6'
                                }`}
                              >
                                <MoreVertical className="w-4 h-4" strokeWidth={1.75} />
                              </button>
                            </div>
                          ) : (
                            <div className="shrink-0 flex items-center">
                              {!tx.voided &&
                              tx.docType === 'order' &&
                              business.orderStatuses &&
                              business.orderStatuses.length > 0 ? (
                                <SearchableSelect
                                  value={tx.orderStatus || business.orderStatuses[0]}
                                  onChange={(val) => onUpdateOrderStatus(tx.id, val)}
                                  ariaLabel={`Ubah status order ${itemTitle}`}
                                  wrapperClassName="w-auto"
                                  triggerClassName="h-[36px] min-w-[112px] pl-3 pr-8 rounded-lg"
                                  align="right"
                                  options={business.orderStatuses.map((st) => ({ value: st, label: st }))}
                                />
                              ) : (
                                <span
                                  className={`text-xs font-medium whitespace-nowrap ${
                                    tx.voided ? 'text-rose-700' : 'text-[#0F766E]'
                                  }`}
                                >
                                  {tx.voided ? 'Void' : tx.orderStatus || 'Selesai'}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Mobile Cart Bottom Sheet */}
      <Modal
        open={mobileCartOpen}
        onClose={() => setMobileCartOpen(false)}
        title="Keranjang Belanja"
      >
        {cartPanelContent}
      </Modal>

      {/* Variant Picker Modal */}
      <Modal
        open={!!variantModalItem}
        onClose={() => setVariantModalItem(null)}
        title={variantModalItem?.name || 'Pilih Varian'}
        maxWidth="max-w-sm"
      >
        <div className="space-y-2">
          {(variantModalItem?.variants ?? []).map((v) => {
            const vPrice = variantModalItem
              ? resolveEffectiveUnitPrice(
                  variantModalItem,
                  variantModalItem.minOrder ?? 1,
                  channel,
                  selectedCustomer?.tier || 'retail',
                  v
                )
              : 0;
            const tracksStock =
              variantModalItem?.mode === 'direct' && typeof v.stock === 'number';
            const vLow =
              tracksStock && (v.minStock ?? 0) > 0 && (v.stock ?? 0) <= (v.minStock ?? 0);
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => {
                  if (variantModalItem) pushItemToCart(variantModalItem, v);
                  setVariantModalItem(null);
                }}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-white border border-[#102120]/10 hover:border-[#0F766E] flex items-center justify-between gap-3 transition-colors text-left"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#102120] truncate">{v.name}</div>
                  <div className="flex flex-wrap items-center gap-x-2 text-xs tabular-nums text-[#556b68]">
                    {tracksStock && (
                      <span className={vLow ? 'text-rose-700 font-medium' : ''}>
                        Stok {formatQty(v.stock ?? 0, !!variantModalItem?.allowDecimal)} {variantModalItem?.unit}
                      </span>
                    )}
                    {(v.priceTiers?.length ?? 0) > 0 && (
                      <span>{tracksStock ? '· ' : ''}Grosir tersedia</span>
                    )}
                  </div>
                </div>
                <span className="text-sm font-semibold text-[#0F766E] tabular-nums shrink-0">
                  {formatRupiah(vPrice)}
                </span>
              </button>
            );
          })}
        </div>
      </Modal>

      {/* Checkout Modal — Simple Mode vs Full Mode */}
      <Modal
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        title={isSimpleMode ? 'Bayar' : 'Proses & Pembayaran'}
        subtitle={`Total tagihan: ${formatRupiah(summary.grandTotal)}`}
        maxWidth={isSimpleMode ? 'max-w-md' : 'max-w-lg'}
      >
        {isSimpleMode ? (
          <form onSubmit={submitCheckout} className="space-y-4">
            {(() => {
              const activePay = payments[0] || {
                id: 'simple_pay',
                method: 'Tunai',
                amount: String(summary.grandTotal),
              };
              const isCash = activePay.method === 'Tunai';
              const isQris = activePay.method === 'QRIS';
              const cashPresets = Array.from(
                new Set(
                  [
                    summary.grandTotal,
                    Math.ceil(summary.grandTotal / 10000) * 10000,
                    Math.ceil(summary.grandTotal / 50000) * 50000,
                    Math.ceil(summary.grandTotal / 100000) * 100000,
                  ].filter((v) => v >= summary.grandTotal && v > 0)
                )
              ).slice(0, 4);

              return (
                <>
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-[#556b68]">Metode Pembayaran</div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {PAYMENT_METHODS.map((m) => {
                        const selected = activePay.method === m;
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() =>
                              setPayments([
                                {
                                  id: activePay.id,
                                  method: m,
                                  amount: String(summary.grandTotal),
                                },
                              ])
                            }
                            className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold border transition-colors ${
                              selected
                                ? 'bg-[#0F766E] border-[#0F766E] text-white'
                                : 'bg-white border-[#102120]/12 text-[#102120] hover:bg-[#f4f8f7]'
                            }`}
                          >
                            {m}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {isCash && (
                    <div className="space-y-3">
                      <Field label="Uang Diterima (Rp)">
                        <NumericInput
                          min={0}
                          value={activePay.amount}
                          onValueChange={(_, raw) =>
                            setPayments([{ ...activePay, amount: raw }])
                          }
                          placeholder="Nominal Rp"
                          calcTitle="Uang Diterima (Rp)"
                        />
                      </Field>
                      {cashPresets.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {cashPresets.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() =>
                                setPayments([{ ...activePay, amount: String(preset) }])
                              }
                              className="min-h-[36px] px-3 rounded-lg text-xs font-semibold bg-[#f4f8f7] border border-[#102120]/10 text-[#102120] hover:border-[#0F766E] tabular-nums"
                            >
                              {preset === summary.grandTotal ? 'Uang Pas' : formatRupiah(preset)}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="p-4 rounded-xl inset-surface space-y-1 text-sm tabular-nums">
                        <div className="flex justify-between font-bold text-[#102120]">
                          <span>Total</span>
                          <span>{formatRupiah(summary.grandTotal)}</span>
                        </div>
                        {changeAmount > 0 && (
                          <div className="flex justify-between text-sm font-semibold text-[#0F766E]">
                            <span>Kembalian</span>
                            <span>{formatRupiah(changeAmount)}</span>
                          </div>
                        )}
                        {balanceDuePreview > 0 && (
                          <div className="flex justify-between text-xs font-semibold text-amber-700">
                            <span>Kurang</span>
                            <span>{formatRupiah(balanceDuePreview)}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {isQris && (
                    <InlineQRISCard business={business} amount={summary.grandTotal} />
                  )}

                  {!isCash && !isQris && (
                    <div className="p-4 rounded-xl inset-surface flex items-center justify-between text-sm tabular-nums">
                      <span className="font-medium text-[#556b68]">Total ({activePay.method})</span>
                      <span className="text-lg font-bold text-[#102120]">
                        {formatRupiah(summary.grandTotal)}
                      </span>
                    </div>
                  )}
                </>
              );
            })()}

            {checkDiscountExceedsLimit() && business.managerPinHash && (
              <Field label={`PIN Otorisasi (Diskon > ${maxDiscountPct}%)`}>
                <input
                  type="password"
                  inputMode="numeric"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Masukkan PIN Manager/Owner"
                  className={inputCls}
                />
              </Field>
            )}

            <button
              type="submit"
              disabled={busy || (payments[0]?.method === 'Tunai' && balanceDuePreview > 0)}
              className={`${primaryBtnCls} w-full min-h-[48px]`}
            >
              {busy ? 'Memproses...' : 'Selesai'}
            </button>
          </form>
        ) : (
        <form onSubmit={submitCheckout} className="space-y-4">
          <div className="grid grid-flow-col auto-cols-fr gap-1 p-1 rounded-xl bg-[#102120]/6 h-[44px]">
            <button
              type="button"
              onClick={() => setDocType('sale')}
              className={`h-[36px] rounded-lg text-xs font-medium ${docType === 'sale' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'}`}
            >
              Kasir Cepat
            </button>
            {business.enableOrderStatus && (
              <button
                type="button"
                onClick={() => setDocType('order')}
                className={`h-[36px] rounded-lg text-xs font-medium ${docType === 'order' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'}`}
              >
                Order Status
              </button>
            )}
            {business.enableInvoices && (
              <button
                type="button"
                onClick={() => setDocType('invoice')}
                className={`h-[36px] rounded-lg text-xs font-medium ${docType === 'invoice' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'}`}
              >
                Invoice
              </button>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Diskon Nota">
              <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-2 items-start">
                <select
                  value={settings.notaDiscountType}
                  onChange={(e) =>
                    setSettings((s) => ({ ...s, notaDiscountType: e.target.value as 'percent' | 'fixed' }))
                  }
                  className={selectCls}
                >
                  <option value="percent">%</option>
                  <option value="fixed">Rp</option>
                </select>
                <NumericInput
                  allowDecimal={settings.notaDiscountType === 'percent'}
                  maxDecimals={2}
                  min={0}
                  value={settings.notaDiscountValue}
                  onValueChange={(num) =>
                    setSettings((s) => ({ ...s, notaDiscountValue: num }))
                  }
                  calcTitle={settings.notaDiscountType === 'percent' ? 'Diskon Nota (%)' : 'Diskon Nota (Rp)'}
                />
              </div>
            </Field>
            <Field label={docType === 'invoice' ? 'Jatuh Tempo' : 'Meja / Referensi'}>
              {docType === 'invoice' ? (
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className={`${inputCls} min-w-0`}
                />
              ) : (
                <input
                  type="text"
                  value={tableOrRef}
                  onChange={(e) => setTableOrRef(e.target.value)}
                  placeholder="Meja 4 / Rak A"
                  className={inputCls}
                />
              )}
            </Field>
          </div>

          {docType === 'order' && (
            <Field label="Estimasi Selesai">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={estimatedFinishDate}
                  onChange={(e) => setEstimatedFinishDate(e.target.value)}
                  aria-label="Tanggal estimasi selesai"
                  className={`${inputCls} min-w-0`}
                />
                <input
                  type="time"
                  value={estimatedFinishTime}
                  onChange={(e) => setEstimatedFinishTime(e.target.value)}
                  aria-label="Jam estimasi selesai"
                  className={`${inputCls} min-w-0`}
                />
              </div>
            </Field>
          )}

          {(business.taxEnabled || business.roundingEnabled) && (
            <div
              className={`grid gap-2 py-1 border-y border-[#102120]/8 ${
                business.taxEnabled && business.roundingEnabled ? 'grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {business.taxEnabled && (
                <SwitchRow
                  label={settings.taxLabel}
                  checked={settings.taxEnabled}
                  onChange={(v) => setSettings((s) => ({ ...s, taxEnabled: v }))}
                />
              )}
              {business.roundingEnabled && (
                <SwitchRow
                  label="Pembulatan"
                  checked={settings.roundingEnabled}
                  onChange={(v) => setSettings((s) => ({ ...s, roundingEnabled: v }))}
                />
              )}
            </div>
          )}

          {/* Split Payment */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#102120]">Pembayaran (Mendukung Split Payment)</span>
              <button
                type="button"
                onClick={() =>
                  setPayments((prev) => [
                    ...prev,
                    { id: makeId('pay'), method: 'QRIS', amount: String(Math.max(0, summary.grandTotal - totalEnteredPay)) },
                  ])
                }
                className="text-xs font-medium text-[#0F766E] hover:underline"
              >
                + Tambah Metode
              </button>
            </div>
            {payments.map((p, idx) => {
              const rowAmount = Math.max(0, Math.round(evaluateNumericExpression(p.amount) ?? 0));
              const showQrisBtn = p.method === 'QRIS' && rowAmount > 0 && !!business.qrisStaticPayload;
              return (
                <div key={p.id} className="space-y-2">
                  <div
                    className={
                      payments.length > 1
                        ? 'grid grid-cols-[minmax(0,5fr)_minmax(0,6fr)_44px] gap-2 items-center'
                        : 'grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-2 items-center'
                    }
                  >
                    <select
                      value={p.method}
                      onChange={(e) =>
                        setPayments((arr) => arr.map((x, i) => (i === idx ? { ...x, method: e.target.value } : x)))
                      }
                      className={selectCls}
                    >
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                    <NumericInput
                      min={0}
                      value={p.amount}
                      onValueChange={(_, raw) =>
                        setPayments((arr) => arr.map((x, i) => (i === idx ? { ...x, amount: raw } : x)))
                      }
                      placeholder="Nominal Rp"
                      calcTitle={`Nominal ${p.method} (Rp)`}
                    />
                    {payments.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setPayments((arr) => arr.filter((_, i) => i !== idx))}
                        aria-label="Hapus metode bayar"
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-rose-600 hover:bg-rose-50 rounded-xl"
                      >
                        <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                    )}
                  </div>
                  {showQrisBtn && (
                    <button
                      type="button"
                      onClick={() =>
                        setQrisTarget({
                          amount: rowAmount,
                          title: payments.length > 1 ? `QRIS Split #${idx + 1}` : 'Pembayaran QRIS Dinamis',
                        })
                      }
                      className={`${secondaryBtnCls} w-full justify-center text-[#0F766E]`}
                    >
                      <QrCode className="w-4 h-4" strokeWidth={1.75} />
                      <span>Tampilkan QRIS Dinamis ({formatRupiah(rowAmount)})</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="p-4 rounded-xl inset-surface space-y-1 text-sm tabular-nums">
            <div className="flex justify-between font-bold text-[#102120]">
              <span>Grand Total</span>
              <span>{formatRupiah(summary.grandTotal)}</span>
            </div>
            <div className="flex justify-between text-xs text-[#59706d]">
              <span>Total Dibayar</span>
              <span>{formatRupiah(totalEnteredPay)}</span>
            </div>
            {changeAmount > 0 && (
              <div className="flex justify-between text-sm font-semibold text-[#0F766E]">
                <span>Kembalian</span>
                <span>{formatRupiah(changeAmount)}</span>
              </div>
            )}
            {balanceDuePreview > 0 && (
              <div className="flex justify-between text-sm font-semibold text-amber-700">
                <span>Sisa / Piutang</span>
                <span>{formatRupiah(balanceDuePreview)}</span>
              </div>
            )}
          </div>

          {checkDiscountExceedsLimit() && business.managerPinHash && (
            <Field label={`PIN Otorisasi (Diskon > ${maxDiscountPct}%)`}>
              <input
                type="password"
                inputMode="numeric"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Masukkan PIN Manager/Owner"
                className={inputCls}
              />
            </Field>
          )}

          <Field label="Catatan Transaksi">
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Opsional"
              className={inputCls}
            />
          </Field>

          <button type="submit" disabled={busy} className={`${primaryBtnCls} w-full min-h-[48px]`}>
            {busy ? 'Memproses...' : 'Selesaikan & Terbitkan Dokumen'}
          </button>
        </form>
        )}
      </Modal>

      {/* Installment Payment Modal */}
      <Modal
        open={!!payTx}
        onClose={() => setPayTx(null)}
        title={`Catat Pembayaran — ${payTx?.docNumber || ''}`}
        subtitle={`Sisa tagihan: ${formatRupiah(payTx?.balanceDue ?? 0)}`}
        maxWidth="max-w-sm"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!payTx) return;
            const amt = Math.min(
              payTx.balanceDue,
              Math.max(0, Math.round(evaluateNumericExpression(payAmount) ?? 0))
            );
            if (amt <= 0) return;
            setBusy(true);
            try {
              const cust = customers.find((c) => c.id === payTx.customerId) || null;
              await onAddPayment(
                payTx,
                { id: makeId('pay'), method: payMethod, amount: amt, paidAt: new Date().toISOString() },
                cust
              );
              setPayTx(null);
            } catch (err) {
              onToast(formatFirestoreErrorMessage(err, 'Gagal mencatat pembayaran.'), 'error');
            } finally {
              setBusy(false);
            }
          }}
          className="space-y-4"
        >
          <Field label="Metode Pembayaran">
            <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)} className={selectCls}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Nominal Pembayaran (Rp)">
            <NumericInput
              min={1}
              required
              value={payAmount}
              onValueChange={(_, raw) => setPayAmount(raw)}
              calcTitle="Nominal Pembayaran (Rp)"
            />
          </Field>
          {payMethod === 'QRIS' && (Number(payAmount) || 0) > 0 && business.qrisStaticPayload && (
            <button
              type="button"
              onClick={() =>
                setQrisTarget({
                  amount: Math.min(payTx?.balanceDue ?? 0, Math.max(0, Number(payAmount) || 0)),
                  title: `QRIS Tagihan — ${payTx?.docNumber || ''}`,
                })
              }
              className={`${secondaryBtnCls} w-full justify-center text-[#0F766E]`}
            >
              <QrCode className="w-4 h-4" strokeWidth={1.75} />
              <span>Tampilkan QRIS Dinamis</span>
            </button>
          )}
          <button type="submit" disabled={busy} className={`${primaryBtnCls} w-full`}>
            {busy ? 'Menyimpan...' : 'Simpan Pembayaran'}
          </button>
        </form>
      </Modal>

      {/* Void Full Modal */}
      <Modal
        open={!!voidTx}
        onClose={() => setVoidTx(null)}
        title={`Void Transaksi — ${voidTx?.docNumber || ''}`}
        subtitle="Stok barang otomatis kembali ke katalog."
        maxWidth="max-w-sm"
      >
        <form onSubmit={handleConfirmVoid} className="space-y-4">
          <Field label="Alasan Pembatalan *">
            <input
              type="text"
              required
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Salah input / dibatalkan pelanggan"
              className={inputCls}
            />
          </Field>
          {activeRole === 'cashier' && business.managerPinHash && (
            <Field label="PIN Otorisasi Manager/Owner">
              <input
                type="password"
                inputMode="numeric"
                required
                value={voidPin}
                onChange={(e) => setVoidPin(e.target.value)}
                className={inputCls}
              />
            </Field>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setVoidTx(null)} className={secondaryBtnCls}>
              Batal
            </button>
            <button type="submit" disabled={busy} className={dangerBtnCls}>
              Konfirmasi Void
            </button>
          </div>
        </form>
      </Modal>

      {/* Permanent Delete Transaction Modal (Owner only) */}
      <Modal
        open={!!deleteTx}
        onClose={() => !busy && setDeleteTx(null)}
        title={`Hapus Permanen — ${deleteTx?.docNumber || ''}`}
        subtitle="Tindakan ini tidak dapat dibatalkan."
        maxWidth="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-[#3c524f] leading-relaxed">
            {deleteTx?.voided
              ? 'Transaksi yang sudah di-void ini akan dihapus permanen dari riwayat dan laporan.'
              : 'Transaksi akan dihapus permanen. Stok barang, sisa piutang pelanggan, dan kas shift aktif terkait akan dikembalikan otomatis.'}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setDeleteTx(null)}
              className={secondaryBtnCls}
            >
              Batal
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmDelete}
              className={dangerBtnCls}
            >
              {busy ? 'Menghapus...' : 'Hapus Permanen'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Shift & Kas Kasir Modal */}
      <Modal
        open={shiftModalOpen}
        onClose={() => setShiftModalOpen(false)}
        title={activeShift ? 'Shift Kasir Aktif' : 'Buka Shift Kasir'}
        maxWidth="max-w-md"
      >
        {!activeShift ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await onOpenShift(Math.max(0, Math.round(evaluateNumericExpression(openingCash) ?? 0)));
                setShiftModalOpen(false);
              } catch (err) {
                onToast(formatFirestoreErrorMessage(err, 'Gagal membuka shift kasir.'), 'error');
              }
            }}
            className="space-y-4"
          >
            <Field label="Modal Awal Kas (Rp)">
              <NumericInput
                min={0}
                value={openingCash}
                onValueChange={(_, raw) => setOpeningCash(raw)}
                calcTitle="Modal Awal Kas (Rp)"
              />
            </Field>
            <button type="submit" className={`${primaryBtnCls} w-full`}>
              Buka Shift Sekarang
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="p-4 rounded-xl inset-surface space-y-2 text-sm tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#556b68]">Modal Awal</span>
                <span>{formatRupiah(activeShift.openingCash)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#556b68]">Penjualan Tunai</span>
                <span>{formatRupiah(activeShift.cashSales ?? 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#556b68]">Kas Masuk / Keluar</span>
                <span>
                  +{formatRupiah(activeShift.cashIn ?? 0)} / -{formatRupiah(activeShift.cashOut ?? 0)}
                </span>
              </div>
              <div className="flex justify-between font-bold pt-2 border-t border-[#102120]/10">
                <span>Ekspektasi Kas</span>
                <span>{formatRupiah(activeShift.expectedCash ?? activeShift.openingCash)}</span>
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!cashLogAmount || !cashLogReason.trim()) return;
                try {
                  await onAddCashLog(
                    activeShift,
                    cashLogType,
                    Math.max(0, Math.round(evaluateNumericExpression(cashLogAmount) ?? 0)),
                    cashLogReason.trim()
                  );
                  setCashLogAmount('');
                  setCashLogReason('');
                } catch (err) {
                  onToast(formatFirestoreErrorMessage(err, 'Gagal mencatat arus kas shift.'), 'error');
                }
              }}
              className="space-y-3"
            >
              <div className="text-xs font-semibold text-[#102120]">Catat Kas Masuk / Keluar Kecil</div>
              <div className="grid grid-cols-3 gap-2">
                <select value={cashLogType} onChange={(e) => setCashLogType(e.target.value as 'in' | 'out')} className={selectCls}>
                  <option value="out">Keluar</option>
                  <option value="in">Masuk</option>
                </select>
                <NumericInput
                  min={0}
                  allowEmpty
                  placeholder="Rp"
                  value={cashLogAmount}
                  onValueChange={(_, raw) => setCashLogAmount(raw)}
                  wrapperClassName="col-span-2"
                  calcTitle={cashLogType === 'in' ? 'Kas Masuk (Rp)' : 'Kas Keluar (Rp)'}
                />
              </div>
              <input
                type="text"
                placeholder="Keterangan (beli es, bayar kurir)"
                value={cashLogReason}
                onChange={(e) => setCashLogReason(e.target.value)}
                className={inputCls}
              />
              <button type="submit" className={`${secondaryBtnCls} w-full`}>
                Simpan Arus Kas
              </button>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await onCloseShift(
                    activeShift,
                    Math.max(0, Math.round(evaluateNumericExpression(actualCash) ?? 0))
                  );
                  setActualCash('');
                  setShiftModalOpen(false);
                } catch (err) {
                  onToast(formatFirestoreErrorMessage(err, 'Gagal menutup shift kasir.'), 'error');
                }
              }}
              className="space-y-3 pt-3 border-t border-[#102120]/10"
            >
              <Field label="Uang Fisik di Laci saat Tutup Shift (Rp)">
                <NumericInput
                  min={0}
                  required
                  value={actualCash}
                  onValueChange={(_, raw) => setActualCash(raw)}
                  calcTitle="Uang Fisik di Laci (Rp)"
                />
              </Field>
              <button type="submit" className={`${dangerBtnCls} w-full`}>
                Tutup Shift Kasir
              </button>
            </form>
          </div>
        )}
      </Modal>

      <QRISModal
        open={!!qrisTarget}
        onClose={() => setQrisTarget(null)}
        business={business}
        amount={qrisTarget?.amount ?? 0}
        title={qrisTarget?.title || 'Pembayaran QRIS Dinamis'}
        confirmLabel="Tutup & Dana Sudah Masuk"
        onConfirm={() => {
          onToast('QRIS dikonfirmasi masuk. Lanjutkan simpan transaksi.', 'info');
          setQrisTarget(null);
        }}
      />

      {onUpdateTransaction && (
        <EditTransactionModal
          open={!!editTx}
          tx={editTx}
          business={business}
          items={items}
          customers={customers}
          onClose={() => setEditTx(null)}
          onSave={onUpdateTransaction}
          onToast={onToast}
        />
      )}

      {/* Compact Floating Liquid Glass 3-Dot Action Popover */}
      {actionMenu &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-40"
              aria-hidden="true"
              onClick={() => setActionMenu(null)}
            />
            <div
              role="menu"
              style={{
                position: 'fixed',
                right: actionMenu.right,
                top: actionMenu.top,
                bottom: actionMenu.bottom,
                zIndex: 50,
              }}
              className="liquid-glass-pill rounded-2xl p-1 min-w-[176px] max-w-[232px]"
            >
              {!actionMenu.tx.voided &&
                actionMenu.tx.docType === 'order' &&
                business.orderStatuses &&
                business.orderStatuses.length > 0 && (
                  <div className="px-2 py-2 border-b border-[#102120]/8 space-y-2">
                    <div className="text-[11px] font-medium text-[#556b68]">Status Order</div>
                    <div className="flex flex-wrap gap-1">
                      {business.orderStatuses.map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={async () => {
                            const txId = actionMenu.tx.id;
                            try {
                              await onUpdateOrderStatus(txId, st);
                              setActionMenu((prev) =>
                                prev ? { ...prev, tx: { ...prev.tx, orderStatus: st } } : null
                              );
                            } catch (err) {
                              onToast(formatFirestoreErrorMessage(err, 'Gagal memperbarui status order.'), 'error');
                            }
                          }}
                          className={`min-h-[36px] px-2 rounded-lg text-xs font-medium border transition-colors ${
                            actionMenu.tx.orderStatus === st
                              ? 'bg-[#0F766E] border-[#0F766E] text-white'
                              : 'bg-white/80 border-[#102120]/10 text-[#4f6663] hover:border-[#0F766E]/40'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const tx = actionMenu.tx;
                  setActionMenu(null);
                  onPreviewDoc({
                    docNumber: tx.docNumber,
                    docLabel:
                      tx.docType === 'invoice'
                        ? 'Invoice'
                        : tx.docType === 'order'
                        ? 'Nota Order'
                        : 'Struk Penjualan',
                    createdAt: tx.createdAt,
                    customerName: tx.customerName,
                    customerPhone: tx.customerPhone,
                    customerTaxId: tx.customerTaxId,
                    tableOrRef: tx.tableOrRef,
                    orderStatus: tx.orderStatus,
                    estimatedFinish: tx.estimatedFinish,
                    dueDate: tx.dueDate,
                    lines: tx.lines,
                    settings: tx.settings,
                    summary: tx.summary,
                    payments: tx.payments,
                    paidTotal: tx.paidTotal,
                    balanceDue: tx.balanceDue,
                    notes: tx.notes,
                  });
                }}
                className="w-full min-h-[44px] px-3 rounded-xl text-sm font-medium text-[#102120] flex items-center gap-3 hover:bg-[#102120]/6 transition-colors text-left"
              >
                <Printer className="w-4 h-4 text-[#556b68] shrink-0" strokeWidth={1.75} />
                <span>Struk / PDF</span>
              </button>

              {!actionMenu.tx.voided && actionMenu.tx.balanceDue > 0 && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const tx = actionMenu.tx;
                    setActionMenu(null);
                    setPayTx(tx);
                    setPayAmount(String(tx.balanceDue));
                    setPayMethod('Transfer');
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl text-sm font-medium text-[#0F766E] flex items-center gap-3 hover:bg-[#0F766E]/8 transition-colors text-left"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                  <span>Bayar</span>
                </button>
              )}

              {!actionMenu.tx.voided &&
                onUpdateTransaction &&
                (activeRole === 'owner' || activeRole === 'admin') && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const tx = actionMenu.tx;
                      setActionMenu(null);
                      setEditTx(tx);
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl text-sm font-medium text-[#102120] flex items-center gap-3 hover:bg-[#102120]/6 transition-colors text-left"
                  >
                    <Pencil className="w-4 h-4 text-[#556b68] shrink-0" strokeWidth={1.75} />
                    <span>Edit</span>
                  </button>
                )}

              {((!actionMenu.tx.voided && activeRole !== 'staff') || (activeRole === 'owner' && onDeleteTransaction)) && (
                <div className="my-1 border-t border-[#102120]/8" />
              )}

              {!actionMenu.tx.voided && activeRole !== 'staff' && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const tx = actionMenu.tx;
                    setActionMenu(null);
                    setVoidTx(tx);
                    setVoidReason('');
                    setVoidPin('');
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl text-sm font-medium text-rose-700 flex items-center gap-3 hover:bg-rose-500/10 transition-colors text-left"
                >
                  <Ban className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                  <span>Void</span>
                </button>
              )}

              {activeRole === 'owner' && onDeleteTransaction && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const tx = actionMenu.tx;
                    setActionMenu(null);
                    setDeleteTx(tx);
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl text-sm font-medium text-rose-700 flex items-center gap-3 hover:bg-rose-500/10 transition-colors text-left"
                >
                  <Trash2 className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                  <span>Hapus</span>
                </button>
              )}
            </div>
          </>,
          document.body
        )}

      {/* Quick-add Customer Modal */}
      <Modal
        open={quickCustOpen}
        onClose={() => setQuickCustOpen(false)}
        title="Tambah Pelanggan Baru"
        subtitle="Untuk harga member/grosir dan piutang."
        maxWidth="max-w-sm"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!onSaveCustomer || !quickCustName.trim()) return;
            setSavingQuickCust(true);
            try {
              const newId = await onSaveCustomer({
                name: quickCustName.trim(),
                phone: quickCustPhone.trim(),
                tier: quickCustTier,
                receivableBalance: 0,
              });
              setCustomerId(newId);
              // Reprice cart lines with the newly selected tier immediately
              const nextTier = quickCustTier;
              setLines((prev) =>
                prev.map((line) => {
                  const catalogItem = items.find((i) => i.id === line.itemId);
                  if (!catalogItem) return line;
                  const variantObj = line.variantId
                    ? catalogItem.variants?.find((v) => v.id === line.variantId)
                    : undefined;
                  const nextUnitPrice = resolveEffectiveUnitPrice(
                    catalogItem,
                    line.effectiveQty,
                    channel,
                    nextTier,
                    variantObj
                  );
                  return { ...line, unitPrice: nextUnitPrice };
                })
              );
              setQuickCustOpen(false);
            } catch (err) {
              onToast(formatFirestoreErrorMessage(err, 'Gagal menyimpan pelanggan.'), 'error');
            } finally {
              setSavingQuickCust(false);
            }
          }}
          className="space-y-4"
        >
          <Field label="Nama Pelanggan *">
            <input
              type="text"
              required
              value={quickCustName}
              onChange={(e) => setQuickCustName(e.target.value)}
              placeholder="Misal: Budi Santoso / Warung Maju"
              className={inputCls}
            />
          </Field>
          <Field label="No. HP / WhatsApp (Opsional)">
            <input
              type="text"
              value={quickCustPhone}
              onChange={(e) => setQuickCustPhone(e.target.value)}
              placeholder="0812-xxxx-xxxx"
              className={inputCls}
            />
          </Field>
          <Field label="Kategori Harga">
            <select
              value={quickCustTier}
              onChange={(e) => setQuickCustTier(e.target.value as CustomerTier)}
              className={selectCls}
            >
              <option value="retail">Reguler</option>
              <option value="member">Member (Harga Khusus)</option>
              <option value="wholesale">Grosir / Agen</option>
            </select>
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setQuickCustOpen(false)}
              className={secondaryBtnCls}
            >
              Batal
            </button>
            <button type="submit" disabled={savingQuickCust} className={primaryBtnCls}>
              {savingQuickCust ? 'Menyimpan...' : 'Simpan Pelanggan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Cancel Public Online Order Confirmation Modal */}
      <Modal
        open={!!cancelPublicOrderTarget}
        onClose={() => setCancelPublicOrderTarget(null)}
        title="Batalkan Pesanan?"
        subtitle={
          cancelPublicOrderTarget
            ? `${cancelPublicOrderTarget.orderCode} · ${cancelPublicOrderTarget.customerName}`
            : undefined
        }
        maxWidth="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-[#3c524f]">
            Pesanan akan ditandai dibatalkan dan tidak masuk ke Order &amp; Riwayat. Stok FIFO tidak terpotong.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCancelPublicOrderTarget(null)}
              className={secondaryBtnCls}
            >
              Kembali
            </button>
            <button
              type="button"
              disabled={!cancelPublicOrderTarget || busyPublicOrderId === cancelPublicOrderTarget?.id}
              onClick={async () => {
                if (!cancelPublicOrderTarget || !onCancelPublicOrder) return;
                const target = cancelPublicOrderTarget;
                setBusyPublicOrderId(target.id);
                try {
                  await onCancelPublicOrder(target);
                  setCancelPublicOrderTarget(null);
                } catch (err) {
                  onToast(
                    formatFirestoreErrorMessage(err, 'Gagal membatalkan pesanan online.'),
                    'error'
                  );
                } finally {
                  setBusyPublicOrderId('');
                }
              }}
              className={dangerBtnCls}
            >
              {busyPublicOrderId === cancelPublicOrderTarget?.id ? 'Membatalkan...' : 'Ya, Batalkan'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
