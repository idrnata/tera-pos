import React, { useEffect, useState } from 'react';
import { formatRupiah } from '../lib/calculator';
import { formatIdNumber, roundToMaxDecimals } from '../lib/numberInput';
import { NumericInput } from './NumericInput';

export interface PriceMarkupInputProps {
  value: number | string | undefined;
  costBasis: number;
  onValueChange: (priceRp: number, rawForStringState: string) => void;
  allowEmpty?: boolean;
  required?: boolean;
  placeholder?: string;
  calcTitle?: string;
  showProfitHint?: boolean;
}

/**
 * Price input that lets the user enter either a direct Rupiah price ('Rp')
 * or a markup percentage from cost price ('%': Harga Jual = Modal * (1 + % / 100)).
 * The persisted output value is always the resolved Rupiah amount.
 */
export const PriceMarkupInput: React.FC<PriceMarkupInputProps> = ({
  value,
  costBasis,
  onValueChange,
  allowEmpty = false,
  required = false,
  placeholder = '0',
  calcTitle = 'Harga Jual',
  showProfitHint = true,
}) => {
  const [inputMode, setInputMode] = useState<'rp' | 'pct'>('rp');
  const [pctDraft, setPctDraft] = useState('');

  const safeCost = Math.max(0, Number(costBasis) || 0);
  const isEmpty = value === undefined || value === null || value === '';
  const numericPrice = isEmpty ? 0 : Math.max(0, Number(value) || 0);

  const calcPriceFromPct = (pct: number, cost: number) =>
    Math.max(0, Math.round(cost * (1 + pct / 100)));

  const switchMode = (next: 'rp' | 'pct') => {
    if (next === inputMode) return;
    if (next === 'pct') {
      if (safeCost > 0 && !isEmpty && numericPrice > 0) {
        const currentMarkup = roundToMaxDecimals(
          ((numericPrice - safeCost) / safeCost) * 100,
          2
        );
        setPctDraft(String(currentMarkup));
      } else {
        setPctDraft('');
      }
    }
    setInputMode(next);
  };

  // Keep resolved Rupiah price synced if user adjusts HPP while editing in '%' mode
  useEffect(() => {
    if (inputMode !== 'pct' || safeCost <= 0) return;
    if (pctDraft === '') return;
    const pctNum = Number(pctDraft);
    if (!Number.isFinite(pctNum)) return;
    const nextPrice = calcPriceFromPct(pctNum, safeCost);
    if (nextPrice !== numericPrice) {
      onValueChange(nextPrice, String(nextPrice));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeCost, inputMode]);

  const marginPct =
    !isEmpty && numericPrice > 0
      ? Math.round(((numericPrice - safeCost) / numericPrice) * 1000) / 10
      : 0;
  const markupPct =
    safeCost > 0 && !isEmpty && numericPrice > 0
      ? Math.round(((numericPrice - safeCost) / safeCost) * 1000) / 10
      : 0;

  return (
    <div className="space-y-1 min-w-0">
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          {inputMode === 'rp' ? (
            <NumericInput
              min={0}
              allowEmpty={allowEmpty}
              required={required}
              value={value}
              onValueChange={onValueChange}
              placeholder={placeholder}
              calcTitle={`${calcTitle} (Rp)`}
            />
          ) : (
            <NumericInput
              allowDecimal
              maxDecimals={2}
              allowEmpty={allowEmpty}
              required={required && safeCost > 0}
              disabled={safeCost <= 0}
              value={pctDraft}
              onValueChange={(pct, raw) => {
                setPctDraft(raw);
                if (raw === '' && allowEmpty) {
                  onValueChange(0, '');
                  return;
                }
                if (safeCost > 0) {
                  const computed = calcPriceFromPct(pct, safeCost);
                  onValueChange(computed, String(computed));
                }
              }}
              placeholder="Misal: 25"
              calcTitle={`Markup % ${calcTitle}`}
            />
          )}
        </div>

        <div
          className="inline-flex items-center p-1 rounded-xl bg-[#102120]/6 gap-1 shrink-0 h-[44px]"
          role="group"
          aria-label="Mode input harga"
        >
          <button
            type="button"
            onClick={() => switchMode('rp')}
            aria-pressed={inputMode === 'rp'}
            className={`h-[36px] min-w-[36px] px-2 rounded-lg text-xs font-semibold transition-colors ${
              inputMode === 'rp'
                ? 'bg-white text-[#0F766E] shadow-xs'
                : 'text-[#556b68] hover:text-[#102120]'
            }`}
          >
            Rp
          </button>
          <button
            type="button"
            onClick={() => switchMode('pct')}
            aria-pressed={inputMode === 'pct'}
            className={`h-[36px] min-w-[36px] px-2 rounded-lg text-xs font-semibold transition-colors ${
              inputMode === 'pct'
                ? 'bg-white text-[#0F766E] shadow-xs'
                : 'text-[#556b68] hover:text-[#102120]'
            }`}
          >
            %
          </button>
        </div>
      </div>

      {inputMode === 'pct' ? (
        safeCost <= 0 ? (
          <div className="text-xs text-amber-700">
            Isi HPP / Modal terlebih dahulu untuk menghitung dari markup %.
          </div>
        ) : pctDraft !== '' ? (
          <div className="text-xs tabular-nums text-[#0F766E] font-medium">
            = {formatRupiah(numericPrice)} · Margin {formatIdNumber(marginPct, 1)}%
          </div>
        ) : (
          <div className="text-xs tabular-nums text-[#556b68]">
            Markup dari modal {formatRupiah(safeCost)}
          </div>
        )
      ) : (
        showProfitHint &&
        safeCost > 0 &&
        !isEmpty &&
        numericPrice > 0 && (
          <div
            className={`text-xs tabular-nums ${
              numericPrice < safeCost ? 'text-rose-700 font-medium' : 'text-[#556b68]'
            }`}
          >
            Markup {formatIdNumber(markupPct, 1)}% · Margin {formatIdNumber(marginPct, 1)}%
          </div>
        )
      )}
    </div>
  );
};
