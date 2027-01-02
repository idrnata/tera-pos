import React, { useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { formatRupiah } from '../lib/calculator';
import {
  calcQRISFeeAmount,
  convertQRIS,
  parseQRIS,
  renderQRDataUrl,
} from '../lib/qris';
import type { Business } from '../types/models';

export const InlineQRISCard: React.FC<{
  business: Business;
  amount: number;
}> = ({ business, amount }) => {
  const [mode, setMode] = useState<'dynamic' | 'static'>('dynamic');
  const [qrUrl, setQrUrl] = useState('');
  const [error, setError] = useState('');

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
      return convertQRIS(staticPayload, { amount, fee: feeOption });
    } catch {
      return '';
    }
  }, [staticPayload, mode, amount, feeOption]);

  useEffect(() => {
    let alive = true;
    setError('');
    if (!activePayload) {
      setQrUrl('');
      setError('QRIS belum diatur di Pengaturan.');
      return;
    }
    renderQRDataUrl(activePayload, 300)
      .then((url) => {
        if (alive) setQrUrl(url);
      })
      .catch(() => {
        if (alive) setError('Gagal menampilkan QRIS.');
      });
    return () => {
      alive = false;
    };
  }, [activePayload]);

  if (!staticPayload) {
    return (
      <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-800">
        QRIS belum diatur. Silakan tambahkan di menu Pengaturan → QRIS &amp; Etalase.
      </div>
    );
  }

  return (
    <div className="rounded-2xl inset-surface p-4 space-y-3">
      <div className="inline-flex w-full p-1 rounded-xl bg-[#102120]/6 gap-1">
        <button
          type="button"
          onClick={() => setMode('dynamic')}
          className={`flex-1 min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors ${
            mode === 'dynamic' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
          }`}
        >
          Dinamis
        </button>
        <button
          type="button"
          onClick={() => setMode('static')}
          className={`flex-1 min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors ${
            mode === 'static' ? 'bg-white text-[#102120] shadow-xs' : 'text-[#556b68]'
          }`}
        >
          Statis
        </button>
      </div>

      <div className="rounded-xl bg-white border border-[#102120]/10 p-4 flex flex-col items-center gap-2">
        {error ? (
          <div className="py-8 text-center text-xs text-rose-700">{error}</div>
        ) : qrUrl ? (
          <img
            src={qrUrl}
            alt={`QRIS ${mode === 'dynamic' ? 'Dinamis' : 'Statis'} ${business.name}`}
            className="w-52 h-52 object-contain rounded-lg bg-white"
          />
        ) : (
          <div className="w-52 h-52 flex items-center justify-center text-[#556b68]">
            <RefreshCw className="w-5 h-5 animate-spin" strokeWidth={1.75} />
          </div>
        )}

        <div className="text-center w-full pt-2 border-t border-[#102120]/8 space-y-1">
          <div className="text-xl font-bold text-[#102120] tabular-nums">
            {formatRupiah(mode === 'dynamic' ? totalWithFee : amount)}
          </div>
          {mode === 'dynamic' && feeAmount > 0 && (
            <div className="text-xs text-[#556b68] tabular-nums">
              {formatRupiah(amount)} + biaya QRIS {formatRupiah(feeAmount)}
            </div>
          )}
          {parsedMeta?.merchantName && (
            <div className="text-xs text-[#556b68] truncate">{parsedMeta.merchantName}</div>
          )}
        </div>
      </div>
    </div>
  );
};
