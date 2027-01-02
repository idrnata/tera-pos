export const APP_BRAND = 'Tera';

export type ItemMode = 'direct' | 'recipe' | 'service';
export type TaxMode = 'exclusive' | 'inclusive';
export type Channel = 'dine_in' | 'takeaway' | 'online';
export type CustomerTier = 'retail' | 'member' | 'wholesale';
export type DocType = 'sale' | 'order' | 'invoice';
export type PaymentStatus = 'unpaid' | 'partial' | 'paid';
export type QuotationStatus = 'draft' | 'converted';
export type InventoryMovementType = 'restock' | 'opname' | 'waste' | 'sale' | 'void_return';
export type StaffRole = 'owner' | 'admin' | 'cashier' | 'staff' | 'customer';
export type DiscountType = 'percent' | 'fixed';

export interface UserProfile {
  uid: string;
  displayName: string;
  email?: string;
  photoURL?: string;
  activeBusinessId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Business {
  id: string;
  ownerId: string;
  businessCode?: string;
  name: string;
  category?: string;
  address?: string;
  phone?: string;
  npwp?: string;
  bankInfo?: string;
  receiptFooter?: string;
  timezone?: 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura';
  taxEnabled: boolean;
  taxLabel: string;
  taxRate: number;
  taxMode: TaxMode;
  serviceEnabled?: boolean;
  serviceLabel?: string;
  serviceRate?: number;
  serviceTaxable?: boolean;
  pphEnabled?: boolean;
  pphLabel?: string;
  pphRate?: number;
  roundingEnabled?: boolean;
  roundingStep?: number;
  allowStackDiscount?: boolean;
  enableOrderStatus?: boolean;
  enableInvoices?: boolean;
  enableShifts?: boolean;
  enablePassThrough?: boolean;
  posSimpleMode?: boolean;
  orderStatuses?: string[];
  prefixSale?: string;
  prefixOrder?: string;
  prefixInvoice?: string;
  prefixQuotation?: string;
  nextSequence?: number;
  managerPinHash?: string;
  qrisStaticPayload?: string;
  qrisMerchantName?: string;
  qrisMerchantCity?: string;
  qrisFeeEnabled?: boolean;
  qrisFeeType?: 'fixed' | 'percentage';
  qrisFeeValue?: number;
  publicCatalogEnabled?: boolean;
  publicCatalogWhatsapp?: string;
  publicCatalogTagline?: string;
  publicCatalogAllowDelivery?: boolean;
  publicCatalogAllowPickup?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StockCostBatch {
  id: string;
  qtyRemaining: number;
  unitCost: number;
  receivedAt: string;
  supplierId?: string;
  supplierName?: string;
  referenceDoc?: string;
}

export interface BatchAllocation {
  batchId?: string;
  qty: number;
  unitCost: number;
}

export interface ItemVariant {
  id: string;
  name: string;
  barcode?: string;
  priceDelta: number;
  hppDelta: number;
  price?: number;
  hpp?: number;
  stock?: number;
  minStock?: number;
  costBatches?: StockCostBatch[];
  lastPurchaseCost?: number;
  previousPurchaseCost?: number;
  channelPrices?: ChannelPrices;
  priceTiers?: PriceTier[];
  stockItemId?: string;
  stockQtyDelta?: number;
  supplierId?: string;
  supplierName?: string;
  imageUrl?: string;
}

export interface PriceTier {
  minQty: number;
  price: number;
  label?: string;
}

export interface RecipeComponent {
  itemId?: string;
  name: string;
  qty: number;
  unit: string;
  unitCost: number;
  yieldPercent?: number;
}

export interface ChannelPrices {
  dine_in?: number;
  takeaway?: number;
  online?: number;
  member?: number;
  wholesale?: number;
}

export interface CatalogItem {
  id: string;
  businessId: string;
  ownerId: string;
  name: string;
  category?: string;
  description?: string;
  imageUrl?: string;
  mode: ItemMode;
  unit: string;
  allowDecimal?: boolean;
  minOrder?: number;
  buyUnit?: string;
  buyToBaseFactor?: number;
  barcode?: string;
  price: number;
  hpp: number;
  manualHpp?: boolean;
  stock?: number;
  minStock?: number;
  costBatches?: StockCostBatch[];
  lastPurchaseCost?: number;
  previousPurchaseCost?: number;
  yieldPercent?: number;
  directCost?: number;
  taxable?: boolean;
  discountable?: boolean;
  pphApplicable?: boolean;
  isPassThrough?: boolean;
  active: boolean;
  variants?: ItemVariant[];
  priceTiers?: PriceTier[];
  channelPrices?: ChannelPrices;
  recipe?: RecipeComponent[];
  supplierId?: string;
  supplierName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Customer {
  id: string;
  businessId: string;
  ownerId: string;
  name: string;
  phone?: string;
  address?: string;
  taxId?: string;
  tier: CustomerTier;
  notes?: string;
  receivableBalance: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Supplier {
  id: string;
  businessId: string;
  ownerId: string;
  name: string;
  phone?: string;
  address?: string;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChargeItem {
  id: string;
  label: string;
  type: DiscountType;
  value: number;
  taxable: boolean;
  isPassThrough: boolean;
}

export interface BillingLine {
  id: string;
  itemId?: string;
  name: string;
  mode: ItemMode;
  unit: string;
  qty: number;
  minOrder: number;
  effectiveQty: number;
  variantId?: string;
  variantName?: string;
  unitPrice: number;
  unitHpp: number;
  batchAllocations?: BatchAllocation[];
  discountType: DiscountType;
  discountValue: number;
  taxable: boolean;
  discountable: boolean;
  pphApplicable: boolean;
  isPassThrough: boolean;
  entryMode?: 'qty' | 'amount';
  targetAmount?: number;
  notes?: string;
}

export interface BillingSettings {
  notaDiscountType: DiscountType;
  notaDiscountValue: number;
  allowStackDiscount: boolean;
  taxEnabled: boolean;
  taxLabel: string;
  taxRate: number;
  taxMode: TaxMode;
  serviceEnabled: boolean;
  serviceLabel: string;
  serviceRate: number;
  serviceTaxable: boolean;
  pphEnabled: boolean;
  pphLabel: string;
  pphRate: number;
  roundingEnabled: boolean;
  roundingStep: number;
}

export interface ComputedCharge {
  id: string;
  label: string;
  amount: number;
  taxable: boolean;
  isPassThrough: boolean;
}

export interface ComputedLine {
  id: string;
  grossTotal: number;
  itemDiscountAmount: number;
  netAfterItemDiscount: number;
  notaDiscountShare: number;
  netAfterAllDiscounts: number;
  lineHppTotal: number;
}

export interface BillingSummary {
  grossSubtotal: number;
  revenueGrossSubtotal: number;
  passThroughSubtotal: number;
  itemDiscountTotal: number;
  notaDiscountTotal: number;
  discountTotal: number;
  subtotalAfterDiscount: number;
  serviceChargeAmount: number;
  additionalRevenueCharges: number;
  passThroughCharges: number;
  computedCharges: ComputedCharge[];
  dpp: number;
  taxAmount: number;
  pphBase: number;
  pphAmount: number;
  passThroughTotal: number;
  totalBeforeRounding: number;
  roundingDiff: number;
  grandTotal: number;
  hppTotal: number;
  grossProfit: number;
  marginPercent: number;
  lineResults: ComputedLine[];
}

export interface PaymentEntry {
  id: string;
  method: string;
  amount: number;
  paidAt: string;
  reference?: string;
  note?: string;
}

export interface Quotation {
  id: string;
  businessId: string;
  ownerId: string;
  docNumber: string;
  title?: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  channel?: Channel;
  lines: BillingLine[];
  charges: ChargeItem[];
  settings: BillingSettings;
  summary: BillingSummary;
  notes?: string;
  status: QuotationStatus;
  convertedTransactionId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Transaction {
  id: string;
  businessId: string;
  ownerId: string;
  docNumber: string;
  docType: DocType;
  channel?: Channel;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  customerTaxId?: string;
  tableOrRef?: string;
  orderStatus?: string;
  estimatedFinish?: string;
  dueDate?: string;
  lines: BillingLine[];
  charges: ChargeItem[];
  settings: BillingSettings;
  summary: BillingSummary;
  payments: PaymentEntry[];
  paidTotal: number;
  balanceDue: number;
  paymentStatus: PaymentStatus;
  notes?: string;
  shiftId?: string;
  cashierName?: string;
  voided: boolean;
  voidReason?: string;
  voidedBy?: string;
  voidedAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InventoryMovement {
  id: string;
  businessId: string;
  ownerId: string;
  itemId: string;
  itemName: string;
  type: InventoryMovementType;
  qtyDelta: number;
  unit?: string;
  unitCost?: number;
  totalCost?: number;
  newAvgHpp?: number;
  newStock: number;
  supplierId?: string;
  supplierName?: string;
  referenceDoc?: string;
  notes?: string;
  createdBy?: string;
  createdAt?: unknown;
}

export interface PurchaseLine {
  itemId: string;
  variantId?: string;
  itemName: string;
  qty: number;
  unit?: string;
  unitCost: number;
  totalCost: number;
}

export interface SupplierPurchase {
  id: string;
  businessId: string;
  ownerId: string;
  purchaseNumber: string;
  supplierId?: string;
  supplierName?: string;
  lines: PurchaseLine[];
  totalAmount: number;
  paidTotal: number;
  balanceDue: number;
  paymentStatus: PaymentStatus;
  payments: PaymentEntry[];
  dueDate?: string;
  notes?: string;
  createdBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Expense {
  id: string;
  businessId: string;
  ownerId: string;
  title: string;
  category: string;
  amount: number;
  date: string;
  paymentMethod?: string;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CashLogEntry {
  id: string;
  type: 'in' | 'out';
  amount: number;
  reason: string;
  at: string;
}

export interface Shift {
  id: string;
  businessId: string;
  ownerId: string;
  cashierName: string;
  openingCash: number;
  cashSales?: number;
  cashIn?: number;
  cashOut?: number;
  roundingDiff?: number;
  expectedCash?: number;
  actualCash?: number;
  difference?: number;
  cashLogs?: CashLogEntry[];
  status: 'open' | 'closed';
  closedAt?: string;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffMember {
  id: string;
  businessId: string;
  ownerId: string;
  name: string;
  username?: string;
  authUid?: string;
  email?: string;
  role: StaffRole;
  maxDiscountPercent: number;
  canViewHpp: boolean;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffMembership {
  authUid: string;
  businessId: string;
  ownerId: string;
  staffId: string;
  businessCode: string;
  username: string;
  name: string;
  role: StaffRole;
  maxDiscountPercent: number;
  canViewHpp: boolean;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type BackendProviderKind = 'firebase' | 'supabase';

export type AppTab = 'home' | 'pos' | 'catalog' | 'reports' | 'business' | 'settings' | 'admin';

export interface PublicStorefront {
  id: string;
  businessId: string;
  ownerId: string;
  businessCode: string;
  enabled: boolean;
  name: string;
  category?: string;
  address?: string;
  whatsappNumber?: string;
  tagline?: string;
  allowDelivery: boolean;
  allowPickup: boolean;
  updatedAt?: unknown;
}

export interface PublicCatalogProductVariant {
  id: string;
  name: string;
  price: number;
  available: boolean;
  priceTiers?: PriceTier[];
  imageUrl?: string;
}

export interface PublicCatalogProduct {
  id: string;
  businessId: string;
  ownerId: string;
  name: string;
  category?: string;
  description?: string;
  imageUrl?: string;
  mode: ItemMode;
  unit: string;
  allowDecimal?: boolean;
  minOrder?: number;
  price: number;
  available: boolean;
  taxable?: boolean;
  discountable?: boolean;
  isPassThrough?: boolean;
  variants?: PublicCatalogProductVariant[];
  priceTiers?: PriceTier[];
  active: boolean;
  updatedAt?: unknown;
}

export type PublicOrderFulfillment = 'delivery' | 'pickup';
export type PublicOrderStatus = 'pending' | 'confirmed' | 'cancelled';

export interface PublicOrderLine {
  itemId: string;
  name: string;
  mode: ItemMode;
  unit: string;
  qty: number;
  minOrder: number;
  effectiveQty: number;
  variantId?: string;
  variantName?: string;
  unitPrice: number;
  taxable: boolean;
  discountable: boolean;
  isPassThrough: boolean;
  notes?: string;
}

export interface PublicOrder {
  id: string;
  businessId: string;
  ownerId: string;
  storeSlug: string;
  orderCode: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  fulfillment: PublicOrderFulfillment;
  notes?: string;
  lines: PublicOrderLine[];
  subtotal: number;
  estimatedTotal: number;
  status: PublicOrderStatus;
  convertedTransactionId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

