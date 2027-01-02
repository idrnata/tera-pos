import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  MapPin,
  MessageCircle,
  Minus,
  Package,
  Plus,
  Search,
  ShoppingBag,
  ShoppingCart,
  Store,
  Trash2,
  Truck,
} from 'lucide-react';
import { NumericInput } from '../components/NumericInput';
import { VariantImageCarousel } from '../components/VariantImageCarousel';
import {
  Field,
  Modal,
  inputCls,
  primaryBtnCls,
  secondaryBtnCls,
  textareaCls,
} from '../components/UI';
import { activeBackend } from '../lib/backend';
import { formatQty, formatRupiah, roundQty } from '../lib/calculator';
import {
  buildCatalogInquiryMessage,
  buildCustomerOrderNoticeMessage,
  buildWhatsAppLink,
} from '../lib/whatsapp';
import type {
  PriceTier,
  PublicCatalogProduct,
  PublicCatalogProductVariant,
  PublicOrder,
  PublicOrderFulfillment,
  PublicOrderLine,
  PublicStorefront,
} from '../types/models';

interface CartEntry {
  key: string;
  product: PublicCatalogProduct;
  variant?: PublicCatalogProductVariant;
  qty: number;
  notes?: string;
}

function resolveTieredPrice(basePrice: number, tiers: PriceTier[] | undefined, qty: number): number {
  if (!Array.isArray(tiers) || tiers.length === 0) return Math.max(0, Math.round(basePrice));
  const eligible = [...tiers]
    .filter((t) => qty >= t.minQty && t.price >= 0)
    .sort((a, b) => b.minQty - a.minQty);
  return eligible.length > 0 ? Math.round(eligible[0].price) : Math.max(0, Math.round(basePrice));
}

function resolveEntryPrice(
  product: PublicCatalogProduct,
  variant: PublicCatalogProductVariant | undefined,
  qty: number
): number {
  const minOrd = product.minOrder && product.minOrder > 0 ? product.minOrder : 1;
  const effQty = Math.max(qty, minOrd);
  if (variant) {
    return resolveTieredPrice(variant.price, variant.priceTiers, effQty);
  }
  return resolveTieredPrice(product.price, product.priceTiers, effQty);
}

function getProductPriceRange(product: PublicCatalogProduct): {
  min: number;
  max: number;
  isRange: boolean;
} {
  if (Array.isArray(product.variants) && product.variants.length > 0) {
    const prices = product.variants.map((v) => Math.max(0, Math.round(v.price)));
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    return { min, max, isRange: min !== max };
  }
  const p = Math.max(0, Math.round(product.price));
  return { min: p, max: p, isRange: false };
}

