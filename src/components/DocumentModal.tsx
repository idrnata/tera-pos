import React, { useEffect, useMemo, useState } from 'react';
import { Bluetooth, Check, Copy, Download, FileText, MessageCircle, Printer, Receipt, Share2 } from 'lucide-react';
import {
  buildWhatsAppSummary,
  formatDateTimeID,
  formatQty,
  formatRupiah,
} from '../lib/calculator';
import { calcQRISFeeAmount, convertQRIS, renderQRDataUrl } from '../lib/qris';
import {
  copyReceiptImage,
  downloadReceiptBlob,
  renderReceiptBlob,
} from '../lib/receiptImage';
import { isBluetoothPrintSupported, printReceiptBluetooth } from '../lib/thermalPrint';
import { buildWhatsAppLink } from '../lib/whatsapp';
import type {
  BillingLine,
  BillingSettings,
  BillingSummary,
  Business,
  PaymentEntry,
} from '../types/models';
import { Modal, primaryBtnCls, secondaryBtnCls } from './UI';

export interface PrintableDocument {
  docNumber: string;
  docLabel: string;
  createdAt?: unknown;
  customerName?: string;
  customerPhone?: string;
  customerTaxId?: string;
  tableOrRef?: string;
  orderStatus?: string;
  estimatedFinish?: string;
  dueDate?: string;
  lines: BillingLine[];
  settings: BillingSettings;
  summary: BillingSummary;
  payments?: PaymentEntry[];
  paidTotal?: number;
  balanceDue?: number;
  notes?: string;
}

