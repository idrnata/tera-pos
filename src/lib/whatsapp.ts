import type { PublicOrder } from '../types/models';

function formatIdr(amount: number): string {
  return `Rp ${Math.round(amount || 0).toLocaleString('id-ID')}`;
}

export function normalizeWhatsAppNumber(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  if (digits.startsWith('8')) {
    return `62${digits}`;
  }
  return digits;
}

export function buildWhatsAppLink(phone: string | undefined, message: string): string | null {
  const norm = normalizeWhatsAppNumber(phone);
  if (norm.length < 8) return null;
  return `https://wa.me/${norm}?text=${encodeURIComponent(message)}`;
}

export function buildCatalogInquiryMessage(
  storeName: string,
  productName: string,
  variantName?: string
): string {
  const itemLabel = variantName ? `${productName} (${variantName})` : productName;
  return `Halo ${storeName}, saya ingin bertanya mengenai produk "${itemLabel}" dari katalog online Anda.`;
}

export function buildCustomerOrderNoticeMessage(storeName: string, order: PublicOrder): string {
  const linesText = order.lines
    .map(
      (l, idx) =>
        `${idx + 1}. ${l.name}${l.variantName ? ` (${l.variantName})` : ''} x ${l.qty} ${l.unit} = ${formatIdr(l.unitPrice * l.qty)}`
    )
    .join('\n');

  const fulfillmentText =
    order.fulfillment === 'delivery'
      ? `Diantar ke alamat: ${order.customerAddress || '-'}`
      : 'Ambil di toko';

  const parts = [
    `Halo ${storeName}, saya baru saja mengirim pesanan dari katalog online:`,
    `Kode Pesanan: ${order.orderCode}`,
    `Nama: ${order.customerName}`,
    `Layanan: ${fulfillmentText}`,
    '',
    'Rincian:',
    linesText,
    '',
    `Subtotal Produk: ${formatIdr(order.subtotal)}`,
  ];

  if (order.notes?.trim()) {
    parts.push(`Catatan: ${order.notes.trim()}`);
  }
  if (order.fulfillment === 'delivery') {
    parts.push('Mohon informasi ongkos kirim dan metode pembayaran. Terima kasih.');
  } else {
    parts.push('Mohon informasi metode pembayaran dan kapan pesanan siap diambil. Terima kasih.');
  }

  return parts.join('\n');
}

export function buildOnlineOrderMerchantReplyMessage(
  businessName: string,
  order: PublicOrder
): string {
  const linesText = order.lines
    .map(
      (l, idx) =>
        `${idx + 1}. ${l.name}${l.variantName ? ` (${l.variantName})` : ''} x ${l.qty} ${l.unit} (${formatIdr(l.unitPrice * l.qty)})`
    )
    .join('\n');

  const parts = [
    `Halo Kak ${order.customerName}, terima kasih sudah memesan di ${businessName}.`,
    `Pesanan ${order.orderCode} sudah kami terima:`,
    linesText,
    `Subtotal Produk: ${formatIdr(order.subtotal)}`,
  ];

  if (order.fulfillment === 'delivery') {
    parts.push(`Alamat antar: ${order.customerAddress || '-'}`);
    parts.push(
      'Untuk melanjutkan pesanan, berikut info ongkos kirim dan pilihan metode pembayaran yang tersedia:'
    );
  } else {
    parts.push('Pesanan dipilih untuk ambil di toko.');
    parts.push('Untuk melanjutkan pesanan, berikut pilihan metode pembayaran yang tersedia:');
  }

  return parts.join('\n');
}