export const PublicCatalogView: React.FC<{
  slug?: string;
  previewData?: {
    storefront: PublicStorefront;
    products: PublicCatalogProduct[];
    onSubmitPreviewOrder?: (params: {
      storefront: PublicStorefront;
      customerName: string;
      customerPhone: string;
      customerAddress?: string;
      fulfillment: PublicOrderFulfillment;
      notes?: string;
      lines: PublicOrderLine[];
    }) => Promise<PublicOrder>;
  };
  onExitPreview?: () => void;
}> = ({ slug, previewData, onExitPreview }) => {
  const [loading, setLoading] = useState(!previewData);
  const [loadError, setLoadError] = useState('');
  const [storefront, setStorefront] = useState<PublicStorefront | null>(
    previewData?.storefront ?? null
  );
  const [products, setProducts] = useState<PublicCatalogProduct[]>(
    previewData?.products ?? []
  );

  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState('all');

  // Detail modal state
  const [detailProduct, setDetailProduct] = useState<PublicCatalogProduct | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState('');
  const [detailQty, setDetailQty] = useState(1);
  const [detailNote, setDetailNote] = useState('');
  const activeCardVariantRef = useRef<Record<string, string | undefined>>({});

  // Cart & checkout state
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [fulfillment, setFulfillment] = useState<PublicOrderFulfillment>('delivery');
  const [customerAddress, setCustomerAddress] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedOrder, setSubmittedOrder] = useState<PublicOrder | null>(null);

  useEffect(() => {
    if (previewData) {
      setStorefront(previewData.storefront);
      setProducts(previewData.products);
      setLoading(false);
      setLoadError('');
      return;
    }
    if (!slug) {
      setLoading(false);
      setLoadError('Alamat katalog toko tidak ditemukan.');
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    activeBackend
      .fetchPublicStorefrontBundle(slug)
      .then((res) => {
        if (cancelled) return;
        if (!res) {
          setStorefront(null);
          setProducts([]);
          setLoadError('Katalog toko tidak ditemukan atau belum dipublikasikan.');
        } else {
          setStorefront(res.storefront);
          setProducts(res.products);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setLoadError('Gagal memuat katalog toko. Periksa koneksi internet Anda.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, previewData]);

  // Keep fulfillment valid based on storefront config
  useEffect(() => {
    if (!storefront) return;
    if (fulfillment === 'delivery' && !storefront.allowDelivery && storefront.allowPickup) {
      setFulfillment('pickup');
    } else if (fulfillment === 'pickup' && !storefront.allowPickup && storefront.allowDelivery) {
      setFulfillment('delivery');
    }
  }, [storefront, fulfillment]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.category?.trim()) set.add(p.category.trim());
    }
    return ['all', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'id'))];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.active) return false;
      if (activeCategory !== 'all' && (p.category || '').trim() !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, activeCategory]);

  const cartSummary = useMemo(() => {
    let itemCount = 0;
    let subtotal = 0;
    for (const entry of cart) {
      const minOrd = entry.product.minOrder && entry.product.minOrder > 0 ? entry.product.minOrder : 1;
      const effQty = Math.max(entry.qty, minOrd);
      const unitPrice = resolveEntryPrice(entry.product, entry.variant, entry.qty);
      itemCount += entry.product.allowDecimal ? 1 : Math.round(entry.qty);
      subtotal += Math.round(unitPrice * effQty);
    }
    return { itemCount, subtotal };
  }, [cart]);

  const openProductDetail = (p: PublicCatalogProduct, preferredVariantId?: string) => {
    const preferred =
      preferredVariantId && p.variants
        ? p.variants.find((v) => v.id === preferredVariantId && v.available)
        : undefined;
    const firstAvailVar =
      preferred || p.variants?.find((v) => v.available) || p.variants?.[0] || undefined;
    const minOrd = p.minOrder && p.minOrder > 0 ? p.minOrder : 1;
    setDetailProduct(p);
    setSelectedVariantId(firstAvailVar?.id || '');
    setDetailQty(minOrd);
    setDetailNote('');
  };

  const addToCart = (
    product: PublicCatalogProduct,
    variant: PublicCatalogProductVariant | undefined,
    qtyToAdd: number,
    note?: string
  ) => {
    const minOrd = product.minOrder && product.minOrder > 0 ? product.minOrder : 1;
    const safeQty = roundQty(Math.max(minOrd, qtyToAdd));
    const key = `${product.id}::${variant?.id || ''}`;
    setCart((prev) => {
      const existing = prev.find((c) => c.key === key);
      if (existing) {
        return prev.map((c) =>
          c.key === key
            ? {
                ...c,
                qty: roundQty(c.qty + safeQty),
                notes: note?.trim() ? note.trim() : c.notes,
              }
            : c
        );
      }
      return [
        ...prev,
        {
          key,
          product,
          variant,
          qty: safeQty,
          notes: note?.trim() ? note.trim() : undefined,
        },
      ];
    });
  };

  const updateCartQty = (key: string, nextQty: number) => {
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((c) => c.key !== key));
      return;
    }
    setCart((prev) =>
      prev.map((c) => {
        if (c.key !== key) return c;
        const stepMin = c.product.minOrder && c.product.minOrder > 0 ? c.product.minOrder : 0.001;
        return {
          ...c,
          qty: roundQty(Math.max(stepMin, nextQty)),
        };
      })
    );
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storefront || cart.length === 0) return;

    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.trim();
    const cleanAddr = customerAddress.trim();
    if (!cleanName) {
      setCheckoutError('Masukkan nama lengkap Anda.');
      return;
    }
    if (cleanPhone.replace(/\D/g, '').length < 6) {
      setCheckoutError('Masukkan nomor HP / WhatsApp yang valid agar toko dapat menghubungi Anda.');
      return;
    }
    if (fulfillment === 'delivery' && cleanAddr.length < 4) {
      setCheckoutError('Masukkan alamat pengantaran yang lengkap.');
      return;
    }

    const lines: PublicOrderLine[] = cart.map((entry) => {
      const minOrd = entry.product.minOrder && entry.product.minOrder > 0 ? entry.product.minOrder : 1;
      const effQty = roundQty(Math.max(entry.qty, minOrd));
      const unitPrice = resolveEntryPrice(entry.product, entry.variant, entry.qty);
      return {
        itemId: entry.product.id,
        name: entry.product.name,
        mode: entry.product.mode,
        unit: entry.product.unit,
        qty: entry.qty,
        minOrder: minOrd,
        effectiveQty: effQty,
        variantId: entry.variant?.id,
        variantName: entry.variant?.name,
        unitPrice,
        taxable: Boolean(entry.product.taxable),
        discountable: entry.product.discountable ?? true,
        isPassThrough: Boolean(entry.product.isPassThrough),
        notes: entry.notes,
      };
    });

    setCheckoutError('');
    setSubmitting(true);
    try {
      const submitFn = previewData?.onSubmitPreviewOrder ?? activeBackend.submitPublicOrder;
      const created = await submitFn({
        storefront,
        customerName: cleanName,
        customerPhone: cleanPhone,
        customerAddress: fulfillment === 'delivery' ? cleanAddr : undefined,
        fulfillment,
        notes: orderNotes.trim() || undefined,
        lines,
      });
      setSubmittedOrder(created);
      setCart([]);
      setCartOpen(false);
    } catch {
      setCheckoutError('Gagal mengirim pesanan. Periksa koneksi lalu coba lagi.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f2f6f5] flex items-center justify-center px-4">
        <div className="solid-card rounded-2xl p-6 text-center space-y-2 max-w-sm w-full">
          <div className="w-10 h-10 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center mx-auto">
            <Store className="w-5 h-5" strokeWidth={1.75} />
          </div>
          <div className="text-sm font-semibold text-[#102120]">Memuat katalog toko...</div>
          <p className="text-xs text-[#556b68]">Sebentar, kami sedang menyiapkan daftar produk terbaru.</p>
        </div>
      </div>
    );
  }

  if (!storefront || loadError || !storefront.enabled) {
    return (
      <div className="min-h-screen bg-[#f2f6f5] flex items-center justify-center px-4">
        <div className="solid-card rounded-2xl p-6 text-center space-y-4 max-w-md w-full">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" strokeWidth={1.75} />
          </div>
          <div className="space-y-1">
            <h1 className="text-base font-bold text-[#102120]">
              {storefront && !storefront.enabled
                ? `Katalog ${storefront.name} Sedang Nonaktif`
                : 'Katalog Tidak Ditemukan'}
            </h1>
            <p className="text-xs text-[#556b68] leading-relaxed">
              {loadError ||
                'Pemilik toko belum mengaktifkan etalase online atau link katalog telah berubah.'}
            </p>
          </div>
          {onExitPreview && (
            <button type="button" onClick={onExitPreview} className={primaryBtnCls}>
              <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
              <span>Kembali ke Pengaturan</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const storeWaUrl = buildWhatsAppLink(
    storefront.whatsappNumber,
    `Halo ${storefront.name}, saya melihat katalog online Anda dan ingin bertanya lebih lanjut.`
  );

  const selectedVariant =
    detailProduct?.variants?.find((v) => v.id === selectedVariantId) ||
    detailProduct?.variants?.[0];
  const detailAvailable = detailProduct
    ? detailProduct.variants && detailProduct.variants.length > 0
      ? Boolean(selectedVariant?.available)
      : detailProduct.available
    : false;
  const detailMinOrder =
    detailProduct?.minOrder && detailProduct.minOrder > 0 ? detailProduct.minOrder : 1;
  const detailUnitPrice = detailProduct
    ? resolveEntryPrice(detailProduct, selectedVariant, detailQty)
    : 0;
  const detailInquiryWa = detailProduct
    ? buildWhatsAppLink(
        storefront.whatsappNumber,
        buildCatalogInquiryMessage(storefront.name, detailProduct.name, selectedVariant?.name)
      )
    : null;

  const submittedOrderWaUrl = submittedOrder
    ? buildWhatsAppLink(
        storefront.whatsappNumber,
        buildCustomerOrderNoticeMessage(storefront.name, submittedOrder)
      )
    : null;

  return (
    <div className="min-h-screen bg-[#f2f6f5] text-[#102120] pb-24 sm:pb-12">
      {/* Preview Mode Top Banner */}
      {onExitPreview && (
        <div className="bg-[#102120] text-white px-4 py-2">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>Mode Pratinjau Pemilik — tampilan yang dilihat pelanggan saat membuka link toko.</span>
            <button
              type="button"
              onClick={onExitPreview}
              className="h-[36px] px-3 rounded-lg bg-white text-[#102120] font-semibold inline-flex items-center gap-2 hover:bg-[#f2f6f5] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" strokeWidth={1.75} />
              <span>Kembali ke Aplikasi</span>
            </button>
          </div>
        </div>
      )}

      {/* Storefront Sticky Header */}
      <header className="sticky top-0 z-30 glass-bar border-b border-[#102120]/10 pt-safe">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
                  <Store className="w-5 h-5" strokeWidth={1.75} />
                </div>
                <div className="min-w-0">
                  <h1 className="text-base sm:text-lg font-bold text-[#102120] truncate">
                    {storefront.name}
                  </h1>
                  <div className="text-xs text-[#556b68] truncate">
                    {[storefront.category, storefront.address].filter(Boolean).join(' · ') ||
                      'Katalog Produk Online'}
                  </div>
                </div>
              </div>
              {storefront.tagline && (
                <p className="text-xs text-[#556b68] leading-relaxed">{storefront.tagline}</p>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {storeWaUrl && (
                <a
                  href={storeWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={secondaryBtnCls}
                  title="Chat Toko via WhatsApp"
                >
                  <MessageCircle className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
                  <span className="hidden sm:inline">Chat Toko</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setCheckoutError('');
                  setCartOpen(true);
                }}
                className={primaryBtnCls}
              >
                <ShoppingCart className="w-4 h-4" strokeWidth={1.75} />
                <span>Keranjang</span>
                {cart.length > 0 && (
                  <span className="px-2 py-1 rounded-full bg-white text-[#0F766E] text-xs font-bold tabular-nums leading-none">
                    {cart.length}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Search & Category Strip */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-[#556b68] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.75}
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari produk atau kategori..."
                className={`${inputCls} pl-10`}
              />
            </div>
            {categories.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
                {categories.map((cat) => {
                  const active = activeCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setActiveCategory(cat)}
                      className={`h-[36px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-[#0F766E] text-white'
                          : 'bg-white border border-[#102120]/10 text-[#556b68] hover:text-[#102120]'
                      }`}
                    >
                      {cat === 'all' ? 'Semua' : cat}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Catalog Grid */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-4 space-y-4">
        {filteredProducts.length === 0 ? (
          <div className="solid-card rounded-2xl p-8 text-center space-y-2">
            <ShoppingBag className="w-8 h-8 text-[#556b68] mx-auto" strokeWidth={1.5} />
            <div className="text-sm font-semibold text-[#102120]">Produk tidak ditemukan</div>
            <p className="text-xs text-[#556b68]">
              Coba kata kunci lain atau pilih kategori Semua untuk melihat seluruh produk.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
            {filteredProducts.map((product) => {
              const range = getProductPriceRange(product);
              const hasVars = (product.variants?.length ?? 0) > 0;
              const inCartCount = cart
                .filter((c) => c.product.id === product.id)
                .reduce((s, c) => s + (product.allowDecimal ? 1 : Math.round(c.qty)), 0);

              return (
                <div
                  key={product.id}
                  onClick={() =>
                    openProductDetail(product, activeCardVariantRef.current[product.id])
                  }
                  className="solid-card rounded-2xl p-3 flex flex-col justify-between gap-3 cursor-pointer hover:border-[#0F766E]/40 transition-colors"
                >
                  <div className="space-y-2 min-w-0">
                    <VariantImageCarousel
                      seedId={product.id}
                      alt={product.name}
                      parentImageUrl={product.imageUrl}
                      variants={product.variants}
                      dimmed={!product.available}
                      showOutOfStock={!product.available}
                      onActiveVariantChange={(varId) => {
                        activeCardVariantRef.current[product.id] = varId;
                      }}
                    />

                    <div className="space-y-1 min-w-0">
                      <div className="text-[11px] text-[#556b68] truncate">
                        {[
                          product.category,
                          hasVars ? `${product.variants?.length} varian` : null,
                          product.available ? 'Tersedia' : 'Habis',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                      <h2 className="text-sm font-semibold text-[#102120] line-clamp-2 leading-snug">
                        {product.name}
                      </h2>
                      {product.description && (
                        <p className="text-xs text-[#556b68] line-clamp-2 leading-relaxed">
                          {product.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <div className="tabular-nums truncate">
                      <span className="text-sm font-bold text-[#102120]">
                        {range.isRange
                          ? `${formatRupiah(range.min)} – ${formatRupiah(range.max)}`
                          : formatRupiah(range.min)}
                      </span>
                      <span className="text-[11px] text-[#556b68]">/{product.unit}</span>
                    </div>

                    <button
                      type="button"
                      disabled={!product.available}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!product.available) return;
                        if (hasVars || product.allowDecimal || (product.minOrder ?? 1) > 1) {
                          openProductDetail(product);
                          return;
                        }
                        addToCart(product, undefined, product.minOrder || 1);
                      }}
                      className={`w-full h-[36px] px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors ${
                        !product.available
                          ? 'bg-[#102120]/6 text-[#556b68] cursor-not-allowed'
                          : 'bg-[#0F766E]/10 text-[#0F766E] hover:bg-[#0F766E] hover:text-white'
                      }`}
                    >
                      {!product.available ? (
                        <span>Stok Habis</span>
                      ) : hasVars ? (
                        <span>Pilih Varian{inCartCount > 0 ? ` (${inCartCount})` : ''}</span>
                      ) : (
                        <>
                          <Plus className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                          <span>{inCartCount > 0 ? `Tambah (${inCartCount})` : 'Tambah'}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Mobile Floating Cart Summary Bar */}
      {cart.length > 0 && !cartOpen && !detailProduct && !submittedOrder && (
        <div className="fixed bottom-0 left-0 right-0 z-30 p-3 pb-safe bg-gradient-to-t from-[#f2f6f5] via-[#f2f6f5]/95 to-transparent sm:hidden">
          <button
            type="button"
            onClick={() => {
              setCheckoutError('');
              setCartOpen(true);
            }}
            className="w-full min-h-[48px] px-4 rounded-2xl bg-[#0F766E] text-white shadow-lg flex items-center justify-between gap-3 font-semibold text-sm"
          >
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              <span>{cart.length} item di keranjang</span>
            </div>
            <span className="tabular-nums font-bold">{formatRupiah(cartSummary.subtotal)}</span>
          </button>
        </div>
      )}

      {/* Product Detail Modal */}
      <Modal
        open={!!detailProduct}
        onClose={() => setDetailProduct(null)}
        title={detailProduct?.name || 'Detail Produk'}
        subtitle={
          detailProduct?.category
            ? `${detailProduct.category} · Satuan ${detailProduct.unit}`
            : `Satuan ${detailProduct?.unit || 'pcs'}`
        }
        maxWidth="max-w-lg"
      >
        {detailProduct && (
          <div className="space-y-4">
            <div className="relative w-full aspect-square sm:aspect-[4/3] rounded-2xl overflow-hidden bg-[#eef3f2] border border-[#102120]/8 flex items-center justify-center">
              {selectedVariant?.imageUrl || detailProduct.imageUrl ? (
                <img
                  src={selectedVariant?.imageUrl || detailProduct.imageUrl}
                  alt={
                    selectedVariant
                      ? `${detailProduct.name} - ${selectedVariant.name}`
                      : detailProduct.name
                  }
                  className="w-full h-full object-cover"
                />
              ) : (
                <Package className="w-12 h-12 text-[#556b68]/60" strokeWidth={1.5} />
              )}
              {selectedVariant && selectedVariant.imageUrl && (
                <div className="absolute left-3 bottom-3 px-2 py-1 rounded-lg bg-[#102120]/70 text-white text-xs font-medium">
                  {selectedVariant.name}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <div className="tabular-nums">
                  <span className="text-xl font-bold text-[#102120]">
                    {formatRupiah(detailUnitPrice)}
                  </span>
                  <span className="text-xs text-[#556b68]">/{detailProduct.unit}</span>
                </div>
                <span
                  className={`text-xs font-semibold ${
                    detailAvailable ? 'text-[#0F766E]' : 'text-rose-700'
                  }`}
                >
                  {detailAvailable ? 'Tersedia' : 'Stok Habis'}
                </span>
              </div>

              {detailProduct.description && (
                <p className="text-sm text-[#3c524f] leading-relaxed whitespace-pre-line">
                  {detailProduct.description}
                </p>
              )}
            </div>

            {/* Variants Picker */}
            {detailProduct.variants && detailProduct.variants.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#102120]">Pilih Varian</div>
                <div className="grid grid-cols-2 gap-2">
                  {detailProduct.variants.map((v) => {
                    const selected = selectedVariant?.id === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        disabled={!v.available}
                        onClick={() => setSelectedVariantId(v.id)}
                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-left transition-colors ${
                          !v.available
                            ? 'bg-[#eef3f2] border-[#102120]/8 text-[#556b68]/60 cursor-not-allowed'
                            : selected
                              ? 'bg-[#0F766E]/10 border-[#0F766E] text-[#102120]'
                              : 'bg-white border-[#102120]/12 text-[#102120] hover:bg-[#f4f8f7]'
                        }`}
                      >
                        <div className="text-xs font-semibold truncate">{v.name}</div>
                        <div className="text-[11px] text-[#556b68] tabular-nums">
                          {v.available ? formatRupiah(v.price) : 'Habis'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Wholesale tiers info */}
            {(() => {
              const activeTiers = selectedVariant?.priceTiers ?? detailProduct.priceTiers;
              if (!activeTiers || activeTiers.length === 0) return null;
              return (
                <div className="inset-surface rounded-xl p-3 space-y-1 text-xs">
                  <div className="font-semibold text-[#102120]">Harga Grosir / Bertingkat</div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#556b68] tabular-nums">
                    {activeTiers.map((t, i) => (
                      <span key={i}>
                        Min {formatQty(t.minQty, !!detailProduct.allowDecimal)} {detailProduct.unit}:{' '}
                        <strong className="text-[#102120]">{formatRupiah(t.price)}</strong>
                      </span>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Qty & Item Note */}
            <div className="grid sm:grid-cols-2 gap-3">
              <Field
                label={`Jumlah (${detailProduct.unit})`}
                hint={
                  detailMinOrder > 1
                    ? `Minimal pemesanan ${formatQty(detailMinOrder, !!detailProduct.allowDecimal)} ${detailProduct.unit}`
                    : undefined
                }
              >
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setDetailQty((q) => roundQty(Math.max(detailMinOrder, q - 1)))
                    }
                    aria-label="Kurangi jumlah"
                    className="h-[44px] w-11 rounded-xl bg-white border border-[#102120]/12 flex items-center justify-center text-[#102120] hover:bg-[#f4f8f7] shrink-0"
                  >
                    <Minus className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                  <div className="flex-1 min-w-0">
                    <NumericInput
                      allowDecimal={!!detailProduct.allowDecimal}
                      min={detailMinOrder}
                      value={detailQty}
                      onValueChange={(val) =>
                        setDetailQty(roundQty(Math.max(detailMinOrder, val)))
                      }
                      hideCalcButton
                      className="text-center font-semibold"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetailQty((q) => roundQty(q + 1))}
                    aria-label="Tambah jumlah"
                    className="h-[44px] w-11 rounded-xl bg-white border border-[#102120]/12 flex items-center justify-center text-[#102120] hover:bg-[#f4f8f7] shrink-0"
                  >
                    <Plus className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                </div>
              </Field>
              <Field label="Catatan Item (Opsional)">
                <input
                  type="text"
                  maxLength={200}
                  value={detailNote}
                  onChange={(e) => setDetailNote(e.target.value)}
                  placeholder="Contoh: sedikit es / potong 2m"
                  className={inputCls}
                />
              </Field>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#102120]/8">
              {detailInquiryWa ? (
                <a
                  href={detailInquiryWa}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={secondaryBtnCls}
                >
                  <MessageCircle className="w-4 h-4 text-[#0F766E]" strokeWidth={1.75} />
                  <span>Tanya via WhatsApp</span>
                </a>
              ) : (
                <div />
              )}
              <button
                type="button"
                disabled={!detailAvailable}
                onClick={() => {
                  if (!detailAvailable) return;
                  addToCart(detailProduct, selectedVariant, detailQty, detailNote);
                  setDetailProduct(null);
                }}
                className={primaryBtnCls}
              >
                <ShoppingCart className="w-4 h-4" strokeWidth={1.75} />
                <span>
                  Tambah · {formatRupiah(Math.round(detailUnitPrice * Math.max(detailQty, detailMinOrder)))}
                </span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Cart & Checkout Modal */}
      <Modal
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        title="Keranjang & Pemesanan"
        subtitle={storefront.name}
        maxWidth="max-w-xl"
      >
        {cart.length === 0 ? (
          <div className="py-8 text-center space-y-3">
            <ShoppingCart className="w-8 h-8 text-[#556b68] mx-auto" strokeWidth={1.5} />
            <div className="text-sm font-semibold text-[#102120]">Keranjang masih kosong</div>
            <p className="text-xs text-[#556b68]">
              Pilih produk dari etalase untuk mulai memesan.
            </p>
            <button type="button" onClick={() => setCartOpen(false)} className={secondaryBtnCls}>
              Lihat Produk
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmitOrder} className="space-y-4">
            {/* Cart Lines */}
            <div className="inset-surface rounded-xl p-3 space-y-2 max-h-64 overflow-y-auto">
              {cart.map((entry) => {
                const minOrd =
                  entry.product.minOrder && entry.product.minOrder > 0 ? entry.product.minOrder : 1;
                const effQty = Math.max(entry.qty, minOrd);
                const unitPrice = resolveEntryPrice(entry.product, entry.variant, entry.qty);
                const lineTotal = Math.round(unitPrice * effQty);

                return (
                  <div
                    key={entry.key}
                    className="bg-white border border-[#102120]/10 rounded-xl p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-sm font-semibold text-[#102120] truncate">
                        {entry.product.name}
                        {entry.variant ? ` (${entry.variant.name})` : ''}
                      </div>
                      <div className="text-xs text-[#556b68] tabular-nums">
                        {formatRupiah(unitPrice)}/{entry.product.unit} ·{' '}
                        <strong className="text-[#102120]">{formatRupiah(lineTotal)}</strong>
                      </div>
                      {entry.notes && (
                        <div className="text-[11px] text-[#556b68] truncate">
                          Catatan: {entry.notes}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          entry.qty <= minOrd
                            ? updateCartQty(entry.key, 0)
                            : updateCartQty(entry.key, entry.qty - 1)
                        }
                        aria-label="Kurangi"
                        className="min-h-[36px] min-w-[36px] rounded-lg border border-[#102120]/12 flex items-center justify-center text-[#102120] hover:bg-[#f4f8f7]"
                      >
                        {entry.qty <= minOrd ? (
                          <Trash2 className="w-4 h-4 text-rose-600" strokeWidth={1.75} />
                        ) : (
                          <Minus className="w-4 h-4" strokeWidth={1.75} />
                        )}
                      </button>
                      <span className="min-w-[36px] text-center text-xs font-semibold tabular-nums">
                        {formatQty(entry.qty, !!entry.product.allowDecimal)}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(entry.key, entry.qty + 1)}
                        aria-label="Tambah"
                        className="min-h-[36px] min-w-[36px] rounded-lg border border-[#102120]/12 flex items-center justify-center text-[#102120] hover:bg-[#f4f8f7]"
                      >
                        <Plus className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Customer Details */}
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Nama Pemesan *">
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Nama lengkap"
                  className={inputCls}
                />
              </Field>
              <Field label="No. HP / WhatsApp *" hint="Toko akan menghubungi Anda via WhatsApp ini.">
                <input
                  type="tel"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="0812xxxxxxxx"
                  className={inputCls}
                />
              </Field>
            </div>

            {/* Fulfillment Selector */}
            {(storefront.allowDelivery || storefront.allowPickup) && (
              <Field label="Pilihan Pengambilan / Pengiriman">
                <div className="grid grid-cols-2 gap-2">
                  {storefront.allowDelivery && (
                    <button
                      type="button"
                      onClick={() => setFulfillment('delivery')}
                      className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                        fulfillment === 'delivery'
                          ? 'bg-[#0F766E]/10 border-[#0F766E] text-[#0F766E]'
                          : 'bg-white border-[#102120]/12 text-[#556b68] hover:text-[#102120]'
                      }`}
                    >
                      <Truck className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                      <span>Diantar ke Alamat</span>
                    </button>
                  )}
                  {storefront.allowPickup && (
                    <button
                      type="button"
                      onClick={() => setFulfillment('pickup')}
                      className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                        fulfillment === 'pickup'
                          ? 'bg-[#0F766E]/10 border-[#0F766E] text-[#0F766E]'
                          : 'bg-white border-[#102120]/12 text-[#556b68] hover:text-[#102120]'
                      }`}
                    >
                      <MapPin className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                      <span>Ambil di Toko</span>
                    </button>
                  )}
                </div>
              </Field>
            )}

            {fulfillment === 'delivery' && (
              <Field label="Alamat Pengiriman Lengkap *">
                <textarea
                  required
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  maxLength={400}
                  placeholder="Jalan, nomor rumah, RT/RW, patokan, kecamatan..."
                  className={textareaCls}
                />
              </Field>
            )}

            <Field label="Catatan Pesanan (Opsional)">
              <textarea
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
                maxLength={400}
                placeholder="Permintaan khusus atau jam pengambilan yang diinginkan..."
                className={textareaCls}
              />
            </Field>

            {/* Total + Delivery / Payment Disclaimer */}
            <div className="inset-surface rounded-xl p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#556b68] tabular-nums">
                <span>Subtotal Produk ({cart.length} item)</span>
                <span className="font-semibold text-[#102120]">
                  {formatRupiah(cartSummary.subtotal)}
                </span>
              </div>
              <div className="flex items-center justify-between text-base font-bold text-[#102120] tabular-nums pt-2 border-t border-[#102120]/8">
                <span>Total Sementara</span>
                <span className="text-[#0F766E]">{formatRupiah(cartSummary.subtotal)}</span>
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900 leading-relaxed">
                {fulfillment === 'delivery'
                  ? 'Harga belum termasuk ongkos kirim. Setelah pesanan dibuat, pihak toko akan menghubungi Anda melalui WhatsApp untuk konfirmasi ongkos kirim, total akhir, dan metode pembayaran.'
                  : 'Pihak toko akan menghubungi Anda melalui WhatsApp untuk konfirmasi kesiapan pesanan dan metode pembayaran.'}
              </div>
            </div>

            {checkoutError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
                {checkoutError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button type="button" onClick={() => setCartOpen(false)} className={secondaryBtnCls}>
                Tambah Item Lain
              </button>
              <button type="submit" disabled={submitting} className={primaryBtnCls}>
                {submitting ? 'Mengirim...' : 'Kirim Pesanan'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Order Confirmation Modal */}
      <Modal
        open={!!submittedOrder}
        onClose={() => setSubmittedOrder(null)}
        title="Pesanan Berhasil Dikirim"
        subtitle={submittedOrder ? `Kode Pesanan: ${submittedOrder.orderCode}` : undefined}
        maxWidth="max-w-md"
      >
        {submittedOrder && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 inset-surface rounded-xl p-3">
              <div className="w-10 h-10 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#102120]">{submittedOrder.orderCode}</div>
                <div className="text-xs text-[#556b68]">
                  Pesanan Anda sudah masuk ke sistem {storefront.name}.
                </div>
              </div>
            </div>

            <div className="inset-surface rounded-xl p-3 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-[#556b68]">Pemesan</span>
                <span className="font-semibold text-[#102120] text-right">
                  {submittedOrder.customerName} ({submittedOrder.customerPhone})
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#556b68]">Layanan</span>
                <span className="font-semibold text-[#102120] text-right">
                  {submittedOrder.fulfillment === 'delivery' ? 'Diantar ke Alamat' : 'Ambil di Toko'}
                </span>
              </div>
              {submittedOrder.customerAddress && (
                <div className="flex justify-between gap-2">
                  <span className="text-[#556b68]">Alamat</span>
                  <span className="text-[#102120] text-right">{submittedOrder.customerAddress}</span>
                </div>
              )}
              <div className="flex justify-between gap-2 pt-2 border-t border-[#102120]/8 tabular-nums">
                <span className="font-semibold text-[#102120]">Total Sementara</span>
                <span className="font-bold text-[#0F766E]">
                  {formatRupiah(submittedOrder.subtotal)}
                </span>
              </div>
            </div>

            <p className="text-xs text-[#556b68] leading-relaxed">
              {submittedOrder.fulfillment === 'delivery'
                ? 'Silakan tunggu konfirmasi dari toko melalui WhatsApp mengenai ongkos kirim dan metode pembayaran, atau hubungi toko lebih dulu lewat tombol di bawah.'
                : 'Silakan tunggu konfirmasi kesiapan dan metode pembayaran dari toko melalui WhatsApp.'}
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSubmittedOrder(null)}
                className={secondaryBtnCls}
              >
                Tutup
              </button>
              {submittedOrderWaUrl && (
                <a
                  href={submittedOrderWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={primaryBtnCls}
                >
                  <MessageCircle className="w-4 h-4" strokeWidth={1.75} />
                  <span>Konfirmasi ke WhatsApp Toko</span>
                </a>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
