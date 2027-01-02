import {
  collection,
  deleteDoc,
  doc,
  FieldValue,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  BillingLine,
  Business,
  CatalogItem,
  Customer,
  Expense,
  InventoryMovement,
  PaymentEntry,
  PaymentStatus,
  PublicCatalogProduct,
  PublicCatalogProductVariant,
  PublicOrder,
  PublicOrderFulfillment,
  PublicOrderLine,
  PublicStorefront,
  PurchaseLine,
  Quotation,
  Shift,
  StaffMember,
  StaffMembership,
  StaffRole,
  StockCostBatch,
  Supplier,
  SupplierPurchase,
  Transaction,
  UserProfile,
} from '../types/models';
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
} from './calculator';
import { formatDocNumber, makeId } from './crypto';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, db, handleFirestoreError, OperationType, withFirestoreRetry } from './firebase';
import type { SampleSeedTemplate } from './sampleData';
import {
  deriveDefaultBusinessCode,
  isValidBusinessCode,
  normalizeBusinessCode,
  normalizeStaffUsername,
  provisionStaffAuthAccount,
} from './staffAuth';

function clean<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      if (Array.isArray(v)) {
        out[k] = v.map((item) =>
          item &&
          typeof item === 'object' &&
          !Array.isArray(item) &&
          !(item instanceof Date) &&
          !(item instanceof FieldValue) &&
          !('toDate' in item) &&
          !('_methodName' in item)
            ? clean(item as Record<string, unknown>)
            : item
        );
      } else if (
        v !== null &&
        typeof v === 'object' &&
        !(v instanceof Date) &&
        !(v instanceof FieldValue) &&
        !('toDate' in v) &&
        !('_methodName' in v)
      ) {
        out[k] = clean(v as Record<string, unknown>);
      } else {
        out[k] = v;
      }
    }
  }
  return out;
}

function clampText(value: unknown, maxLen: number): string {
  if (value === null || value === undefined) return '';
  return String(value).slice(0, maxLen);
}

