import type {
  BackendProviderKind,
  Business,
  CatalogItem,
  Customer,
  Expense,
  PaymentEntry,
  PublicCatalogProduct,
  PublicOrder,
  PublicOrderFulfillment,
  PublicOrderLine,
  PublicStorefront,
  Quotation,
  Shift,
  StaffMember,
  StaffMembership,
  StaffRole,
  Supplier,
  SupplierPurchase,
  Transaction,
  UserProfile,
} from '../../types/models';
import type { SampleSeedTemplate } from '../sampleData';
import type { BusinessBundle, RestockPaymentInput } from '../store';

export interface BackendAuthSession {
  uid: string;
  displayName: string;
  email: string;
  isStaffSession: boolean;
  membership: StaffMembership | null;
}

export interface CreateStaffAccountInput {
  ownerUid: string;
  businessId: string;
  businessCode: string;
  name: string;
  username: string;
  password: string;
  role: StaffRole;
  maxDiscountPercent: number;
  canViewHpp: boolean;
}

export interface BackendAdapter {
  readonly provider: BackendProviderKind;
  signInOwnerPopup(): Promise<void>;
  signInOwnerRedirect(): Promise<void>;
  signInStaff(params: { businessCode: string; username: string; password: string }): Promise<string>;
  signOut(): Promise<void>;
  getStaffMembership(authUid: string): Promise<StaffMembership | null>;
  ensureUserProfile(user: {
    uid: string;
    displayName: string | null;
    email: string | null;
    photoURL: string | null;
  }): Promise<UserProfile | null>;
  setUserActiveBusiness(uid: string, businessId: string): Promise<void>;
  fetchBusinesses(uid: string): Promise<Business[]>;
  fetchBusinessById(businessId: string): Promise<Business | null>;
  createBusiness(
    uid: string,
    payload: Omit<Business, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ): Promise<Business>;
  updateBusiness(
    businessId: string,
    patch: Partial<Omit<Business, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>>
  ): Promise<void>;
  deleteBusiness(uid: string, businessId: string): Promise<void>;
  seedSampleBusiness(
    uid: string,
    tpl: SampleSeedTemplate,
    overrides?: { name?: string; category?: string; businessCode?: string }
  ): Promise<Business>;
  fetchBusinessBundle(ownerId: string, businessId: string, role?: StaffRole): Promise<BusinessBundle>;
  saveCatalogItem(
    ownerId: string,
    businessId: string,
    item: Omit<CatalogItem, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ): Promise<string>;
  deleteCatalogItem(businessId: string, itemId: string): Promise<void>;
  saveCustomer(
    ownerId: string,
    businessId: string,
    payload: Omit<Customer, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ): Promise<string>;
  deleteCustomer(businessId: string, customerId: string): Promise<void>;
  saveSupplier(
    ownerId: string,
    businessId: string,
    payload: Omit<Supplier, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ): Promise<string>;
  deleteSupplier(businessId: string, supplierId: string): Promise<void>;
  recordInventoryAdjustment(params: {
    uid: string;
    businessId: string;
    item: CatalogItem;
    variantId?: string;
    type: 'restock' | 'opname' | 'waste';
    qtyInput: number;
    unitCost?: number;
    supplierId?: string;
    supplierName?: string;
    notes?: string;
    createdBy: string;
    purchasePayment?: RestockPaymentInput;
  }): Promise<{ newStock: number; newAvgHpp: number }>;
  receiveSupplierPurchaseAtomic(params: {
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
  }): Promise<{ purchaseId: string; purchaseNumber: string }>;
  addPurchasePayment(params: {
    businessId: string;
    purchase: SupplierPurchase;
    payment: PaymentEntry;
  }): Promise<void>;
  deleteSupplierPurchase(businessId: string, purchaseId: string): Promise<void>;
  saveQuotation(
    ownerId: string,
    businessId: string,
    payload: Omit<Quotation, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ): Promise<string>;
  markQuotationConverted(businessId: string, quotationId: string, transactionId: string): Promise<void>;
  deleteQuotation(businessId: string, quotationId: string): Promise<void>;
  createTransactionAtomic(params: {
    uid: string;
    business: Business;
    payload: Omit<Transaction, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>;
    catalogItems: CatalogItem[];
    customer?: Customer | null;
    activeShift?: Shift | null;
  }): Promise<string>;
  updateTransactionOrderStatus(
    businessId: string,
    txId: string,
    patch: { orderStatus?: string; estimatedFinish?: string; tableOrRef?: string; notes?: string }
  ): Promise<void>;
  addTransactionPayment(params: {
    businessId: string;
    tx: Transaction;
    payment: PaymentEntry;
    customer?: Customer | null;
  }): Promise<void>;
  voidTransactionAtomic(params: {
    uid: string;
    businessId: string;
    tx: Transaction;
    reason: string;
    voidedBy: string;
    catalogItems: CatalogItem[];
    customer?: Customer | null;
  }): Promise<void>;
  updateTransactionAtomic(params: {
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
  }): Promise<void>;
  deleteTransactionAtomic(params: {
    businessId: string;
    tx: Transaction;
    catalogItems: CatalogItem[];
    customer?: Customer | null;
    activeShift?: Shift | null;
  }): Promise<void>;
  saveExpense(
    ownerId: string,
    businessId: string,
    payload: Omit<Expense, 'id' | 'businessId' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ): Promise<string>;
  deleteExpense(businessId: string, expenseId: string): Promise<void>;
  openShift(ownerId: string, businessId: string, cashierName: string, openingCash: number): Promise<string>;
  addShiftCashLog(businessId: string, shift: Shift, type: 'in' | 'out', amount: number, reason: string): Promise<void>;
  closeShift(businessId: string, shift: Shift, actualCash: number, notes?: string): Promise<void>;
  deleteShift(businessId: string, shiftId: string): Promise<void>;
  deleteInventoryMovement(businessId: string, movementId: string): Promise<void>;
  createStaffWithAccount(input: CreateStaffAccountInput): Promise<{ staffId: string; authUid: string; businessCode: string }>;
  updateStaffWithMembership(params: {
    businessId: string;
    businessCode: string;
    staffMember: StaffMember;
    patch: Partial<Pick<StaffMember, 'name' | 'role' | 'maxDiscountPercent' | 'canViewHpp' | 'active'>>;
  }): Promise<void>;
  deleteStaffWithMembership(params: { businessId: string; staffMember: StaffMember }): Promise<void>;
  syncPublicStorefrontAll(business: Business, items: CatalogItem[], oldSlug?: string): Promise<void>;
  syncPublicProductItem(business: Business, item: CatalogItem): Promise<void>;
  deletePublicProductItem(business: Business, itemId: string): Promise<void>;
  syncPublicProductsAvailability(business: Business, touchedItems: CatalogItem[]): Promise<void>;
  fetchPublicStorefrontBundle(
    slug: string
  ): Promise<{ storefront: PublicStorefront; products: PublicCatalogProduct[] } | null>;
  submitPublicOrder(params: {
    storefront: PublicStorefront;
    customerName: string;
    customerPhone: string;
    customerAddress?: string;
    fulfillment: PublicOrderFulfillment;
    notes?: string;
    lines: PublicOrderLine[];
  }): Promise<PublicOrder>;
  confirmPublicOrderAtomic(params: {
    uid: string;
    business: Business;
    order: PublicOrder;
    catalogItems: CatalogItem[];
    cashierName: string;
    activeShift?: Shift | null;
    customer?: Customer | null;
  }): Promise<string>;
  cancelPublicOrder(businessId: string, orderId: string): Promise<void>;
}
