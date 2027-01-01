import type {
  BillingLine,
  BillingSettings,
  Business,
  CatalogItem,
  ChargeItem,
  Customer,
  Expense,
  InventoryMovement,
  PublicOrder,
  Quotation,
  Shift,
  StaffMember,
  Supplier,
  Transaction,
} from '../types/models';
import {
  calcRecipeHpp,
  calculateBilling,
  defaultBillingSettingsFromBusiness,
  resolveEffectiveUnitHpp,
  resolveEffectiveUnitPrice,
} from './calculator';
import { buildSampleStaticQRIS } from './qris';
import type { BusinessBundle } from './store';

export interface TesterDataset {
  businesses: Business[];
  bundles: Record<string, BusinessBundle>;
}

function daysAgoIso(days: number, hour = 10, minute = 15): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

function daysFromNowDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function makeLine(
  id: string,
  item: CatalogItem,
  qty: number,
  opts?: {
    variantId?: string;
    channel?: 'dine_in' | 'takeaway' | 'online';
    tier?: 'retail' | 'member' | 'wholesale';
    discountType?: 'percent' | 'fixed';
    discountValue?: number;
  }
): BillingLine {
  const variant = item.variants?.find((v) => v.id === opts?.variantId) || null;
  const minOrder = item.minOrder ?? 1;
  const effectiveQty = minOrder > 0 && qty < minOrder ? minOrder : qty;
  const unitPrice = resolveEffectiveUnitPrice(
    item,
    effectiveQty,
    opts?.channel || 'takeaway',
    opts?.tier || 'retail',
    variant
  );
  const unitHpp = resolveEffectiveUnitHpp(item, variant);
  return {
    id,
    itemId: item.id,
    name: item.name,
    mode: item.mode,
    unit: item.unit,
    qty,
    minOrder,
    effectiveQty,
    variantId: variant?.id,
    variantName: variant?.name,
    unitPrice,
    unitHpp,
    discountType: opts?.discountType || 'percent',
    discountValue: opts?.discountValue || 0,
    taxable: item.isPassThrough ? false : (item.taxable ?? true),
    discountable: item.isPassThrough ? false : (item.discountable ?? true),
    pphApplicable: item.isPassThrough ? false : !!item.pphApplicable,
    isPassThrough: !!item.isPassThrough,
  };
}

