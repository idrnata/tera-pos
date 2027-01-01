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
  Business,
  CatalogItem,
  Customer,
  Expense,
  InventoryMovement,
  PaymentEntry,
  Quotation,
  Shift,
  StaffMember,
  StaffMembership,
  StaffRole,
  Supplier,
  Transaction,
  UserProfile,
} from '../types/models';
import { calcMovingAverageHpp, roundQty } from './calculator';
import { makeId } from './crypto';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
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
  'id', 'businessId', 'ownerId', 'name', 'category', 'mode', 'unit', 'allowDecimal', 'minOrder',
  'buyUnit', 'buyToBaseFactor', 'barcode', 'price', 'hpp', 'manualHpp',
  'stock', 'minStock', 'yieldPercent', 'directCost',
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
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const profile = clean({
      uid: user.uid,
      displayName: (user.displayName || user.email?.split('@')[0] || 'Pemilik Usaha').slice(0, 120),
      email: user.email || '',
      photoURL: user.photoURL || '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(ref, profile);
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
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Business, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchBusinessById(businessId: string): Promise<Business | null> {
  const path = `businesses/${businessId}`;
  try {
    const snap = await getDoc(doc(db, 'businesses', businessId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<Business, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function getStaffMembership(authUid: string): Promise<StaffMembership | null> {
  const path = `staffMemberships/${authUid}`;
  try {
    const snap = await getDoc(doc(db, 'staffMemberships', authUid));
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
    // Delete client-deletable subcollections in batches before removing the parent business doc.
    // Immutable audit collections (transactions, inventoryMovements, shifts) are kept protected by rules.
    const deletableCols = ['items', 'customers', 'suppliers', 'expenses', 'staff'] as const;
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
  expenses: Expense[];
  shifts: Shift[];
  staff: StaffMember[];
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

  const [items, customers, suppliers, quotations, transactions, movements, expenses, shifts, staff] =
    await Promise.all([
      loadCol<CatalogItem>('items', 200),
      canReadCashier ? loadCol<Customer>('customers', 150) : Promise.resolve([]),
      canReadFull ? loadCol<Supplier>('suppliers', 100) : Promise.resolve([]),
      canReadCashier ? loadCol<Quotation>('quotations', 100) : Promise.resolve([]),
      canReadStaff ? loadCol<Transaction>('transactions', 150) : Promise.resolve([]),
      canReadFull ? loadCol<InventoryMovement>('inventoryMovements', 120) : Promise.resolve([]),
      canReadFull ? loadCol<Expense>('expenses', 120) : Promise.resolve([]),
      canReadCashier ? loadCol<Shift>('shifts', 60) : Promise.resolve([]),
      canReadFull ? loadCol<StaffMember>('staff', 50) : Promise.resolve([]),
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
    expenses: byCreatedDesc(expenses),
    shifts: byCreatedDesc(shifts),
    staff: byCreatedDesc(staff),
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

// ---- Inventory Movements (Restock w/ Moving Average, Opname, Waste) ----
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
}): Promise<{ newStock: number; newAvgHpp: number }> {
  const { uid, businessId, item, variantId, type, qtyInput, unitCost, supplierId, supplierName, notes, createdBy } = params;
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

  let qtyDelta = 0;
  let newStock = currentStock;
  let newAvgHpp = currentHpp;
  let totalCost = 0;

  if (type === 'restock') {
    const qty = Math.max(0, qtyInput);
    const cost = Math.max(0, unitCost ?? currentHpp);
    qtyDelta = qty;
    newStock = roundQty(currentStock + qty);
    newAvgHpp = item.manualHpp ? currentHpp : calcMovingAverageHpp(currentStock, currentHpp, qty, cost);
    totalCost = Math.round(qty * cost);
  } else if (type === 'waste') {
    const qty = Math.max(0, qtyInput);
    qtyDelta = -qty;
    newStock = Math.max(0, roundQty(currentStock - qty));
    totalCost = Math.round(qty * currentHpp);
  } else {
    // opname: set stock to actual count
    const actual = Math.max(0, qtyInput);
    qtyDelta = roundQty(actual - currentStock);
    newStock = roundQty(actual);
    totalCost = Math.round(Math.abs(qtyDelta) * currentHpp);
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
        updatedAt: serverTimestamp(),
      })
    );
  }

  const movId = makeId('mov');
  batch.set(
    doc(db, 'businesses', businessId, 'inventoryMovements', movId),
    clean({
      businessId,
      ownerId: uid,
      itemId: clampText(item.id, 128),
      itemName: clampText(targetVariant ? `${item.name} (${targetVariant.name})` : item.name, 140),
      type,
      qtyDelta: safeNum(qtyDelta),
      unit: clampText(item.unit, 24),
      unitCost: safeNum(unitCost ?? currentHpp),
      totalCost: safeNum(totalCost),
      newAvgHpp: safeNum(newAvgHpp),
      newStock: safeNum(newStock),
      supplierId: supplierId ? clampText(supplierId, 128) : undefined,
      supplierName: supplierName ? clampText(supplierName, 120) : undefined,
      notes: notes ? clampText(notes, 300) : undefined,
      createdBy: clampText(createdBy || 'Owner', 120),
      createdAt: serverTimestamp(),
    })
  );

  try {
    await batch.commit();
    return { newStock, newAvgHpp };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `businesses/${businessId}/inventoryMovements`);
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

  batch.set(
    doc(db, 'businesses', business.id, 'transactions', txId),
    clean({
      ...payload,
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

  // Deduct stock for direct items (per-variant when variant tracks its own stock) and create audit movement
  const stockAgg = new Map<
    string,
    { item: CatalogItem; totalQty: number; variantQty: Map<string, number>; variantHpp: Map<string, number> }
  >();
  for (const line of payload.lines) {
    if (!line.itemId || line.isPassThrough) continue;
    const item = catalogItems.find((i) => i.id === line.itemId);
    if (!item || item.mode !== 'direct') continue;
    const entry =
      stockAgg.get(item.id) || {
        item,
        totalQty: 0,
        variantQty: new Map<string, number>(),
        variantHpp: new Map<string, number>(),
      };
    const matchedVar =
      line.variantId && Array.isArray(item.variants)
        ? item.variants.find((v) => v.id === line.variantId)
        : undefined;
    if (matchedVar && typeof matchedVar.stock === 'number') {
      entry.variantQty.set(
        matchedVar.id,
        roundQty((entry.variantQty.get(matchedVar.id) ?? 0) + line.effectiveQty)
      );
      entry.variantHpp.set(matchedVar.id, line.unitHpp);
    } else {
      entry.totalQty = roundQty(entry.totalQty + line.effectiveQty);
    }
    stockAgg.set(item.id, entry);
  }
  stockAgg.forEach(({ item, totalQty, variantQty, variantHpp }) => {
    if (variantQty.size > 0 && Array.isArray(item.variants)) {
      const nextVariants = item.variants.map((v) => {
        const used = variantQty.get(v.id) ?? 0;
        if (used <= 0) return v;
        return { ...v, stock: Math.max(0, roundQty((v.stock ?? 0) - used)) };
      });
      const sumStock = roundQty(
        nextVariants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0)
      );
      const nextItemStock = totalQty > 0 ? Math.max(0, roundQty(sumStock - totalQty)) : sumStock;
      batch.update(
        doc(db, 'businesses', business.id, 'items', item.id),
        clean({ variants: nextVariants, stock: nextItemStock, updatedAt: serverTimestamp() })
      );
      variantQty.forEach((used, vId) => {
        const vObj = nextVariants.find((v) => v.id === vId);
        const unitCost = variantHpp.get(vId) ?? item.hpp;
        const movId = makeId('mov');
        batch.set(
          doc(db, 'businesses', business.id, 'inventoryMovements', movId),
          clean({
            businessId: business.id,
            ownerId: uid,
            itemId: clampText(item.id, 128),
            itemName: clampText(vObj ? `${item.name} (${vObj.name})` : item.name, 140),
            type: 'sale',
            qtyDelta: -safeNum(used),
            unit: clampText(item.unit, 24),
            unitCost: safeNum(unitCost),
            totalCost: Math.round(safeNum(used) * safeNum(unitCost)),
            newAvgHpp: safeNum(unitCost),
            newStock: safeNum(vObj?.stock ?? nextItemStock),
            referenceDoc: clampText(payload.docNumber, 80),
            createdBy: clampText(payload.cashierName || 'Owner', 120),
            createdAt: serverTimestamp(),
          })
        );
      });
    } else if (totalQty > 0) {
      const newStock = Math.max(0, roundQty(safeNum(item.stock) - totalQty));
      batch.update(doc(db, 'businesses', business.id, 'items', item.id), {
        stock: newStock,
        updatedAt: serverTimestamp(),
      });
      const movId = makeId('mov');
      batch.set(
        doc(db, 'businesses', business.id, 'inventoryMovements', movId),
        clean({
          businessId: business.id,
          ownerId: uid,
          itemId: clampText(item.id, 128),
          itemName: clampText(item.name, 140),
          type: 'sale',
          qtyDelta: -safeNum(totalQty),
          unit: clampText(item.unit, 24),
          unitCost: safeNum(item.hpp),
          totalCost: Math.round(safeNum(totalQty) * safeNum(item.hpp)),
          newAvgHpp: safeNum(item.hpp),
          newStock: safeNum(newStock),
          referenceDoc: clampText(payload.docNumber, 80),
          createdBy: clampText(payload.cashierName || 'Owner', 120),
          createdAt: serverTimestamp(),
        })
      );
    }
  });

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
    const nextRounding = Math.round((activeShift.roundingDiff ?? 0) + (payload.summary.roundingDiff ?? 0));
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
    const itemIds = Array.from(stockAgg.keys());
    const customerIds = customer && payload.balanceDue > 0 ? [customer.id] : [];
    await reportBatchError(err, OperationType.WRITE, `businesses/${business.id}/transactions`, {
      businessId: business.id,
      ownerId: uid,
      itemIds,
      customerIds,
      shiftId: activeShift && activeShift.status === 'open' ? activeShift.id : null,
      movementCount: itemIds.length,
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

  // Restore direct item stock (per-variant when variant tracks its own stock)
  const restoreAgg = new Map<
    string,
    { item: CatalogItem; totalQty: number; variantQty: Map<string, number>; variantHpp: Map<string, number> }
  >();
  for (const line of tx.lines) {
    if (!line.itemId || line.isPassThrough) continue;
    const item = catalogItems.find((i) => i.id === line.itemId);
    if (!item || item.mode !== 'direct') continue;
    const entry =
      restoreAgg.get(item.id) || {
        item,
        totalQty: 0,
        variantQty: new Map<string, number>(),
        variantHpp: new Map<string, number>(),
      };
    const matchedVar =
      line.variantId && Array.isArray(item.variants)
        ? item.variants.find((v) => v.id === line.variantId)
        : undefined;
    if (matchedVar && typeof matchedVar.stock === 'number') {
      entry.variantQty.set(
        matchedVar.id,
        roundQty((entry.variantQty.get(matchedVar.id) ?? 0) + safeNum(line.effectiveQty))
      );
      entry.variantHpp.set(matchedVar.id, safeNum(line.unitHpp));
    } else {
      entry.totalQty = roundQty(entry.totalQty + safeNum(line.effectiveQty));
    }
    restoreAgg.set(item.id, entry);
  }
  const movDebug: Record<string, unknown>[] = [];
  restoreAgg.forEach(({ item, totalQty, variantQty, variantHpp }) => {
    if (variantQty.size > 0 && Array.isArray(item.variants)) {
      const nextVariants = item.variants.map((v) => {
        const ret = variantQty.get(v.id) ?? 0;
        if (ret <= 0) return v;
        return { ...v, stock: roundQty(safeNum(v.stock) + safeNum(ret)) };
      });
      const sumStock = roundQty(
        nextVariants.reduce((sum, v) => sum + Math.max(0, safeNum(v.stock)), 0)
      );
      const nextItemStock = totalQty > 0 ? roundQty(sumStock + totalQty) : sumStock;
      batch.update(
        doc(db, 'businesses', businessId, 'items', item.id),
        clean({ variants: nextVariants, stock: nextItemStock, updatedAt: serverTimestamp() })
      );
      variantQty.forEach((ret, vId) => {
        const vObj = nextVariants.find((v) => v.id === vId);
        const unitCost = safeNum(variantHpp.get(vId) ?? item.hpp);
        const movId = makeId('mov');
        const movPayload = clean({
          businessId,
          ownerId: uid,
          itemId: clampText(item.id, 128),
          itemName: clampText(vObj ? `${item.name} (${vObj.name})` : item.name, 140),
          type: 'void_return',
          qtyDelta: safeNum(ret),
          unit: clampText(item.unit, 24),
          unitCost,
          totalCost: Math.round(safeNum(ret) * unitCost),
          newAvgHpp: unitCost,
          newStock: safeNum(vObj?.stock ?? nextItemStock),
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
      });
    } else if (totalQty > 0) {
      const restored = roundQty(safeNum(item.stock) + totalQty);
      batch.update(doc(db, 'businesses', businessId, 'items', item.id), {
        stock: restored,
        updatedAt: serverTimestamp(),
      });
      const movId = makeId('mov');
      const movPayload = clean({
        businessId,
        ownerId: uid,
        itemId: clampText(item.id, 128),
        itemName: clampText(item.name, 140),
        type: 'void_return',
        qtyDelta: safeNum(totalQty),
        unit: clampText(item.unit, 24),
        unitCost: safeNum(item.hpp),
        totalCost: Math.round(safeNum(totalQty) * safeNum(item.hpp)),
        newAvgHpp: safeNum(item.hpp),
        newStock: safeNum(restored),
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
  });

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
      itemIds: Array.from(restoreAgg.keys()),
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

  // Reverse stock, receivable, and open shift totals only if not already voided
  if (!tx.voided) {
    const restoreAgg = new Map<
      string,
      { item: CatalogItem; totalQty: number; variantQty: Map<string, number> }
    >();
    for (const line of tx.lines) {
      if (!line.itemId || line.isPassThrough) continue;
      const item = catalogItems.find((i) => i.id === line.itemId);
      if (!item || item.mode !== 'direct') continue;
      const entry =
        restoreAgg.get(item.id) || {
          item,
          totalQty: 0,
          variantQty: new Map<string, number>(),
        };
      const matchedVar =
        line.variantId && Array.isArray(item.variants)
          ? item.variants.find((v) => v.id === line.variantId)
          : undefined;
      if (matchedVar && typeof matchedVar.stock === 'number') {
        entry.variantQty.set(
          matchedVar.id,
          roundQty((entry.variantQty.get(matchedVar.id) ?? 0) + line.effectiveQty)
        );
      } else {
        entry.totalQty = roundQty(entry.totalQty + line.effectiveQty);
      }
      restoreAgg.set(item.id, entry);
    }

    restoreAgg.forEach(({ item, totalQty, variantQty }) => {
      if (variantQty.size > 0 && Array.isArray(item.variants)) {
        const nextVariants = item.variants.map((v) => {
          const ret = variantQty.get(v.id) ?? 0;
          if (ret <= 0) return v;
          return { ...v, stock: roundQty((v.stock ?? 0) + ret) };
        });
        const sumStock = roundQty(
          nextVariants.reduce((sum, v) => sum + Math.max(0, Number(v.stock) || 0), 0)
        );
        const nextItemStock = totalQty > 0 ? roundQty(sumStock + totalQty) : sumStock;
        batch.update(
          doc(db, 'businesses', businessId, 'items', item.id),
          clean({ variants: nextVariants, stock: nextItemStock, updatedAt: serverTimestamp() })
        );
      } else if (totalQty > 0) {
        const restored = roundQty((item.stock ?? 0) + totalQty);
        batch.update(doc(db, 'businesses', businessId, 'items', item.id), {
          stock: restored,
          updatedAt: serverTimestamp(),
        });
      }
    });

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

  try {
    await batch.commit();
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
      lines: patch.lines,
      charges: patch.charges,
      settings: patch.settings,
      summary: patch.summary,
      payments: patch.payments,
      paidTotal: Math.max(0, Math.round(safeNum(patch.paidTotal))),
      balanceDue: Math.round(safeNum(patch.balanceDue)),
      paymentStatus: patch.paymentStatus,
      notes: clampText(patch.notes ?? '', 500),
      updatedAt: serverTimestamp(),
    })
  );

  // Reconcile stock delta (restore old lines, deduct new lines)
  const stockAgg = new Map<
    string,
    { item: CatalogItem; totalDelta: number; variantDelta: Map<string, number> }
  >();
  const applyLineDelta = (line: Transaction['lines'][number], sign: 1 | -1) => {
    if (!line.itemId || line.isPassThrough) return;
    const item = catalogItems.find((i) => i.id === line.itemId);
    if (!item || item.mode !== 'direct') return;
    const entry =
      stockAgg.get(item.id) || {
        item,
        totalDelta: 0,
        variantDelta: new Map<string, number>(),
      };
    const matchedVar =
      line.variantId && Array.isArray(item.variants)
        ? item.variants.find((v) => v.id === line.variantId)
        : undefined;
    const delta = sign * line.effectiveQty;
    if (matchedVar && typeof matchedVar.stock === 'number') {
      entry.variantDelta.set(
        matchedVar.id,
        roundQty((entry.variantDelta.get(matchedVar.id) ?? 0) + delta)
      );
    } else {
      entry.totalDelta = roundQty(entry.totalDelta + delta);
    }
    stockAgg.set(item.id, entry);
  };

  for (const line of oldTx.lines) applyLineDelta(line, 1);
  for (const line of patch.lines) applyLineDelta(line, -1);

  stockAgg.forEach(({ item, totalDelta, variantDelta }) => {
    const hasVarChange = Array.from(variantDelta.values()).some((d) => d !== 0);
    if (variantDelta.size > 0 && Array.isArray(item.variants) && (hasVarChange || totalDelta !== 0)) {
      const nextVariants = item.variants.map((v) => {
        const d = variantDelta.get(v.id) ?? 0;
        if (d === 0) return v;
        return { ...v, stock: Math.max(0, roundQty(safeNum(v.stock) + d)) };
      });
      const sumStock = roundQty(
        nextVariants.reduce((sum, v) => sum + Math.max(0, safeNum(v.stock)), 0)
      );
      const nextItemStock =
        totalDelta !== 0 ? roundQty(Math.max(0, sumStock + totalDelta)) : sumStock;
      batch.update(
        doc(db, 'businesses', businessId, 'items', item.id),
        clean({ variants: nextVariants, stock: nextItemStock, updatedAt: serverTimestamp() })
      );
    } else if (totalDelta !== 0) {
      batch.update(doc(db, 'businesses', businessId, 'items', item.id), {
        stock: Math.max(0, roundQty(safeNum(item.stock) + totalDelta)),
        updatedAt: serverTimestamp(),
      });
    }
  });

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
      itemIds: Array.from(stockAgg.keys()),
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