function safeNum(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

const ALLOWED_ITEM_KEYS = new Set([
  'id', 'businessId', 'ownerId', 'name', 'category', 'description', 'imageUrl', 'mode', 'unit', 'allowDecimal', 'minOrder',
  'buyUnit', 'buyToBaseFactor', 'barcode', 'price', 'hpp', 'manualHpp',
  'stock', 'minStock', 'costBatches', 'lastPurchaseCost', 'previousPurchaseCost', 'yieldPercent', 'directCost',
  'taxable', 'discountable', 'pphApplicable', 'isPassThrough', 'active',
  'variants', 'priceTiers', 'channelPrices', 'recipe', 'supplierId', 'supplierName', 'createdAt', 'updatedAt',
]);
const ALLOWED_TX_KEYS = new Set([
  'id', 'businessId', 'ownerId', 'docNumber', 'docType', 'channel', 'customerId', 'customerName',
  'customerPhone', 'customerTaxId', 'tableOrRef', 'orderStatus', 'estimatedFinish', 'dueDate',
  'lines', 'charges', 'settings', 'summary', 'payments', 'paidTotal', 'balanceDue', 'paymentStatus',
  'notes', 'shiftId', 'cashierName', 'voided', 'voidReason', 'voidedBy', 'voidedAt',
  'createdAt', 'updatedAt',
]);
const ALLOWED_MOV_KEYS = new Set([
  'businessId', 'ownerId', 'itemId', 'itemName', 'type', 'qtyDelta', 'unit',
  'unitCost', 'totalCost', 'newAvgHpp', 'newStock', 'supplierId', 'supplierName',
  'referenceDoc', 'notes', 'createdBy', 'createdAt',
]);

function valueKind(v: unknown): string {
  if (v === undefined) return 'undef';
  if (v === null) return 'null';
  if (typeof v === 'object' && v !== null && 'toDate' in v) return 'ts';
  if (Array.isArray(v)) return `arr(${v.length})`;
  return typeof v;
}

async function reportBatchError(
  err: unknown,
  operationType: OperationType,
  primaryPath: string,
  meta: {
    businessId: string;
    ownerId?: string;
    txId?: string;
    itemIds?: string[];
    customerIds?: string[];
    shiftId?: string | null;
    movementCount?: number;
    updatesBusinessSeq?: boolean;
    writeDebug?: Record<string, unknown>;
  }
): Promise<never> {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  if (code === 'permission-denied' || msg.toLowerCase().includes('insufficient permissions')) {
    const fails: string[] = [];
    const summary: Record<string, unknown> = {
      db: String(firebaseConfig.firestoreDatabaseId || '').slice(-8),
      op: operationType,
      path: primaryPath,
      bizId: meta.businessId,
      seqUpd: Boolean(meta.updatesBusinessSeq),
      movCnt: meta.movementCount || 0,
    };
    const idRe = /^[a-zA-Z0-9_-]{1,128}$/;
    if (!idRe.test(meta.businessId)) fails.push('badBizId');
    if (meta.ownerId && !idRe.test(meta.ownerId)) fails.push('badOwnerId');
    try {
      const uid = auth.currentUser?.uid || '';
      const verified = Boolean(auth.currentUser?.emailVerified);
      summary.u = `${uid.slice(0, 6)}:${verified ? 'v' : 'u'}`;
      if (uid && !verified) {
        const memSnap = await getDoc(doc(db, 'staffMemberships', uid));
        if (!memSnap.exists()) {
          fails.push('staff:missing');
        } else {
          const m = memSnap.data() || {};
          summary.staff = `${m.role}:${m.active ? 'on' : 'off'}`;
          if (m.businessId !== meta.businessId) fails.push('staff:bizMismatch');
          if (m.active !== true) fails.push('staff:inactive');
          if (meta.ownerId && m.ownerId !== meta.ownerId) fails.push('staff:ownerMismatch');
        }
      }
      if (meta.itemIds && meta.itemIds.length > 0) {
        const itemSummary: string[] = [];
        for (const itemId of meta.itemIds.slice(0, 4)) {
          try {
            const itSnap = await getDoc(doc(db, 'businesses', meta.businessId, 'items', itemId));
            if (!itSnap.exists()) {
              fails.push(`item:${itemId}:missing`);
              itemSummary.push(`${itemId.slice(-6)}:MISS`);
              continue;
            }
            const d = itSnap.data() || {};
            const badKeys = Object.keys(d).filter((k) => !ALLOWED_ITEM_KEYS.has(k));
            if (badKeys.length) fails.push(`item:${itemId.slice(-6)}:badKeys=${badKeys.join('|')}`);
            if (d.businessId !== meta.businessId) fails.push(`item:${itemId.slice(-6)}:bizMismatch`);
            if (meta.ownerId && d.ownerId !== meta.ownerId) fails.push(`item:${itemId.slice(-6)}:ownerMismatch`);
            const vLen = Array.isArray(d.variants) ? d.variants.length : 0;
            const rLen = Array.isArray(d.recipe) ? d.recipe.length : 0;
            const pLen = Array.isArray(d.priceTiers) ? d.priceTiers.length : 0;
            itemSummary.push(
              `${itemId.slice(-6)}:${d.mode}:st=${d.stock}(${valueKind(d.stock)}):v=${vLen}:r=${rLen}:p=${pLen}:c=${valueKind(d.createdAt)}:u=${valueKind(d.updatedAt)}`
            );
          } catch {
            fails.push(`item:${itemId.slice(-6)}:readErr`);
          }
        }
        summary.items = itemSummary;
      }
      if (meta.txId) {
        const txSnap = await getDoc(doc(db, 'businesses', meta.businessId, 'transactions', meta.txId));
        if (!txSnap.exists()) {
          fails.push('tx:missing');
        } else {
          const d = txSnap.data() || {};
          const badKeys = Object.keys(d).filter((k) => !ALLOWED_TX_KEYS.has(k));
          if (badKeys.length) fails.push(`tx:badKeys=${badKeys.join('|')}`);
          if (d.voided === true) fails.push('tx:alreadyVoided');
          if (d.businessId !== meta.businessId) fails.push('tx:bizMismatch');
          if (meta.ownerId && d.ownerId !== meta.ownerId) fails.push('tx:ownerMismatch');
          summary.tx = `${d.docType}:v=${String(d.voided)}:dn=${String(d.docNumber || '').length}:c=${valueKind(d.createdAt)}:u=${valueKind(d.updatedAt)}:l=${valueKind(d.lines)}:p=${valueKind(d.payments)}:ch=${valueKind(d.charges)}`;
        }
      }
      const bizSnap = await getDoc(doc(db, 'businesses', meta.businessId));
      if (!bizSnap.exists()) {
        fails.push('biz:missing');
      } else {
        const b = bizSnap.data() || {};
        if (meta.ownerId && b.ownerId !== meta.ownerId) fails.push('biz:ownerMismatch');
        summary.biz = `seq=${b.nextSequence}(${valueKind(b.nextSequence)}):c=${valueKind(b.createdAt)}:u=${valueKind(b.updatedAt)}`;
      }
      if (meta.customerIds && meta.customerIds.length > 0) {
        const custSum: string[] = [];
        for (const cId of meta.customerIds.slice(0, 3)) {
          const cSnap = await getDoc(doc(db, 'businesses', meta.businessId, 'customers', cId));
          if (!cSnap.exists()) {
            fails.push(`cust:${cId.slice(-6)}:missing`);
          } else {
            const c = cSnap.data() || {};
            if (c.businessId !== meta.businessId) fails.push(`cust:${cId.slice(-6)}:bizMismatch`);
            if (meta.ownerId && c.ownerId !== meta.ownerId) fails.push(`cust:${cId.slice(-6)}:ownerMismatch`);
            custSum.push(`${cId.slice(-6)}:${c.tier}:c=${valueKind(c.createdAt)}:u=${valueKind(c.updatedAt)}`);
          }
        }
        summary.cust = custSum;
      }
      if (meta.shiftId) {
        const shSnap = await getDoc(doc(db, 'businesses', meta.businessId, 'shifts', meta.shiftId));
        if (!shSnap.exists()) {
          fails.push('shift:missing');
        } else {
          const s = shSnap.data() || {};
          if (s.status !== 'open') fails.push(`shift:status=${s.status}`);
          if (s.businessId !== meta.businessId) fails.push('shift:bizMismatch');
          if (meta.ownerId && s.ownerId !== meta.ownerId) fails.push('shift:ownerMismatch');
          summary.shift = `${s.status}:logs=${Array.isArray(s.cashLogs) ? s.cashLogs.length : 0}:c=${valueKind(s.createdAt)}:u=${valueKind(s.updatedAt)}`;
        }
      }
    } catch (outerProbeErr) {
      fails.push(`probeErr:${outerProbeErr instanceof Error ? outerProbeErr.message.slice(0, 40) : 'err'}`);
    }
    if (meta.writeDebug) summary.w = meta.writeDebug;
    summary.fails = fails;
    console.error('Firestore Batch Denied Context:', JSON.stringify(summary));
  }
  handleFirestoreError(err, operationType, primaryPath);
}

export async function ensureUserProfile(user: {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}): Promise<UserProfile | null> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  let snap;
  try {
    snap = await withFirestoreRetry(() => getDoc(ref));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
  if (snap.exists()) {
    return snap.data() as UserProfile;
  }
  try {
    const profile = clean({
      uid: user.uid,
      displayName: (user.displayName || user.email?.split('@')[0] || 'Pemilik Usaha').slice(0, 120),
      email: user.email || '',
      photoURL: user.photoURL || '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await withFirestoreRetry(() => setDoc(ref, profile));
    return {
      uid: user.uid,
      displayName: String(profile.displayName),
      email: String(profile.email || ''),
      photoURL: String(profile.photoURL || ''),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function setUserActiveBusiness(uid: string, businessId: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      activeBusinessId: businessId,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchBusinesses(uid: string): Promise<Business[]> {
  const path = 'businesses';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));
    const snap = await withFirestoreRetry(() => getDocs(q));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Business, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchBusinessById(businessId: string): Promise<Business | null> {
  const path = `businesses/${businessId}`;
  try {
    const snap = await withFirestoreRetry(() => getDoc(doc(db, 'businesses', businessId)));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<Business, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function getStaffMembership(authUid: string): Promise<StaffMembership | null> {
  const path = `staffMemberships/${authUid}`;
  try {
    const snap = await withFirestoreRetry(() => getDoc(doc(db, 'staffMemberships', authUid)));
    if (!snap.exists()) return null;
    return snap.data() as StaffMembership;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function createBusiness(
  uid: string,
  payload: Omit<Business, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<Business> {
  const id = makeId('biz');
  const path = `businesses/${id}`;
  const cleanCode = payload.businessCode ? normalizeBusinessCode(payload.businessCode) : '';
  const businessCode = isValidBusinessCode(cleanCode)
    ? cleanCode
    : deriveDefaultBusinessCode(payload.name, id);
  try {
    const data = clean({
      ...payload,
      businessCode,
      ownerId: uid,
      nextSequence: payload.nextSequence ?? 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'businesses', id), data);
    return {
      id,
      ...(payload as Omit<Business, 'id'>),
      businessCode,
      ownerId: uid,
      nextSequence: payload.nextSequence ?? 1,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateBusiness(
  businessId: string,
  patch: Partial<Omit<Business, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const path = `businesses/${businessId}`;
  const data = clean({
    ...patch,
    updatedAt: serverTimestamp(),
  });
  try {
    await updateDoc(doc(db, 'businesses', businessId), data);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code === 'permission-denied' && auth.currentUser) {
      try {
        await auth.currentUser.getIdToken(true);
        await updateDoc(doc(db, 'businesses', businessId), data);
        return;
      } catch (retryErr) {
        try {
          const token = await auth.currentUser.getIdTokenResult(false);
          console.error(
            'Business update rejected after token refresh:',
            JSON.stringify({
              path,
              patchKeys: Object.keys(patch),
              emailVerifiedClaim: token.claims.email_verified,
              signInProvider: token.signInProvider,
              code:
                typeof retryErr === 'object' && retryErr !== null && 'code' in retryErr
                  ? String((retryErr as { code?: unknown }).code || '')
                  : '',
            })
          );
        } catch {
          // ignore diagnostic failure
        }
        handleFirestoreError(retryErr, OperationType.UPDATE, path);
      }
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteBusiness(uid: string, businessId: string): Promise<void> {
  const path = `businesses/${businessId}`;
  try {
    let businessSlug = '';
    try {
      const bizSnap = await getDoc(doc(db, 'businesses', businessId));
      if (bizSnap.exists()) {
        businessSlug = normalizeBusinessCode(String(bizSnap.data()?.businessCode || ''));
      }
    } catch {
      // Ignore slug lookup error
    }

    // Delete client-deletable subcollections in batches before removing the parent business doc.
    // Immutable audit collections (transactions, inventoryMovements, shifts) are kept protected by rules.
    const deletableCols = [
      'items',
      'customers',
      'suppliers',
      'purchases',
      'expenses',
      'staff',
      'publicOrders',
    ] as const;
    const refsToDelete = [];

    for (const sub of deletableCols) {
      const snap = await getDocs(
        query(collection(db, 'businesses', businessId, sub), where('ownerId', '==', uid), limit(500))
      );
      for (const d of snap.docs) {
        refsToDelete.push(d.ref);
      }
    }

    const draftQuotesSnap = await getDocs(
      query(collection(db, 'businesses', businessId, 'quotations'), where('ownerId', '==', uid), limit(500))
    );
    for (const d of draftQuotesSnap.docs) {
      if (d.data().status === 'draft') {
        refsToDelete.push(d.ref);
      }
    }

    const membershipSnap = await getDocs(
      query(collection(db, 'staffMemberships'), where('ownerId', '==', uid), limit(500))
    );
    for (const d of membershipSnap.docs) {
      if (d.data().businessId === businessId) {
        refsToDelete.push(d.ref);
      }
    }

    if (isValidBusinessCode(businessSlug)) {
      try {
        const pubProducts = await getDocs(
          query(
            collection(db, 'publicStorefronts', businessSlug, 'products'),
            where('ownerId', '==', uid),
            limit(500)
          )
        );
        for (const d of pubProducts.docs) {
          refsToDelete.push(d.ref);
        }
        const storefrontRef = doc(db, 'publicStorefronts', businessSlug);
        const storefrontSnap = await getDoc(storefrontRef);
        if (storefrontSnap.exists() && storefrontSnap.data()?.businessId === businessId) {
          refsToDelete.push(storefrontRef);
        }
      } catch {
        // Ignore if publicStorefront doesn't exist
      }
    }

    for (let i = 0; i < refsToDelete.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of refsToDelete.slice(i, i + 400)) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    await deleteDoc(doc(db, 'businesses', businessId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function seedSampleBusiness(
  uid: string,
  tpl: SampleSeedTemplate,
  overrides?: { name?: string; category?: string; businessCode?: string }
): Promise<Business> {
  const cleanOverrideCode = overrides?.businessCode ? normalizeBusinessCode(overrides.businessCode) : '';
  const biz = await createBusiness(uid, {
    ...tpl.business,
    ...(overrides?.name?.trim() ? { name: overrides.name.trim() } : {}),
    ...(overrides?.category?.trim() ? { category: overrides.category.trim() } : {}),
    ...(isValidBusinessCode(cleanOverrideCode) ? { businessCode: cleanOverrideCode } : {}),
  });
  const batch = writeBatch(db);
  for (const item of tpl.items) {
    const itemId = makeId('itm');
    batch.set(
      doc(db, 'businesses', biz.id, 'items', itemId),
      clean({
        ...item,
        businessId: biz.id,
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  }
  for (const c of tpl.customers) {
    const cId = makeId('cst');
    batch.set(
      doc(db, 'businesses', biz.id, 'customers', cId),
      clean({
        ...c,
        businessId: biz.id,
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  }
  for (const s of tpl.suppliers) {
    const sId = makeId('sup');
    batch.set(
      doc(db, 'businesses', biz.id, 'suppliers', sId),
      clean({
        ...s,
        businessId: biz.id,
        ownerId: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  }
  const ownerStaffId = makeId('stf');
  batch.set(
    doc(db, 'businesses', biz.id, 'staff', ownerStaffId),
    clean({
      businessId: biz.id,
      ownerId: uid,
      name: 'Pemilik Utama',
      role: 'owner',
      maxDiscountPercent: 100,
      canViewHpp: true,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `businesses/${biz.id}`);
  }
  return biz;
}

export interface BusinessBundle {
  items: CatalogItem[];
  customers: Customer[];
  suppliers: Supplier[];
  quotations: Quotation[];
  transactions: Transaction[];
  movements: InventoryMovement[];
  purchases: SupplierPurchase[];
  expenses: Expense[];
  shifts: Shift[];
  staff: StaffMember[];
  publicOrders: PublicOrder[];
}

export async function fetchBusinessBundle(
  uid: string,
  businessId: string,
  role: StaffRole = 'owner'
): Promise<BusinessBundle> {
  const base = `businesses/${businessId}`;
  const loadCol = async <T extends { id: string }>(
    sub: string,
    maxDocs: number,
    orderField?: string
  ): Promise<T[]> => {
    const path = `${base}/${sub}`;
    try {
      const constraints = orderField
        ? [where('ownerId', '==', uid), orderBy(orderField, 'desc'), limit(maxDocs)]
        : [where('ownerId', '==', uid), limit(maxDocs)];
      const snap = await getDocs(query(collection(db, base, sub), ...constraints));
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<T, 'id'>) }) as T);
    } catch (err) {
      // Fallback if composite index isn't ready yet: query without orderBy and sort client-side
      if (orderField) {
        try {
          const snap = await getDocs(
            query(collection(db, base, sub), where('ownerId', '==', uid), limit(maxDocs))
          );
          return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<T, 'id'>) }) as T);
        } catch (fallbackErr) {
          handleFirestoreError(fallbackErr, OperationType.LIST, path);
        }
      }
      handleFirestoreError(err, OperationType.LIST, path);
    }
  };

  const canReadFull = role === 'owner' || role === 'admin';
  const canReadCashier = canReadFull || role === 'cashier';
  const canReadStaff = canReadCashier || role === 'staff';

  const [
    items,
    customers,
    suppliers,
    quotations,
    transactions,
    movements,
    purchases,
    expenses,
    shifts,
    staff,
    publicOrders,
  ] = await Promise.all([
    loadCol<CatalogItem>('items', 200),
    canReadCashier ? loadCol<Customer>('customers', 150) : Promise.resolve([]),
    canReadFull ? loadCol<Supplier>('suppliers', 100) : Promise.resolve([]),
    canReadCashier ? loadCol<Quotation>('quotations', 100) : Promise.resolve([]),
    canReadStaff ? loadCol<Transaction>('transactions', 150) : Promise.resolve([]),
    canReadFull ? loadCol<InventoryMovement>('inventoryMovements', 120) : Promise.resolve([]),
    canReadFull ? loadCol<SupplierPurchase>('purchases', 120) : Promise.resolve([]),
    canReadFull ? loadCol<Expense>('expenses', 120) : Promise.resolve([]),
    canReadCashier ? loadCol<Shift>('shifts', 60) : Promise.resolve([]),
    canReadFull ? loadCol<StaffMember>('staff', 50) : Promise.resolve([]),
    canReadCashier ? loadCol<PublicOrder>('publicOrders', 100) : Promise.resolve([]),
  ]);

  const toMillis = (v: unknown): number => {
    if (!v) return 0;
    if (typeof v === 'object' && v !== null && 'toMillis' in v && typeof (v as { toMillis: () => number }).toMillis === 'function') {
      return (v as { toMillis: () => number }).toMillis();
    }
    if (typeof v === 'string' || typeof v === 'number') {
      const t = new Date(v).getTime();
      return Number.isNaN(t) ? 0 : t;
    }
    return 0;
  };

  const byCreatedDesc = <T extends { createdAt?: unknown }>(arr: T[]) =>
    [...arr].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));

  return {
    items: byCreatedDesc(items),
    customers: byCreatedDesc(customers),
    suppliers: byCreatedDesc(suppliers),
    quotations: byCreatedDesc(quotations),
    transactions: byCreatedDesc(transactions),
    movements: byCreatedDesc(movements),
    purchases: byCreatedDesc(purchases),
    expenses: byCreatedDesc(expenses),
    shifts: byCreatedDesc(shifts),
    staff: byCreatedDesc(staff),
    publicOrders: byCreatedDesc(publicOrders),
  };
}

// ---- Catalog Items ----
export async function saveCatalogItem(
  uid: string,
  businessId: string,
  item: Omit<CatalogItem, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const id = existingId || makeId('itm');
  const path = `businesses/${businessId}/items/${id}`;
  try {
    if (existingId) {
      await updateDoc(
        doc(db, 'businesses', businessId, 'items', id),
        clean({ ...item, updatedAt: serverTimestamp() })
      );
    } else {
      await setDoc(
        doc(db, 'businesses', businessId, 'items', id),
        clean({
          ...item,
          businessId,
          ownerId: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteCatalogItem(businessId: string, itemId: string): Promise<void> {
  const path = `businesses/${businessId}/items/${itemId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'items', itemId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---- Customers ----
export async function saveCustomer(
  uid: string,
  businessId: string,
  payload: Omit<Customer, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const id = existingId || makeId('cst');
  const path = `businesses/${businessId}/customers/${id}`;
  try {
    if (existingId) {
      await updateDoc(
        doc(db, 'businesses', businessId, 'customers', id),
        clean({ ...payload, updatedAt: serverTimestamp() })
      );
    } else {
      await setDoc(
        doc(db, 'businesses', businessId, 'customers', id),
        clean({
          ...payload,
          businessId,
          ownerId: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteCustomer(businessId: string, customerId: string): Promise<void> {
  const path = `businesses/${businessId}/customers/${customerId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'customers', customerId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---- Suppliers ----
export async function saveSupplier(
  uid: string,
  businessId: string,
  payload: Omit<Supplier, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const id = existingId || makeId('sup');
  const path = `businesses/${businessId}/suppliers/${id}`;
  try {
    if (existingId) {
      await updateDoc(
        doc(db, 'businesses', businessId, 'suppliers', id),
        clean({ ...payload, updatedAt: serverTimestamp() })
      );
    } else {
      await setDoc(
        doc(db, 'businesses', businessId, 'suppliers', id),
        clean({
          ...payload,
          businessId,
          ownerId: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteSupplier(businessId: string, supplierId: string): Promise<void> {
  const path = `businesses/${businessId}/suppliers/${supplierId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'suppliers', supplierId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---- Inventory Movements & Supplier Purchases ----
export interface RestockPaymentInput {
  paymentStatus: PaymentStatus;
  paidAmount?: number;
  paymentMethod?: string;
  dueDate?: string;
  purchaseNumber?: string;
}

function buildPurchasePaymentSummary(
  totalAmount: number,
  payment?: RestockPaymentInput
): {
  paymentStatus: PaymentStatus;
  paidTotal: number;
  balanceDue: number;
  payments: PaymentEntry[];
  dueDate?: string;
} {
  const cleanTotal = Math.max(0, Math.round(totalAmount));
  if (cleanTotal === 0) {
    return {
      paymentStatus: 'paid',
      paidTotal: 0,
      balanceDue: 0,
      payments: [],
      dueDate: undefined,
    };
  }
  const reqStatus = payment?.paymentStatus || 'paid';
  const method = clampText(payment?.paymentMethod || 'Tunai', 40) || 'Tunai';
  const nowIso = new Date().toISOString();
  const cleanDue = payment?.dueDate ? clampText(payment.dueDate, 40) : undefined;

  if (reqStatus === 'paid') {
    return {
      paymentStatus: 'paid',
      paidTotal: cleanTotal,
      balanceDue: 0,
      payments: [{ id: makeId('ppay'), method, amount: cleanTotal, paidAt: nowIso }],
      dueDate: undefined,
    };
  }
  if (reqStatus === 'partial') {
    const dp = Math.min(cleanTotal, Math.max(0, Math.round(Number(payment?.paidAmount) || 0)));
    if (dp >= cleanTotal) {
      return {
        paymentStatus: 'paid',
        paidTotal: cleanTotal,
        balanceDue: 0,
        payments: [{ id: makeId('ppay'), method, amount: cleanTotal, paidAt: nowIso }],
        dueDate: undefined,
      };
    }
    if (dp <= 0) {
      return {
        paymentStatus: 'unpaid',
        paidTotal: 0,
        balanceDue: cleanTotal,
        payments: [],
        dueDate: cleanDue,
      };
    }
    return {
      paymentStatus: 'partial',
      paidTotal: dp,
      balanceDue: cleanTotal - dp,
      payments: [{ id: makeId('ppay'), method, amount: dp, paidAt: nowIso, note: 'DP' }],
      dueDate: cleanDue,
    };
  }
  return {
    paymentStatus: 'unpaid',
    paidTotal: 0,
    balanceDue: cleanTotal,
    payments: [],
    dueDate: cleanDue,
  };
}

export async function recordInventoryAdjustment(params: {
  uid: string;
  businessId: string;
  item: CatalogItem;
  variantId?: string;
  type: 'restock' | 'opname' | 'waste';
  qtyInput: number; // for restock: positive added; for waste: positive removed; for opname: target actual stock
  unitCost?: number;
  supplierId?: string;
  supplierName?: string;
  notes?: string;
  createdBy: string;
  purchasePayment?: RestockPaymentInput;
}): Promise<{ newStock: number; newAvgHpp: number }> {
  const {
    uid,
    businessId,
    item,
    variantId,
    type,
    qtyInput,
    unitCost,
    supplierId,
    supplierName,
    notes,
    createdBy,
    purchasePayment,
  } = params;
  const targetVariant =
    variantId && Array.isArray(item.variants)
      ? item.variants.find((v) => v.id === variantId) || null
      : null;

  const currentStock = targetVariant
    ? Number(targetVariant.stock ?? 0)
    : Number(item.stock ?? 0);
  const currentHpp = targetVariant
    ? Number(typeof targetVariant.hpp === 'number' ? targetVariant.hpp : item.hpp + (targetVariant.hppDelta || 0))
    : Number(item.hpp ?? 0);
  const currentBatches = targetVariant ? targetVariant.costBatches : item.costBatches;
  const currentLastPurchaseCost = targetVariant
    ? targetVariant.lastPurchaseCost
    : item.lastPurchaseCost;

  const nowIso = new Date().toISOString();
  const restockQty = type === 'restock' ? Math.max(0, qtyInput) : 0;
  const restockCost = type === 'restock' ? Math.max(0, Math.round(unitCost ?? currentHpp)) : currentHpp;
  const estimatedRestockTotal = type === 'restock' ? Math.round(restockQty * restockCost) : 0;

  const shouldCreatePurchase =
    type === 'restock' &&
    (estimatedRestockTotal > 0 || (purchasePayment && purchasePayment.paymentStatus !== 'paid'));
  const purchaseNumber = shouldCreatePurchase
    ? clampText(
        purchasePayment?.purchaseNumber?.trim() || `PB-${makeId('n').slice(-6).toUpperCase()}`,
        80
      )
    : undefined;

  let qtyDelta = 0;
  let newStock = currentStock;
  let newAvgHpp = currentHpp;
  let totalCost = 0;
  let effectiveLogUnitCost = Math.max(0, Math.round(unitCost ?? currentHpp));
  let nextBatches: StockCostBatch[] = [];
  let nextLastPurchaseCost: number | undefined;
  let nextPreviousPurchaseCost: number | undefined;

  if (type === 'restock') {
    qtyDelta = restockQty;
    const fifoRes = appendFifoBatch({
      batches: currentBatches,
      currentStock,
      currentHpp,
      incomingQty: restockQty,
      unitCost: restockCost,
      batchId: makeId('bat'),
      receivedAt: nowIso,
      supplierId,
      supplierName,
      referenceDoc: purchaseNumber,
      manualHpp: item.manualHpp,
      previousLastPurchaseCost: currentLastPurchaseCost,
    });
    newStock = fifoRes.nextStock;
    newAvgHpp = fifoRes.nextActiveHpp;
    nextBatches = fifoRes.nextBatches;
    nextLastPurchaseCost = fifoRes.lastPurchaseCost;
    nextPreviousPurchaseCost = fifoRes.previousPurchaseCost;
    totalCost = Math.round(restockQty * restockCost);
    effectiveLogUnitCost = restockCost;
  } else if (type === 'waste') {
    const qty = Math.max(0, qtyInput);
    qtyDelta = -qty;
    const fifoRes = consumeFifoBatches({
      batches: currentBatches,
      currentStock,
      fallbackHpp: currentHpp,
      qtyNeeded: qty,
      manualHpp: item.manualHpp,
    });
    newStock = fifoRes.nextStock;
    newAvgHpp = fifoRes.nextActiveHpp;
    nextBatches = fifoRes.nextBatches;
    totalCost = fifoRes.totalCost;
    effectiveLogUnitCost = qty > 0 ? fifoRes.weightedUnitHpp : currentHpp;
  } else {
    // opname: set stock to actual count
    const actual = Math.max(0, qtyInput);
    qtyDelta = roundQty(actual - currentStock);
    const fifoRes = adjustFifoStockToTarget({
      batches: currentBatches,
      currentStock,
      currentHpp,
      targetStock: actual,
      manualHpp: item.manualHpp,
    });
    newStock = fifoRes.nextStock;
    newAvgHpp = fifoRes.nextActiveHpp;
    nextBatches = fifoRes.nextBatches;
    totalCost = fifoRes.consumedCost;
    effectiveLogUnitCost =
      Math.abs(qtyDelta) > 0 ? Math.round(totalCost / Math.abs(qtyDelta)) : currentHpp;
  }

  const batch = writeBatch(db);
  const itemRef = doc(db, 'businesses', businessId, 'items', item.id);
  if (targetVariant && Array.isArray(item.variants)) {
    const nextVariants = item.variants.map((v) =>
      v.id === targetVariant.id
        ? {
            ...v,
            stock: newStock,
            hpp: newAvgHpp,
            hppDelta: Math.round(newAvgHpp - (item.hpp || 0)),
            costBatches: nextBatches,
            ...(type === 'restock'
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
    const totalStock = roundQty(
      nextVariants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0)
    );
    batch.update(
      itemRef,
      clean({
        variants: nextVariants,
        stock: totalStock,
        updatedAt: serverTimestamp(),
      })
    );
  } else {
    batch.update(
      itemRef,
      clean({
        stock: newStock,
        hpp: newAvgHpp,
        costBatches: nextBatches,
        ...(type === 'restock'
          ? {
              lastPurchaseCost: nextLastPurchaseCost,
              previousPurchaseCost: nextPreviousPurchaseCost,
            }
          : {}),
        updatedAt: serverTimestamp(),
      })
    );
  }

  const displayName = targetVariant ? `${item.name} (${targetVariant.name})` : item.name;
  const movId = makeId('mov');
  batch.set(
    doc(db, 'businesses', businessId, 'inventoryMovements', movId),
    clean({
      businessId,
      ownerId: uid,
      itemId: clampText(item.id, 128),
      itemName: clampText(displayName, 140),
      type,
      qtyDelta: safeNum(qtyDelta),
      unit: clampText(item.unit, 24),
      unitCost: safeNum(effectiveLogUnitCost),
      totalCost: safeNum(totalCost),
      newAvgHpp: safeNum(newAvgHpp),
      newStock: safeNum(newStock),
      supplierId: supplierId ? clampText(supplierId, 128) : undefined,
      supplierName: supplierName ? clampText(supplierName, 120) : undefined,
      referenceDoc: purchaseNumber,
      notes: notes ? clampText(notes, 300) : undefined,
      createdBy: clampText(createdBy || 'Owner', 120),
      createdAt: serverTimestamp(),
    })
  );

  if (shouldCreatePurchase && purchaseNumber) {
    const paySummary = buildPurchasePaymentSummary(totalCost, purchasePayment);
    const purId = makeId('pur');
    const purLine: PurchaseLine = {
      itemId: clampText(item.id, 128),
      ...(targetVariant ? { variantId: clampText(targetVariant.id, 128) } : {}),
      itemName: clampText(displayName, 140),
      qty: safeNum(qtyDelta),
      unit: clampText(item.unit, 24),
      unitCost: safeNum(restockCost),
      totalCost: safeNum(totalCost),
    };
    batch.set(
      doc(db, 'businesses', businessId, 'purchases', purId),
      clean({
        businessId,
        ownerId: uid,
        purchaseNumber,
        supplierId: supplierId ? clampText(supplierId, 128) : undefined,
        supplierName: supplierName ? clampText(supplierName, 120) : undefined,
        lines: [purLine],
        totalAmount: safeNum(totalCost),
        paidTotal: safeNum(paySummary.paidTotal),
        balanceDue: safeNum(paySummary.balanceDue),
        paymentStatus: paySummary.paymentStatus,
        payments: paySummary.payments,
        dueDate: paySummary.dueDate,
        notes: notes ? clampText(notes, 300) : undefined,
        createdBy: clampText(createdBy || 'Owner', 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  }

  try {
    await batch.commit();
    return { newStock, newAvgHpp };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `businesses/${businessId}/inventoryMovements`);
  }
}

export async function receiveSupplierPurchaseAtomic(params: {
  uid: string;
  businessId: string;
  lines: {
    item: CatalogItem;
    variantId?: string;
    qty: number;
    unitCost: number;
  }[];
  supplierId?: string;
  supplierName?: string;
  notes?: string;
  createdBy: string;
  purchasePayment: RestockPaymentInput;
}): Promise<{ purchaseId: string; purchaseNumber: string }> {
  const {
    uid,
    businessId,
    lines,
    supplierId,
    supplierName,
    notes,
    createdBy,
    purchasePayment,
  } = params;
  const batch = writeBatch(db);
  const nowIso = new Date().toISOString();
  const purchaseNumber = clampText(
    purchasePayment.purchaseNumber?.trim() || `PB-${makeId('n').slice(-6).toUpperCase()}`,
    80
  );

  // Group updates by itemId so multiple variants of the same item share one write
  const itemState = new Map<
    string,
    {
      item: CatalogItem;
      stock: number;
      hpp: number;
      costBatches?: StockCostBatch[];
      lastPurchaseCost?: number;
      previousPurchaseCost?: number;
      variants?: NonNullable<CatalogItem['variants']>;
    }
  >();

  const purchaseLines: PurchaseLine[] = [];
  let grandTotal = 0;

  for (const row of lines) {
    const qty = Math.max(0, roundQty(row.qty));
    if (qty <= 0) continue;
    const cost = Math.max(0, Math.round(row.unitCost));
    const lineTotal = Math.round(qty * cost);
    grandTotal += lineTotal;

    const existingState = itemState.get(row.item.id) || {
      item: row.item,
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
      row.variantId && existingState.variants
        ? existingState.variants.find((v) => v.id === row.variantId) || null
        : null;

    const currentStock = targetVar ? Number(targetVar.stock ?? 0) : existingState.stock;
    const currentHpp = targetVar
      ? Number(typeof targetVar.hpp === 'number' ? targetVar.hpp : existingState.hpp + (targetVar.hppDelta || 0))
      : existingState.hpp;

    const fifoRes = appendFifoBatch({
      batches: targetVar ? targetVar.costBatches : existingState.costBatches,
      currentStock,
      currentHpp,
      incomingQty: qty,
      unitCost: cost,
      batchId: makeId('bat'),
      receivedAt: nowIso,
      supplierId,
      supplierName,
      referenceDoc: purchaseNumber,
      manualHpp: row.item.manualHpp,
      previousLastPurchaseCost: targetVar
        ? targetVar.lastPurchaseCost
        : existingState.lastPurchaseCost,
    });

    const newStock = fifoRes.nextStock;
    const newAvgHpp = fifoRes.nextActiveHpp;

    if (targetVar && existingState.variants) {
      targetVar.stock = newStock;
      targetVar.hpp = newAvgHpp;
      targetVar.hppDelta = Math.round(newAvgHpp - (existingState.hpp || 0));
      targetVar.costBatches = fifoRes.nextBatches;
      targetVar.lastPurchaseCost = fifoRes.lastPurchaseCost;
      if (fifoRes.previousPurchaseCost !== undefined) {
        targetVar.previousPurchaseCost = fifoRes.previousPurchaseCost;
      }
      existingState.stock = roundQty(
        existingState.variants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0)
      );
    } else {
      existingState.stock = newStock;
      existingState.hpp = newAvgHpp;
      existingState.costBatches = fifoRes.nextBatches;
      existingState.lastPurchaseCost = fifoRes.lastPurchaseCost;
      existingState.previousPurchaseCost = fifoRes.previousPurchaseCost;
    }
    itemState.set(row.item.id, existingState);

    const displayName = targetVar ? `${row.item.name} (${targetVar.name})` : row.item.name;
    purchaseLines.push({
      itemId: clampText(row.item.id, 128),
      ...(targetVar ? { variantId: clampText(targetVar.id, 128) } : {}),
      itemName: clampText(displayName, 140),
      qty: safeNum(qty),
      unit: clampText(row.item.unit, 24),
      unitCost: safeNum(cost),
      totalCost: safeNum(lineTotal),
    });

    const movId = makeId('mov');
    batch.set(
      doc(db, 'businesses', businessId, 'inventoryMovements', movId),
      clean({
        businessId,
        ownerId: uid,
        itemId: clampText(row.item.id, 128),
        itemName: clampText(displayName, 140),
        type: 'restock',
        qtyDelta: safeNum(qty),
        unit: clampText(row.item.unit, 24),
        unitCost: safeNum(cost),
        totalCost: safeNum(lineTotal),
        newAvgHpp: safeNum(newAvgHpp),
        newStock: safeNum(newStock),
        supplierId: supplierId ? clampText(supplierId, 128) : undefined,
        supplierName: supplierName ? clampText(supplierName, 120) : undefined,
        referenceDoc: purchaseNumber,
        notes: notes ? clampText(notes, 300) : undefined,
        createdBy: clampText(createdBy || 'Owner', 120),
        createdAt: serverTimestamp(),
      })
    );
  }

  itemState.forEach((st, itemId) => {
    const itemRef = doc(db, 'businesses', businessId, 'items', itemId);
    if (st.variants) {
      batch.update(
        itemRef,
        clean({
          variants: st.variants,
          stock: st.stock,
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      batch.update(
        itemRef,
        clean({
          stock: st.stock,
          hpp: st.hpp,
          costBatches: st.costBatches ?? [],
          lastPurchaseCost: st.lastPurchaseCost,
          previousPurchaseCost: st.previousPurchaseCost,
          updatedAt: serverTimestamp(),
        })
      );
    }
  });

  const paySummary = buildPurchasePaymentSummary(grandTotal, purchasePayment);
  const purchaseId = makeId('pur');
  batch.set(
    doc(db, 'businesses', businessId, 'purchases', purchaseId),
    clean({
      businessId,
      ownerId: uid,
      purchaseNumber,
      supplierId: supplierId ? clampText(supplierId, 128) : undefined,
      supplierName: supplierName ? clampText(supplierName, 120) : undefined,
      lines: purchaseLines,
      totalAmount: safeNum(grandTotal),
      paidTotal: safeNum(paySummary.paidTotal),
      balanceDue: safeNum(paySummary.balanceDue),
      paymentStatus: paySummary.paymentStatus,
      payments: paySummary.payments,
      dueDate: paySummary.dueDate,
      notes: notes ? clampText(notes, 300) : undefined,
      createdBy: clampText(createdBy || 'Owner', 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  try {
    await batch.commit();
    return { purchaseId, purchaseNumber };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `businesses/${businessId}/purchases/${purchaseId}`);
  }
}

export async function addPurchasePayment(params: {
  businessId: string;
  purchase: SupplierPurchase;
  payment: PaymentEntry;
}): Promise<void> {
  const { businessId, purchase, payment } = params;
  const path = `businesses/${businessId}/purchases/${purchase.id}`;
  const cleanAmt = Math.max(0, Math.round(payment.amount));
  const nextPayments = [
    ...(purchase.payments || []),
    {
      id: payment.id,
      method: clampText(payment.method || 'Tunai', 40) || 'Tunai',
      amount: cleanAmt,
      paidAt: clampText(payment.paidAt || new Date().toISOString(), 60),
      ...(payment.note ? { note: clampText(payment.note, 200) } : {}),
    },
  ].slice(-50);
  const nextPaid = Math.min(purchase.totalAmount, Math.round((purchase.paidTotal || 0) + cleanAmt));
  const nextBalance = Math.max(0, Math.round(purchase.totalAmount - nextPaid));
  const nextStatus: PaymentStatus =
    nextBalance <= 0 ? 'paid' : nextPaid > 0 ? 'partial' : 'unpaid';

  try {
    await updateDoc(doc(db, 'businesses', businessId, 'purchases', purchase.id), {
      payments: nextPayments,
      paidTotal: nextPaid,
      balanceDue: nextBalance,
      paymentStatus: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteSupplierPurchase(businessId: string, purchaseId: string): Promise<void> {
  const path = `businesses/${businessId}/purchases/${purchaseId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'purchases', purchaseId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---- Quotations ----
export async function saveQuotation(
  uid: string,
  businessId: string,
  payload: Omit<Quotation, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const id = existingId || makeId('quo');
  const path = `businesses/${businessId}/quotations/${id}`;
  try {
    if (existingId) {
      await updateDoc(
        doc(db, 'businesses', businessId, 'quotations', id),
        clean({
          title: payload.title,
          customerId: payload.customerId,
          customerName: payload.customerName,
          customerPhone: payload.customerPhone,
          channel: payload.channel,
          lines: payload.lines,
          charges: payload.charges,
          settings: payload.settings,
          summary: payload.summary,
          notes: payload.notes,
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      await setDoc(
        doc(db, 'businesses', businessId, 'quotations', id),
        clean({
          ...payload,
          businessId,
          ownerId: uid,
          status: 'draft',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function markQuotationConverted(
  businessId: string,
  quotationId: string,
  transactionId: string
): Promise<void> {
  const path = `businesses/${businessId}/quotations/${quotationId}`;
  try {
    await updateDoc(doc(db, 'businesses', businessId, 'quotations', quotationId), {
      status: 'converted',
      convertedTransactionId: transactionId,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteQuotation(businessId: string, quotationId: string): Promise<void> {
  const path = `businesses/${businessId}/quotations/${quotationId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'quotations', quotationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---- Transactions ----
export async function createTransactionAtomic(params: {
  uid: string;
  business: Business;
  payload: Omit<Transaction, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>;
  catalogItems: CatalogItem[];
  customer?: Customer | null;
  activeShift?: Shift | null;
}): Promise<string> {
  const { uid, business, payload, catalogItems, customer, activeShift } = params;
  const txId = makeId('trx');
  const batch = writeBatch(db);

  const fifoSale = applyFifoSaleToItems(catalogItems, payload.lines);
  const finalSummary = calculateBilling(fifoSale.updatedLines, payload.charges, payload.settings);

  batch.set(
    doc(db, 'businesses', business.id, 'transactions', txId),
    clean({
      ...payload,
      lines: fifoSale.updatedLines,
      summary: finalSummary,
      docNumber: clampText(payload.docNumber, 64),
      customerName: payload.customerName !== undefined ? clampText(payload.customerName, 120) : undefined,
      customerPhone: payload.customerPhone !== undefined ? clampText(payload.customerPhone, 40) : undefined,
      customerTaxId: payload.customerTaxId !== undefined ? clampText(payload.customerTaxId, 40) : undefined,
      tableOrRef: payload.tableOrRef !== undefined ? clampText(payload.tableOrRef, 80) : undefined,
      orderStatus: payload.orderStatus !== undefined ? clampText(payload.orderStatus, 60) : undefined,
      estimatedFinish: payload.estimatedFinish !== undefined ? clampText(payload.estimatedFinish, 40) : undefined,
      dueDate: payload.dueDate !== undefined ? clampText(payload.dueDate, 40) : undefined,
      notes: payload.notes !== undefined ? clampText(payload.notes, 500) : undefined,
      cashierName: clampText(payload.cashierName || 'Owner', 120),
      paidTotal: Math.max(0, Math.round(safeNum(payload.paidTotal))),
      balanceDue: Math.round(safeNum(payload.balanceDue)),
      businessId: business.id,
      ownerId: uid,
      voided: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  // Increment business document sequence
  batch.update(doc(db, 'businesses', business.id), {
    nextSequence: Math.max(1, Math.round(safeNum(business.nextSequence, 1))) + 1,
    updatedAt: serverTimestamp(),
  });

  // Deduct stock & FIFO cost batches for direct items and create audit movements
  for (const it of fifoSale.touchedItems) {
    const itemRef = doc(db, 'businesses', business.id, 'items', it.id);
    if (Array.isArray(it.variants) && it.variants.some((v) => typeof v.stock === 'number')) {
      batch.update(
        itemRef,
        clean({
          variants: it.variants,
          stock: safeNum(it.stock),
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      batch.update(
        itemRef,
        clean({
          stock: safeNum(it.stock),
          hpp: safeNum(it.hpp),
          costBatches: it.costBatches ?? [],
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  for (const mov of fifoSale.movements) {
    const movId = makeId('mov');
    batch.set(
      doc(db, 'businesses', business.id, 'inventoryMovements', movId),
      clean({
        businessId: business.id,
        ownerId: uid,
        itemId: clampText(mov.itemId, 128),
        itemName: clampText(mov.itemName, 140),
        type: 'sale',
        qtyDelta: -safeNum(mov.qty),
        unit: clampText(mov.unit, 24),
        unitCost: safeNum(mov.unitCost),
        totalCost: safeNum(mov.totalCost),
        newAvgHpp: safeNum(mov.newActiveHpp),
        newStock: safeNum(mov.newStock),
        referenceDoc: clampText(payload.docNumber, 80),
        createdBy: clampText(payload.cashierName || 'Owner', 120),
        createdAt: serverTimestamp(),
      })
    );
  }

  // Update customer receivable balance if unpaid / partial
  if (customer && payload.balanceDue > 0) {
    batch.update(doc(db, 'businesses', business.id, 'customers', customer.id), {
      receivableBalance: Math.max(0, Math.round((customer.receivableBalance || 0) + payload.balanceDue)),
      updatedAt: serverTimestamp(),
    });
  }

  // Update active shift cash totals
  if (activeShift && activeShift.status === 'open') {
    const cashPaid = payload.payments
      .filter((p) => p.method.toLowerCase().includes('tunai') || p.method.toLowerCase().includes('cash'))
      .reduce((s, p) => s + p.amount, 0);
    const nextCashSales = Math.round((activeShift.cashSales ?? 0) + cashPaid);
    const nextRounding = Math.round((activeShift.roundingDiff ?? 0) + (finalSummary.roundingDiff ?? 0));
    const expected = Math.round(
      activeShift.openingCash + nextCashSales + (activeShift.cashIn ?? 0) - (activeShift.cashOut ?? 0)
    );
    batch.update(doc(db, 'businesses', business.id, 'shifts', activeShift.id), {
      cashSales: nextCashSales,
      roundingDiff: nextRounding,
      expectedCash: expected,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return txId;
  } catch (err) {
    const itemIds = fifoSale.touchedItems.map((it) => it.id);
    const customerIds = customer && payload.balanceDue > 0 ? [customer.id] : [];
    await reportBatchError(err, OperationType.WRITE, `businesses/${business.id}/transactions`, {
      businessId: business.id,
      ownerId: uid,
      itemIds,
      customerIds,
      shiftId: activeShift && activeShift.status === 'open' ? activeShift.id : null,
      movementCount: fifoSale.movements.length,
      updatesBusinessSeq: true,
    });
    throw err;
  }
}

export async function updateTransactionOrderStatus(
  businessId: string,
  txId: string,
  patch: { orderStatus?: string; estimatedFinish?: string; tableOrRef?: string; notes?: string }
): Promise<void> {
  const path = `businesses/${businessId}/transactions/${txId}`;
  const sanitizedPatch = clean({
    orderStatus: patch.orderStatus !== undefined ? clampText(patch.orderStatus, 60) : undefined,
    estimatedFinish: patch.estimatedFinish !== undefined ? clampText(patch.estimatedFinish, 40) : undefined,
    tableOrRef: patch.tableOrRef !== undefined ? clampText(patch.tableOrRef, 80) : undefined,
    notes: patch.notes !== undefined ? clampText(patch.notes, 500) : undefined,
    updatedAt: serverTimestamp(),
  });
  try {
    await updateDoc(doc(db, 'businesses', businessId, 'transactions', txId), sanitizedPatch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function addTransactionPayment(params: {
  businessId: string;
  tx: Transaction;
  payment: PaymentEntry;
  customer?: Customer | null;
}): Promise<void> {
  const { businessId, tx, payment, customer } = params;
  const payments = [...tx.payments, payment];
  const paidTotal = Math.round(payments.reduce((s, p) => s + p.amount, 0));
  const balanceDue = Math.max(0, Math.round(tx.summary.grandTotal - paidTotal));
  const paymentStatus = balanceDue <= 0 ? 'paid' : paidTotal > 0 ? 'partial' : 'unpaid';

  const batch = writeBatch(db);
  batch.update(doc(db, 'businesses', businessId, 'transactions', tx.id), {
    payments: payments.map((p) => clean(p as unknown as Record<string, unknown>)),
    paidTotal,
    balanceDue,
    paymentStatus,
    updatedAt: serverTimestamp(),
  });
  if (customer) {
    batch.update(doc(db, 'businesses', businessId, 'customers', customer.id), {
      receivableBalance: Math.max(0, Math.round((customer.receivableBalance || 0) - payment.amount)),
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (err) {
    await reportBatchError(err, OperationType.UPDATE, `businesses/${businessId}/transactions/${tx.id}`, {
      businessId,
      ownerId: tx.ownerId,
      txId: tx.id,
      customerIds: customer ? [customer.id] : [],
    });
  }
}

export async function voidTransactionAtomic(params: {
  uid: string;
  businessId: string;
  tx: Transaction;
  reason: string;
  voidedBy: string;
  catalogItems: CatalogItem[];
  customer?: Customer | null;
}): Promise<void> {
  const { uid, businessId, tx, reason, voidedBy, catalogItems, customer } = params;
  const batch = writeBatch(db);
  batch.update(doc(db, 'businesses', businessId, 'transactions', tx.id), {
    voided: true,
    voidReason: reason.slice(0, 300),
    voidedBy: voidedBy.slice(0, 120),
    voidedAt: new Date().toISOString(),
    orderStatus: 'Dibatalkan',
    updatedAt: serverTimestamp(),
  });

  // Restore direct item stock & FIFO batches (per-variant when variant tracks its own stock)
  const fifoRestore = restoreFifoSaleToItems(catalogItems, tx.lines);
  for (const it of fifoRestore.touchedItems) {
    const itemRef = doc(db, 'businesses', businessId, 'items', it.id);
    if (Array.isArray(it.variants) && it.variants.some((v) => typeof v.stock === 'number')) {
      batch.update(
        itemRef,
        clean({ variants: it.variants, stock: safeNum(it.stock), updatedAt: serverTimestamp() })
      );
    } else {
      batch.update(
        itemRef,
        clean({
          stock: safeNum(it.stock),
          hpp: safeNum(it.hpp),
          costBatches: it.costBatches ?? [],
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  const movDebug: Record<string, unknown>[] = [];
  for (const mov of fifoRestore.movements) {
    const movId = makeId('mov');
    const movPayload = clean({
      businessId,
      ownerId: uid,
      itemId: clampText(mov.itemId, 128),
      itemName: clampText(mov.itemName, 140),
      type: 'void_return',
      qtyDelta: safeNum(mov.qty),
      unit: clampText(mov.unit, 24),
      unitCost: safeNum(mov.unitCost),
      totalCost: safeNum(mov.totalCost),
      newAvgHpp: safeNum(mov.newActiveHpp),
      newStock: safeNum(mov.newStock),
      referenceDoc: clampText(tx.docNumber, 80),
      notes: clampText(`Void: ${reason}`, 300),
      createdBy: clampText(voidedBy || 'Owner', 120),
      createdAt: serverTimestamp(),
    });
    const movBad = Object.keys(movPayload).filter((k) => !ALLOWED_MOV_KEYS.has(k));
    movDebug.push({
      id: String(movPayload.itemId || '').slice(-6),
      d: movPayload.qtyDelta,
      s: movPayload.newStock,
      c: movPayload.unitCost,
      bad: movBad.length ? movBad : undefined,
    });
    batch.set(doc(db, 'businesses', businessId, 'inventoryMovements', movId), movPayload);
  }

  // Reverse remaining receivable on customer
  if (customer && safeNum(tx.balanceDue) > 0) {
    batch.update(doc(db, 'businesses', businessId, 'customers', customer.id), {
      receivableBalance: Math.max(0, Math.round(safeNum(customer.receivableBalance) - safeNum(tx.balanceDue))),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    await reportBatchError(err, OperationType.UPDATE, `businesses/${businessId}/transactions/${tx.id}`, {
      businessId,
      ownerId: uid,
      txId: tx.id,
      itemIds: fifoRestore.touchedItems.map((it) => it.id),
      customerIds: customer && safeNum(tx.balanceDue) > 0 ? [customer.id] : [],
      movementCount: movDebug.length,
      writeDebug: {
        kind: 'void',
        rLen: reason.length,
        bLen: voidedBy.length,
        docLen: String(tx.docNumber || '').length,
        mov: movDebug,
      },
    });
  }
}

export async function deleteTransactionAtomic(params: {
  businessId: string;
  tx: Transaction;
  catalogItems: CatalogItem[];
  customer?: Customer | null;
  activeShift?: Shift | null;
}): Promise<void> {
  const { businessId, tx, catalogItems, customer, activeShift } = params;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'businesses', businessId, 'transactions', tx.id));

  // Reverse stock, FIFO batches, receivable, and open shift totals only if not already voided
  if (!tx.voided) {
    const fifoRestore = restoreFifoSaleToItems(catalogItems, tx.lines);
    for (const it of fifoRestore.touchedItems) {
      const itemRef = doc(db, 'businesses', businessId, 'items', it.id);
      if (Array.isArray(it.variants) && it.variants.some((v) => typeof v.stock === 'number')) {
        batch.update(
          itemRef,
          clean({ variants: it.variants, stock: safeNum(it.stock), updatedAt: serverTimestamp() })
        );
      } else {
        batch.update(
          itemRef,
          clean({
            stock: safeNum(it.stock),
            hpp: safeNum(it.hpp),
            costBatches: it.costBatches ?? [],
            updatedAt: serverTimestamp(),
          })
        );
      }
    }

    if (customer && tx.balanceDue > 0) {
      batch.update(doc(db, 'businesses', businessId, 'customers', customer.id), {
        receivableBalance: Math.max(0, Math.round((customer.receivableBalance || 0) - tx.balanceDue)),
        updatedAt: serverTimestamp(),
      });
    }

    if (activeShift && activeShift.status === 'open' && tx.shiftId === activeShift.id) {
      const cashPaid = (tx.payments || [])
        .filter((p) => p.method.toLowerCase().includes('tunai') || p.method.toLowerCase().includes('cash'))
        .reduce((s, p) => s + p.amount, 0);
      const nextCashSales = Math.max(0, Math.round((activeShift.cashSales ?? 0) - cashPaid));
      const nextRounding = Math.round((activeShift.roundingDiff ?? 0) - (tx.summary.roundingDiff ?? 0));
      const expected = Math.round(
        activeShift.openingCash + nextCashSales + (activeShift.cashIn ?? 0) - (activeShift.cashOut ?? 0)
      );
      batch.update(doc(db, 'businesses', businessId, 'shifts', activeShift.id), {
        cashSales: nextCashSales,
        roundingDiff: nextRounding,
        expectedCash: expected,
        updatedAt: serverTimestamp(),
      });
    }
  }

  // Collect stock movement & void return logs tied to this transaction
  const ownerId = tx.ownerId || auth.currentUser?.uid || '';
  const refDoc = clampText(tx.docNumber || '', 80);
  const movPath = `businesses/${businessId}/inventoryMovements`;
  let matchingMovementRefs: ReturnType<typeof doc>[] = [];
  if (ownerId && refDoc) {
    try {
      const snap = await getDocs(
        query(
          collection(db, 'businesses', businessId, 'inventoryMovements'),
          where('ownerId', '==', ownerId),
          where('referenceDoc', '==', refDoc),
          limit(200)
        )
      );
      matchingMovementRefs = snap.docs
        .filter((d) => {
          const data = d.data() as { referenceDoc?: string; type?: string };
          return (
            data.referenceDoc === refDoc &&
            (data.type === 'sale' || data.type === 'void_return')
          );
        })
        .map((d) => d.ref);
    } catch {
      try {
        const fallbackSnap = await getDocs(
          query(
            collection(db, 'businesses', businessId, 'inventoryMovements'),
            where('ownerId', '==', ownerId),
            limit(500)
          )
        );
        matchingMovementRefs = fallbackSnap.docs
          .filter((d) => {
            const data = d.data() as { referenceDoc?: string; type?: string };
            return (
              data.referenceDoc === refDoc &&
              (data.type === 'sale' || data.type === 'void_return')
            );
          })
          .map((d) => d.ref);
      } catch (listErr) {
        handleFirestoreError(listErr, OperationType.LIST, movPath);
      }
    }
  }

  // Delete matching logs inside the same atomic batch when within Firestore's 500-write limit
  const primaryDeletes = matchingMovementRefs.slice(0, 350);
  const overflowDeletes = matchingMovementRefs.slice(350);
  for (const ref of primaryDeletes) {
    batch.delete(ref);
  }

  try {
    await batch.commit();
    for (let i = 0; i < overflowDeletes.length; i += 400) {
      const extraBatch = writeBatch(db);
      for (const ref of overflowDeletes.slice(i, i + 400)) {
        extraBatch.delete(ref);
      }
      await extraBatch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `businesses/${businessId}/transactions/${tx.id}`);
  }
}

export async function updateTransactionAtomic(params: {
  businessId: string;
  oldTx: Transaction;
  patch: {
    docType: Transaction['docType'];
    channel?: Transaction['channel'];
    customerId?: string;
    customerName?: string;
    customerPhone?: string;
    customerTaxId?: string;
    tableOrRef?: string;
    orderStatus?: string;
    estimatedFinish?: string;
    dueDate?: string;
    lines: Transaction['lines'];
    charges: Transaction['charges'];
    settings: Transaction['settings'];
    summary: Transaction['summary'];
    payments: PaymentEntry[];
    paidTotal: number;
    balanceDue: number;
    paymentStatus: Transaction['paymentStatus'];
    notes?: string;
  };
  catalogItems: CatalogItem[];
  oldCustomer?: Customer | null;
  newCustomer?: Customer | null;
  activeShift?: Shift | null;
}): Promise<void> {
  const { businessId, oldTx, patch, catalogItems, oldCustomer, newCustomer, activeShift } = params;
  const batch = writeBatch(db);

  // Reconcile stock & FIFO cost batches (restore old lines, consume new lines)
  const fifoEdit = reconcileFifoEditToItems(catalogItems, oldTx.lines, patch.lines);
  const finalSummary = calculateBilling(fifoEdit.updatedNewLines, patch.charges, patch.settings);

  batch.update(
    doc(db, 'businesses', businessId, 'transactions', oldTx.id),
    clean({
      docType: patch.docType,
      channel: patch.channel,
      customerId: clampText(patch.customerId ?? '', 128),
      customerName: clampText(patch.customerName ?? '', 120),
      customerPhone: clampText(patch.customerPhone ?? '', 40),
      customerTaxId: clampText(patch.customerTaxId ?? '', 40),
      tableOrRef: clampText(patch.tableOrRef ?? '', 80),
      orderStatus: clampText(patch.orderStatus ?? '', 60),
      estimatedFinish: clampText(patch.estimatedFinish ?? '', 40),
      dueDate: clampText(patch.dueDate ?? '', 40),
      lines: fifoEdit.updatedNewLines,
      charges: patch.charges,
      settings: patch.settings,
      summary: finalSummary,
      payments: patch.payments,
      paidTotal: Math.max(0, Math.round(safeNum(patch.paidTotal))),
      balanceDue: Math.round(safeNum(patch.balanceDue)),
      paymentStatus: patch.paymentStatus,
      notes: clampText(patch.notes ?? '', 500),
      updatedAt: serverTimestamp(),
    })
  );

  for (const it of fifoEdit.touchedItems) {
    const itemRef = doc(db, 'businesses', businessId, 'items', it.id);
    if (Array.isArray(it.variants) && it.variants.some((v) => typeof v.stock === 'number')) {
      batch.update(
        itemRef,
        clean({ variants: it.variants, stock: safeNum(it.stock), updatedAt: serverTimestamp() })
      );
    } else {
      batch.update(
        itemRef,
        clean({
          stock: safeNum(it.stock),
          hpp: safeNum(it.hpp),
          costBatches: it.costBatches ?? [],
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  // Reconcile customer receivable balance
  const oldDue = Math.max(0, Math.round(oldTx.balanceDue || 0));
  const newDue = Math.max(0, Math.round(patch.balanceDue || 0));
  if (oldCustomer && newCustomer && oldCustomer.id === newCustomer.id) {
    const dueDiff = newDue - oldDue;
    if (dueDiff !== 0) {
      batch.update(doc(db, 'businesses', businessId, 'customers', oldCustomer.id), {
        receivableBalance: Math.max(0, Math.round((oldCustomer.receivableBalance || 0) + dueDiff)),
        updatedAt: serverTimestamp(),
      });
    }
  } else {
    if (oldCustomer && oldDue > 0) {
      batch.update(doc(db, 'businesses', businessId, 'customers', oldCustomer.id), {
        receivableBalance: Math.max(0, Math.round((oldCustomer.receivableBalance || 0) - oldDue)),
        updatedAt: serverTimestamp(),
      });
    }
    if (newCustomer && newDue > 0) {
      batch.update(doc(db, 'businesses', businessId, 'customers', newCustomer.id), {
        receivableBalance: Math.max(0, Math.round((newCustomer.receivableBalance || 0) + newDue)),
        updatedAt: serverTimestamp(),
      });
    }
  }

  // Reconcile open shift cash & rounding totals if linked to active open shift
  if (activeShift && activeShift.status === 'open' && oldTx.shiftId === activeShift.id) {
    const isCash = (m: string) =>
      m.toLowerCase().includes('tunai') || m.toLowerCase().includes('cash');
    const oldCash = (oldTx.payments || []).filter((p) => isCash(p.method)).reduce((s, p) => s + p.amount, 0);
    const newCash = (patch.payments || []).filter((p) => isCash(p.method)).reduce((s, p) => s + p.amount, 0);
    const cashDelta = Math.round(newCash - oldCash);
    const roundingDelta = Math.round((patch.summary.roundingDiff ?? 0) - (oldTx.summary.roundingDiff ?? 0));
    if (cashDelta !== 0 || roundingDelta !== 0) {
      const nextCashSales = Math.max(0, Math.round((activeShift.cashSales ?? 0) + cashDelta));
      const nextRounding = Math.round((activeShift.roundingDiff ?? 0) + roundingDelta);
      const expected = Math.round(
        activeShift.openingCash + nextCashSales + (activeShift.cashIn ?? 0) - (activeShift.cashOut ?? 0)
      );
      batch.update(doc(db, 'businesses', businessId, 'shifts', activeShift.id), {
        cashSales: nextCashSales,
        roundingDiff: nextRounding,
        expectedCash: expected,
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    const touchedCustomers: string[] = [];
    if (oldCustomer && newCustomer && oldCustomer.id === newCustomer.id) {
      if (newDue - oldDue !== 0) touchedCustomers.push(oldCustomer.id);
    } else {
      if (oldCustomer && oldDue > 0) touchedCustomers.push(oldCustomer.id);
      if (newCustomer && newDue > 0) touchedCustomers.push(newCustomer.id);
    }
    const touchedShift =
      activeShift && activeShift.status === 'open' && oldTx.shiftId === activeShift.id
        ? activeShift.id
        : null;
    await reportBatchError(err, OperationType.UPDATE, `businesses/${businessId}/transactions/${oldTx.id}`, {
      businessId,
      ownerId: oldTx.ownerId,
      txId: oldTx.id,
      itemIds: fifoEdit.touchedItems.map((it) => it.id),
      customerIds: touchedCustomers,
      shiftId: touchedShift,
    });
  }
}

// ---- Expenses (OpEx) ----
export async function saveExpense(
  uid: string,
  businessId: string,
  payload: Omit<Expense, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const id = existingId || makeId('exp');
  const path = `businesses/${businessId}/expenses/${id}`;
  try {
    if (existingId) {
      await updateDoc(doc(db, 'businesses', businessId, 'expenses', id), clean({ ...payload, updatedAt: serverTimestamp() }));
    } else {
      await setDoc(
        doc(db, 'businesses', businessId, 'expenses', id),
        clean({
          ...payload,
          businessId,
          ownerId: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteExpense(businessId: string, expenseId: string): Promise<void> {
  const path = `businesses/${businessId}/expenses/${expenseId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'expenses', expenseId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---- Shifts ----
export async function openShift(
  uid: string,
  businessId: string,
  cashierName: string,
  openingCash: number
): Promise<string> {
  const id = makeId('shf');
  const path = `businesses/${businessId}/shifts/${id}`;
  try {
    await setDoc(
      doc(db, 'businesses', businessId, 'shifts', id),
      clean({
        businessId,
        ownerId: uid,
        cashierName: cashierName.slice(0, 120),
        openingCash: Math.max(0, Math.round(openingCash)),
        cashSales: 0,
        cashIn: 0,
        cashOut: 0,
        roundingDiff: 0,
        expectedCash: Math.max(0, Math.round(openingCash)),
        cashLogs: [],
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function addShiftCashLog(
  businessId: string,
  shift: Shift,
  type: 'in' | 'out',
  amount: number,
  reason: string
): Promise<void> {
  const path = `businesses/${businessId}/shifts/${shift.id}`;
  const cleanAmt = Math.max(0, Math.round(amount));
  const nextCashIn = Math.round((shift.cashIn ?? 0) + (type === 'in' ? cleanAmt : 0));
  const nextCashOut = Math.round((shift.cashOut ?? 0) + (type === 'out' ? cleanAmt : 0));
  const expectedCash = Math.round(shift.openingCash + (shift.cashSales ?? 0) + nextCashIn - nextCashOut);
  const nextLogs = [
    ...(shift.cashLogs ?? []).slice(-48),
    { id: makeId('log'), type, amount: cleanAmt, reason: reason.slice(0, 120), at: new Date().toISOString() },
  ];
  try {
    await updateDoc(doc(db, 'businesses', businessId, 'shifts', shift.id), {
      cashIn: nextCashIn,
      cashOut: nextCashOut,
      expectedCash,
      cashLogs: nextLogs,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function closeShift(
  businessId: string,
  shift: Shift,
  actualCash: number,
  notes?: string
): Promise<void> {
  const path = `businesses/${businessId}/shifts/${shift.id}`;
  const expectedCash = Math.round(
    shift.openingCash + (shift.cashSales ?? 0) + (shift.cashIn ?? 0) - (shift.cashOut ?? 0)
  );
  const cleanActual = Math.max(0, Math.round(actualCash));
  try {
    await updateDoc(
      doc(db, 'businesses', businessId, 'shifts', shift.id),
      clean({
        status: 'closed',
        expectedCash,
        actualCash: cleanActual,
        difference: cleanActual - expectedCash,
        closedAt: new Date().toISOString(),
        notes: notes?.slice(0, 300) || '',
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteShift(businessId: string, shiftId: string): Promise<void> {
  const path = `businesses/${businessId}/shifts/${shiftId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'shifts', shiftId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteInventoryMovement(businessId: string, movementId: string): Promise<void> {
  const path = `businesses/${businessId}/inventoryMovements/${movementId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'inventoryMovements', movementId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---- Staff ----
export async function saveStaffMember(
  uid: string,
  businessId: string,
  payload: Omit<StaffMember, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  const id = existingId || makeId('stf');
  const path = `businesses/${businessId}/staff/${id}`;
  try {
    if (existingId) {
      await updateDoc(doc(db, 'businesses', businessId, 'staff', id), clean({ ...payload, updatedAt: serverTimestamp() }));
    } else {
      await setDoc(
        doc(db, 'businesses', businessId, 'staff', id),
        clean({
          ...payload,
          businessId,
          ownerId: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, existingId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteStaffMember(businessId: string, staffId: string): Promise<void> {
  const path = `businesses/${businessId}/staff/${staffId}`;
  try {
    await deleteDoc(doc(db, 'businesses', businessId, 'staff', staffId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createStaffWithMembership(params: {
  ownerUid: string;
  businessId: string;
  businessCode: string;
  name: string;
  username: string;
  password: string;
  role: StaffRole;
  maxDiscountPercent: number;
  canViewHpp: boolean;
}): Promise<{ staffId: string; authUid: string; businessCode: string }> {
  const cleanCode = normalizeBusinessCode(params.businessCode);
  const cleanUser = normalizeStaffUsername(params.username);

  const { authUid, syntheticEmail } = await provisionStaffAuthAccount({
    businessCode: cleanCode,
    username: cleanUser,
    password: params.password,
    displayName: params.name,
  });

  const membershipRef = doc(db, 'staffMemberships', authUid);
  let membershipExists = false;
  let existingStaffId = '';
  let existingBusinessId = '';
  try {
    const snap = await getDoc(membershipRef);
    if (snap.exists()) {
      membershipExists = true;
      const data = snap.data() as StaffMembership;
      existingStaffId = data.staffId || '';
      existingBusinessId = data.businessId || '';
    }
  } catch {
    throw new Error(
      'Kombinasi Kode Toko dan User ID ini sudah dipakai di toko lain. Gunakan User ID lain atau ubah Kode Toko.'
    );
  }

  const staffId =
    membershipExists && existingBusinessId === params.businessId && existingStaffId
      ? existingStaffId
      : makeId('stf');
  const staffRef = doc(db, 'businesses', params.businessId, 'staff', staffId);

  let staffDocExists = false;
  if (membershipExists && existingBusinessId === params.businessId && existingStaffId) {
    try {
      const staffSnap = await getDoc(staffRef);
      staffDocExists = staffSnap.exists();
    } catch {
      staffDocExists = false;
    }
  }

  const cleanName = params.name.trim().slice(0, 120);
  const maxDiscountPercent = Math.min(100, Math.max(0, Number(params.maxDiscountPercent) || 0));
  const canViewHpp = !!params.canViewHpp;

  const batch = writeBatch(db);
  if (staffDocExists) {
    batch.update(
      staffRef,
      clean({
        name: cleanName,
        username: cleanUser,
        authUid,
        email: syntheticEmail,
        role: params.role,
        maxDiscountPercent,
        canViewHpp,
        active: true,
        updatedAt: serverTimestamp(),
      })
    );
  } else {
    batch.set(
      staffRef,
      clean({
        businessId: params.businessId,
        ownerId: params.ownerUid,
        name: cleanName,
        username: cleanUser,
        authUid,
        email: syntheticEmail,
        role: params.role,
        maxDiscountPercent,
        canViewHpp,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  }

  if (membershipExists) {
    batch.update(
      membershipRef,
      clean({
        businessId: params.businessId,
        staffId,
        businessCode: cleanCode,
        username: cleanUser,
        name: cleanName,
        role: params.role,
        maxDiscountPercent,
        canViewHpp,
        active: true,
        updatedAt: serverTimestamp(),
      })
    );
  } else {
    batch.set(
      membershipRef,
      clean({
        authUid,
        businessId: params.businessId,
        ownerId: params.ownerUid,
        staffId,
        businessCode: cleanCode,
        username: cleanUser,
        name: cleanName,
        role: params.role,
        maxDiscountPercent,
        canViewHpp,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  }

  try {
    await batch.commit();
    return { staffId, authUid, businessCode: cleanCode };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `staffMemberships/${authUid}`);
  }
}

export async function updateStaffMemberAndMembership(params: {
  businessId: string;
  businessCode: string;
  staffMember: StaffMember;
  patch: Partial<Pick<StaffMember, 'name' | 'role' | 'maxDiscountPercent' | 'canViewHpp' | 'active'>>;
}): Promise<void> {
  const { businessId, businessCode, staffMember, patch } = params;
  const path = `businesses/${businessId}/staff/${staffMember.id}`;
  const cleanCode = normalizeBusinessCode(businessCode);

  const batch = writeBatch(db);
  batch.update(
    doc(db, 'businesses', businessId, 'staff', staffMember.id),
    clean({
      ...patch,
      updatedAt: serverTimestamp(),
    })
  );

  if (staffMember.authUid) {
    const membershipRef = doc(db, 'staffMemberships', staffMember.authUid);
    try {
      const snap = await getDoc(membershipRef);
      if (snap.exists()) {
        batch.update(
          membershipRef,
          clean({
            name: patch.name ?? staffMember.name,
            role: patch.role ?? staffMember.role,
            maxDiscountPercent: patch.maxDiscountPercent ?? staffMember.maxDiscountPercent,
            canViewHpp: patch.canViewHpp ?? staffMember.canViewHpp,
            active: patch.active ?? staffMember.active,
            businessCode: isValidBusinessCode(cleanCode) ? cleanCode : snap.data().businessCode,
            updatedAt: serverTimestamp(),
          })
        );
      }
    } catch {
      // Ignore lookup edge case if membership doc was already removed
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteStaffMemberAndMembership(params: {
  businessId: string;
  staffMember: StaffMember;
}): Promise<void> {
  const { businessId, staffMember } = params;
  const path = `businesses/${businessId}/staff/${staffMember.id}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'businesses', businessId, 'staff', staffMember.id));

  if (staffMember.authUid) {
    const membershipRef = doc(db, 'staffMemberships', staffMember.authUid);
    try {
      const snap = await getDoc(membershipRef);
      if (snap.exists()) {
        batch.delete(membershipRef);
      }
    } catch {
      // Ignore if membership doc was already removed
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ---- Platform Admin (Read-only Monitoring) ----
export async function fetchAllUsersAdmin(): Promise<UserProfile[]> {
  const path = 'users';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchAllBusinessesAdmin(): Promise<Business[]> {
  const path = 'businesses';
  try {
    const snap = await getDocs(query(collection(db, path), limit(100)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Business, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// ---- Public Storefront (Katalog Publik) & Online Orders ----
function computePublicVariantState(item: CatalogItem): {
  variants?: PublicCatalogProductVariant[];
  available: boolean;
} {
  if (!Array.isArray(item.variants) || item.variants.length === 0) {
    const available = item.active && (item.mode !== 'direct' || safeNum(item.stock, 0) > 0);
    return { available };
  }

  const variants: PublicCatalogProductVariant[] = item.variants.slice(0, 60).map((v) => {
    const baseVarPrice =
      typeof v.price === 'number' && Number.isFinite(v.price)
        ? v.price
        : Math.max(0, Math.round(safeNum(item.price, 0) + safeNum(v.priceDelta, 0)));
    const onlineVarPrice = v.channelPrices?.online;
    const effectivePrice =
      typeof onlineVarPrice === 'number' && Number.isFinite(onlineVarPrice) && onlineVarPrice > 0
        ? Math.round(onlineVarPrice)
        : Math.max(0, Math.round(baseVarPrice));
    const varStock = typeof v.stock === 'number' ? v.stock : safeNum(item.stock, 0);
    const varAvailable = item.active && (item.mode !== 'direct' || varStock > 0);
    return {
      id: v.id,
      name: v.name,
      price: effectivePrice,
      available: varAvailable,
      ...(v.imageUrl ? { imageUrl: clampText(v.imageUrl, 120000) } : {}),
      ...(Array.isArray(v.priceTiers) && v.priceTiers.length > 0
        ? { priceTiers: v.priceTiers.slice(0, 30) }
        : {}),
    };
  });

  const available = item.active && variants.some((v) => v.available);
  return { variants, available };
}

export function buildPublicProductPayload(
  item: CatalogItem,
  ownerId: string,
  businessId: string
): Omit<PublicCatalogProduct, 'updatedAt'> {
  const { variants, available } = computePublicVariantState(item);
  const onlineBasePrice = item.channelPrices?.online;
  const effectiveBasePrice =
    typeof onlineBasePrice === 'number' && Number.isFinite(onlineBasePrice) && onlineBasePrice > 0
      ? Math.round(onlineBasePrice)
      : Math.max(0, Math.round(safeNum(item.price, 0)));

  return {
    id: item.id,
    businessId,
    ownerId,
    name: clampText(item.name, 140),
    category: item.category ? clampText(item.category, 60) : undefined,
    description: item.description ? clampText(item.description, 600) : undefined,
    imageUrl: item.imageUrl ? clampText(item.imageUrl, 120000) : undefined,
    mode: item.mode,
    unit: clampText(item.unit || 'pcs', 24) || 'pcs',
    allowDecimal: Boolean(item.allowDecimal),
    minOrder: typeof item.minOrder === 'number' && item.minOrder > 0 ? item.minOrder : 1,
    price: effectiveBasePrice,
    available,
    taxable: item.taxable ?? false,
    discountable: item.discountable ?? true,
    isPassThrough: item.isPassThrough ?? false,
    variants,
    priceTiers:
      Array.isArray(item.priceTiers) && item.priceTiers.length > 0
        ? item.priceTiers.slice(0, 30)
        : undefined,
    active: Boolean(item.active),
  };
}

export function buildPublicStorefrontDoc(business: Business): PublicStorefront {
  const slug = normalizeBusinessCode(business.businessCode || '');
  return {
    id: slug,
    businessId: business.id,
    ownerId: business.ownerId,
    businessCode: slug,
    enabled: Boolean(business.publicCatalogEnabled),
    name: clampText(business.name, 120),
    category: business.category ? clampText(business.category, 120) : undefined,
    address: business.address ? clampText(business.address, 500) : undefined,
    whatsappNumber: clampText(
      (business.publicCatalogWhatsapp || business.phone || '').trim(),
      60
    ) || undefined,
    tagline: business.publicCatalogTagline
      ? clampText(business.publicCatalogTagline, 240)
      : undefined,
    allowDelivery: business.publicCatalogAllowDelivery ?? true,
    allowPickup: business.publicCatalogAllowPickup ?? true,
  };
}

export async function syncPublicStorefrontAll(
  business: Business,
  items: CatalogItem[],
  oldSlug?: string
): Promise<void> {
  const slug = normalizeBusinessCode(business.businessCode || '');
  if (!isValidBusinessCode(slug)) return;
  const storefrontRef = doc(db, 'publicStorefronts', slug);
  const storefrontData = clean({
    ...buildPublicStorefrontDoc(business),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(storefrontRef, storefrontData);

    // Disable old storefront if businessCode changed
    const normalizedOld = oldSlug ? normalizeBusinessCode(oldSlug) : '';
    if (normalizedOld && normalizedOld !== slug && isValidBusinessCode(normalizedOld)) {
      try {
        const oldRef = doc(db, 'publicStorefronts', normalizedOld);
        const oldSnap = await getDoc(oldRef);
        if (oldSnap.exists() && oldSnap.data()?.businessId === business.id) {
          await setDoc(
            oldRef,
            clean({
              ...oldSnap.data(),
              enabled: false,
              updatedAt: serverTimestamp(),
            })
          );
        }
      } catch {
        // Ignore non-critical cleanup failure on old slug
      }
    }

    if (!business.publicCatalogEnabled) return;

    // Sync active/all items to publicStorefronts/{slug}/products in batches
    const itemChunks: CatalogItem[][] = [];
    for (let i = 0; i < items.length; i += 250) {
      itemChunks.push(items.slice(i, i + 250));
    }
    for (const chunk of itemChunks) {
      const batch = writeBatch(db);
      for (const it of chunk) {
        const payload = clean({
          ...buildPublicProductPayload(it, business.ownerId, business.id),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'publicStorefronts', slug, 'products', it.id), payload);
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `publicStorefronts/${slug}`);
  }
}

export async function syncPublicProductItem(business: Business, item: CatalogItem): Promise<void> {
  if (!business.publicCatalogEnabled) return;
  const slug = normalizeBusinessCode(business.businessCode || '');
  if (!isValidBusinessCode(slug)) return;
  try {
    const payload = clean({
      ...buildPublicProductPayload(item, business.ownerId, business.id),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'publicStorefronts', slug, 'products', item.id), payload);
  } catch {
    // Keep internal item mutation resilient if storefront wasn't initialized yet
  }
}

export async function deletePublicProductItem(business: Business, itemId: string): Promise<void> {
  const slug = normalizeBusinessCode(business.businessCode || '');
  if (!isValidBusinessCode(slug)) return;
  try {
    await deleteDoc(doc(db, 'publicStorefronts', slug, 'products', itemId));
  } catch {
    // Ignore if product doesn't exist in public storefront
  }
}

export async function syncPublicProductsAvailability(
  business: Business,
  touchedItems: CatalogItem[]
): Promise<void> {
  if (!business.publicCatalogEnabled || touchedItems.length === 0) return;
  const slug = normalizeBusinessCode(business.businessCode || '');
  if (!isValidBusinessCode(slug)) return;
  for (const it of touchedItems) {
    try {
      const { variants, available } = computePublicVariantState(it);
      const patch = clean({
        available,
        ...(variants ? { variants } : {}),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'publicStorefronts', slug, 'products', it.id), patch);
    } catch {
      // Non-blocking: ignore if product doc doesn't exist yet on storefront
    }
  }
}

export async function fetchPublicStorefrontBundle(
  slug: string
): Promise<{ storefront: PublicStorefront; products: PublicCatalogProduct[] } | null> {
  const cleanSlug = normalizeBusinessCode(slug);
  if (!isValidBusinessCode(cleanSlug)) return null;
  const storefrontPath = `publicStorefronts/${cleanSlug}`;
  try {
    const sfSnap = await getDoc(doc(db, 'publicStorefronts', cleanSlug));
    if (!sfSnap.exists()) return null;
    const storefront = { id: sfSnap.id, ...(sfSnap.data() as Omit<PublicStorefront, 'id'>) };
    if (!storefront.enabled) return { storefront, products: [] };

    const prodSnap = await getDocs(
      query(
        collection(db, 'publicStorefronts', cleanSlug, 'products'),
        where('active', '==', true),
        limit(200)
      )
    );
    const products = prodSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<PublicCatalogProduct, 'id'>) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
    return { storefront, products };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, storefrontPath);
  }
}

export async function submitPublicOrder(params: {
  storefront: PublicStorefront;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  fulfillment: PublicOrderFulfillment;
  notes?: string;
  lines: PublicOrderLine[];
}): Promise<PublicOrder> {
  const { storefront, customerName, customerPhone, customerAddress, fulfillment, notes, lines } =
    params;
  const orderId = makeId('ord');
  const suffix = orderId.slice(-5).toUpperCase();
  const orderCode = `WEB-${suffix}`;
  const cleanLines = lines.slice(0, 50).map((l) => ({
    ...l,
    notes: l.notes ? clampText(l.notes, 200) : undefined,
  }));
  const subtotal = Math.max(
    0,
    Math.round(cleanLines.reduce((sum, l) => sum + safeNum(l.unitPrice) * safeNum(l.effectiveQty), 0))
  );
  const cleanAddr =
    fulfillment === 'delivery' ? clampText((customerAddress || '').trim(), 400) : undefined;

  const orderDoc: Omit<PublicOrder, 'createdAt' | 'updatedAt'> = {
    id: orderId,
    businessId: storefront.businessId,
    ownerId: storefront.ownerId,
    storeSlug: storefront.businessCode,
    orderCode,
    customerName: clampText(customerName.trim(), 120),
    customerPhone: clampText(customerPhone.trim(), 40),
    customerAddress: cleanAddr,
    fulfillment,
    notes: notes?.trim() ? clampText(notes.trim(), 400) : undefined,
    lines: cleanLines,
    subtotal,
    estimatedTotal: subtotal,
    status: 'pending',
  };

  const path = `businesses/${storefront.businessId}/publicOrders/${orderId}`;
  try {
    await setDoc(
      doc(db, 'businesses', storefront.businessId, 'publicOrders', orderId),
      clean({
        ...orderDoc,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    return {
      ...orderDoc,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function confirmPublicOrderAtomic(params: {
  uid: string;
  business: Business;
  order: PublicOrder;
  catalogItems: CatalogItem[];
  cashierName: string;
  activeShift?: Shift | null;
  customer?: Customer | null;
}): Promise<string> {
  const { uid, business, order, catalogItems, cashierName, activeShift, customer } = params;
  const txId = makeId('trx');
  const batch = writeBatch(db);

  const mappedLines: BillingLine[] = order.lines.map((ol) => {
    const cat = catalogItems.find((c) => c.id === ol.itemId);
    const matchedVar =
      ol.variantId && Array.isArray(cat?.variants)
        ? cat?.variants.find((v) => v.id === ol.variantId)
        : undefined;
    const baseHpp = matchedVar
      ? typeof matchedVar.hpp === 'number'
        ? matchedVar.hpp
        : safeNum(cat?.hpp, 0) + safeNum(matchedVar.hppDelta, 0)
      : safeNum(cat?.hpp, 0);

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
    ...defaultBillingSettingsFromBusiness(business),
    notaDiscountType: 'percent' as const,
    notaDiscountValue: 0,
  };

  const fifoSale = applyFifoSaleToItems(catalogItems, mappedLines);
  const finalSummary = calculateBilling(fifoSale.updatedLines, [], billingSettings);
  const docNumber = formatDocNumber(business.prefixOrder || 'ORD', business.nextSequence ?? 1);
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

  batch.set(
    doc(db, 'businesses', business.id, 'transactions', txId),
    clean({
      businessId: business.id,
      ownerId: uid,
      docNumber: clampText(docNumber, 64),
      docType: 'order',
      channel: 'online',
      customerId: customer?.id,
      customerName: clampText(order.customerName, 120),
      customerPhone: clampText(order.customerPhone, 40),
      tableOrRef: clampText(order.orderCode, 80),
      orderStatus: clampText(business.orderStatuses?.[0] || 'Masuk', 60),
      lines: fifoSale.updatedLines,
      charges: [],
      settings: billingSettings,
      summary: finalSummary,
      payments: [],
      paidTotal: 0,
      balanceDue: Math.round(finalSummary.grandTotal),
      paymentStatus: finalSummary.grandTotal <= 0 ? 'paid' : 'unpaid',
      notes: clampText(combinedNotes, 500),
      shiftId: activeShift && activeShift.status === 'open' ? activeShift.id : undefined,
      cashierName: clampText(cashierName || 'Owner', 120),
      voided: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );

  batch.update(doc(db, 'businesses', business.id), {
    nextSequence: Math.max(1, Math.round(safeNum(business.nextSequence, 1))) + 1,
    updatedAt: serverTimestamp(),
  });

  for (const it of fifoSale.touchedItems) {
    const itemRef = doc(db, 'businesses', business.id, 'items', it.id);
    if (Array.isArray(it.variants) && it.variants.some((v) => typeof v.stock === 'number')) {
      batch.update(
        itemRef,
        clean({
          variants: it.variants,
          stock: safeNum(it.stock),
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      batch.update(
        itemRef,
        clean({
          stock: safeNum(it.stock),
          hpp: safeNum(it.hpp),
          costBatches: it.costBatches ?? [],
          updatedAt: serverTimestamp(),
        })
      );
    }
  }

  for (const mov of fifoSale.movements) {
    const movId = makeId('mov');
    batch.set(
      doc(db, 'businesses', business.id, 'inventoryMovements', movId),
      clean({
        businessId: business.id,
        ownerId: uid,
        itemId: clampText(mov.itemId, 128),
        itemName: clampText(mov.itemName, 140),
        type: 'sale',
        qtyDelta: -safeNum(mov.qty),
        unit: clampText(mov.unit, 24),
        unitCost: safeNum(mov.unitCost),
        totalCost: safeNum(mov.totalCost),
        newAvgHpp: safeNum(mov.newActiveHpp),
        newStock: safeNum(mov.newStock),
        referenceDoc: clampText(docNumber, 80),
        notes: clampText(`Pesanan Online ${order.orderCode}`, 300),
        createdBy: clampText(cashierName || 'Owner', 120),
        createdAt: serverTimestamp(),
      })
    );
  }

  if (customer && finalSummary.grandTotal > 0) {
    batch.update(doc(db, 'businesses', business.id, 'customers', customer.id), {
      receivableBalance: Math.max(
        0,
        Math.round((customer.receivableBalance || 0) + finalSummary.grandTotal)
      ),
      updatedAt: serverTimestamp(),
    });
  }

  batch.update(doc(db, 'businesses', business.id, 'publicOrders', order.id), {
    status: 'confirmed',
    convertedTransactionId: txId,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    await syncPublicProductsAvailability(business, fifoSale.touchedItems);
    return txId;
  } catch (err) {
    await reportBatchError(
      err,
      OperationType.WRITE,
      `businesses/${business.id}/publicOrders/${order.id}`,
      {
        businessId: business.id,
        ownerId: uid,
        itemIds: fifoSale.touchedItems.map((it) => it.id),
        customerIds: customer ? [customer.id] : [],
        shiftId: activeShift && activeShift.status === 'open' ? activeShift.id : null,
        movementCount: fifoSale.movements.length,
        updatesBusinessSeq: true,
      }
    );
    throw err;
  }
}

export async function cancelPublicOrder(businessId: string, orderId: string): Promise<void> {
  const path = `businesses/${businessId}/publicOrders/${orderId}`;
  try {
    await updateDoc(doc(db, 'businesses', businessId, 'publicOrders', orderId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}