export function buildTesterDataset(): TesterDataset {
  const uid = 'tester_local_uid';

  // =========================================================================
  // 1. KOPI SELA & BAKEHOUSE (F&B — Komponen, Kemasan, Yield, PB1, Service, Split Payment)
  // =========================================================================
  const bizCoffee: Business = {
    id: 'biz_test_coffee',
    ownerId: uid,
    businessCode: 'kopi-sela',
    name: 'Kopi Sela & Bakehouse',
    category: 'F&B / Cafe',
    address: 'Jl. Kemang Raya No. 18, Jakarta Selatan',
    phone: '0812-8800-2211',
    publicCatalogEnabled: true,
    publicCatalogWhatsapp: '081288002211',
    publicCatalogTagline: 'Buka setiap hari 08.00–21.00 WIB · Pesan online untuk diantar atau ambil di toko',
    publicCatalogAllowDelivery: true,
    publicCatalogAllowPickup: true,
    bankInfo: 'BCA 5270-8899-12 a.n. Kopi Sela',
    receiptFooter: 'Terima kasih telah mampir ke Kopi Sela.',
    timezone: 'Asia/Jakarta',
    taxEnabled: true,
    taxLabel: 'PB1',
    taxRate: 10,
    taxMode: 'exclusive',
    serviceEnabled: true,
    serviceLabel: 'Service Charge',
    serviceRate: 5,
    serviceTaxable: true,
    pphEnabled: false,
    pphLabel: 'PPh 23',
    pphRate: 2,
    roundingEnabled: true,
    roundingStep: 100,
    allowStackDiscount: true,
    enableOrderStatus: true,
    enableInvoices: false,
    enableShifts: true,
    enablePassThrough: false,
    orderStatuses: ['Masuk', 'Diracik', 'Siap Ambil', 'Selesai'],
    prefixSale: 'SL',
    prefixOrder: 'ORD',
    prefixInvoice: 'INV',
    prefixQuotation: 'QUO',
    nextSequence: 5,
    qrisStaticPayload: buildSampleStaticQRIS({ merchantName: 'KOPI SELA BAKEHOUSE', merchantCity: 'JAKARTA', nmid: 'ID1026000000001', postalCode: '12730' }),
    qrisMerchantName: 'KOPI SELA BAKEHOUSE',
    qrisMerchantCity: 'JAKARTA',
    qrisFeeEnabled: false,
    createdAt: daysAgoIso(14),
    updatedAt: daysAgoIso(0),
  };

  const coffeeRecipe = [
    { name: 'Biji Kopi Espresso', qty: 18, unit: 'gr', unitCost: 220, yieldPercent: 95 },
    { name: 'Susu Segar UHT', qty: 150, unit: 'ml', unitCost: 21, yieldPercent: 100 },
    { name: 'Gula Aren Cair', qty: 20, unit: 'ml', unitCost: 40, yieldPercent: 100 },
    { name: 'Cup + Tutup + Sedotan', qty: 1, unit: 'set', unitCost: 1100, yieldPercent: 100 },
    { name: 'Es Batu', qty: 100, unit: 'gr', unitCost: 3, yieldPercent: 100 },
  ];

  const cItem1: CatalogItem = {
    id: 'itm_cof_1',
    businessId: bizCoffee.id,
    ownerId: uid,
    name: 'Es Kopi Susu Aren',
    category: 'Kopi',
    description: 'Espresso house blend dengan susu segar dan gula aren organik.',
    mode: 'recipe',
    unit: 'cup',
    allowDecimal: false,
    minOrder: 1,
    barcode: '89900101',
    price: 22000,
    hpp: calcRecipeHpp(coffeeRecipe, 500, 100),
    manualHpp: false,
    stock: 0,
    minStock: 0,
    yieldPercent: 100,
    directCost: 500,
    taxable: true,
    discountable: true,
    pphApplicable: false,
    isPassThrough: false,
    active: true,
    recipe: coffeeRecipe,
    channelPrices: { dine_in: 22000, takeaway: 22000, online: 28000 },
    variants: [
      { id: 'v_reg', name: 'Regular', priceDelta: 0, hppDelta: 0 },
      { id: 'v_lrg', name: 'Large', priceDelta: 6000, hppDelta: 2400 },
      { id: 'v_shot', name: 'Extra Shot', priceDelta: 5000, hppDelta: 2800 },
    ],
    createdAt: daysAgoIso(14),
    updatedAt: daysAgoIso(1),
  };

  const cItem2: CatalogItem = {
    id: 'itm_cof_2',
    businessId: bizCoffee.id,
    ownerId: uid,
    name: 'Croissant Butter',
    category: 'Pastry',
    mode: 'direct',
    unit: 'pcs',
    allowDecimal: false,
    minOrder: 1,
    barcode: '89900102',
    price: 24000,
    hpp: 11500,
    manualHpp: false,
    stock: 6, // Sengaja rendah agar muncul di Peringatan Stok Menipis!
    minStock: 8,
    taxable: true,
    discountable: true,
    pphApplicable: false,
    isPassThrough: false,
    active: true,
    channelPrices: { dine_in: 24000, takeaway: 24000, online: 30000 },
    createdAt: daysAgoIso(14),
    updatedAt: daysAgoIso(0),
  };

  const cItem3: CatalogItem = {
    id: 'itm_cof_3',
    businessId: bizCoffee.id,
    ownerId: uid,
    name: 'Biji Kopi House Blend',
    category: 'Kemasan',
    mode: 'direct',
    unit: 'gr',
    allowDecimal: true,
    minOrder: 100,
    buyUnit: 'kg',
    buyToBaseFactor: 1000,
    barcode: '89900103',
    price: 380,
    hpp: 210,
    manualHpp: false,
    stock: 4250,
    minStock: 1000,
    taxable: true,
    discountable: true,
    pphApplicable: false,
    isPassThrough: false,
    active: true,
    priceTiers: [
      { minQty: 250, price: 340, label: 'Pack 250gr' },
      { minQty: 1000, price: 295, label: 'Grosir 1kg' },
    ],
    createdAt: daysAgoIso(12),
    updatedAt: daysAgoIso(1),
  };

  const cCust1: Customer = {
    id: 'cst_cof_1',
    businessId: bizCoffee.id,
    ownerId: uid,
    name: 'Raka Mahendra',
    phone: '0813-4455-7788',
    tier: 'member',
    receivableBalance: 0,
    createdAt: daysAgoIso(10),
    updatedAt: daysAgoIso(0),
  };

  const cSup1: Supplier = {
    id: 'sup_cof_1',
    businessId: bizCoffee.id,
    ownerId: uid,
    name: 'Roastery Nusantara',
    phone: '0811-2233-9900',
    notes: 'Pengiriman Senin & Kamis',
    createdAt: daysAgoIso(12),
    updatedAt: daysAgoIso(12),
  };

  // Trx 1: Dine-in Split Payment (Tunai + QRIS), Service 5%, PB1 10%, Pembulatan Rp 100
  const cTx1Lines = [
    makeLine('cl1', cItem1, 2, { variantId: 'v_lrg', channel: 'dine_in' }),
    makeLine('cl2', cItem2, 2, { channel: 'dine_in' }),
  ];
  const cTx1Settings: BillingSettings = { ...defaultBillingSettingsFromBusiness(bizCoffee) };
  const cTx1Summary = calculateBilling(cTx1Lines, [], cTx1Settings);
  const cTx1: Transaction = {
    id: 'trx_cof_1',
    businessId: bizCoffee.id,
    ownerId: uid,
    docNumber: 'SL/2026/0001',
    docType: 'sale',
    channel: 'dine_in',
    customerId: cCust1.id,
    customerName: cCust1.name,
    customerPhone: cCust1.phone,
    tableOrRef: 'Meja 2',
    lines: cTx1Lines,
    charges: [],
    settings: cTx1Settings,
    summary: cTx1Summary,
    payments: [
      { id: 'pc1', method: 'Tunai', amount: 50000, paidAt: daysAgoIso(3, 14, 20) },
      { id: 'pc2', method: 'QRIS', amount: Math.max(0, cTx1Summary.grandTotal - 50000), paidAt: daysAgoIso(3, 14, 20) },
    ],
    paidTotal: cTx1Summary.grandTotal,
    balanceDue: 0,
    paymentStatus: 'paid',
    notes: 'Test Split Payment Tunai + QRIS',
    cashierName: 'Tester Owner',
    voided: false,
    createdAt: daysAgoIso(3, 14, 20),
    updatedAt: daysAgoIso(3, 14, 20),
  };

  // Trx 2: Order Berstatus aktif (Online/Ojol channel pricing!)
  const cTx2Lines = [
    makeLine('cl3', cItem1, 3, { variantId: 'v_shot', channel: 'online' }),
    makeLine('cl4', cItem3, 250, { channel: 'takeaway' }), // Hits grosir tier 250gr -> Rp 340!
  ];
  const cTx2Settings: BillingSettings = {
    ...defaultBillingSettingsFromBusiness(bizCoffee),
    notaDiscountType: 'percent',
    notaDiscountValue: 10,
  };
  const cTx2Summary = calculateBilling(cTx2Lines, [], cTx2Settings);
  const cTx2: Transaction = {
    id: 'trx_cof_2',
    businessId: bizCoffee.id,
    ownerId: uid,
    docNumber: 'ORD/2026/0002',
    docType: 'order',
    channel: 'online',
    customerName: 'Nadia Putri',
    tableOrRef: 'Ojol #882',
    orderStatus: 'Diracik',
    estimatedFinish: '15 menit',
    lines: cTx2Lines,
    charges: [],
    settings: cTx2Settings,
    summary: cTx2Summary,
    payments: [{ id: 'pc3', method: 'Transfer', amount: cTx2Summary.grandTotal, paidAt: daysAgoIso(0, 10, 5) }],
    paidTotal: cTx2Summary.grandTotal,
    balanceDue: 0,
    paymentStatus: 'paid',
    notes: 'Test harga kanal online + grosir 250gr + diskon nota 10%',
    cashierName: 'Kasir Tester',
    voided: false,
    createdAt: daysAgoIso(0, 10, 5),
    updatedAt: daysAgoIso(0, 10, 5),
  };

  // Trx 3: Previous day sale (chart trend)
  const cTx3Lines = [makeLine('cl5', cItem1, 5, { channel: 'takeaway' }), makeLine('cl6', cItem2, 4)];
  const cTx3Settings = defaultBillingSettingsFromBusiness(bizCoffee);
  const cTx3Summary = calculateBilling(cTx3Lines, [], cTx3Settings);
  const cTx3: Transaction = {
    id: 'trx_cof_3',
    businessId: bizCoffee.id,
    ownerId: uid,
    docNumber: 'SL/2026/0003',
    docType: 'sale',
    channel: 'takeaway',
    customerName: 'Umum',
    lines: cTx3Lines,
    charges: [],
    settings: cTx3Settings,
    summary: cTx3Summary,
    payments: [{ id: 'pc4', method: 'QRIS', amount: cTx3Summary.grandTotal, paidAt: daysAgoIso(1, 16, 40) }],
    paidTotal: cTx3Summary.grandTotal,
    balanceDue: 0,
    paymentStatus: 'paid',
    cashierName: 'Kasir Tester',
    voided: false,
    createdAt: daysAgoIso(1, 16, 40),
    updatedAt: daysAgoIso(1, 16, 40),
  };

  // Draft Quotation (Catering 30 cup)
  const cQuoLines = [makeLine('cq1', cItem1, 30, { channel: 'takeaway', discountType: 'percent', discountValue: 5 })];
  const cQuoCharges: ChargeItem[] = [
    { id: 'chq1', label: 'Biaya Kirim Kurir', type: 'fixed', value: 25000, taxable: false, isPassThrough: true },
  ];
  const cQuoSettings = defaultBillingSettingsFromBusiness(bizCoffee);
  const cQuoSummary = calculateBilling(cQuoLines, cQuoCharges, cQuoSettings);
  const cQuo: Quotation = {
    id: 'quo_cof_1',
    businessId: bizCoffee.id,
    ownerId: uid,
    docNumber: 'QUO/2026/0004',
    title: 'Penawaran Coffee Break Seminar (30 Cup)',
    customerId: cCust1.id,
    customerName: cCust1.name,
    customerPhone: cCust1.phone,
    channel: 'takeaway',
    lines: cQuoLines,
    charges: cQuoCharges,
    settings: cQuoSettings,
    summary: cQuoSummary,
    notes: 'Siap dikirim pagi pukul 08.00 WIB.',
    status: 'draft',
    createdAt: daysAgoIso(1, 9, 0),
    updatedAt: daysAgoIso(1, 9, 0),
  };

  const coffeeBundle: BusinessBundle = {
    items: [cItem1, cItem2, cItem3],
    customers: [cCust1],
    suppliers: [cSup1],
    quotations: [cQuo],
    transactions: [cTx2, cTx3, cTx1],
    movements: [
      {
        id: 'mov_cof_1',
        businessId: bizCoffee.id,
        ownerId: uid,
        itemId: cItem3.id,
        itemName: cItem3.name,
        type: 'restock',
        qtyDelta: 2000,
        unit: 'gr',
        unitCost: 210,
        totalCost: 420000,
        newAvgHpp: 210,
        newStock: 4500,
        supplierName: cSup1.name,
        notes: 'Restock 2 kg bean house blend',
        createdBy: 'Tester Owner',
        createdAt: daysAgoIso(5, 8, 30),
      },
      {
        id: 'mov_cof_2',
        businessId: bizCoffee.id,
        ownerId: uid,
        itemId: cItem3.id,
        itemName: cItem3.name,
        type: 'sale',
        qtyDelta: -250,
        unit: 'gr',
        unitCost: 210,
        totalCost: 52500,
        newAvgHpp: 210,
        newStock: 4250,
        referenceDoc: 'ORD/2026/0002',
        createdBy: 'Kasir Tester',
        createdAt: daysAgoIso(0, 10, 5),
      },
    ],
    purchases: [],
    expenses: [
      {
        id: 'exp_cof_1',
        businessId: bizCoffee.id,
        ownerId: uid,
        title: 'Listrik & Air Bulanan',
        category: 'Listrik & Air',
        amount: 650000,
        date: daysAgoIso(2).slice(0, 10),
        createdAt: daysAgoIso(2),
        updatedAt: daysAgoIso(2),
      },
    ],
    shifts: [
      {
        id: 'shf_cof_1',
        businessId: bizCoffee.id,
        ownerId: uid,
        cashierName: 'Kasir Tester',
        openingCash: 200000,
        cashSales: 50000,
        cashIn: 0,
        cashOut: 15000,
        roundingDiff: cTx1Summary.roundingDiff,
        expectedCash: 235000,
        cashLogs: [{ id: 'lg1', type: 'out', amount: 15000, reason: 'Beli es batu tambahan', at: daysAgoIso(0, 9, 30) }],
        status: 'open',
        createdAt: daysAgoIso(0, 8, 0),
        updatedAt: daysAgoIso(0, 10, 5),
      },
    ],
    staff: [
      { id: 'stf_cof_1', businessId: bizCoffee.id, ownerId: uid, name: 'Indra (Pemilik)', role: 'owner', maxDiscountPercent: 100, canViewHpp: true, active: true, createdAt: daysAgoIso(14), updatedAt: daysAgoIso(14) },
      { id: 'stf_cof_2', businessId: bizCoffee.id, ownerId: uid, name: 'Sinta (Kasir)', role: 'cashier', maxDiscountPercent: 10, canViewHpp: false, active: true, createdAt: daysAgoIso(14), updatedAt: daysAgoIso(14) },
      { id: 'stf_cof_3', businessId: bizCoffee.id, ownerId: uid, name: 'Bima (Barista)', role: 'staff', maxDiscountPercent: 0, canViewHpp: false, active: true, createdAt: daysAgoIso(14), updatedAt: daysAgoIso(14) },
    ],
    publicOrders: [
      {
        id: 'pub_cof_1',
        businessId: bizCoffee.id,
        ownerId: uid,
        storeSlug: 'kopi-sela',
        orderCode: 'WEB-8102A',
        customerName: 'Nadia Putri',
        customerPhone: '0813-4455-7788',
        customerAddress: 'Jl. Bangka IX No. 12, Kemang',
        fulfillment: 'delivery',
        notes: 'Kurangi gula sedikit untuk kopinya.',
        lines: [
          {
            itemId: cItem1.id,
            name: cItem1.name,
            mode: cItem1.mode,
            unit: cItem1.unit,
            qty: 2,
            minOrder: 1,
            effectiveQty: 2,
            unitPrice: 28000,
            taxable: true,
            discountable: true,
            isPassThrough: false,
          },
        ],
        subtotal: 56000,
        estimatedTotal: 56000,
        status: 'pending',
        createdAt: daysAgoIso(0, 10, 45),
        updatedAt: daysAgoIso(0, 10, 45),
      } as PublicOrder,
    ],
  };

  // =========================================================================
  // 2. TB MAJU JAYA MANDIRI (Material & Retail — Desimal m/gr, Grosir, PPN Inklusif, Void)
  // =========================================================================
  const bizMaterial: Business = {
    id: 'biz_test_material',
    ownerId: uid,
    name: 'TB Maju Jaya Mandiri',
    category: 'Material & Bangunan',
    address: 'Jl. Raya Bogor KM 24, Jakarta Timur',
    phone: '0812-3344-5566',
    bankInfo: 'Mandiri 1290-0045-8811 a.n. TB Maju Jaya',
    receiptFooter: 'Barang yang sudah dipotong tidak dapat ditukar.',
    timezone: 'Asia/Jakarta',
    taxEnabled: true,
    taxLabel: 'PPN',
    taxRate: 11,
    taxMode: 'inclusive',
    serviceEnabled: false,
    serviceLabel: 'Biaya Layanan',
    serviceRate: 0,
    serviceTaxable: false,
    pphEnabled: false,
    pphLabel: 'PPh 23',
    pphRate: 2,
    roundingEnabled: true,
    roundingStep: 500,
    allowStackDiscount: true,
    enableOrderStatus: true,
    enableInvoices: true,
    enableShifts: true,
    enablePassThrough: false,
    orderStatuses: ['Dipesan', 'Dipotong/Packing', 'Siap Kirim', 'Selesai'],
    prefixSale: 'MJ',
    prefixOrder: 'ORD',
    prefixInvoice: 'INV',
    prefixQuotation: 'PH',
    nextSequence: 4,
    qrisStaticPayload: buildSampleStaticQRIS({ merchantName: 'TB MAJU JAYA MANDIRI', merchantCity: 'JAKARTA', nmid: 'ID1026000000002', postalCode: '13740' }),
    qrisMerchantName: 'TB MAJU JAYA MANDIRI',
    qrisMerchantCity: 'JAKARTA',
    qrisFeeEnabled: false,
    createdAt: daysAgoIso(20),
    updatedAt: daysAgoIso(0),
  };

  const mItem1: CatalogItem = {
    id: 'itm_mat_1', businessId: bizMaterial.id, ownerId: uid, name: 'Pipa PVC 3/4 Inch', category: 'Pipa', mode: 'direct',
    unit: 'm', allowDecimal: true, minOrder: 1, buyUnit: 'batang', buyToBaseFactor: 4, barcode: '89910001',
    price: 12500, hpp: 8200, stock: 160, minStock: 24, taxable: true, discountable: true, pphApplicable: false, isPassThrough: false, active: true,
    priceTiers: [{ minQty: 20, price: 11000, label: 'Proyek ≥20m' }], createdAt: daysAgoIso(20), updatedAt: daysAgoIso(1),
  };
  const mItem2: CatalogItem = {
    id: 'itm_mat_2', businessId: bizMaterial.id, ownerId: uid, name: 'Baut Baja Ringan 12x20', category: 'Baut', mode: 'direct',
    unit: 'gr', allowDecimal: true, minOrder: 50, barcode: '89910002',
    price: 190, hpp: 115, stock: 12000, minStock: 2000, taxable: true, discountable: true, pphApplicable: false, isPassThrough: false, active: true,
    priceTiers: [{ minQty: 1000, price: 155, label: 'Per 1 kg' }], createdAt: daysAgoIso(20), updatedAt: daysAgoIso(1),
  };
  const mItem3: CatalogItem = {
    id: 'itm_mat_3', businessId: bizMaterial.id, ownerId: uid, name: 'Semen Portland 50 Kg', category: 'Semen', mode: 'direct',
    unit: 'sak', allowDecimal: false, minOrder: 1, barcode: '89910003',
    price: 68000, hpp: 59000, stock: 84, minStock: 20, taxable: true, discountable: false, pphApplicable: false, isPassThrough: false, active: true,
    priceTiers: [{ minQty: 50, price: 65500, label: 'Partai ≥50 sak' }], createdAt: daysAgoIso(20), updatedAt: daysAgoIso(1),
  };
  const mItem4: CatalogItem = {
    id: 'itm_mat_4', businessId: bizMaterial.id, ownerId: uid, name: 'Jasa Potong & Antar', category: 'Jasa', mode: 'service',
    unit: 'kali', allowDecimal: false, minOrder: 1, price: 35000, hpp: 12000, taxable: false, discountable: false, pphApplicable: false, isPassThrough: false, active: true,
    createdAt: daysAgoIso(20), updatedAt: daysAgoIso(1),
  };

  const mCust1: Customer = {
    id: 'cst_mat_1', businessId: bizMaterial.id, ownerId: uid, name: 'CV Karya Bangun', phone: '0812-7700-9911', taxId: '01.234.567.8-012.000', tier: 'wholesale', receivableBalance: 1500000,
    createdAt: daysAgoIso(18), updatedAt: daysAgoIso(1),
  };

  // Invoice Proyek dengan PPN Inklusif + Harga Grosir + DP sebagian
  const mTx1Lines = [
    makeLine('ml1', mItem1, 40, { tier: 'wholesale' }), // Grosir ≥20m -> Rp 11.000
    makeLine('ml2', mItem2, 1200, { tier: 'wholesale' }), // Grosir ≥1000gr -> Rp 155
    makeLine('ml3', mItem3, 50, { tier: 'wholesale' }), // Partai ≥50sak -> Rp 65.500
    makeLine('ml4', mItem4, 1),
  ];
  const mTx1Settings = defaultBillingSettingsFromBusiness(bizMaterial);
  const mTx1Summary = calculateBilling(mTx1Lines, [], mTx1Settings);
  const mDp = Math.max(0, mTx1Summary.grandTotal - 1500000);
  const mTx1: Transaction = {
    id: 'trx_mat_1', businessId: bizMaterial.id, ownerId: uid, docNumber: 'INV/2026/0001', docType: 'invoice',
    channel: 'takeaway', customerId: mCust1.id, customerName: mCust1.name, customerPhone: mCust1.phone, customerTaxId: mCust1.taxId,
    dueDate: daysFromNowDate(14), lines: mTx1Lines, charges: [], settings: mTx1Settings, summary: mTx1Summary,
    payments: [{ id: 'pm1', method: 'Transfer', amount: mDp, paidAt: daysAgoIso(2, 11, 0) }],
    paidTotal: mDp, balanceDue: mTx1Summary.grandTotal - mDp, paymentStatus: 'partial',
    notes: 'Test Invoice Grosir + PPN 11% Inklusif + DP sebagian', cashierName: 'Tester Owner', voided: false,
    createdAt: daysAgoIso(2, 11, 0), updatedAt: daysAgoIso(2, 11, 0),
  };

  // Kasir Cepat Desimal (Pipa 3.5m + Baut 250gr)
  const mTx2Lines = [makeLine('ml5', mItem1, 3.5), makeLine('ml6', mItem2, 250)];
  const mTx2Summary = calculateBilling(mTx2Lines, [], mTx1Settings);
  const mTx2: Transaction = {
    id: 'trx_mat_2', businessId: bizMaterial.id, ownerId: uid, docNumber: 'MJ/2026/0002', docType: 'sale',
    channel: 'takeaway', customerName: 'Pak Budi', lines: mTx2Lines, charges: [], settings: mTx1Settings, summary: mTx2Summary,
    payments: [{ id: 'pm2', method: 'Tunai', amount: mTx2Summary.grandTotal, paidAt: daysAgoIso(0, 9, 15) }],
    paidTotal: mTx2Summary.grandTotal, balanceDue: 0, paymentStatus: 'paid',
    notes: 'Test satuan desimal 3,5m pipa & 250gr baut', cashierName: 'Kasir Tester', voided: false,
    createdAt: daysAgoIso(0, 9, 15), updatedAt: daysAgoIso(0, 9, 15),
  };

  // Voided Transaction (test audit trail!)
  const mTx3Lines = [makeLine('ml7', mItem3, 5)];
  const mTx3Summary = calculateBilling(mTx3Lines, [], mTx1Settings);
  const mTx3: Transaction = {
    id: 'trx_mat_3', businessId: bizMaterial.id, ownerId: uid, docNumber: 'MJ/2026/0003', docType: 'sale',
    channel: 'takeaway', customerName: 'Umum', lines: mTx3Lines, charges: [], settings: mTx1Settings, summary: mTx3Summary,
    payments: [{ id: 'pm3', method: 'Tunai', amount: mTx3Summary.grandTotal, paidAt: daysAgoIso(4, 13, 0) }],
    paidTotal: mTx3Summary.grandTotal, balanceDue: 0, paymentStatus: 'paid',
    notes: 'Salah input jumlah sak', cashierName: 'Kasir Tester',
    voided: true, voidReason: 'Pelanggan salah sebut jumlah sak semen', voidedBy: 'Tester Owner', voidedAt: daysAgoIso(4, 13, 12),
    createdAt: daysAgoIso(4, 13, 0), updatedAt: daysAgoIso(4, 13, 12),
  };

  const materialBundle: BusinessBundle = {
    items: [mItem1, mItem2, mItem3, mItem4],
    customers: [mCust1],
    suppliers: [{ id: 'sup_mat_1', businessId: bizMaterial.id, ownerId: uid, name: 'PT Distributor Utama', phone: '021-8899-1122', createdAt: daysAgoIso(20), updatedAt: daysAgoIso(20) }],
    quotations: [],
    transactions: [mTx2, mTx1, mTx3],
    movements: [
      { id: 'mov_mat_1', businessId: bizMaterial.id, ownerId: uid, itemId: mItem3.id, itemName: mItem3.name, type: 'void_return', qtyDelta: 5, unit: 'sak', unitCost: 59000, totalCost: 295000, newAvgHpp: 59000, newStock: 84, referenceDoc: 'MJ/2026/0003', notes: 'Void: Salah sebut jumlah', createdBy: 'Tester Owner', createdAt: daysAgoIso(4, 13, 12) },
    ],
    purchases: [],
    expenses: [
      { id: 'exp_mat_1', businessId: bizMaterial.id, ownerId: uid, title: 'BBM Armada Antar', category: 'Operasional', amount: 320000, date: daysAgoIso(1).slice(0, 10), createdAt: daysAgoIso(1), updatedAt: daysAgoIso(1) },
    ],
    shifts: [],
    staff: [
      { id: 'stf_mat_1', businessId: bizMaterial.id, ownerId: uid, name: 'Indra (Pemilik)', role: 'owner', maxDiscountPercent: 100, canViewHpp: true, active: true, createdAt: daysAgoIso(20), updatedAt: daysAgoIso(20) },
    ],
    publicOrders: [],
  };

  // =========================================================================
  // 3. BERSIH KILAT LAUNDRY (Jasa Operasional — Min Order 3 kg, Desimal, Status)
  // =========================================================================
  const bizLaundry: Business = {
    id: 'biz_test_laundry',
    ownerId: uid,
    name: 'Bersih Kilat Laundry',
    category: 'Jasa Laundry',
    address: 'Jl. Melati No. 7, Bandung',
    phone: '0815-9900-4433',
    bankInfo: 'BCA 2820-3344-11 a.n. Bersih Kilat',
    receiptFooter: 'Klaim kerusakan maksimal 24 jam setelah pengambilan.',
    timezone: 'Asia/Jakarta',
    taxEnabled: false,
    taxLabel: 'PPN',
    taxRate: 11,
    taxMode: 'exclusive',
    serviceEnabled: false,
    serviceLabel: 'Biaya Express',
    serviceRate: 0,
    serviceTaxable: false,
    pphEnabled: false,
    pphLabel: 'PPh 23',
    pphRate: 2,
    roundingEnabled: true,
    roundingStep: 500,
    allowStackDiscount: true,
    enableOrderStatus: true,
    enableInvoices: false,
    enableShifts: true,
    enablePassThrough: false,
    orderStatuses: ['Diterima', 'Dicuci', 'Disetrika', 'Siap Ambil', 'Selesai'],
    prefixSale: 'LD',
    prefixOrder: 'CUCI',
    prefixInvoice: 'INV',
    prefixQuotation: 'EST',
    nextSequence: 3,
    qrisStaticPayload: buildSampleStaticQRIS({ merchantName: 'BERSIH KILAT LAUNDRY', merchantCity: 'BANDUNG', nmid: 'ID1026000000003', postalCode: '40115' }),
    qrisMerchantName: 'BERSIH KILAT LAUNDRY',
    qrisMerchantCity: 'BANDUNG',
    qrisFeeEnabled: false,
    createdAt: daysAgoIso(10),
    updatedAt: daysAgoIso(0),
  };

  const lItem1: CatalogItem = {
    id: 'itm_lnd_1', businessId: bizLaundry.id, ownerId: uid, name: 'Cuci Kering Lipat Reguler', category: 'Kiloan', mode: 'recipe',
    unit: 'kg', allowDecimal: true, minOrder: 3, price: 8000, hpp: 2900, directCost: 1800, yieldPercent: 100,
    recipe: [
      { name: 'Deterjen Cair', qty: 30, unit: 'ml', unitCost: 22, yieldPercent: 100 },
      { name: 'Pewangi & Pelembut', qty: 20, unit: 'ml', unitCost: 22, yieldPercent: 100 },
    ],
    taxable: false, discountable: true, pphApplicable: false, isPassThrough: false, active: true,
    createdAt: daysAgoIso(10), updatedAt: daysAgoIso(0),
  };
  const lItem2: CatalogItem = {
    id: 'itm_lnd_2', businessId: bizLaundry.id, ownerId: uid, name: 'Bed Cover Besar', category: 'Satuan', mode: 'service',
    unit: 'pcs', allowDecimal: false, minOrder: 1, price: 35000, hpp: 9500,
    taxable: false, discountable: true, pphApplicable: false, isPassThrough: false, active: true,
    createdAt: daysAgoIso(10), updatedAt: daysAgoIso(0),
  };
  const lCust1: Customer = {
    id: 'cst_lnd_1', businessId: bizLaundry.id, ownerId: uid, name: 'Dina Sari', phone: '0818-2233-4455', tier: 'member', receivableBalance: 14000,
    createdAt: daysAgoIso(8), updatedAt: daysAgoIso(0),
  };

  // Uji minimum order: berat aktual 1.8 kg -> ditagih 3 kg (Rp 24.000), DP Rp 10.000
  const lTx1Lines = [makeLine('ll1', lItem1, 1.8)];
  const lTx1Settings = defaultBillingSettingsFromBusiness(bizLaundry);
  const lTx1Summary = calculateBilling(lTx1Lines, [], lTx1Settings);
  const lTx1: Transaction = {
    id: 'trx_lnd_1', businessId: bizLaundry.id, ownerId: uid, docNumber: 'CUCI/2026/0001', docType: 'order',
    channel: 'takeaway', customerId: lCust1.id, customerName: lCust1.name, customerPhone: lCust1.phone,
    tableOrRef: 'Rak B-03', orderStatus: 'Siap Ambil', estimatedFinish: 'Hari ini 17.00',
    lines: lTx1Lines, charges: [], settings: lTx1Settings, summary: lTx1Summary,
    payments: [{ id: 'pl1', method: 'Tunai', amount: 10000, paidAt: daysAgoIso(1, 10, 0) }],
    paidTotal: 10000, balanceDue: Math.max(0, lTx1Summary.grandTotal - 10000), paymentStatus: 'partial',
    notes: 'Test minimum order: aktual 1,8 kg tetap ditagih 3 kg', cashierName: 'Kasir Tester', voided: false,
    createdAt: daysAgoIso(1, 10, 0), updatedAt: daysAgoIso(0, 8, 30),
  };

  // Desimal 4.25 kg + Bed Cover + Biaya Express
  const lTx2Lines = [makeLine('ll2', lItem1, 4.25), makeLine('ll3', lItem2, 1)];
  const lTx2Charges: ChargeItem[] = [{ id: 'lch1', label: 'Biaya Express (6 Jam)', type: 'fixed', value: 15000, taxable: false, isPassThrough: false }];
  const lTx2Summary = calculateBilling(lTx2Lines, lTx2Charges, lTx1Settings);
  const lTx2: Transaction = {
    id: 'trx_lnd_2', businessId: bizLaundry.id, ownerId: uid, docNumber: 'CUCI/2026/0002', docType: 'order',
    channel: 'takeaway', customerName: 'Andi Wijaya', orderStatus: 'Selesai',
    lines: lTx2Lines, charges: lTx2Charges, settings: lTx1Settings, summary: lTx2Summary,
    payments: [{ id: 'pl2', method: 'QRIS', amount: lTx2Summary.grandTotal, paidAt: daysAgoIso(2, 15, 0) }],
    paidTotal: lTx2Summary.grandTotal, balanceDue: 0, paymentStatus: 'paid',
    notes: 'Test desimal 4,25 kg + satuan pcs + biaya express', cashierName: 'Kasir Tester', voided: false,
    createdAt: daysAgoIso(2, 15, 0), updatedAt: daysAgoIso(2, 19, 0),
  };

  const laundryBundle: BusinessBundle = {
    items: [lItem1, lItem2],
    customers: [lCust1],
    suppliers: [{ id: 'sup_lnd_1', businessId: bizLaundry.id, ownerId: uid, name: 'Toko Kimia Bersih', phone: '0819-4433-2211', createdAt: daysAgoIso(10), updatedAt: daysAgoIso(10) }],
    quotations: [],
    transactions: [lTx1, lTx2],
    movements: [],
    purchases: [],
    expenses: [
      { id: 'exp_lnd_1', businessId: bizLaundry.id, ownerId: uid, title: 'Gas Elpiji Pengering', category: 'Operasional', amount: 185000, date: daysAgoIso(3).slice(0, 10), createdAt: daysAgoIso(3), updatedAt: daysAgoIso(3) },
    ],
    shifts: [],
    staff: [
      { id: 'stf_lnd_1', businessId: bizLaundry.id, ownerId: uid, name: 'Indra (Pemilik)', role: 'owner', maxDiscountPercent: 100, canViewHpp: true, active: true, createdAt: daysAgoIso(10), updatedAt: daysAgoIso(10) },
      { id: 'stf_lnd_2', businessId: bizLaundry.id, ownerId: uid, name: 'Rini (Operator Cuci)', role: 'staff', maxDiscountPercent: 0, canViewHpp: false, active: true, createdAt: daysAgoIso(10), updatedAt: daysAgoIso(10) },
    ],
    publicOrders: [],
  };

  // =========================================================================
  // 4. KANTOR NOTARIS & PPAT PRATAMA (Jasa Profesional — PPN, PPh 23, Titipan, Termin)
  // =========================================================================
  const bizNotary: Business = {
    id: 'biz_test_notary',
    ownerId: uid,
    name: 'Kantor Notaris & PPAT Pratama',
    category: 'Jasa Profesional',
    address: 'Gedung Graha Lt. 4, Jakarta Pusat',
    phone: '021-5544-3322',
    npwp: '02.345.678.9-021.000',
    bankInfo: 'BCA 0350-9911-88 a.n. Kantor Notaris Pratama',
    receiptFooter: 'Biaya titipan (materai/PNBP) bukan merupakan pendapatan jasa.',
    timezone: 'Asia/Jakarta',
    taxEnabled: true,
    taxLabel: 'PPN',
    taxRate: 11,
    taxMode: 'exclusive',
    serviceEnabled: false,
    serviceLabel: 'Biaya Administrasi',
    serviceRate: 0,
    serviceTaxable: false,
    pphEnabled: true,
    pphLabel: 'PPh 23',
    pphRate: 2,
    roundingEnabled: false,
    roundingStep: 100,
    allowStackDiscount: true,
    enableOrderStatus: true,
    enableInvoices: true,
    enableShifts: false,
    enablePassThrough: true,
    orderStatuses: ['Draft Berkas', 'Verifikasi', 'Tanda Tangan', 'Selesai'],
    prefixSale: 'NTR',
    prefixOrder: 'BRK',
    prefixInvoice: 'INV/NTR',
    prefixQuotation: 'QUO/NTR',
    nextSequence: 4,
    qrisStaticPayload: buildSampleStaticQRIS({ merchantName: 'NOTARIS PPAT PRATAMA', merchantCity: 'JAKARTA', nmid: 'ID1026000000004', postalCode: '10310' }),
    qrisMerchantName: 'NOTARIS PPAT PRATAMA',
    qrisMerchantCity: 'JAKARTA',
    qrisFeeEnabled: false,
    createdAt: daysAgoIso(30),
    updatedAt: daysAgoIso(0),
  };

  const nItem1: CatalogItem = {
    id: 'itm_ntr_1', businessId: bizNotary.id, ownerId: uid, name: 'Jasa Pembuatan Akta Pendirian PT', category: 'Honorarium', mode: 'service',
    unit: 'berkas', allowDecimal: false, minOrder: 1, price: 7500000, hpp: 1500000, taxable: true, discountable: true, pphApplicable: true, isPassThrough: false, active: true,
    createdAt: daysAgoIso(30), updatedAt: daysAgoIso(0),
  };
  const nItem2: CatalogItem = {
    id: 'itm_ntr_2', businessId: bizNotary.id, ownerId: uid, name: 'Legal Review Kontrak', category: 'Honorarium', mode: 'service',
    unit: 'jam', allowDecimal: true, minOrder: 1, price: 650000, hpp: 150000, taxable: true, discountable: true, pphApplicable: true, isPassThrough: false, active: true,
    createdAt: daysAgoIso(30), updatedAt: daysAgoIso(0),
  };
  const nItem3: CatalogItem = {
    id: 'itm_ntr_3', businessId: bizNotary.id, ownerId: uid, name: 'Titipan PNBP & Pengesahan', category: 'Biaya Titipan', mode: 'service',
    unit: 'paket', allowDecimal: false, minOrder: 1, price: 1200000, hpp: 0, taxable: false, discountable: false, pphApplicable: false, isPassThrough: true, active: true,
    createdAt: daysAgoIso(30), updatedAt: daysAgoIso(0),
  };
  const nItem4: CatalogItem = {
    id: 'itm_ntr_4', businessId: bizNotary.id, ownerId: uid, name: 'Materai Rp 10.000', category: 'Biaya Titipan', mode: 'service',
    unit: 'lbr', allowDecimal: false, minOrder: 1, price: 10000, hpp: 0, taxable: false, discountable: false, pphApplicable: false, isPassThrough: true, active: true,
    createdAt: daysAgoIso(30), updatedAt: daysAgoIso(0),
  };

  const nCust1: Customer = {
    id: 'cst_ntr_1', businessId: bizNotary.id, ownerId: uid, name: 'PT Sinar Abadi Teknologi', phone: '021-7788-9900', taxId: '03.456.789.0-011.000', tier: 'wholesale', receivableBalance: 0,
    createdAt: daysAgoIso(25), updatedAt: daysAgoIso(0),
  };

  // Invoice Termin Akta PT: Diskon Nota 10% (HANYA kena honorarium!), PPN 11%, PPh 23 2% (dari DPP!), Titipan PNBP + Materai bebas pajak/diskon/PPh!
  const nTx1Lines = [makeLine('nl1', nItem1, 1), makeLine('nl2', nItem3, 1), makeLine('nl3', nItem4, 4)];
  const nTx1Settings: BillingSettings = { ...defaultBillingSettingsFromBusiness(bizNotary), notaDiscountType: 'percent', notaDiscountValue: 10 };
  const nTx1Summary = calculateBilling(nTx1Lines, [], nTx1Settings);
  const nDp = 4000000;
  const nBalance = Math.max(0, nTx1Summary.grandTotal - nDp);
  nCust1.receivableBalance = nBalance;
  const nTx1: Transaction = {
    id: 'trx_ntr_1', businessId: bizNotary.id, ownerId: uid, docNumber: 'INV/NTR/2026/0001', docType: 'invoice',
    channel: 'takeaway', customerId: nCust1.id, customerName: nCust1.name, customerPhone: nCust1.phone, customerTaxId: nCust1.taxId,
    dueDate: daysFromNowDate(7), lines: nTx1Lines, charges: [], settings: nTx1Settings, summary: nTx1Summary,
    payments: [{ id: 'pn1', method: 'Transfer', amount: nDp, paidAt: daysAgoIso(3, 10, 0) }],
    paidTotal: nDp, balanceDue: nBalance, paymentStatus: 'partial',
    notes: 'Test Notaris: Diskon 10% honorarium, PPN 11%, PPh 23 (2%), PNBP & Materai non-omzet', cashierName: 'Tester Owner', voided: false,
    createdAt: daysAgoIso(3, 10, 0), updatedAt: daysAgoIso(3, 10, 0),
  };

  // Invoice Lunas Legal Review 3.5 jam + materai
  const nTx2Lines = [makeLine('nl4', nItem2, 3.5), makeLine('nl5', nItem4, 2)];
  const nTx2Settings = defaultBillingSettingsFromBusiness(bizNotary);
  const nTx2Summary = calculateBilling(nTx2Lines, [], nTx2Settings);
  const nTx2: Transaction = {
    id: 'trx_ntr_2', businessId: bizNotary.id, ownerId: uid, docNumber: 'INV/NTR/2026/0002', docType: 'invoice',
    channel: 'takeaway', customerId: nCust1.id, customerName: nCust1.name, customerPhone: nCust1.phone, customerTaxId: nCust1.taxId,
    lines: nTx2Lines, charges: [], settings: nTx2Settings, summary: nTx2Summary,
    payments: [{ id: 'pn2', method: 'Transfer', amount: nTx2Summary.grandTotal, paidAt: daysAgoIso(1, 15, 30) }],
    paidTotal: nTx2Summary.grandTotal, balanceDue: 0, paymentStatus: 'paid',
    notes: 'Test Legal Review 3,5 jam + PPN + PPh 23', cashierName: 'Tester Owner', voided: false,
    createdAt: daysAgoIso(1, 15, 30), updatedAt: daysAgoIso(1, 15, 30),
  };

  // Draft Quotation
  const nQuoLines = [makeLine('nq1', nItem1, 1), makeLine('nq2', nItem2, 2), makeLine('nq3', nItem3, 1), makeLine('nq4', nItem4, 3)];
  const nQuoSummary = calculateBilling(nQuoLines, [], nTx2Settings);
  const nQuo: Quotation = {
    id: 'quo_ntr_1', businessId: bizNotary.id, ownerId: uid, docNumber: 'QUO/NTR/2026/0003',
    title: 'Estimasi Biaya Pendirian PT + Review Kontrak', customerName: 'PT Harapan Baru',
    lines: nQuoLines, charges: [], settings: nTx2Settings, summary: nQuoSummary,
    notes: 'PNBP & materai merupakan biaya titipan resmi.', status: 'draft',
    createdAt: daysAgoIso(0, 9, 0), updatedAt: daysAgoIso(0, 9, 0),
  };

  const notaryBundle: BusinessBundle = {
    items: [nItem1, nItem2, nItem3, nItem4],
    customers: [nCust1],
    suppliers: [],
    quotations: [nQuo],
    transactions: [nTx2, nTx1],
    movements: [],
    purchases: [],
    expenses: [
      { id: 'exp_ntr_1', businessId: bizNotary.id, ownerId: uid, title: 'Gaji Asisten / Paralegal', category: 'Gaji Tetap', amount: 4500000, date: daysAgoIso(5).slice(0, 10), createdAt: daysAgoIso(5), updatedAt: daysAgoIso(5) },
    ],
    shifts: [],
    staff: [
      { id: 'stf_ntr_1', businessId: bizNotary.id, ownerId: uid, name: 'Indra (Notaris)', role: 'owner', maxDiscountPercent: 100, canViewHpp: true, active: true, createdAt: daysAgoIso(30), updatedAt: daysAgoIso(30) },
      { id: 'stf_ntr_2', businessId: bizNotary.id, ownerId: uid, name: 'Arman (Paralegal)', role: 'staff', maxDiscountPercent: 0, canViewHpp: false, active: true, createdAt: daysAgoIso(30), updatedAt: daysAgoIso(30) },
    ],
    publicOrders: [],
  };

  return {
    businesses: [bizCoffee, bizMaterial, bizLaundry, bizNotary],
    bundles: {
      [bizCoffee.id]: coffeeBundle,
      [bizMaterial.id]: materialBundle,
      [bizLaundry.id]: laundryBundle,
      [bizNotary.id]: notaryBundle,
    },
  };
}
