import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, QrCode, RefreshCw } from 'lucide-react';
import { formatRupiah } from '../lib/calculator';
import {
  calcQRISFeeAmount,
  convertQRIS,
  parseQRIS,
  renderQRDataUrl,
} from '../lib/qris';
import type { Business } from '../types/models';
import { Modal, primaryBtnCls, secondaryBtnCls } from './UI';

export const QRISModal: React.FC<{
  open: boolean;
  onClose: () => void;
  business: Business;
  amount: number;
  title?: string;
  onConfirm?: () => void;
  confirmLabel?: string;
  isPreview?: boolean;
}> = ({
  open,
  onClose,
  business,
  amount,
  title = 'Pembayaran QRIS Dinamis',
  onConfirm,
  confirmLabel = 'Konfirmasi Dana Masuk',
  isPreview = false,
}) => {
  const [mode, setMode] = useState<'dynamic' | 'static'>('dynamic');
  const [qrUrl, setQrUrl] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const staticPayload = business.qrisStaticPayload || '';
  const feeEnabled = !!(business.qrisFeeEnabled && (business.qrisFeeValue ?? 0) > 0);
  const feeOption = useMemo(
    () =>
      feeEnabled
        ? {
            type: business.qrisFeeType || 'fixed',
            value: Number(business.qrisFeeValue) || 0,
          }
        : undefined,
    [feeEnabled, business.qrisFeeType, business.qrisFeeValue]
  );

  const feeAmount = useMemo(() => calcQRISFeeAmount(amount, feeOption), [amount, feeOption]);
  const totalWithFee = Math.round(amount + feeAmount);

  const parsedMeta = useMemo(() => {
    try {
      return staticPayload ? parseQRIS(staticPayload) : null;
    } catch {
      return null;
    }
  }, [staticPayload]);

  const activePayload = useMemo(() => {
    if (!staticPayload) return '';
    if (mode === 'static') return staticPayload;
    try {
      return convertQRIS(staticPayload, {
        amount,
        fee: feeOption,
      });
    } catch {
      return '';
    }
  }, [staticPayload, mode, amount, feeOption]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setError('');
    if (!activePayload) {
      setQrUrl('');
      setError('Payload QRIS statis belum dikonfigurasi atau tidak valid.');
      return;
    }
    renderQRDataUrl(activePayload, 340)
      .then((url) => {
        if (alive) setQrUrl(url);
      })
      .catch(() => {
        if (alive) setError('Gagal merender kode QR.');
      });
    return () => {
      alive = false;
    };
  }, [open, activePayload]);

  const handleCopyPayload = async () => {
    if (!activePayload) return;
    try {
      await navigator.clipboard.writeText(activePayload);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      subtitle={
        parsedMeta
          ? `${parsedMeta.merchantName}${parsedMeta.merchantCity ? ` — ${parsedMeta.merchantCity}` : ''}`
          : business.name
      }
      maxWidth="max-w-sm"
    >
      <div className="space-y-4">
        <div className="inline-flex w-full p-1 rounded-xl bg-[#102120]/6 gap-1">
          <button
            type="button"
            onClick={() => setMode('dynamic')}
            className={`flex-1 min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors ${
              mode === 'dynamic' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
            }`}
          >
            QRIS Dinamis
          </button>
          <button
            type="button"
            onClick={() => setMode('static')}
            className={`flex-1 min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors ${
              mode === 'static' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
            }`}
          >
            Statis (Fallback)
          </button>
        </div>

        <div className="rounded-2xl bg-white border border-[#102120]/10 p-4 flex flex-col items-center gap-3 shadow-xs">
          {error ? (
            <div className="py-10 text-center text-xs text-rose-700">{error}</div>
          ) : qrUrl ? (
            <img
              src={qrUrl}
              alt={`QRIS ${mode === 'dynamic' ? 'Dinamis' : 'Statis'} ${business.name}`}
              className="w-60 h-60 object-contain rounded-xl bg-white"
            />
          ) : (
            <div className="w-60 h-60 flex items-center justify-center text-[#697f7c]">
              <RefreshCw className="w-5 h-5 animate-spin" strokeWidth={1.75} />
            </div>
          )}

          <div className="text-center space-y-0.5 w-full pt-2 border-t border-[#102120]/8">
            <div className="text-[11px] font-medium text-[#59706d]">
              {mode === 'dynamic' ? 'Nominal Terkunci di QR' : 'Input Nominal Manual di Aplikasi'}
            </div>
            <div className="text-2xl font-bold tracking-tight text-[#102120] tabular-nums">
              {formatRupiah(mode === 'dynamic' ? totalWithFee : amount)}
            </div>
            {mode === 'dynamic' && feeAmount > 0 && (
              <div className="text-[11px] text-[#697f7c] tabular-nums">
                Tagihan {formatRupiah(amount)} + Biaya QRIS {formatRupiah(feeAmount)}
              </div>
            )}
            {parsedMeta?.nmid && (
              <div className="text-[10px] text-[#697f7c] tabular-nums pt-0.5">
                NMID: {parsedMeta.nmid}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-[#f4f8f7] border border-[#102120]/8 px-3 py-2.5 text-[11px] leading-relaxed text-[#4b625f]">
          {isPreview
            ? 'Ini pratinjau QRIS dari konfigurasi saat ini. Gunakan tombol Fallback Statis jika ada aplikasi bank/e-wallet yang menolak nominal terkunci.'
            : 'Pastikan notifikasi dana masuk sudah diterima di aplikasi merchant atau soundbox sebelum menekan konfirmasi.'}
        </div>

        <div className="flex flex-col gap-2">
          {onConfirm && (
            <button type="button" onClick={onConfirm} className={`${primaryBtnCls} w-full min-h-[46px]`}>
              <QrCode className="w-4 h-4" strokeWidth={1.75} />
              <span>{confirmLabel}</span>
            </button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={handleCopyPayload} className={secondaryBtnCls}>
              {copied ? <Check className="w-4 h-4 text-emerald-700" strokeWidth={1.75} /> : <Copy className="w-4 h-4" strokeWidth={1.75} />}
              <span>{copied ? 'Tersalin' : 'Salin String'}</span>
            </button>
            <button type="button" onClick={onClose} className={secondaryBtnCls}>
              Tutup
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
