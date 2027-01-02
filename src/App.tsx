import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import {
  BarChart3,
  Briefcase,
  ChevronDown,
  Home,
  LogOut,
  Package,
  Settings,
  ShieldCheck,
  ShoppingCart,
} from 'lucide-react';
import { isPlatformAdminEmail } from './lib/admin';
import { BusinessOnboarding, SignInScreen } from './components/AuthOnboarding';
import { DocumentModal, type PrintableDocument } from './components/DocumentModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { Toast } from './components/UI';
import { activeBackend } from './lib/backend';
import {
  adjustFifoStockToTarget,
  appendFifoBatch,
  applyFifoSaleToItems,
  calculateBilling,
  consumeFifoBatches,
  defaultBillingSettingsFromBusiness,
  reconcileFifoEditToItems,
  restoreFifoSaleToItems,
  roundQty,
} from './lib/calculator';
import { formatDocNumber, makeId } from './lib/crypto';
import { auth, formatFirestoreErrorMessage, testConnection } from './lib/firebase';
import type { SampleSeedTemplate } from './lib/sampleData';
import {
  deriveDefaultBusinessCode,
  isStaffSyntheticEmail,
  isValidBusinessCode,
  normalizeBusinessCode,
} from './lib/staffAuth';
import {
  buildPublicProductPayload,
  buildPublicStorefrontDoc,
  type BusinessBundle,
} from './lib/store';
import { buildTesterDataset } from './lib/testerData';
import { normalizeWhatsAppNumber } from './lib/whatsapp';
import {
  readStoredEnum,
  readStoredString,
  VIEW_STATE_KEYS,
  writeStoredValue,
} from './lib/viewState';
import {
  APP_BRAND,
  type AppTab,
  type BillingLine,
  type Business,
  type CatalogItem,
  type Customer,
  type Expense,
  type InventoryMovement,
  type PaymentEntry,
  type PaymentStatus,
  type PublicOrder,
  type PurchaseLine,
  type Quotation,
  type Shift,
  type StaffMember,
  type StaffMembership,
  type StaffRole,
  type StockCostBatch,
  type Supplier,
  type SupplierPurchase,
  type Transaction,
} from './types/models';
import { AdminView } from './views/AdminView';
import { BusinessView, type BusinessSubTab } from './views/BusinessView';
import { CatalogView } from './views/CatalogView';
import { HomeView } from './views/HomeView';
import { POSView } from './views/POSView';
import { PublicCatalogView } from './views/PublicCatalogView';
import { ReportsView } from './views/ReportsView';
import { SettingsView } from './views/SettingsView';

const NAV_ITEMS: { id: AppTab; label: string; icon: typeof Home }[] = [
  { id: 'home', label: 'Beranda', icon: Home },
  { id: 'pos', label: 'Kasir', icon: ShoppingCart },
  { id: 'catalog', label: 'Katalog', icon: Package },
  { id: 'reports', label: 'Laporan', icon: BarChart3 },
  { id: 'business', label: 'Bisnis', icon: Briefcase },
];

const EMPTY_BUNDLE: BusinessBundle = {
  items: [],
  customers: [],
  suppliers: [],
  quotations: [],
  transactions: [],
  movements: [],
  purchases: [],
  expenses: [],
  shifts: [],
  staff: [],
  publicOrders: [],
};

const ALL_APP_TABS: readonly AppTab[] = [
  'home',
  'pos',
  'catalog',
  'reports',
  'business',
  'settings',
  'admin',
];

const BUSINESS_SUB_TABS: readonly BusinessSubTab[] = [
  'contacts',
  'expenses',
  'shifts',
  'simulation',
];

function MainApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [staffMembership, setStaffMembership] = useState<StaffMembership | null>(null);
  const [isTesterMode, setIsTesterMode] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [testerBundles, setTesterBundles] = useState<Record<string, BusinessBundle>>({});
  const [activeBusinessId, setActiveBusinessId] = useState<string>('');
  const [dataLoading, setDataLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const [items, setItems] = useState<CatalogItem[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [purchases, setPurchases] = useState<SupplierPurchase[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [publicOrders, setPublicOrders] = useState<PublicOrder[]>([]);

  const [tab, setTab] = useState<AppTab>(() =>
    readStoredEnum<AppTab>(VIEW_STATE_KEYS.lastTab, ALL_APP_TABS, 'home')
  );
  const [businessSubTab, setBusinessSubTab] = useState<BusinessSubTab>(() =>
    readStoredEnum<BusinessSubTab>(
      VIEW_STATE_KEYS.businessSubTab,
      BUSINESS_SUB_TABS,
      'contacts'
    )
  );
  const [businessSubTabTick, setBusinessSubTabTick] = useState(0);
  const [activeRole, setActiveRole] = useState<StaffRole>('owner');
  const [previewDoc, setPreviewDoc] = useState<PrintableDocument | null>(null);
  const [previewPublicCatalog, setPreviewPublicCatalog] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' | 'info' } | null>(null);
  const loadedBundleKeyRef = useRef('');
  const [loadedBundleKey, setLoadedBundleKey] = useState('');

  useEffect(() => {
    writeStoredValue(VIEW_STATE_KEYS.lastTab, tab);
  }, [tab]);

  useEffect(() => {
    writeStoredValue(VIEW_STATE_KEYS.businessSubTab, businessSubTab);
  }, [businessSubTab]);

  useEffect(() => {
    if (activeBusinessId) {
      writeStoredValue(VIEW_STATE_KEYS.lastBusinessId, activeBusinessId);
    }
  }, [activeBusinessId]);

  const openBusinessSimulation = useCallback(() => {
    setBusinessSubTab('simulation');
    setBusinessSubTabTick((n) => n + 1);
    setTab('business');
  }, []);

  const showToast = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'success') => {
    setToast({ message, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3200);
  }, []);

  const applyBundle = useCallback((bundle: BusinessBundle) => {
    setItems(bundle.items);
    setCustomers(bundle.customers);
    setSuppliers(bundle.suppliers);
    setQuotations(bundle.quotations);
    setTransactions(bundle.transactions);
    setMovements(bundle.movements);
    setPurchases(bundle.purchases);
    setExpenses(bundle.expenses);
    setShifts(bundle.shifts);
    setStaff(bundle.staff);
    setPublicOrders(bundle.publicOrders || []);
  }, []);

  const updateTesterBundle = useCallback(
    (bizId: string, updater: (prev: BusinessBundle) => BusinessBundle) => {
      setTesterBundles((prevMap) => {
        const current = prevMap[bizId] || EMPTY_BUNDLE;
        const next = updater(current);
        if (bizId === activeBusinessId) {
          applyBundle(next);
        }
        return { ...prevMap, [bizId]: next };
      });
    },
    [activeBusinessId, applyBundle]
  );

  useEffect(() => {
    testConnection();
    getRedirectResult(auth).catch((err) => {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code && code !== 'auth/popup-closed-by-user') {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        if (code === 'auth/unauthorized-domain') {
          setAuthError(
            `Domain "${host}" belum diizinkan di Firebase Authorized domains (${code}).`
          );
        } else {
          setAuthError(`Login redirect gagal (${code}).`);
        }
      }
    });
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setAuthReady(true);
      if (!u) {
        if (!isTesterMode) {
          setStaffMembership(null);
          setBusinesses([]);
          setActiveBusinessId('');
          setActiveRole('owner');
          loadedBundleKeyRef.current = '';
          setLoadedBundleKey('');
        }
        return;
      }
      setIsTesterMode(false);
      setDataLoading(true);
      try {
        if (isStaffSyntheticEmail(u.email)) {
          const membership = await activeBackend.getStaffMembership(u.uid);
          if (!membership || !membership.active) {
            setStaffMembership(null);
            setBusinesses([]);
            setActiveBusinessId('');
            setAuthError('Akun tim ini belum aktif atau sudah dinonaktifkan Pemilik usaha.');
            await activeBackend.signOut();
            return;
          }
          const biz = await activeBackend.fetchBusinessById(membership.businessId);
          if (!biz) {
            setStaffMembership(null);
            setBusinesses([]);
            setActiveBusinessId('');
            setAuthError('Usaha untuk akun tim ini tidak ditemukan.');
            await activeBackend.signOut();
            return;
          }
          setStaffMembership(membership);
          setBusinesses([biz]);
          setActiveBusinessId(biz.id);
          setActiveRole(membership.role);
          return;
        }

        setStaffMembership(null);
        setActiveRole('owner');
        const profile = await activeBackend.ensureUserProfile(u);
        const list = await activeBackend.fetchBusinesses(u.uid);
        setBusinesses(list);
        if (list.length > 0) {
          const storedBizId = readStoredString(VIEW_STATE_KEYS.lastBusinessId);
          const preferred =
            profile?.activeBusinessId && list.some((b) => b.id === profile.activeBusinessId)
              ? profile.activeBusinessId
              : storedBizId && list.some((b) => b.id === storedBizId)
                ? storedBizId
                : list[0].id;
          setActiveBusinessId(preferred);
        }
      } catch (err) {
        showToast(formatFirestoreErrorMessage(err, 'Gagal memuat profil usaha.'), 'error');
      } finally {
        setDataLoading(false);
      }
    });
    return unsub;
  }, [showToast, isTesterMode]);

  const activeBusiness = useMemo(
    () => businesses.find((b) => b.id === activeBusinessId) || null,
    [businesses, activeBusinessId]
  );
  const activeBusinessOwnerId = activeBusiness?.ownerId || '';

  const reloadBundle = useCallback(
    async (ownerId: string, bizId: string, role: StaffRole): Promise<BusinessBundle | null> => {
      if (!ownerId || !bizId) return null;
      const key = `${ownerId}:${bizId}`;
      const isInitialForBiz = loadedBundleKeyRef.current !== key;
      if (isInitialForBiz) {
        setDataLoading(true);
      }
      try {
        const bundle = await activeBackend.fetchBusinessBundle(ownerId, bizId, role);
        applyBundle(bundle);
        loadedBundleKeyRef.current = key;
        setLoadedBundleKey(key);
        return bundle;
      } finally {
        if (isInitialForBiz) {
          setDataLoading(false);
        }
      }
    },
    [applyBundle]
  );

  const syncPublicItemsIfEnabled = useCallback(
    async (biz: Business, bundleItems: CatalogItem[], itemIds: (string | undefined)[]) => {
      if (!biz.publicCatalogEnabled || itemIds.length === 0) return;
      const idSet = new Set(itemIds.filter((id): id is string => Boolean(id)));
      if (idSet.size === 0) return;
      const touched = bundleItems.filter((it) => idSet.has(it.id));
      if (touched.length > 0) {
        await activeBackend.syncPublicProductsAvailability(biz, touched);
      }
    },
    []
  );

  useEffect(() => {
    if (!activeBusinessId) return;
    if (isTesterMode) {
      const testerKey = `tester_local_uid:${activeBusinessId}`;
      applyBundle(testerBundles[activeBusinessId] || EMPTY_BUNDLE);
      loadedBundleKeyRef.current = testerKey;
      setLoadedBundleKey(testerKey);
      return;
    }
    const ownerId = staffMembership?.ownerId || activeBusinessOwnerId;
    if (!ownerId) return;
    const queryRole: StaffRole = staffMembership ? staffMembership.role : 'owner';
    reloadBundle(ownerId, activeBusinessId, queryRole);
  }, [
    activeBusinessId,
    activeBusinessOwnerId,
    isTesterMode,
    staffMembership,
    reloadBundle,
    applyBundle,
    testerBundles,
  ]);

  const activeShift = useMemo(
    () => shifts.find((s) => s.status === 'open') || null,
    [shifts]
  );

  const isStaffSession = !!staffMembership;
  const isOwnerSession = isTesterMode || !isStaffSession;
  const effectiveRole: StaffRole = staffMembership ? staffMembership.role : activeRole;
  const isAdmin = !isTesterMode && !isStaffSession && isPlatformAdminEmail(user?.email);

  const canViewHpp = isStaffSession
    ? Boolean(staffMembership?.canViewHpp)
    : effectiveRole === 'owner' || effectiveRole === 'admin';
  const maxDiscountPct = isStaffSession
    ? Number(staffMembership?.maxDiscountPercent ?? 0)
    : effectiveRole === 'cashier'
      ? 10
      : 100;
  const effectiveUid = isTesterMode
    ? 'tester_local_uid'
    : staffMembership?.ownerId || activeBusinessOwnerId || user?.uid || '';
  const queryRoleForBundle: StaffRole = staffMembership ? staffMembership.role : 'owner';
  const actorName = isTesterMode
    ? 'Tester Owner'
    : staffMembership
      ? staffMembership.name
      : user?.displayName || 'Owner';
  const txActorLabel = isTesterMode
    ? 'owner'
    : staffMembership
      ? staffMembership.username || staffMembership.name
      : 'owner';

  const visibleNavItems = useMemo(() => {
    if (effectiveRole === 'staff') {
      return NAV_ITEMS.filter((n) => n.id === 'pos');
    }
    if (effectiveRole === 'cashier') {
      return NAV_ITEMS.filter((n) => n.id === 'home' || n.id === 'pos' || n.id === 'catalog');
    }
    return NAV_ITEMS;
  }, [effectiveRole]);

  const mobileNavItems = useMemo(() => {
    if (visibleNavItems.length === 5) return visibleNavItems;
    return [
      ...visibleNavItems,
      { id: 'settings' as AppTab, label: 'Akun', icon: Settings },
    ];
  }, [visibleNavItems]);

  const expectedBundleKey = activeBusiness
    ? `${isTesterMode ? 'tester_local_uid' : staffMembership?.ownerId || activeBusiness.ownerId}:${activeBusiness.id}`
    : '';

  useEffect(() => {
    if (!authReady || (!user && !isTesterMode) || dataLoading) return;
    if (tab === 'settings' || (tab === 'admin' && isAdmin)) return;
    if (!visibleNavItems.some((n) => n.id === tab)) {
      setTab(visibleNavItems[0]?.id || 'pos');
    }
  }, [authReady, user, isTesterMode, dataLoading, tab, visibleNavItems, isAdmin]);

  const handleEnterTesterMode = () => {
    const dataset = buildTesterDataset();
    setIsTesterMode(true);
    setStaffMembership(null);
    setBusinesses(dataset.businesses);
    setTesterBundles(dataset.bundles);
    const firstId = dataset.businesses[0].id;
    const testerKey = `tester_local_uid:${firstId}`;
    loadedBundleKeyRef.current = testerKey;
    setLoadedBundleKey(testerKey);
    setActiveBusinessId(firstId);
    applyBundle(dataset.bundles[firstId]);
    setActiveRole('owner');
    setTab('home');
    showToast('Mode Tester aktif — 4 usaha & transaksi uji siap dicoba.');
  };

  const handleExitSession = async () => {
    loadedBundleKeyRef.current = '';
    setLoadedBundleKey('');
    if (isTesterMode) {
      setIsTesterMode(false);
      setBusinesses([]);
      setTesterBundles({});
      setActiveBusinessId('');
      applyBundle(EMPTY_BUNDLE);
      setTab('home');
      showToast('Keluar dari Mode Tester.', 'info');
      return;
    }
    setStaffMembership(null);
    setActiveRole('owner');
    setTab('home');
    await activeBackend.signOut();
  };

  const handleSignIn = async () => {
    setAuthBusy(true);
    setAuthError('');
    try {
      await activeBackend.signInOwnerPopup();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `Domain "${host}" belum diizinkan di Firebase Console > Authentication > Settings > Authorized domains.`
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Jendela login diblokir browser. Izinkan pop-up atau gunakan mode tanpa pop-up di bawah.');
      } else if (code === 'auth/popup-closed-by-user') {
        setAuthError('Koneksi ke jendela login terputus sebelum selesai (auth/popup-closed-by-user).');
      } else if (code === 'auth/cancelled-popup-request') {
        setAuthError('Permintaan login sebelumnya masih terbuka atau dibatalkan (auth/cancelled-popup-request).');
      } else if (code === 'auth/operation-not-allowed') {
        setAuthError('Login Google belum diaktifkan di Firebase Authentication.');
      } else if (code === 'auth/network-request-failed') {
        setAuthError('Koneksi bermasalah saat menghubungi Google. Coba periksa internet dan ulangi.');
      } else {
        setAuthError(
          code
            ? `Tidak dapat masuk dengan Google saat ini (${code}).`
            : 'Tidak dapat masuk dengan Google saat ini.'
        );
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignInRedirect = async () => {
    setAuthBusy(true);
    setAuthError('');
    try {
      await activeBackend.signInOwnerRedirect();
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      setAuthError(
        code
          ? `Tidak dapat memulai login tanpa pop-up (${code}).`
          : 'Tidak dapat memulai login tanpa pop-up.'
      );
      setAuthBusy(false);
    }
  };

  const handleStaffSignIn = async (businessCode: string, username: string, password: string) => {
    setAuthBusy(true);
    setAuthError('');
    try {
      await activeBackend.signInStaff({ businessCode, username, password });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal masuk sebagai tim.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSwitchBusiness = async (bizId: string) => {
    setActiveBusinessId(bizId);
    if (!isTesterMode && !isStaffSession && user) {
      await activeBackend.setUserActiveBusiness(user.uid, bizId);
    }
    showToast('Usaha aktif diperbarui.', 'info');
  };

  const handleCreateBlankBusiness = async (
    name: string,
    category: string,
    taxEnabled = false,
    taxLabel = 'PPN',
    taxRate = 11,
    businessCode?: string
  ) => {
    if (!effectiveUid) return;
    setBusy(true);
    try {
      const cleanCode = businessCode ? normalizeBusinessCode(businessCode) : '';
      const validCode = isValidBusinessCode(cleanCode) ? cleanCode : undefined;
      const payload = {
        name,
        category,
        ...(validCode ? { businessCode: validCode } : {}),
        timezone: 'Asia/Jakarta' as const,
        taxEnabled,
        taxLabel,
        taxRate,
        taxMode: 'exclusive' as const,
        serviceEnabled: false,
        serviceLabel: 'Biaya Layanan',
        serviceRate: 0,
        serviceTaxable: false,
        pphEnabled: false,
        pphLabel: 'PPh 23',
        pphRate: 2,
        roundingEnabled: false,
        roundingStep: 100,
        allowStackDiscount: true,
        enableOrderStatus: true,
        enableInvoices: true,
        enableShifts: true,
        enablePassThrough: false,
        orderStatuses: ['Masuk', 'Diproses', 'Siap Ambil', 'Selesai'],
        prefixSale: 'SL',
        prefixOrder: 'ORD',
        prefixInvoice: 'INV',
        prefixQuotation: 'QUO',
        nextSequence: 1,
      };
      if (isTesterMode) {
        const testerId = makeId('biz');
        const biz: Business = {
          id: testerId,
          ownerId: effectiveUid,
          ...payload,
          businessCode: validCode || deriveDefaultBusinessCode(name, testerId),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        setBusinesses((prev) => [...prev, biz]);
        setTesterBundles((prev) => ({ ...prev, [biz.id]: EMPTY_BUNDLE }));
        setActiveBusinessId(biz.id);
        setTab('catalog');
        showToast(`Usaha "${biz.name}" ditambahkan ke Mode Tester.`);
        return;
      }
      const biz = await activeBackend.createBusiness(effectiveUid, payload);
      setBusinesses((prev) => [...prev, biz]);
      setActiveBusinessId(biz.id);
      await activeBackend.setUserActiveBusiness(effectiveUid, biz.id);
      setTab('catalog');
      showToast(`Usaha "${biz.name}" berhasil dibuat.`);
    } finally {
      setBusy(false);
    }
  };

  const handleLoadTemplate = async (
    tpl: SampleSeedTemplate,
    customName?: string,
    customCategory?: string,
    customBusinessCode?: string
  ) => {
    if (!effectiveUid) return;
    setBusy(true);
    try {
      const cleanCode = customBusinessCode ? normalizeBusinessCode(customBusinessCode) : '';
      const validCode = isValidBusinessCode(cleanCode) ? cleanCode : undefined;
      const overrides = {
        name: customName?.trim() || tpl.business.name,
        category: customCategory?.trim() || tpl.business.category,
        ...(validCode ? { businessCode: validCode } : {}),
      };
      if (isTesterMode) {
        const now = new Date().toISOString();
        const testerId = makeId('biz');
        const biz: Business = {
          id: testerId,
          ownerId: effectiveUid,
          ...tpl.business,
          ...overrides,
          businessCode: validCode || deriveDefaultBusinessCode(overrides.name, testerId),
          createdAt: now,
          updatedAt: now,
        };
        const bundle: BusinessBundle = {
          items: tpl.items.map((it) => ({ ...it, id: makeId('itm'), businessId: biz.id, ownerId: effectiveUid, createdAt: now, updatedAt: now })),
          customers: tpl.customers.map((c) => ({ ...c, id: makeId('cst'), businessId: biz.id, ownerId: effectiveUid, createdAt: now, updatedAt: now })),
          suppliers: tpl.suppliers.map((s) => ({ ...s, id: makeId('sup'), businessId: biz.id, ownerId: effectiveUid, createdAt: now, updatedAt: now })),
          quotations: [],
          transactions: [],
          movements: [],
          purchases: [],
          expenses: [],
          shifts: [],
          staff: [{ id: makeId('stf'), businessId: biz.id, ownerId: effectiveUid, name: 'Tester Owner', role: 'owner', maxDiscountPercent: 100, canViewHpp: true, active: true, createdAt: now, updatedAt: now }],
          publicOrders: [],
        };
        setBusinesses((prev) => [...prev, biz]);
        setTesterBundles((prev) => ({ ...prev, [biz.id]: bundle }));
        setActiveBusinessId(biz.id);
        setTab('pos');
        showToast(`Usaha "${biz.name}" siap dicoba.`);
        return;
      }
      const biz = await activeBackend.seedSampleBusiness(effectiveUid, tpl, overrides);
      setBusinesses((prev) => [...prev, biz]);
      setActiveBusinessId(biz.id);
      await activeBackend.setUserActiveBusiness(effectiveUid, biz.id);
      await reloadBundle(effectiveUid, biz.id, queryRoleForBundle);
      setTab('pos');
      showToast(`Usaha "${biz.name}" siap dicoba.`);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteBusiness = async (bizId: string) => {
    const target = businesses.find((b) => b.id === bizId);
    const remaining = businesses.filter((b) => b.id !== bizId);
    const nextId = remaining[0]?.id || '';
    if (isTesterMode) {
      setBusinesses(remaining);
      setTesterBundles((prev) => {
        const next = { ...prev };
        delete next[bizId];
        return next;
      });
      setActiveBusinessId(nextId);
      if (!nextId) {
        applyBundle(EMPTY_BUNDLE);
      } else {
        applyBundle(testerBundles[nextId] || EMPTY_BUNDLE);
      }
      setTab('home');
      showToast(`Usaha "${target?.name || ''}" dihapus.`, 'info');
      return;
    }
    if (!user || isStaffSession) return;
    await activeBackend.deleteBusiness(user.uid, bizId);
    setBusinesses(remaining);
    setActiveBusinessId(nextId);
    await activeBackend.setUserActiveBusiness(user.uid, nextId);
    if (!nextId) {
      applyBundle(EMPTY_BUNDLE);
    }
    setTab('home');
    showToast(`Usaha "${target?.name || ''}" berhasil dihapus.`, 'info');
  };

  const refreshBusinesses = async () => {
    if (isTesterMode || !user) return;
    if (isStaffSession && activeBusinessId) {
      const biz = await activeBackend.fetchBusinessById(activeBusinessId);
      if (biz) setBusinesses([biz]);
      return;
    }
    const list = await activeBackend.fetchBusinesses(user.uid);
    setBusinesses(list);
  };

  if (!authReady) {
    return (
      <div className="min-h-dvh flex items-center justify-center p-6">
        <div className="text-sm font-medium text-[#556b68]">Memuat {APP_BRAND}...</div>
      </div>
    );
  }

  if (!user && !isTesterMode) {
    return (
      <>
        <OfflineIndicator />
        <SignInScreen
          onSignIn={handleSignIn}
          onSignInRedirect={handleSignInRedirect}
          onStaffSignIn={handleStaffSignIn}
          loading={authBusy}
          error={authError}
        />
      </>
    );
  }

  if (businesses.length === 0 && !dataLoading && !(isAdmin && tab === 'admin')) {
    return (
      <>
        <OfflineIndicator />
        <BusinessOnboarding
          onCreateBlank={handleCreateBlankBusiness}
          onLoadTemplate={handleLoadTemplate}
          onOpenAdmin={isAdmin ? () => setTab('admin') : undefined}
          busy={busy}
        />
        {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
      </>
    );
  }

  if (previewPublicCatalog && activeBusiness) {
    return (
      <>
        <PublicCatalogView
          previewData={{
            storefront: buildPublicStorefrontDoc(activeBusiness),
            products: items
              .filter((it) => it.active)
              .map((it) => buildPublicProductPayload(it, effectiveUid, activeBusiness.id)),
            onSubmitPreviewOrder: async (params) => {
              if (isTesterMode) {
                const orderId = makeId('ord');
                const now = new Date().toISOString();
                const subtotal = Math.max(
                  0,
                  Math.round(
                    params.lines.reduce(
                      (sum, l) => sum + (Number(l.unitPrice) || 0) * (Number(l.effectiveQty) || 0),
                      0
                    )
                  )
                );
                const newOrder: PublicOrder = {
                  id: orderId,
                  businessId: activeBusiness.id,
                  ownerId: effectiveUid,
                  storeSlug: params.storefront.businessCode,
                  orderCode: `WEB-${orderId.slice(-5).toUpperCase()}`,
                  customerName: params.customerName.trim(),
                  customerPhone: params.customerPhone.trim(),
                  customerAddress:
                    params.fulfillment === 'delivery' ? params.customerAddress?.trim() : undefined,
                  fulfillment: params.fulfillment,
                  notes: params.notes?.trim() || undefined,
                  lines: params.lines,
                  subtotal,
                  estimatedTotal: subtotal,
                  status: 'pending',
                  createdAt: now,
                  updatedAt: now,
                };
                updateTesterBundle(activeBusiness.id, (prev) => ({
                  ...prev,
                  publicOrders: [newOrder, ...(prev.publicOrders || [])],
                }));
                showToast(`Pesanan uji ${newOrder.orderCode} masuk ke Antrean Pesanan Online.`);
                return newOrder;
              }
              const created = await activeBackend.submitPublicOrder(params);
              await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
              showToast(`Pesanan uji ${created.orderCode} masuk ke Antrean Pesanan Online.`);
              return created;
            },
          }}
          onExitPreview={() => setPreviewPublicCatalog(false)}
        />
        {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
      </>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col lg:flex-row">
      <OfflineIndicator />

      {/* Desktop / Tablet Landscape Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-dvh p-4 no-print">
        <div className="glass-bar rounded-3xl flex flex-col h-full p-3 justify-between">
          <div className="space-y-4">
            <div className="flex items-center gap-2 px-2 py-1 min-w-0">
              <img src="/icon.svg" alt={APP_BRAND} className="w-8 h-8 rounded-lg shadow-xs shrink-0" />
              {businesses.length > 1 ? (
                <div className="relative flex-1 min-w-0 flex items-center gap-1 group">
                  <span className="text-base font-bold tracking-tight text-[#102120] truncate">
                    {activeBusiness?.name || APP_BRAND}
                  </span>
                  <ChevronDown
                    className="w-4 h-4 text-[#556b68] group-hover:text-[#0F766E] shrink-0 transition-colors"
                    strokeWidth={2}
                  />
                  <select
                    value={activeBusinessId}
                    onChange={(e) => handleSwitchBusiness(e.target.value)}
                    aria-label="Pilih usaha aktif"
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer border-0 bg-transparent"
                  >
                    {businesses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <span className="text-lg font-bold tracking-tight text-[#102120] truncate">{APP_BRAND}</span>
              )}
            </div>

            <nav className="space-y-1">
              {visibleNavItems.map(({ id, label, icon: Icon }) => {
                const active = tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    className={`w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[#0F766E] text-white shadow-xs'
                        : 'text-[#455b58] hover:bg-[#102120]/5 hover:text-[#102120]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="space-y-2 pt-3 border-t border-[#102120]/8">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setTab('settings')}
                className={`w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors ${
                  tab === 'settings'
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'text-[#455b58] hover:bg-[#102120]/5 hover:text-[#102120]'
                }`}
              >
                <Settings className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                <span>{isOwnerSession ? 'Pengaturan' : 'Akun & Sesi'}</span>
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setTab('admin')}
                  className={`w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors ${
                    tab === 'admin'
                      ? 'bg-[#0F766E] text-white shadow-xs'
                      : 'text-[#455b58] hover:bg-[#102120]/5 hover:text-[#102120]'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                  <span>Admin</span>
                </button>
              )}
              {isStaffSession && (
                <button
                  type="button"
                  onClick={handleExitSession}
                  className="w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium text-rose-700 hover:bg-rose-50 transition-colors"
                >
                  <LogOut className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                  <span>Keluar</span>
                </button>
              )}
            </div>
            <PWAInstallButton compact />
            {activeBusiness && (
              <div className="px-2">
                <div className="text-xs font-semibold text-[#102120] truncate">
                  {isTesterMode ? 'Mode Tester (Lokal)' : activeBusiness.name}
                </div>
                <div className="text-[11px] text-[#556b68] truncate">
                  {isStaffSession && staffMembership ? `${staffMembership.name} (@${staffMembership.username}) · ` : ''}
                  Role: {effectiveRole}
                </div>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main content area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Glossy Liquid Glass Header for Mobile / Tablet Portrait */}
        <header className="lg:hidden sticky top-0 z-30 px-4 sm:px-6 pt-safe pointer-events-none no-print">
          <div className="pt-2 compact-landscape-py flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1 flex items-center">
              <div className="liquid-glass-pill rounded-full h-[44px] p-1 pr-3 inline-flex items-center gap-2 min-w-0 max-w-full pointer-events-auto">
                <img src="/icon.svg" alt={APP_BRAND} className="w-[36px] h-[36px] rounded-full shrink-0" />
                {businesses.length > 1 ? (
                  <div className="relative inline-flex items-center gap-1 min-w-0 max-w-full group">
                    <span className="text-sm font-bold tracking-tight text-[#102120] truncate">
                      {activeBusiness?.name || APP_BRAND}
                    </span>
                    <ChevronDown
                      className="w-4 h-4 text-[#556b68] group-hover:text-[#0F766E] shrink-0 transition-colors"
                      strokeWidth={2}
                    />
                    <select
                      value={activeBusinessId}
                      onChange={(e) => handleSwitchBusiness(e.target.value)}
                      aria-label="Pilih usaha aktif"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer border-0 bg-transparent"
                    >
                      {businesses.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <span className="text-sm font-bold tracking-tight text-[#102120] truncate">
                    {activeBusiness?.name || APP_BRAND}
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 pointer-events-auto">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setTab('admin')}
                  aria-label="Halaman Admin"
                  title="Halaman Admin"
                  className={`min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center transition-colors ${
                    tab === 'admin'
                      ? 'bg-[#0F766E] text-white shadow-md'
                      : 'liquid-glass-btn text-[#102120] hover:text-[#0F766E]'
                  }`}
                >
                  <ShieldCheck className="w-5 h-5" strokeWidth={1.75} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setTab('settings')}
                aria-label="Pengaturan"
                title="Pengaturan"
                className={`min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center transition-colors ${
                  tab === 'settings'
                    ? 'bg-[#0F766E] text-white shadow-md'
                    : 'liquid-glass-btn text-[#102120] hover:text-[#0F766E]'
                }`}
              >
                <Settings className="w-5 h-5" strokeWidth={1.75} />
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-7xl mx-auto pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))] lg:px-8 py-4 sm:py-6 pb-28 lg:pb-8">
          {isTesterMode && (
            <div className="mb-4 px-4 py-3 rounded-xl inset-surface flex flex-wrap items-center justify-between gap-2 text-xs text-[#3c524f]">
              <span>
                Mode Tester — data uji tersimpan lokal di browser.
              </span>
              <button
                type="button"
                onClick={handleExitSession}
                className="font-semibold text-[#0F766E] underline hover:text-[#0D625C] whitespace-nowrap"
              >
                Keluar / Login Google
              </button>
            </div>
          )}

          {isOwnerSession && activeRole !== 'owner' && (
            <div className="mb-4 px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
              <span>
                Simulasi tampilan aktif: <span className="font-semibold">{activeRole === 'admin' ? 'Admin' : activeRole === 'cashier' ? 'Kasir' : activeRole === 'staff' ? 'Staf' : 'Owner'}</span>
                {activeRole === 'cashier' && ' (tanpa HPP, maks diskon 10%)'}
                {activeRole === 'staff' && ' (khusus daftar order Kasir)'}
                {activeRole === 'admin' && ' (kelola katalog, HPP & laporan)'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setActiveRole('owner');
                  showToast('Kembali ke tampilan Owner.', 'info');
                }}
                className="font-semibold text-amber-900 underline whitespace-nowrap min-h-[36px] flex items-center"
              >
                Kembali ke Owner
              </button>
            </div>
          )}

          {tab === 'admin' && isAdmin ? (
            <AdminView
              adminEmail={user?.email || ''}
              onToast={showToast}
            />
          ) : !activeBusiness || (expectedBundleKey !== '' && loadedBundleKey !== expectedBundleKey) ? (
            <div className="py-20 text-center text-sm text-[#59706d]">Menyiapkan ruang kerja...</div>
          ) : tab === 'home' ? (
            <HomeView
              business={activeBusiness}
              items={items}
              transactions={transactions}
              quotations={quotations}
              expenses={expenses}
              activeShift={activeShift}
              canViewHpp={canViewHpp}
              onNavigate={setTab}
              onOpenSimulation={openBusinessSimulation}
            />
          ) : tab === 'catalog' ? (
            <CatalogView
              business={activeBusiness}
              items={items}
              suppliers={suppliers}
              canViewHpp={canViewHpp}
              canManageCatalog={effectiveRole === 'owner' || effectiveRole === 'admin'}
              onSaveSupplier={async (payload) => {
                if (isTesterMode) {
                  const id = makeId('sup');
                  const now = new Date().toISOString();
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    suppliers: [{ ...payload, id, businessId: activeBusiness.id, ownerId: effectiveUid, createdAt: now, updatedAt: now }, ...prev.suppliers],
                  }));
                  showToast('Supplier disimpan.');
                  return id;
                }
                const id = await activeBackend.saveSupplier(effectiveUid, activeBusiness.id, payload);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast('Supplier disimpan.');
                return id;
              }}
              onSaveItem={async (payload, existingId) => {
                if (isTesterMode) {
                  const now = new Date().toISOString();
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    items: existingId
                      ? prev.items.map((x) => (x.id === existingId ? { ...x, ...payload, updatedAt: now } : x))
                      : [{ ...payload, id: makeId('itm'), businessId: activeBusiness.id, ownerId: effectiveUid, createdAt: now, updatedAt: now }, ...prev.items],
                  }));
                  showToast(existingId ? 'Item diperbarui.' : 'Item baru ditambahkan.');
                  return;
                }
                const savedId = await activeBackend.saveCatalogItem(effectiveUid, activeBusiness.id, payload, existingId);
                const bundle = await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                const savedItem = bundle?.items.find((x) => x.id === savedId);
                if (savedItem && activeBusiness.publicCatalogEnabled) {
                  await activeBackend.syncPublicProductItem(activeBusiness, savedItem);
                }
                showToast(existingId ? 'Item diperbarui.' : 'Item baru ditambahkan.');
              }}
              onDeleteItem={async (id) => {
                if (isTesterMode) {
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    items: prev.items.filter((x) => x.id !== id),
                  }));
                  showToast('Item dihapus.', 'info');
                  return;
                }
                await activeBackend.deleteCatalogItem(activeBusiness.id, id);
                if (activeBusiness.publicCatalogEnabled) {
                  await activeBackend.deletePublicProductItem(activeBusiness, id);
                }
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast('Item dihapus.', 'info');
              }}
              onAdjustStock={async (params) => {
                if (isTesterMode) {
                  const targetVar =
                    params.variantId && Array.isArray(params.item.variants)
                      ? params.item.variants.find((v) => v.id === params.variantId) || null
                      : null;
                  const currentStock = targetVar
                    ? Number(targetVar.stock ?? 0)
                    : Number(params.item.stock ?? 0);
                  const currentHpp = targetVar
                    ? Number(typeof targetVar.hpp === 'number' ? targetVar.hpp : params.item.hpp + (targetVar.hppDelta || 0))
                    : Number(params.item.hpp ?? 0);
                  const currentBatches = targetVar ? targetVar.costBatches : params.item.costBatches;
                  const currentLastPurchaseCost = targetVar
                    ? targetVar.lastPurchaseCost
                    : params.item.lastPurchaseCost;

                  const now = new Date().toISOString();
                  const restockQty = params.type === 'restock' ? Math.max(0, params.qtyInput) : 0;
                  const restockCost = params.type === 'restock'
                    ? Math.max(0, Math.round(params.unitCost ?? currentHpp))
                    : currentHpp;
                  const estimatedRestockTotal = params.type === 'restock' ? Math.round(restockQty * restockCost) : 0;
                  const shouldCreatePurchase =
                    params.type === 'restock' &&
                    (estimatedRestockTotal > 0 || (params.purchasePayment && params.purchasePayment.paymentStatus !== 'paid'));
                  const purchaseNumber = shouldCreatePurchase
                    ? (params.purchasePayment?.purchaseNumber?.trim() || `PB-${makeId('n').slice(-6).toUpperCase()}`)
                    : undefined;

                  let qtyDelta = 0;
                  let newStock = currentStock;
                  let newAvgHpp = currentHpp;
                  let totalCost = 0;
                  let effectiveUnitCost = Math.max(0, Math.round(params.unitCost ?? currentHpp));
                  let nextBatches: StockCostBatch[] = [];
                  let nextLastPurchaseCost: number | undefined;
                  let nextPreviousPurchaseCost: number | undefined;

                  if (params.type === 'restock') {
                    qtyDelta = restockQty;
                    const fifoRes = appendFifoBatch({
                      batches: currentBatches,
                      currentStock,
                      currentHpp,
                      incomingQty: restockQty,
                      unitCost: restockCost,
                      batchId: makeId('bat'),
                      receivedAt: now,
                      supplierId: params.supplierId,
                      supplierName: params.supplierName,
                      referenceDoc: purchaseNumber,
                      manualHpp: params.item.manualHpp,
                      previousLastPurchaseCost: currentLastPurchaseCost,
                    });
                    newStock = fifoRes.nextStock;
                    newAvgHpp = fifoRes.nextActiveHpp;
                    nextBatches = fifoRes.nextBatches;
                    nextLastPurchaseCost = fifoRes.lastPurchaseCost;
                    nextPreviousPurchaseCost = fifoRes.previousPurchaseCost;
                    totalCost = Math.round(restockQty * restockCost);
                    effectiveUnitCost = restockCost;
                  } else if (params.type === 'waste') {
                    const qty = Math.max(0, params.qtyInput);
                    qtyDelta = -qty;
                    const fifoRes = consumeFifoBatches({
                      batches: currentBatches,
                      currentStock,
                      fallbackHpp: currentHpp,
                      qtyNeeded: qty,
                      manualHpp: params.item.manualHpp,
                    });
                    newStock = fifoRes.nextStock;
                    newAvgHpp = fifoRes.nextActiveHpp;
                    nextBatches = fifoRes.nextBatches;
                    totalCost = fifoRes.totalCost;
                    effectiveUnitCost = qty > 0 ? fifoRes.weightedUnitHpp : currentHpp;
                  } else {
                    newStock = Math.max(0, roundQty(params.qtyInput));
                    qtyDelta = roundQty(newStock - currentStock);
                    const fifoRes = adjustFifoStockToTarget({
                      batches: currentBatches,
                      currentStock,
                      currentHpp,
                      targetStock: newStock,
                      manualHpp: params.item.manualHpp,
                    });
                    newStock = fifoRes.nextStock;
                    newAvgHpp = fifoRes.nextActiveHpp;
                    nextBatches = fifoRes.nextBatches;
                    totalCost = fifoRes.consumedCost;
                    effectiveUnitCost =
                      Math.abs(qtyDelta) > 0 ? Math.round(totalCost / Math.abs(qtyDelta)) : currentHpp;
                  }

                  const displayName = targetVar ? `${params.item.name} (${targetVar.name})` : params.item.name;
                  let newPurchase: SupplierPurchase | null = null;
                  if (shouldCreatePurchase && purchaseNumber) {
                    const reqStatus = params.purchasePayment?.paymentStatus || 'paid';
                    const method = params.purchasePayment?.paymentMethod || 'Tunai';
                    let paymentStatus: PaymentStatus = 'paid';
                    let paidTotal = totalCost;
                    let balanceDue = 0;
                    let payments: PaymentEntry[] = totalCost > 0 ? [{ id: makeId('ppay'), method, amount: totalCost, paidAt: now }] : [];
                    let dueDate: string | undefined;
                    if (reqStatus === 'partial') {
                      const dp = Math.min(totalCost, Math.max(0, Math.round(Number(params.purchasePayment?.paidAmount) || 0)));
                      if (dp <= 0) {
                        paymentStatus = 'unpaid';
                        paidTotal = 0;
                        balanceDue = totalCost;
                        payments = [];
                        dueDate = params.purchasePayment?.dueDate;
                      } else if (dp < totalCost) {
                        paymentStatus = 'partial';
                        paidTotal = dp;
                        balanceDue = totalCost - dp;
                        payments = [{ id: makeId('ppay'), method, amount: dp, paidAt: now, note: 'DP' }];
                        dueDate = params.purchasePayment?.dueDate;
                      }
                    } else if (reqStatus === 'unpaid') {
                      paymentStatus = 'unpaid';
                      paidTotal = 0;
                      balanceDue = totalCost;
                      payments = [];
                      dueDate = params.purchasePayment?.dueDate;
                    }
                    newPurchase = {
                      id: makeId('pur'),
                      businessId: activeBusiness.id,
                      ownerId: effectiveUid,
                      purchaseNumber,
                      supplierId: params.supplierId,
                      supplierName: params.supplierName,
                      lines: [
                        {
                          itemId: params.item.id,
                          ...(targetVar ? { variantId: targetVar.id } : {}),
                          itemName: displayName,
                          qty: qtyDelta,
                          unit: params.item.unit,
                          unitCost: effectiveUnitCost,
                          totalCost,
                        },
                      ],
                      totalAmount: totalCost,
                      paidTotal,
                      balanceDue,
                      paymentStatus,
                      payments,
                      dueDate,
                      notes: params.notes,
                      createdBy: actorName,
                      createdAt: now,
                      updatedAt: now,
                    };
                  }
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    items: prev.items.map((x) => {
                      if (x.id !== params.item.id) return x;
                      if (targetVar && Array.isArray(x.variants)) {
                        const nextVariants = x.variants.map((v) =>
                          v.id === targetVar.id
                            ? {
                                ...v,
                                stock: newStock,
                                hpp: newAvgHpp,
                                hppDelta: Math.round(newAvgHpp - (x.hpp || 0)),
                                costBatches: nextBatches,
                                ...(params.type === 'restock'
                                  ? {
                                      lastPurchaseCost: nextLastPurchaseCost,
                                      ...(nextPreviousPurchaseCost !== undefined
                                        ? { previousPurchaseCost: nextPreviousPurchaseCost }
                                        : {}),
                                    }
                                  : {}),
                              }
                            : v
                        );
                        const sumStock = roundQty(
                          nextVariants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0)
                        );
                        return { ...x, variants: nextVariants, stock: sumStock, updatedAt: now };
                      }
                      return {
                        ...x,
                        stock: newStock,
                        hpp: newAvgHpp,
                        costBatches: nextBatches,
                        ...(params.type === 'restock'
                          ? {
                              lastPurchaseCost: nextLastPurchaseCost,
                              previousPurchaseCost: nextPreviousPurchaseCost,
                            }
                          : {}),
                        updatedAt: now,
                      };
                    }),
                    movements: [
                      {
                        id: makeId('mov'),
                        businessId: activeBusiness.id,
                        ownerId: effectiveUid,
                        itemId: params.item.id,
                        itemName: displayName,
                        type: params.type,
                        qtyDelta,
                        unit: params.item.unit,
                        unitCost: effectiveUnitCost,
                        totalCost,
                        newAvgHpp,
                        newStock,
                        supplierId: params.supplierId,
                        supplierName: params.supplierName,
                        referenceDoc: purchaseNumber,
                        notes: params.notes,
                        createdBy: actorName,
                        createdAt: now,
                      },
                      ...prev.movements,
                    ],
                    purchases: newPurchase ? [newPurchase, ...prev.purchases] : prev.purchases,
                  }));
                  showToast(`Stok diperbarui (${newStock} ${params.item.unit}).`);
                  return;
                }
                const res = await activeBackend.recordInventoryAdjustment({
                  uid: effectiveUid,
                  businessId: activeBusiness.id,
                  ...params,
                  createdBy: actorName,
                });
                const bundle = await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                if (bundle) {
                  await syncPublicItemsIfEnabled(activeBusiness, bundle.items, [params.item.id]);
                }
                showToast(`Stok diperbarui (${res.newStock} ${params.item.unit}).`);
              }}
              onReceivePurchase={async (params) => {
                if (isTesterMode) {
                  const now = new Date().toISOString();
                  const purchaseNumber =
                    params.purchasePayment.purchaseNumber?.trim() || `PB-${makeId('n').slice(-6).toUpperCase()}`;
                  const itemState = new Map<
                    string,
                    {
                      stock: number;
                      hpp: number;
                      costBatches?: StockCostBatch[];
                      lastPurchaseCost?: number;
                      previousPurchaseCost?: number;
                      variants?: CatalogItem['variants'];
                    }
                  >();
                  const purchaseLines: PurchaseLine[] = [];
                  const newMovements: InventoryMovement[] = [];
                  let grandTotal = 0;

                  for (const row of params.lines) {
                    const qty = Math.max(0, roundQty(row.qty));
                    if (qty <= 0) continue;
                    const cost = Math.max(0, Math.round(row.unitCost));
                    const lineTotal = Math.round(qty * cost);
                    grandTotal += lineTotal;

                    const st = itemState.get(row.item.id) || {
                      stock: Number(row.item.stock ?? 0),
                      hpp: Number(row.item.hpp ?? 0),
                      costBatches: Array.isArray(row.item.costBatches)
                        ? row.item.costBatches.map((b) => ({ ...b }))
                        : undefined,
                      lastPurchaseCost: row.item.lastPurchaseCost,
                      previousPurchaseCost: row.item.previousPurchaseCost,
                      variants: Array.isArray(row.item.variants)
                        ? row.item.variants.map((v) => ({
                            ...v,
                            costBatches: Array.isArray(v.costBatches)
                              ? v.costBatches.map((b) => ({ ...b }))
                              : undefined,
                          }))
                        : undefined,
                    };
                    const targetVar =
                      row.variantId && st.variants
                        ? st.variants.find((v) => v.id === row.variantId) || null
                        : null;
                    const currentStock = targetVar ? Number(targetVar.stock ?? 0) : st.stock;
                    const currentHpp = targetVar
                      ? Number(typeof targetVar.hpp === 'number' ? targetVar.hpp : st.hpp + (targetVar.hppDelta || 0))
                      : st.hpp;
                    const fifoRes = appendFifoBatch({
                      batches: targetVar ? targetVar.costBatches : st.costBatches,
                      currentStock,
                      currentHpp,
                      incomingQty: qty,
                      unitCost: cost,
                      batchId: makeId('bat'),
                      receivedAt: now,
                      supplierId: params.supplierId,
                      supplierName: params.supplierName,
                      referenceDoc: purchaseNumber,
                      manualHpp: row.item.manualHpp,
                      previousLastPurchaseCost: targetVar ? targetVar.lastPurchaseCost : st.lastPurchaseCost,
                    });
                    const newStock = fifoRes.nextStock;
                    const newAvgHpp = fifoRes.nextActiveHpp;

                    if (targetVar && st.variants) {
                      targetVar.stock = newStock;
                      targetVar.hpp = newAvgHpp;
                      targetVar.hppDelta = Math.round(newAvgHpp - (st.hpp || 0));
                      targetVar.costBatches = fifoRes.nextBatches;
                      targetVar.lastPurchaseCost = fifoRes.lastPurchaseCost;
                      if (fifoRes.previousPurchaseCost !== undefined) {
                        targetVar.previousPurchaseCost = fifoRes.previousPurchaseCost;
                      }
                      st.stock = roundQty(
                        st.variants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0)
                      );
                    } else {
                      st.stock = newStock;
                      st.hpp = newAvgHpp;
                      st.costBatches = fifoRes.nextBatches;
                      st.lastPurchaseCost = fifoRes.lastPurchaseCost;
                      st.previousPurchaseCost = fifoRes.previousPurchaseCost;
                    }
                    itemState.set(row.item.id, st);

                    const displayName = targetVar ? `${row.item.name} (${targetVar.name})` : row.item.name;
                    purchaseLines.push({
                      itemId: row.item.id,
                      ...(targetVar ? { variantId: targetVar.id } : {}),
                      itemName: displayName,
                      qty,
                      unit: row.item.unit,
                      unitCost: cost,
                      totalCost: lineTotal,
                    });
                    newMovements.push({
                      id: makeId('mov'),
                      businessId: activeBusiness.id,
                      ownerId: effectiveUid,
                      itemId: row.item.id,
                      itemName: displayName,
                      type: 'restock',
                      qtyDelta: qty,
                      unit: row.item.unit,
                      unitCost: cost,
                      totalCost: lineTotal,
                      newAvgHpp,
                      newStock,
                      supplierId: params.supplierId,
                      supplierName: params.supplierName,
                      referenceDoc: purchaseNumber,
                      notes: params.notes,
                      createdBy: actorName,
                      createdAt: now,
                    });
                  }

                  const reqStatus = params.purchasePayment.paymentStatus;
                  const method = params.purchasePayment.paymentMethod || 'Tunai';
                  let paymentStatus: PaymentStatus = 'paid';
                  let paidTotal = grandTotal;
                  let balanceDue = 0;
                  let payments: PaymentEntry[] =
                    grandTotal > 0 ? [{ id: makeId('ppay'), method, amount: grandTotal, paidAt: now }] : [];
                  let dueDate: string | undefined;
                  if (grandTotal > 0 && reqStatus === 'partial') {
                    const dp = Math.min(grandTotal, Math.max(0, Math.round(Number(params.purchasePayment.paidAmount) || 0)));
                    if (dp <= 0) {
                      paymentStatus = 'unpaid';
                      paidTotal = 0;
                      balanceDue = grandTotal;
                      payments = [];
                      dueDate = params.purchasePayment.dueDate;
                    } else if (dp < grandTotal) {
                      paymentStatus = 'partial';
                      paidTotal = dp;
                      balanceDue = grandTotal - dp;
                      payments = [{ id: makeId('ppay'), method, amount: dp, paidAt: now, note: 'DP' }];
                      dueDate = params.purchasePayment.dueDate;
                    }
                  } else if (grandTotal > 0 && reqStatus === 'unpaid') {
                    paymentStatus = 'unpaid';
                    paidTotal = 0;
                    balanceDue = grandTotal;
                    payments = [];
                    dueDate = params.purchasePayment.dueDate;
                  }

                  const newPurchase: SupplierPurchase = {
                    id: makeId('pur'),
                    businessId: activeBusiness.id,
                    ownerId: effectiveUid,
                    purchaseNumber,
                    supplierId: params.supplierId,
                    supplierName: params.supplierName,
                    lines: purchaseLines,
                    totalAmount: grandTotal,
                    paidTotal,
                    balanceDue,
                    paymentStatus,
                    payments,
                    dueDate,
                    notes: params.notes,
                    createdBy: actorName,
                    createdAt: now,
                    updatedAt: now,
                  };

                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    items: prev.items.map((x) => {
                      const st = itemState.get(x.id);
                      if (!st) return x;
                      return st.variants
                        ? { ...x, variants: st.variants, stock: st.stock, updatedAt: now }
                        : {
                            ...x,
                            stock: st.stock,
                            hpp: st.hpp,
                            costBatches: st.costBatches,
                            lastPurchaseCost: st.lastPurchaseCost,
                            previousPurchaseCost: st.previousPurchaseCost,
                            updatedAt: now,
                          };
                    }),
                    movements: [...newMovements, ...prev.movements],
                    purchases: [newPurchase, ...prev.purchases],
                  }));
                  showToast(`Penerimaan stok dicatat (${purchaseNumber}).`);
                  return;
                }
                const res = await activeBackend.receiveSupplierPurchaseAtomic({
                  uid: effectiveUid,
                  businessId: activeBusiness.id,
                  ...params,
                  createdBy: actorName,
                });
                const bundle = await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                if (bundle) {
                  await syncPublicItemsIfEnabled(
                    activeBusiness,
                    bundle.items,
                    params.lines.map((l) => l.item.id)
                  );
                }
                showToast(`Penerimaan stok dicatat (${res.purchaseNumber}).`);
              }}
            />
          ) : tab === 'reports' ? (
            <ReportsView
              key={activeBusiness.id}
              business={activeBusiness}
              items={items}
              customers={customers}
              suppliers={suppliers}
              transactions={transactions}
              movements={movements}
              purchases={purchases}
              expenses={expenses}
              shifts={shifts}
              staff={staff}
              canViewHpp={canViewHpp}
              onToast={showToast}
            />
          ) : tab === 'pos' ? (
            <POSView
              key={activeBusiness.id}
              business={activeBusiness}
              items={items}
              customers={customers}
              transactions={transactions}
              publicOrders={publicOrders}
              activeShift={activeShift}
              activeRole={effectiveRole}
              maxDiscountPct={maxDiscountPct}
              staff={staff}
              ownerDisplayName={user?.displayName || ''}
              sessionUsername={staffMembership?.username || ''}
              sessionName={staffMembership?.name || ''}
              onSaveCustomer={async (payload) => {
                if (isTesterMode) {
                  const id = makeId('cst');
                  const now = new Date().toISOString();
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    customers: [{ ...payload, id, businessId: activeBusiness.id, ownerId: effectiveUid, createdAt: now, updatedAt: now }, ...prev.customers],
                  }));
                  showToast('Pelanggan disimpan.');
                  return id;
                }
                const id = await activeBackend.saveCustomer(effectiveUid, activeBusiness.id, payload);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast('Pelanggan disimpan.');
                return id;
              }}
              onCreateTransaction={async ({ payload, customer }) => {
                const payloadWithActor = { ...payload, cashierName: txActorLabel };
                if (isTesterMode) {
                  const id = makeId('trx');
                  const now = new Date().toISOString();
                  setBusinesses((prev) =>
                    prev.map((b) => (b.id === activeBusiness.id ? { ...b, nextSequence: (b.nextSequence ?? 1) + 1 } : b))
                  );
                  updateTesterBundle(activeBusiness.id, (prev) => {
                    const fifoSale = applyFifoSaleToItems(prev.items, payloadWithActor.lines);
                    const finalSummary = calculateBilling(
                      fifoSale.updatedLines,
                      payloadWithActor.charges,
                      payloadWithActor.settings
                    );
                    const touchedMap = new Map(fifoSale.touchedItems.map((it) => [it.id, it]));
                    const nextItems = prev.items.map((it) => touchedMap.get(it.id) || it);
                    const saleMovements: InventoryMovement[] = fifoSale.movements.map((mov) => ({
                      id: makeId('mov'),
                      businessId: activeBusiness.id,
                      ownerId: effectiveUid,
                      itemId: mov.itemId,
                      itemName: mov.itemName,
                      type: 'sale',
                      qtyDelta: -mov.qty,
                      unit: mov.unit,
                      unitCost: mov.unitCost,
                      totalCost: mov.totalCost,
                      newAvgHpp: mov.newActiveHpp,
                      newStock: mov.newStock,
                      referenceDoc: payloadWithActor.docNumber,
                      createdBy: actorName,
                      createdAt: now,
                    }));
                    const nextCustomers = customer && payloadWithActor.balanceDue > 0
                      ? prev.customers.map((c) => (c.id === customer.id ? { ...c, receivableBalance: Math.round((c.receivableBalance || 0) + payloadWithActor.balanceDue) } : c))
                      : prev.customers;
                    const cashPaid = payloadWithActor.payments
                      .filter((p) => p.method.toLowerCase().includes('tunai') || p.method.toLowerCase().includes('cash'))
                      .reduce((s, p) => s + p.amount, 0);
                    const nextShifts = prev.shifts.map((s) => {
                      if (s.status !== 'open') return s;
                      const nextCashSales = Math.round((s.cashSales ?? 0) + cashPaid);
                      const nextRounding = Math.round((s.roundingDiff ?? 0) + (finalSummary.roundingDiff ?? 0));
                      return {
                        ...s,
                        cashSales: nextCashSales,
                        roundingDiff: nextRounding,
                        expectedCash: Math.round(s.openingCash + nextCashSales + (s.cashIn ?? 0) - (s.cashOut ?? 0)),
                      };
                    });
                    return {
                      ...prev,
                      items: nextItems,
                      movements: [...saleMovements, ...prev.movements],
                      customers: nextCustomers,
                      shifts: nextShifts,
                      transactions: [
                        {
                          ...payloadWithActor,
                          lines: fifoSale.updatedLines,
                          summary: finalSummary,
                          id,
                          businessId: activeBusiness.id,
                          ownerId: effectiveUid,
                          createdAt: now,
                          updatedAt: now,
                        },
                        ...prev.transactions,
                      ],
                    };
                  });
                  showToast(`Transaksi ${payloadWithActor.docNumber} tersimpan.`);
                  return id;
                }
                const id = await activeBackend.createTransactionAtomic({
                  uid: effectiveUid,
                  business: activeBusiness,
                  payload: payloadWithActor,
                  catalogItems: items,
                  customer,
                  activeShift,
                });
                await refreshBusinesses();
                const bundle = await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                if (bundle) {
                  await syncPublicItemsIfEnabled(
                    activeBusiness,
                    bundle.items,
                    payloadWithActor.lines.map((l) => l.itemId)
                  );
                }
                showToast(`Transaksi ${payloadWithActor.docNumber} tersimpan.`);
                return id;
              }}
              onConfirmPublicOrder={async (order) => {
                const normOrderPhone = normalizeWhatsAppNumber(order.customerPhone);
                const matchedCust = normOrderPhone
                  ? customers.find((c) => normalizeWhatsAppNumber(c.phone) === normOrderPhone) || null
                  : null;

                if (isTesterMode) {
                  const txId = makeId('trx');
                  const now = new Date().toISOString();
                  const docNumber = formatDocNumber(
                    activeBusiness.prefixOrder || 'ORD',
                    activeBusiness.nextSequence ?? 1
                  );
                  const mappedLines: BillingLine[] = order.lines.map((ol) => {
                    const cat = items.find((c) => c.id === ol.itemId);
                    const matchedVar =
                      ol.variantId && Array.isArray(cat?.variants)
                        ? cat.variants.find((v) => v.id === ol.variantId)
                        : undefined;
                    const baseHpp = matchedVar
                      ? typeof matchedVar.hpp === 'number'
                        ? matchedVar.hpp
                        : (cat?.hpp || 0) + (matchedVar.hppDelta || 0)
                      : cat?.hpp || 0;
                    return {
                      id: makeId('lin'),
                      itemId: ol.itemId,
                      name: ol.name,
                      mode: ol.mode,
                      unit: ol.unit,
                      qty: ol.qty,
                      minOrder: ol.minOrder || 1,
                      effectiveQty: ol.effectiveQty,
                      variantId: ol.variantId,
                      variantName: ol.variantName,
                      unitPrice: ol.unitPrice,
                      unitHpp: Math.max(0, Math.round(baseHpp)),
                      discountType: 'percent',
                      discountValue: 0,
                      taxable: ol.taxable,
                      discountable: ol.discountable,
                      pphApplicable: cat?.pphApplicable ?? false,
                      isPassThrough: ol.isPassThrough,
                      notes: ol.notes,
                    };
                  });
                  const billingSettings = {
                    ...defaultBillingSettingsFromBusiness(activeBusiness),
                    notaDiscountType: 'percent' as const,
                    notaDiscountValue: 0,
                  };
                  setBusinesses((prev) =>
                    prev.map((b) =>
                      b.id === activeBusiness.id
                        ? { ...b, nextSequence: (b.nextSequence ?? 1) + 1 }
                        : b
                    )
                  );
                  updateTesterBundle(activeBusiness.id, (prev) => {
                    const fifoSale = applyFifoSaleToItems(prev.items, mappedLines);
                    const finalSummary = calculateBilling(fifoSale.updatedLines, [], billingSettings);
                    const touchedMap = new Map(fifoSale.touchedItems.map((it) => [it.id, it]));
                    const nextItems = prev.items.map((it) => touchedMap.get(it.id) || it);
                    const saleMovements: InventoryMovement[] = fifoSale.movements.map((mov) => ({
                      id: makeId('mov'),
                      businessId: activeBusiness.id,
                      ownerId: effectiveUid,
                      itemId: mov.itemId,
                      itemName: mov.itemName,
                      type: 'sale',
                      qtyDelta: -mov.qty,
                      unit: mov.unit,
                      unitCost: mov.unitCost,
                      totalCost: mov.totalCost,
                      newAvgHpp: mov.newActiveHpp,
                      newStock: mov.newStock,
                      referenceDoc: docNumber,
                      notes: `Pesanan Online ${order.orderCode}`,
                      createdBy: actorName,
                      createdAt: now,
                    }));
                    const fulfillmentLabel =
                      order.fulfillment === 'delivery'
                        ? `Diantar: ${order.customerAddress || '-'}`
                        : 'Ambil di Toko';
                    const combinedNotes = [
                      `Katalog Online ${order.orderCode}`,
                      fulfillmentLabel,
                      order.notes?.trim() ? `Catatan: ${order.notes.trim()}` : '',
                    ]
                      .filter(Boolean)
                      .join(' | ');
                    const nextCustomers =
                      matchedCust && finalSummary.grandTotal > 0
                        ? prev.customers.map((c) =>
                            c.id === matchedCust.id
                              ? {
                                  ...c,
                                  receivableBalance: Math.round(
                                    (c.receivableBalance || 0) + finalSummary.grandTotal
                                  ),
                                }
                              : c
                          )
                        : prev.customers;
                    return {
                      ...prev,
                      items: nextItems,
                      movements: [...saleMovements, ...prev.movements],
                      customers: nextCustomers,
                      transactions: [
                        {
                          id: txId,
                          businessId: activeBusiness.id,
                          ownerId: effectiveUid,
                          docNumber,
                          docType: 'order',
                          channel: 'online',
                          customerId: matchedCust?.id,
                          customerName: order.customerName,
                          customerPhone: order.customerPhone,
                          tableOrRef: order.orderCode,
                          orderStatus: activeBusiness.orderStatuses?.[0] || 'Masuk',
                          lines: fifoSale.updatedLines,
                          charges: [],
                          settings: billingSettings,
                          summary: finalSummary,
                          payments: [],
                          paidTotal: 0,
                          balanceDue: Math.round(finalSummary.grandTotal),
                          paymentStatus: finalSummary.grandTotal <= 0 ? 'paid' : 'unpaid',
                          notes: combinedNotes,
                          shiftId: activeShift?.status === 'open' ? activeShift.id : undefined,
                          cashierName: txActorLabel,
                          voided: false,
                          createdAt: now,
                          updatedAt: now,
                        },
                        ...prev.transactions,
                      ],
                      publicOrders: (prev.publicOrders || []).map((o) =>
                        o.id === order.id
                          ? { ...o, status: 'confirmed', convertedTransactionId: txId, updatedAt: now }
                          : o
                      ),
                    };
                  });
                  showToast(`Pesanan ${order.orderCode} dikonfirmasi & masuk ke Order & Riwayat.`);
                  return txId;
                }

                const txId = await activeBackend.confirmPublicOrderAtomic({
                  uid: effectiveUid,
                  business: activeBusiness,
                  order,
                  catalogItems: items,
                  cashierName: txActorLabel,
                  activeShift,
                  customer: matchedCust,
                });
                await refreshBusinesses();
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast(`Pesanan ${order.orderCode} dikonfirmasi & masuk ke Order & Riwayat.`);
                return txId;
              }}
              onCancelPublicOrder={async (order) => {
                if (isTesterMode) {
                  const now = new Date().toISOString();
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    publicOrders: (prev.publicOrders || []).map((o) =>
                      o.id === order.id ? { ...o, status: 'cancelled', updatedAt: now } : o
                    ),
                  }));
                  showToast(`Pesanan ${order.orderCode} dibatalkan. Stok tidak berubah.`, 'info');
                  return;
                }
                await activeBackend.cancelPublicOrder(activeBusiness.id, order.id);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast(`Pesanan ${order.orderCode} dibatalkan. Stok tidak berubah.`, 'info');
              }}
              onUpdateOrderStatus={async (txId, orderStatus) => {
                if (isTesterMode) {
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    transactions: prev.transactions.map((t) => (t.id === txId ? { ...t, orderStatus } : t)),
                  }));
                  showToast(`Status order: ${orderStatus}.`);
                  return;
                }
                await activeBackend.updateTransactionOrderStatus(activeBusiness.id, txId, { orderStatus });
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast(`Status order: ${orderStatus}.`);
              }}
              onAddPayment={async (tx, payment: PaymentEntry, customer) => {
                if (isTesterMode) {
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    transactions: prev.transactions.map((t) => {
                      if (t.id !== tx.id) return t;
                      const payments = [...t.payments, payment];
                      const paidTotal = Math.round(payments.reduce((s, p) => s + p.amount, 0));
                      const balanceDue = Math.max(0, Math.round(t.summary.grandTotal - paidTotal));
                      return { ...t, payments, paidTotal, balanceDue, paymentStatus: balanceDue <= 0 ? 'paid' : 'partial' };
                    }),
                    customers: customer
                      ? prev.customers.map((c) => (c.id === customer.id ? { ...c, receivableBalance: Math.max(0, c.receivableBalance - payment.amount) } : c))
                      : prev.customers,
                  }));
                  showToast('Pembayaran berhasil dicatat.');
                  return;
                }
                await activeBackend.addTransactionPayment({ businessId: activeBusiness.id, tx, payment, customer });
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast('Pembayaran berhasil dicatat.');
              }}
              onVoidTransaction={async (tx, reason, customer) => {
                if (isTesterMode) {
                  const now = new Date().toISOString();
                  updateTesterBundle(activeBusiness.id, (prev) => {
                    const restored = restoreFifoSaleToItems(prev.items, tx.lines);
                    const touchedMap = new Map(restored.touchedItems.map((it) => [it.id, it]));
                    const voidMovements: InventoryMovement[] = restored.movements.map((mov) => ({
                      id: makeId('mov'),
                      businessId: activeBusiness.id,
                      ownerId: effectiveUid,
                      itemId: mov.itemId,
                      itemName: mov.itemName,
                      type: 'void_return',
                      qtyDelta: mov.qty,
                      unit: mov.unit,
                      unitCost: mov.unitCost,
                      totalCost: mov.totalCost,
                      newAvgHpp: mov.newActiveHpp,
                      newStock: mov.newStock,
                      referenceDoc: tx.docNumber,
                      notes: reason,
                      createdBy: actorName,
                      createdAt: now,
                    }));
                    return {
                      ...prev,
                      transactions: prev.transactions.map((t) =>
                        t.id === tx.id ? { ...t, voided: true, voidReason: reason, voidedBy: actorName, voidedAt: now, orderStatus: 'Dibatalkan' } : t
                      ),
                      items: prev.items.map((it) => touchedMap.get(it.id) || it),
                      movements: [...voidMovements, ...prev.movements],
                      customers: customer && tx.balanceDue > 0
                        ? prev.customers.map((c) => (c.id === customer.id ? { ...c, receivableBalance: Math.max(0, c.receivableBalance - tx.balanceDue) } : c))
                        : prev.customers,
                    };
                  });
                  showToast('Transaksi di-void & stok dikembalikan.', 'info');
                  return;
                }
                await activeBackend.voidTransactionAtomic({
                  uid: effectiveUid,
                  businessId: activeBusiness.id,
                  tx,
                  reason,
                  voidedBy: actorName,
                  catalogItems: items,
                  customer,
                });
                const bundle = await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                if (bundle) {
                  await syncPublicItemsIfEnabled(
                    activeBusiness,
                    bundle.items,
                    tx.lines.map((l) => l.itemId)
                  );
                }
                showToast('Transaksi di-void & stok dikembalikan.', 'info');
              }}
              onUpdateTransaction={
                effectiveRole === 'owner' || effectiveRole === 'admin'
                  ? async (oldTx, patch, oldCustomer, newCustomer) => {
                      if (isTesterMode) {
                        const now = new Date().toISOString();
                        updateTesterBundle(activeBusiness.id, (prev) => {
                          let nextItems = prev.items;
                          let finalLines = patch.lines;
                          let finalSummary = patch.summary;
                          if (!oldTx.voided) {
                            const reconciled = reconcileFifoEditToItems(prev.items, oldTx.lines, patch.lines);
                            const touchedMap = new Map(reconciled.touchedItems.map((it) => [it.id, it]));
                            nextItems = prev.items.map((it) => touchedMap.get(it.id) || it);
                            finalLines = reconciled.updatedNewLines;
                            finalSummary = calculateBilling(finalLines, patch.charges, patch.settings);
                          }

                          const oldDue = Math.max(0, Math.round(oldTx.balanceDue || 0));
                          const newDue = Math.max(0, Math.round(patch.balanceDue || 0));
                          const nextCustomers = prev.customers.map((c) => {
                            if (oldCustomer && newCustomer && oldCustomer.id === newCustomer.id && c.id === oldCustomer.id) {
                              return { ...c, receivableBalance: Math.max(0, Math.round((c.receivableBalance || 0) + (newDue - oldDue))) };
                            }
                            if (oldCustomer && c.id === oldCustomer.id && oldDue > 0) {
                              return { ...c, receivableBalance: Math.max(0, Math.round((c.receivableBalance || 0) - oldDue)) };
                            }
                            if (newCustomer && c.id === newCustomer.id && newDue > 0) {
                              return { ...c, receivableBalance: Math.max(0, Math.round((c.receivableBalance || 0) + newDue)) };
                            }
                            return c;
                          });

                          const isCash = (m: string) =>
                            m.toLowerCase().includes('tunai') || m.toLowerCase().includes('cash');
                          const oldCash = (oldTx.payments || []).filter((p) => isCash(p.method)).reduce((s, p) => s + p.amount, 0);
                          const newCash = (patch.payments || []).filter((p) => isCash(p.method)).reduce((s, p) => s + p.amount, 0);
                          const cashDelta = Math.round(newCash - oldCash);
                          const roundingDelta = Math.round((finalSummary.roundingDiff ?? 0) - (oldTx.summary.roundingDiff ?? 0));
                          const nextShifts =
                            activeShift && activeShift.status === 'open' && oldTx.shiftId === activeShift.id && (cashDelta !== 0 || roundingDelta !== 0)
                              ? prev.shifts.map((s) => {
                                  if (s.id !== activeShift.id) return s;
                                  const nextCashSales = Math.max(0, Math.round((s.cashSales ?? 0) + cashDelta));
                                  const nextRounding = Math.round((s.roundingDiff ?? 0) + roundingDelta);
                                  const expectedCash = Math.round(
                                    s.openingCash + nextCashSales + (s.cashIn ?? 0) - (s.cashOut ?? 0)
                                  );
                                  return { ...s, cashSales: nextCashSales, roundingDiff: nextRounding, expectedCash };
                                })
                              : prev.shifts;

                          return {
                            ...prev,
                            transactions: prev.transactions.map((t) =>
                              t.id === oldTx.id ? { ...t, ...patch, lines: finalLines, summary: finalSummary, updatedAt: now } : t
                            ),
                            items: nextItems,
                            customers: nextCustomers,
                            shifts: nextShifts,
                          };
                        });
                        showToast('Transaksi diperbarui.', 'success');
                        return;
                      }
                      await activeBackend.updateTransactionAtomic({
                        businessId: activeBusiness.id,
                        oldTx,
                        patch,
                        catalogItems: items,
                        oldCustomer,
                        newCustomer,
                        activeShift,
                      });
                      const bundle = await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                      if (bundle) {
                        await syncPublicItemsIfEnabled(activeBusiness, bundle.items, [
                          ...oldTx.lines.map((l) => l.itemId),
                          ...patch.lines.map((l) => l.itemId),
                        ]);
                      }
                      showToast('Transaksi diperbarui.', 'success');
                    }
                  : undefined
              }
              onDeleteTransaction={
                isOwnerSession
                  ? async (tx, customer) => {
                      if (isTesterMode) {
                        updateTesterBundle(activeBusiness.id, (prev) => {
                          let nextItems = prev.items;
                          if (!tx.voided) {
                            const restored = restoreFifoSaleToItems(prev.items, tx.lines);
                            const touchedMap = new Map(restored.touchedItems.map((it) => [it.id, it]));
                            nextItems = prev.items.map((it) => touchedMap.get(it.id) || it);
                          }
                          return {
                            ...prev,
                            transactions: prev.transactions.filter((t) => t.id !== tx.id),
                            movements: prev.movements.filter(
                              (m) =>
                                !(
                                  m.referenceDoc === tx.docNumber &&
                                  (m.type === 'sale' || m.type === 'void_return')
                                )
                            ),
                            items: nextItems,
                            customers:
                              !tx.voided && customer && tx.balanceDue > 0
                                ? prev.customers.map((c) =>
                                    c.id === customer.id ? { ...c, receivableBalance: Math.max(0, c.receivableBalance - tx.balanceDue) } : c
                                  )
                                : prev.customers,
                            shifts:
                              !tx.voided && activeShift && activeShift.status === 'open' && tx.shiftId === activeShift.id
                                ? prev.shifts.map((s) => {
                                    if (s.id !== activeShift.id) return s;
                                    const cashPaid = (tx.payments || [])
                                      .filter((p) => p.method.toLowerCase().includes('tunai') || p.method.toLowerCase().includes('cash'))
                                      .reduce((sum, p) => sum + p.amount, 0);
                                    const nextCashSales = Math.max(0, Math.round((s.cashSales ?? 0) - cashPaid));
                                    const nextRounding = Math.round((s.roundingDiff ?? 0) - (tx.summary.roundingDiff ?? 0));
                                    const expectedCash = Math.round(
                                      s.openingCash + nextCashSales + (s.cashIn ?? 0) - (s.cashOut ?? 0)
                                    );
                                    return { ...s, cashSales: nextCashSales, roundingDiff: nextRounding, expectedCash };
                                  })
                                : prev.shifts,
                          };
                        });
                        showToast('Transaksi dihapus permanen.', 'info');
                        return;
                      }
                      await activeBackend.deleteTransactionAtomic({
                        businessId: activeBusiness.id,
                        tx,
                        catalogItems: items,
                        customer,
                        activeShift,
                      });
                      const bundle = await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                      if (bundle) {
                        await syncPublicItemsIfEnabled(
                          activeBusiness,
                          bundle.items,
                          tx.lines.map((l) => l.itemId)
                        );
                      }
                      showToast('Transaksi dihapus permanen.', 'info');
                    }
                  : undefined
              }
              onOpenShift={async (openingCash) => {
                if (isTesterMode) {
                  const now = new Date().toISOString();
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    shifts: [
                      {
                        id: makeId('shf'), businessId: activeBusiness.id, ownerId: effectiveUid, cashierName: actorName,
                        openingCash, cashSales: 0, cashIn: 0, cashOut: 0, roundingDiff: 0, expectedCash: openingCash, cashLogs: [],
                        status: 'open', createdAt: now, updatedAt: now,
                      },
                      ...prev.shifts,
                    ],
                  }));
                  showToast('Shift kasir dibuka.');
                  return;
                }
                await activeBackend.openShift(effectiveUid, activeBusiness.id, actorName, openingCash);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast('Shift kasir dibuka.');
              }}
              onAddCashLog={async (shift, type, amount, reason) => {
                if (isTesterMode) {
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    shifts: prev.shifts.map((s) => {
                      if (s.id !== shift.id) return s;
                      const cashIn = (s.cashIn ?? 0) + (type === 'in' ? amount : 0);
                      const cashOut = (s.cashOut ?? 0) + (type === 'out' ? amount : 0);
                      return {
                        ...s,
                        cashIn,
                        cashOut,
                        expectedCash: s.openingCash + (s.cashSales ?? 0) + cashIn - cashOut,
                        cashLogs: [...(s.cashLogs ?? []), { id: makeId('log'), type, amount, reason, at: new Date().toISOString() }],
                      };
                    }),
                  }));
                  showToast('Arus kas dicatat.');
                  return;
                }
                await activeBackend.addShiftCashLog(activeBusiness.id, shift, type, amount, reason);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast('Arus kas dicatat.');
              }}
              onCloseShift={async (shift, actualCash, notes) => {
                if (isTesterMode) {
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    shifts: prev.shifts.map((s) =>
                      s.id === shift.id
                        ? { ...s, status: 'closed', actualCash, difference: actualCash - (s.expectedCash ?? s.openingCash), closedAt: new Date().toISOString(), notes }
                        : s
                    ),
                  }));
                  showToast('Shift kasir ditutup.', 'info');
                  return;
                }
                await activeBackend.closeShift(activeBusiness.id, shift, actualCash, notes);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast('Shift kasir ditutup.', 'info');
              }}
              onPreviewDoc={setPreviewDoc}
              onToast={showToast}
            />
          ) : tab === 'settings' ? (
            <SettingsView
              key={activeBusiness.id}
              business={activeBusiness}
              businesses={businesses}
              staff={staff}
              activeRole={effectiveRole}
              isOwnerSession={isOwnerSession}
              sessionActorName={actorName}
              sessionUsername={staffMembership?.username}
              onChangeActiveRole={(nextRole) => {
                setActiveRole(nextRole);
                const roleLabel =
                  nextRole === 'owner'
                    ? 'Owner (akses penuh)'
                    : nextRole === 'admin'
                      ? 'Admin (katalog, HPP & laporan)'
                      : nextRole === 'cashier'
                        ? 'Kasir (tanpa HPP, maks diskon 10%)'
                        : 'Staf (khusus daftar order Kasir)';
                showToast(`Simulasi tampilan: ${roleLabel}.`, 'info');
              }}
              onOpenRolePreview={(role) => {
                setTab(role === 'staff' || role === 'cashier' ? 'pos' : 'home');
              }}
              onSwitchBusiness={handleSwitchBusiness}
              onCreateBusiness={(name, category, businessCode) =>
                handleCreateBlankBusiness(name, category, false, 'PPN', 11, businessCode)
              }
              onLoadTemplate={handleLoadTemplate}
              onUpdateBusiness={async (patch) => {
                const nextBiz: Business = { ...activeBusiness, ...patch };
                if (isTesterMode) {
                  setBusinesses((prev) => prev.map((b) => (b.id === activeBusiness.id ? nextBiz : b)));
                  showToast('Pengaturan usaha disimpan.');
                  return;
                }
                await activeBackend.updateBusiness(activeBusiness.id, patch);
                if (nextBiz.publicCatalogEnabled || activeBusiness.publicCatalogEnabled) {
                  await activeBackend.syncPublicStorefrontAll(
                    nextBiz,
                    items,
                    activeBusiness.businessCode
                  );
                }
                setBusinesses((prev) => prev.map((b) => (b.id === activeBusiness.id ? nextBiz : b)));
                refreshBusinesses().catch(() => {});
                showToast('Pengaturan usaha disimpan.');
              }}
              onOpenPublicPreview={() => setPreviewPublicCatalog(true)}
              onDeleteBusiness={handleDeleteBusiness}
              onCreateStaffAccount={async (payload) => {
                if (isTesterMode) {
                  const now = new Date().toISOString();
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    staff: [
                      {
                        id: makeId('stf'),
                        businessId: activeBusiness.id,
                        ownerId: effectiveUid,
                        name: payload.name,
                        username: payload.username,
                        role: payload.role,
                        maxDiscountPercent: payload.maxDiscountPercent,
                        canViewHpp: payload.canViewHpp,
                        active: true,
                        createdAt: now,
                        updatedAt: now,
                      },
                      ...prev.staff,
                    ],
                  }));
                  showToast(`Akun @${payload.username} ditambahkan ke Mode Tester.`);
                  return;
                }
                await activeBackend.createStaffWithAccount({
                  ownerUid: effectiveUid,
                  businessId: activeBusiness.id,
                  ...payload,
                });
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast(`Akun @${payload.username} berhasil dibuat.`);
              }}
              onUpdateStaffAccount={async (member, patch) => {
                if (isTesterMode) {
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    staff: prev.staff.map((s) => (s.id === member.id ? { ...s, ...patch } : s)),
                  }));
                  showToast(patch.active === false ? 'Akses tim dinonaktifkan.' : 'Data tim diperbarui.');
                  return;
                }
                await activeBackend.updateStaffWithMembership({
                  businessId: activeBusiness.id,
                  businessCode: activeBusiness.businessCode || '',
                  staffMember: member,
                  patch,
                });
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast(patch.active === false ? 'Akses tim dinonaktifkan.' : 'Data tim diperbarui.');
              }}
              onDeleteStaffAccount={async (member) => {
                if (isTesterMode) {
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    staff: prev.staff.filter((s) => s.id !== member.id),
                  }));
                  showToast('Anggota tim dihapus.', 'info');
                  return;
                }
                await activeBackend.deleteStaffWithMembership({
                  businessId: activeBusiness.id,
                  staffMember: member,
                });
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast('Anggota tim dihapus.', 'info');
              }}
              onSignOut={handleExitSession}
              onToast={showToast}
            />
          ) : (
            <BusinessView
              key={activeBusiness.id}
              business={activeBusiness}
              items={items}
              customers={customers}
              suppliers={suppliers}
              quotations={quotations}
              movements={movements}
              purchases={purchases}
              expenses={expenses}
              shifts={shifts}
              canViewHpp={canViewHpp}
              canDeleteLogs={isOwnerSession && effectiveRole === 'owner'}
              requestedSubTab={businessSubTab}
              requestedSubTabTick={businessSubTabTick}
              onSubTabChange={setBusinessSubTab}
              onSaveCustomer={async (payload, existingId) => {
                if (isTesterMode) {
                  const now = new Date().toISOString();
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    customers: existingId
                      ? prev.customers.map((c) => (c.id === existingId ? { ...c, ...payload, updatedAt: now } : c))
                      : [{ ...payload, id: makeId('cst'), businessId: activeBusiness.id, ownerId: effectiveUid, createdAt: now, updatedAt: now }, ...prev.customers],
                  }));
                  showToast(existingId ? 'Data pelanggan diperbarui.' : 'Pelanggan disimpan.');
                  return;
                }
                await activeBackend.saveCustomer(effectiveUid, activeBusiness.id, payload, existingId);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast(existingId ? 'Data pelanggan diperbarui.' : 'Pelanggan disimpan.');
              }}
              onDeleteCustomer={async (id) => {
                if (isTesterMode) {
                  updateTesterBundle(activeBusiness.id, (prev) => ({ ...prev, customers: prev.customers.filter((c) => c.id !== id) }));
                  return;
                }
                await activeBackend.deleteCustomer(activeBusiness.id, id);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
              }}
              onSaveSupplier={async (payload, existingId) => {
                if (isTesterMode) {
                  const now = new Date().toISOString();
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    suppliers: existingId
                      ? prev.suppliers.map((s) => (s.id === existingId ? { ...s, ...payload, updatedAt: now } : s))
                      : [{ ...payload, id: makeId('sup'), businessId: activeBusiness.id, ownerId: effectiveUid, createdAt: now, updatedAt: now }, ...prev.suppliers],
                  }));
                  showToast(existingId ? 'Data supplier diperbarui.' : 'Supplier disimpan.');
                  return;
                }
                await activeBackend.saveSupplier(effectiveUid, activeBusiness.id, payload, existingId);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast(existingId ? 'Data supplier diperbarui.' : 'Supplier disimpan.');
              }}
              onDeleteSupplier={async (id) => {
                if (isTesterMode) {
                  updateTesterBundle(activeBusiness.id, (prev) => ({ ...prev, suppliers: prev.suppliers.filter((s) => s.id !== id) }));
                  return;
                }
                await activeBackend.deleteSupplier(activeBusiness.id, id);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
              }}
              onAddPurchasePayment={async (purchase, payment) => {
                if (isTesterMode) {
                  const now = new Date().toISOString();
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    purchases: prev.purchases.map((p) => {
                      if (p.id !== purchase.id) return p;
                      const payments = [...(p.payments || []), payment];
                      const paidTotal = Math.min(p.totalAmount, Math.round(payments.reduce((s, x) => s + x.amount, 0)));
                      const balanceDue = Math.max(0, Math.round(p.totalAmount - paidTotal));
                      const paymentStatus: PaymentStatus =
                        balanceDue <= 0 ? 'paid' : paidTotal > 0 ? 'partial' : 'unpaid';
                      return { ...p, payments, paidTotal, balanceDue, paymentStatus, updatedAt: now };
                    }),
                  }));
                  showToast('Pembayaran hutang supplier dicatat.');
                  return;
                }
                await activeBackend.addPurchasePayment({
                  businessId: activeBusiness.id,
                  purchase,
                  payment,
                });
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast('Pembayaran hutang supplier dicatat.');
              }}
              onDeletePurchase={async (purchaseId) => {
                if (isTesterMode) {
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    purchases: prev.purchases.filter((p) => p.id !== purchaseId),
                  }));
                  showToast('Catatan pembelian dihapus.', 'info');
                  return;
                }
                await activeBackend.deleteSupplierPurchase(activeBusiness.id, purchaseId);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast('Catatan pembelian dihapus.', 'info');
              }}
              onSaveExpense={async (payload) => {
                if (isTesterMode) {
                  const now = new Date().toISOString();
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    expenses: [{ ...payload, id: makeId('exp'), businessId: activeBusiness.id, ownerId: effectiveUid, createdAt: now, updatedAt: now }, ...prev.expenses],
                  }));
                  showToast('Pengeluaran dicatat.');
                  return;
                }
                await activeBackend.saveExpense(effectiveUid, activeBusiness.id, payload);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast('Pengeluaran dicatat.');
              }}
              onDeleteExpense={async (id) => {
                if (isTesterMode) {
                  updateTesterBundle(activeBusiness.id, (prev) => ({ ...prev, expenses: prev.expenses.filter((e) => e.id !== id) }));
                  return;
                }
                await activeBackend.deleteExpense(activeBusiness.id, id);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
              }}
              onSaveQuotation={async (payload, existingId) => {
                if (isTesterMode) {
                  const now = new Date().toISOString();
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    quotations: existingId
                      ? prev.quotations.map((q) => (q.id === existingId ? { ...q, ...payload, updatedAt: now } : q))
                      : [{ ...payload, id: makeId('quo'), businessId: activeBusiness.id, ownerId: effectiveUid, createdAt: now, updatedAt: now }, ...prev.quotations],
                  }));
                  showToast('Draft simulasi disimpan.');
                  return;
                }
                await activeBackend.saveQuotation(effectiveUid, activeBusiness.id, payload, existingId);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast('Draft simulasi disimpan.');
              }}
              onDeleteQuotation={async (id) => {
                if (isTesterMode) {
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    quotations: prev.quotations.filter((q) => q.id !== id),
                  }));
                  showToast('Draft dihapus.', 'info');
                  return;
                }
                await activeBackend.deleteQuotation(activeBusiness.id, id);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast('Draft dihapus.', 'info');
              }}
              onConvertToTransaction={async (q) => {
                const docNumber = formatDocNumber(
                  activeBusiness.prefixInvoice || 'INV',
                  activeBusiness.nextSequence ?? 1
                );
                const txPayload: Omit<Transaction, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
                  docNumber,
                  docType: activeBusiness.enableInvoices ? 'invoice' : 'sale',
                  channel: q.channel || 'takeaway',
                  customerId: q.customerId,
                  customerName: q.customerName || 'Umum',
                  customerPhone: q.customerPhone,
                  lines: q.lines,
                  charges: q.charges || [],
                  settings: q.settings,
                  summary: q.summary,
                  payments: [],
                  paidTotal: 0,
                  balanceDue: q.summary.grandTotal,
                  paymentStatus: 'unpaid',
                  notes: q.notes,
                  cashierName: txActorLabel,
                  voided: false,
                };
                if (isTesterMode) {
                  const txId = makeId('trx');
                  const now = new Date().toISOString();
                  setBusinesses((prev) =>
                    prev.map((b) => (b.id === activeBusiness.id ? { ...b, nextSequence: (b.nextSequence ?? 1) + 1 } : b))
                  );
                  updateTesterBundle(activeBusiness.id, (prev) => {
                    const fifoSale = applyFifoSaleToItems(prev.items, txPayload.lines);
                    const finalSummary = calculateBilling(
                      fifoSale.updatedLines,
                      txPayload.charges,
                      txPayload.settings
                    );
                    const touchedMap = new Map(fifoSale.touchedItems.map((it) => [it.id, it]));
                    const saleMovements: InventoryMovement[] = fifoSale.movements.map((mov) => ({
                      id: makeId('mov'),
                      businessId: activeBusiness.id,
                      ownerId: effectiveUid,
                      itemId: mov.itemId,
                      itemName: mov.itemName,
                      type: 'sale',
                      qtyDelta: -mov.qty,
                      unit: mov.unit,
                      unitCost: mov.unitCost,
                      totalCost: mov.totalCost,
                      newAvgHpp: mov.newActiveHpp,
                      newStock: mov.newStock,
                      referenceDoc: docNumber,
                      createdBy: actorName,
                      createdAt: now,
                    }));
                    return {
                      ...prev,
                      items: prev.items.map((it) => touchedMap.get(it.id) || it),
                      movements: [...saleMovements, ...prev.movements],
                      customers: q.customerId && finalSummary.grandTotal > 0
                        ? prev.customers.map((c) =>
                            c.id === q.customerId
                              ? { ...c, receivableBalance: Math.round((c.receivableBalance || 0) + finalSummary.grandTotal) }
                              : c
                          )
                        : prev.customers,
                      transactions: [
                        {
                          ...txPayload,
                          lines: fifoSale.updatedLines,
                          summary: finalSummary,
                          balanceDue: finalSummary.grandTotal,
                          id: txId,
                          businessId: activeBusiness.id,
                          ownerId: effectiveUid,
                          createdAt: now,
                          updatedAt: now,
                        },
                        ...prev.transactions,
                      ],
                      quotations: prev.quotations.map((x) => (x.id === q.id ? { ...x, status: 'converted', convertedTransactionId: txId, updatedAt: now } : x)),
                    };
                  });
                  setTab('pos');
                  showToast(`Draft dikonversi ke ${docNumber}.`);
                  return;
                }
                const cust = customers.find((c) => c.id === q.customerId) || null;
                const txId = await activeBackend.createTransactionAtomic({
                  uid: effectiveUid,
                  business: activeBusiness,
                  catalogItems: items,
                  customer: cust,
                  activeShift,
                  payload: txPayload,
                });
                await activeBackend.markQuotationConverted(activeBusiness.id, q.id, txId);
                await refreshBusinesses();
                const bundle = await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                if (bundle) {
                  await syncPublicItemsIfEnabled(
                    activeBusiness,
                    bundle.items,
                    q.lines.map((l) => l.itemId)
                  );
                }
                setTab('pos');
                showToast(`Draft dikonversi ke ${docNumber}.`);
              }}
              onApplyPriceToItem={async (itemId, newPrice) => {
                const item = items.find((i) => i.id === itemId);
                if (!item) return;
                if (isTesterMode) {
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    items: prev.items.map((x) => (x.id === itemId ? { ...x, price: newPrice } : x)),
                  }));
                  showToast(`Harga ${item.name} diperbarui.`);
                  return;
                }
                await activeBackend.saveCatalogItem(
                  effectiveUid,
                  activeBusiness.id,
                  {
                    name: item.name, category: item.category, description: item.description, imageUrl: item.imageUrl,
                    mode: item.mode, unit: item.unit,
                    allowDecimal: item.allowDecimal, minOrder: item.minOrder, buyUnit: item.buyUnit,
                    buyToBaseFactor: item.buyToBaseFactor, barcode: item.barcode, price: newPrice,
                    hpp: item.hpp, manualHpp: item.manualHpp, stock: item.stock, minStock: item.minStock,
                    yieldPercent: item.yieldPercent, directCost: item.directCost, taxable: item.taxable,
                    discountable: item.discountable, pphApplicable: item.pphApplicable, isPassThrough: item.isPassThrough,
                    active: item.active, variants: item.variants, priceTiers: item.priceTiers,
                    channelPrices: item.channelPrices, recipe: item.recipe,
                    supplierId: item.supplierId, supplierName: item.supplierName,
                  },
                  item.id
                );
                const bundle = await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                const savedItem = bundle?.items.find((x) => x.id === item.id);
                if (savedItem && activeBusiness.publicCatalogEnabled) {
                  await activeBackend.syncPublicProductItem(activeBusiness, savedItem);
                }
                showToast(`Harga ${item.name} diperbarui.`);
              }}
              onDeleteShift={async (shiftId) => {
                if (isTesterMode) {
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    shifts: prev.shifts.filter((s) => s.id !== shiftId),
                  }));
                  showToast('Riwayat shift dihapus.', 'info');
                  return;
                }
                await activeBackend.deleteShift(activeBusiness.id, shiftId);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast('Riwayat shift dihapus.', 'info');
              }}
              onDeleteMovement={async (movementId) => {
                if (isTesterMode) {
                  updateTesterBundle(activeBusiness.id, (prev) => ({
                    ...prev,
                    movements: prev.movements.filter((m) => m.id !== movementId),
                  }));
                  showToast('Log mutasi dihapus.', 'info');
                  return;
                }
                await activeBackend.deleteInventoryMovement(activeBusiness.id, movementId);
                await reloadBundle(effectiveUid, activeBusiness.id, queryRoleForBundle);
                showToast('Log mutasi dihapus.', 'info');
              }}
              onPreviewDoc={setPreviewDoc}
            />
          )}
        </main>
      </div>

      {/* Mobile / Tablet Portrait Compact Glossy Liquid Glass Bottom Capsule */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 px-4 sm:px-6 pb-safe pointer-events-none no-print">
        <div
          className={`liquid-glass-pill rounded-full mb-2 p-1 max-w-md mx-auto grid gap-1 items-center pointer-events-auto ${
            mobileNavItems.length === 2
              ? 'grid-cols-2'
              : mobileNavItems.length === 4
                ? 'grid-cols-4'
                : 'grid-cols-5'
          }`}
        >
          {mobileNavItems.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`min-h-[48px] flex flex-col items-center justify-center rounded-full transition-colors ${
                  active
                    ? 'liquid-glass-active text-[#0F766E]'
                    : 'text-[#556b68] hover:text-[#102120]'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={active ? 2.1 : 1.75} />
                <span className={`text-[10px] leading-tight tracking-tight ${active ? 'font-semibold' : 'font-medium'}`}>
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Printable Document / WhatsApp Summary Modal */}
      {activeBusiness && (
        <DocumentModal
          open={!!previewDoc}
          onClose={() => setPreviewDoc(null)}
          business={activeBusiness}
          docData={previewDoc}
          onCopied={(msg) => showToast(msg)}
        />
      )}

      {toast && <Toast message={toast.message} tone={toast.tone} onClose={() => setToast(null)} />}
    </div>
  );
}

export default function App() {
  const tokoSlug = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const raw = new URLSearchParams(window.location.search).get('toko') || '';
    const norm = normalizeBusinessCode(raw);
    return isValidBusinessCode(norm) ? norm : '';
  }, []);

  return (
    <ErrorBoundary>
      {tokoSlug ? <PublicCatalogView slug={tokoSlug} /> : <MainApp />}
    </ErrorBoundary>
  );
}