export const DocumentModal: React.FC<{
  open: boolean;
  onClose: () => void;
  business: Business;
  docData: PrintableDocument | null;
  onCopied?: (msg: string) => void;
}> = ({ open, onClose, business, docData, onCopied }) => {
  const [format, setFormat] = useState<'thermal58' | 'thermal80' | 'a4'>('thermal80');
  const [copied, setCopied] = useState(false);
  const [copiedImg, setCopiedImg] = useState(false);
  const [imgBusy, setImgBusy] = useState<'copy' | 'save' | null>(null);
  const [qrisImg, setQrisImg] = useState<string>('');
  const [waPhoneInput, setWaPhoneInput] = useState('');
  const [waBoxOpen, setWaBoxOpen] = useState(false);
  const [btBusy, setBtBusy] = useState(false);
  const btSupported = useMemo(() => isBluetoothPrintSupported(), []);

  const payableAmount = useMemo(() => {
    if (!docData) return 0;
    if (typeof docData.balanceDue === 'number') {
      return Math.max(0, Math.round(docData.balanceDue));
    }
    return Math.max(0, Math.round(docData.summary.grandTotal));
  }, [docData]);

  const feeOption = useMemo(
    () =>
      business.qrisFeeEnabled && (business.qrisFeeValue ?? 0) > 0
        ? {
            type: business.qrisFeeType || 'fixed',
            value: Number(business.qrisFeeValue) || 0,
          }
        : undefined,
    [business.qrisFeeEnabled, business.qrisFeeType, business.qrisFeeValue]
  );

  useEffect(() => {
    if (!open || !docData || !business.qrisStaticPayload || payableAmount <= 0) {
      setQrisImg('');
      return;
    }
    let alive = true;
    try {
      const payload = convertQRIS(business.qrisStaticPayload, {
        amount: payableAmount,
        fee: feeOption,
      });
      renderQRDataUrl(payload, 190)
        .then((url) => {
          if (alive) setQrisImg(url);
        })
        .catch(() => {
          if (alive) setQrisImg('');
        });
    } catch {
      setQrisImg('');
    }
    return () => {
      alive = false;
    };
  }, [open, docData, business.qrisStaticPayload, payableAmount, feeOption]);

  useEffect(() => {
    if (open && docData) {
      setWaPhoneInput(docData.customerPhone || '');
      setWaBoxOpen(false);
    }
  }, [open, docData]);

  if (!docData) return null;

  const regularLines = docData.lines.filter((l) => !l.isPassThrough);
  const titipanLines = docData.lines.filter((l) => l.isPassThrough);
  const titipanCharges = docData.summary.computedCharges.filter((c) => c.isPassThrough);
  const revCharges = docData.summary.computedCharges.filter((c) => !c.isPassThrough);
  const hasPaymentTracking =
    docData.balanceDue !== undefined ||
    docData.paidTotal !== undefined ||
    (docData.payments && docData.payments.length > 0);
  const resolvedBalanceDue = Math.max(0, Math.round(docData.balanceDue ?? 0));
  const resolvedPaidTotal = Math.max(
    0,
    Math.round(docData.paidTotal ?? Math.max(0, docData.summary.grandTotal - resolvedBalanceDue))
  );
  const paymentStatusLabel =
    resolvedBalanceDue <= 0
      ? 'Lunas'
      : resolvedPaidTotal > 0
      ? 'Belum Lunas (DP)'
      : 'Belum Dibayar';
  const showPaymentSection = !!hasPaymentTracking;

  const handleCopyWA = async () => {
    const text = buildWhatsAppSummary({
      businessName: business.name,
      docNumber: docData.docNumber,
      docLabel: docData.docLabel,
      customerName: docData.customerName,
      dueDate: docData.dueDate,
      orderStatus: docData.orderStatus,
      estimatedFinish: docData.estimatedFinish,
      lines: docData.lines,
      settings: docData.settings,
      summary: docData.summary,
      paidTotal: docData.paidTotal,
      balanceDue: docData.balanceDue,
      notes: docData.notes,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      onCopied?.('Ringkasan WhatsApp disalin (tanpa HPP/margin).');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onCopied?.('Tidak dapat menyalin otomatis.');
    }
  };

  const handleSaveImage = async () => {
    setImgBusy('save');
    try {
      const { blob, filename } = await renderReceiptBlob({
        business,
        docData,
        format,
        qrisImg,
      });
      downloadReceiptBlob(blob, filename);
      onCopied?.(`Gambar ${docData.docLabel} disimpan (${filename}).`);
    } catch {
      onCopied?.('Gagal membuat gambar struk.');
    } finally {
      setImgBusy(null);
    }
  };

  const handleCopyImage = async () => {
    setImgBusy('copy');
    try {
      const result = await copyReceiptImage({
        business,
        docData,
        format,
        qrisImg,
      });
      if (result === 'copied') {
        setCopiedImg(true);
        onCopied?.('Gambar struk disalin. Tinggal tempel di WhatsApp atau chat.');
        setTimeout(() => setCopiedImg(false), 2000);
      } else if (result === 'shared') {
        onCopied?.('Gambar struk siap dibagikan.');
      } else if (result === 'downloaded') {
        onCopied?.('Browser tidak mendukung salin gambar langsung, file PNG diunduh.');
      }
    } catch {
      onCopied?.('Gagal menyalin gambar struk.');
    } finally {
      setImgBusy(null);
    }
  };

  const waSummaryText = buildWhatsAppSummary({
    businessName: business.name,
    docNumber: docData.docNumber,
    docLabel: docData.docLabel,
    customerName: docData.customerName,
    dueDate: docData.dueDate,
    orderStatus: docData.orderStatus,
    estimatedFinish: docData.estimatedFinish,
    lines: docData.lines,
    settings: docData.settings,
    summary: docData.summary,
    paidTotal: docData.paidTotal,
    balanceDue: docData.balanceDue,
    notes: docData.notes,
  });
  const directWaLink = buildWhatsAppLink(waPhoneInput || docData.customerPhone, waSummaryText);

  const handleBluetoothPrint = async () => {
    setBtBusy(true);
    try {
      await printReceiptBluetooth(business, docData, format === 'thermal80' ? '80' : '58');
      onCopied?.(`Struk dikirim ke printer thermal ${format === 'thermal80' ? '80mm' : '58mm'}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mencetak lewat Bluetooth.';
      if (!/cancel/i.test(msg)) {
        onCopied?.(msg);
      }
    } finally {
      setBtBusy(false);
    }
  };

  const widthClass =
    format === 'thermal58'
      ? 'max-w-[260px]'
      : format === 'thermal80'
      ? 'max-w-[340px]'
      : 'max-w-[740px]';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${docData.docLabel} — ${docData.docNumber}`}
      subtitle="Pratinjau klien (HPP & margin tidak ditampilkan)"
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="space-y-3 no-print">
          <div className="inline-flex items-center p-1 rounded-xl bg-[#102120]/6 gap-1 overflow-x-auto no-scrollbar max-w-full">
            <button
              type="button"
              onClick={() => setFormat('thermal58')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                format === 'thermal58' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
              }`}
            >
              <Receipt className="w-4 h-4" strokeWidth={1.75} />
              Struk 58mm
            </button>
            <button
              type="button"
              onClick={() => setFormat('thermal80')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                format === 'thermal80' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
              }`}
            >
              <Receipt className="w-4 h-4" strokeWidth={1.75} />
              Struk 80mm
            </button>
            <button
              type="button"
              onClick={() => setFormat('a4')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                format === 'a4' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
              }`}
            >
              <FileText className="w-4 h-4" strokeWidth={1.75} />
              Invoice A4
            </button>
          </div>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            {directWaLink ? (
              <a
                href={directWaLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D625C] transition-colors whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                <span className="truncate">Kirim Struk WA</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={() => setWaBoxOpen((v) => !v)}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D625C] transition-colors whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                <span className="truncate">Kirim Struk WA</span>
              </button>
            )}
            <button type="button" onClick={handleCopyWA} className={secondaryBtnCls}>
              {copied ? <Check className="w-4 h-4 text-emerald-700 shrink-0" strokeWidth={1.75} /> : <Share2 className="w-4 h-4 shrink-0" strokeWidth={1.75} />}
              <span className="truncate">{copied ? 'Tersalin' : 'Salin Teks'}</span>
            </button>
            <button
              type="button"
              onClick={handleCopyImage}
              disabled={imgBusy !== null}
              className={secondaryBtnCls}
            >
              {copiedImg ? <Check className="w-4 h-4 text-emerald-700 shrink-0" strokeWidth={1.75} /> : <Copy className="w-4 h-4 shrink-0" strokeWidth={1.75} />}
              <span className="truncate">
                {imgBusy === 'copy' ? 'Memproses...' : copiedImg ? 'Tersalin' : 'Salin Gambar'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleSaveImage}
              disabled={imgBusy !== null}
              className={secondaryBtnCls}
            >
              <Download className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              <span className="truncate">{imgBusy === 'save' ? 'Menyimpan...' : 'Simpan PNG'}</span>
            </button>
            {btSupported && format !== 'a4' && (
              <button
                type="button"
                onClick={handleBluetoothPrint}
                disabled={btBusy}
                className={secondaryBtnCls}
              >
                <Bluetooth className="w-4 h-4 text-[#0F766E] shrink-0" strokeWidth={1.75} />
                <span className="truncate">{btBusy ? 'Mencetak...' : 'Cetak BT'}</span>
              </button>
            )}
            <button type="button" onClick={() => window.print()} className={primaryBtnCls}>
              <Printer className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              <span className="truncate">Cetak / PDF</span>
            </button>
          </div>
          {waBoxOpen && (
            <div className="inset-surface rounded-xl p-3 flex flex-wrap items-center gap-2">
              <input
                type="tel"
                value={waPhoneInput}
                onChange={(e) => setWaPhoneInput(e.target.value)}
                placeholder="No. WA pelanggan (0812...)"
                className="flex-1 min-w-[180px] h-[44px] px-3 rounded-xl bg-white border border-[#102120]/12 text-[#102120] focus:outline-none focus:border-[#0F766E]"
              />
              {buildWhatsAppLink(waPhoneInput, waSummaryText) ? (
                <a
                  href={buildWhatsAppLink(waPhoneInput, waSummaryText) || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setWaBoxOpen(false)}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#0D625C] whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4" strokeWidth={1.75} />
                  <span>Buka WA</span>
                </a>
              ) : (
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(waSummaryText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setWaBoxOpen(false)}
                  className={secondaryBtnCls}
                >
                  Pilih Kontak WA
                </a>
              )}
            </div>
          )}
        </div>

        {/* Printable Document Sheet */}
        <div className="flex justify-center">
            <div
            className={`print-sheet w-full ${widthClass} bg-white border border-[#102120]/10 rounded-2xl shadow-sm ${
              format === 'a4' ? 'p-8 text-sm' : 'p-4 text-xs'
            } text-[#102120]`}
          >
            {/* Header */}
            <div className={format === 'a4' ? 'flex justify-between items-start gap-6 pb-6 border-b border-[#102120]/12' : 'text-center pb-4 border-b border-dashed border-[#102120]/20'}>
              <div>
                <h2 className={format === 'a4' ? 'text-xl font-bold tracking-tight' : 'text-base font-bold'}>
                  {business.name}
                </h2>
                {business.address && <p className="text-[#556b68] mt-1">{business.address}</p>}
                {business.phone && <p className="text-[#556b68]">{business.phone}</p>}
                {business.npwp && <p className="text-[#556b68] tabular-nums">NPWP: {business.npwp}</p>}
              </div>
              <div className={format === 'a4' ? 'text-right shrink-0' : 'mt-3'}>
                <div className={format === 'a4' ? 'text-base font-semibold text-[#0F766E]' : 'font-semibold'}>
                  {docData.docLabel}
                </div>
                <div className="tabular-nums font-medium mt-1">{docData.docNumber}</div>
                <div className="text-[#556b68] mt-1 tabular-nums">
                  {formatDateTimeID(docData.createdAt || new Date(), business.timezone)}
                </div>
                {hasPaymentTracking && (
                  <div
                    className={`text-xs font-semibold uppercase tracking-wide mt-1 ${
                      resolvedBalanceDue <= 0 ? 'text-[#0F766E]' : 'text-amber-700'
                    }`}
                  >
                    {paymentStatusLabel}
                  </div>
                )}
              </div>
            </div>

            {/* Client info */}
            {(docData.customerName || docData.tableOrRef || docData.orderStatus || docData.estimatedFinish || docData.dueDate) && (
              <div className={`py-3 border-b ${format === 'a4' ? 'border-[#102120]/10 grid grid-cols-2 gap-4' : 'border-dashed border-[#102120]/20 space-y-1'}`}>
                <div>
                  {docData.customerName && (
                    <div>
                      <span className="text-[#556b68]">Klien: </span>
                      <span className="font-medium">{docData.customerName}</span>
                    </div>
                  )}
                  {docData.customerPhone && (
                    <div className="text-[#556b68] tabular-nums">{docData.customerPhone}</div>
                  )}
                  {docData.customerTaxId && (
                    <div className="text-[#556b68] tabular-nums">NPWP/NIK: {docData.customerTaxId}</div>
                  )}
                </div>
                <div className={format === 'a4' ? 'text-right' : ''}>
                  {docData.tableOrRef && (
                    <div>
                      <span className="text-[#556b68]">Ref/Meja: </span>
                      <span className="font-medium">{docData.tableOrRef}</span>
                    </div>
                  )}
                  {docData.orderStatus && (
                    <div>
                      <span className="text-[#556b68]">Status: </span>
                      <span className="font-medium">{docData.orderStatus}</span>
                    </div>
                  )}
                  {docData.estimatedFinish && (
                    <div>
                      <span className="text-[#556b68]">Estimasi: </span>
                      <span className="tabular-nums">{docData.estimatedFinish}</span>
                    </div>
                  )}
                  {docData.dueDate && (
                    <div>
                      <span className="text-[#556b68]">Jatuh Tempo: </span>
                      <span className="font-medium tabular-nums">{docData.dueDate}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Regular revenue items */}
            <div className="py-4 space-y-3 border-b border-dashed border-[#102120]/20">
              {regularLines.map((line) => {
                const idx = docData.lines.findIndex((x) => x.id === line.id);
                const res = docData.summary.lineResults[idx];
                return (
                  <div key={line.id} className="flex justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium">
                        {line.name}
                        {line.variantName ? ` — ${line.variantName}` : ''}
                      </div>
                      <div className="text-[#556b68] tabular-nums">
                        {formatQty(line.effectiveQty)} {line.unit} x {formatRupiah(line.unitPrice)}
                        {line.minOrder > 0 && line.qty < line.minOrder ? ` (min. ${line.minOrder} ${line.unit})` : ''}
                      </div>
                      {res && res.itemDiscountAmount > 0 && (
                        <div className="text-[#556b68] tabular-nums">
                          Diskon item: -{formatRupiah(res.itemDiscountAmount)}
                        </div>
                      )}
                    </div>
                    <div className="font-medium tabular-nums shrink-0 text-right">
                      {formatRupiah(res?.netAfterItemDiscount ?? 0)}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Totals Breakdown */}
            <div className="py-3 space-y-2 tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#556b68]">Subtotal</span>
                <span>{formatRupiah(docData.summary.revenueGrossSubtotal - docData.summary.itemDiscountTotal)}</span>
              </div>
              {docData.summary.notaDiscountTotal > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#556b68]">Diskon Nota</span>
                  <span>-{formatRupiah(docData.summary.notaDiscountTotal)}</span>
                </div>
              )}
              {docData.summary.serviceChargeAmount > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#556b68]">
                    {docData.settings.serviceLabel} ({docData.settings.serviceRate}%)
                  </span>
                  <span>{formatRupiah(docData.summary.serviceChargeAmount)}</span>
                </div>
              )}
              {revCharges.map((c) => (
                <div key={c.id} className="flex justify-between">
                  <span className="text-[#556b68]">{c.label}</span>
                  <span>{formatRupiah(c.amount)}</span>
                </div>
              ))}
              {docData.settings.taxEnabled && docData.summary.taxAmount > 0 && (
                <>
                  <div className="flex justify-between text-[#556b68]">
                    <span>DPP</span>
                    <span>{formatRupiah(docData.summary.dpp)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#556b68]">
                      {docData.settings.taxLabel} ({docData.settings.taxRate}%
                      {docData.settings.taxMode === 'inclusive' ? ', termasuk harga' : ''})
                    </span>
                    <span>{formatRupiah(docData.summary.taxAmount)}</span>
                  </div>
                </>
              )}
              {docData.settings.pphEnabled && docData.summary.pphAmount > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#556b68]">
                    Potongan {docData.settings.pphLabel} ({docData.settings.pphRate}%)
                  </span>
                  <span>-{formatRupiah(docData.summary.pphAmount)}</span>
                </div>
              )}
            </div>

            {/* Pass-through / Titipan strictly separated */}
            {(titipanLines.length > 0 || titipanCharges.length > 0) && (
              <div className="py-3 border-t border-dashed border-[#102120]/20 space-y-2 tabular-nums">
                <div className="font-semibold text-[#3c524f]">Biaya Titipan / Non-Omzet</div>
                {titipanLines.map((line) => {
                  const idx = docData.lines.findIndex((x) => x.id === line.id);
                  const res = docData.summary.lineResults[idx];
                  return (
                    <div key={line.id} className="flex justify-between">
                      <span className="text-[#556b68]">
                        {line.name} ({formatQty(line.effectiveQty)} {line.unit})
                      </span>
                      <span>{formatRupiah(res?.grossTotal ?? 0)}</span>
                    </div>
                  );
                })}
                {titipanCharges.map((c) => (
                  <div key={c.id} className="flex justify-between">
                    <span className="text-[#556b68]">{c.label}</span>
                    <span>{formatRupiah(c.amount)}</span>
                  </div>
                ))}
              </div>
            )}

            {docData.summary.roundingDiff !== 0 && (
              <div className="flex justify-between py-2 border-t border-dashed border-[#102120]/20 tabular-nums">
                <span className="text-[#556b68]">Pembulatan</span>
                <span>
                  {docData.summary.roundingDiff > 0 ? '+' : ''}
                  {formatRupiah(docData.summary.roundingDiff)}
                </span>
              </div>
            )}

            <div className="flex justify-between items-baseline py-3 border-t border-[#102120]/20 font-bold text-base tabular-nums">
              <span>Total Tagihan</span>
              <span>{formatRupiah(docData.summary.grandTotal)}</span>
            </div>

            {/* Payment history */}
            {showPaymentSection && (
              <div className="py-3 border-t border-dashed border-[#102120]/20 space-y-1 tabular-nums">
                <div className="font-semibold text-[#3c524f]">Rincian Pembayaran</div>
                {(docData.payments ?? []).map((p) => (
                  <div key={p.id} className="flex justify-between text-[#556b68]">
                    <span>{p.method}</span>
                    <span>{formatRupiah(p.amount)}</span>
                  </div>
                ))}
                <div className="flex justify-between font-medium pt-1">
                  <span>Total Dibayar</span>
                  <span>{formatRupiah(resolvedPaidTotal)}</span>
                </div>
                {resolvedBalanceDue > 0 && (
                  <div className="flex justify-between font-semibold text-amber-700">
                    <span>Sisa Tagihan</span>
                    <span>{formatRupiah(resolvedBalanceDue)}</span>
                  </div>
                )}
                <div className="flex justify-between font-semibold">
                  <span>Status</span>
                  <span className={resolvedBalanceDue <= 0 ? 'text-[#0F766E]' : 'text-amber-700'}>
                    {paymentStatusLabel}
                  </span>
                </div>
              </div>
            )}

            {qrisImg && payableAmount > 0 && (
              <div className="pt-3 mt-2 border-t border-dashed border-[#102120]/20 flex flex-col items-center text-center gap-2">
                <div className="font-semibold text-[#102120]">Scan QRIS untuk Pembayaran</div>
                <img src={qrisImg} alt="QRIS Dinamis Tagihan" className="w-32 h-32 object-contain bg-white rounded-lg border border-[#102120]/10 p-1" />
                <div className="text-[11px] text-[#556b68] tabular-nums">
                  Nominal: {formatRupiah(payableAmount + calcQRISFeeAmount(payableAmount, feeOption))}
                  {business.qrisMerchantName ? ` · ${business.qrisMerchantName}` : ''}
                </div>
              </div>
            )}

            {docData.notes && (
              <div className="pt-2 text-[#556b68]">Catatan: {docData.notes}</div>
            )}

            {business.receiptFooter && (
              <div className="pt-4 mt-3 border-t border-dashed border-[#102120]/15 text-center text-[#556b68]">
                {business.receiptFooter}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-center gap-2 text-xs text-[#556b68] text-center no-print">
          <Copy className="w-4 h-4 shrink-0" strokeWidth={1.75} />
          <span>Salin teks WA, salin/simpan gambar PNG, atau cetak / PDF.</span>
        </div>
      </div>
    </Modal>
  );
};
