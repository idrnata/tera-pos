import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, Delete, X } from 'lucide-react';
import {
  clampNumber,
  evaluateNumericExpression,
  formatExpressionForDisplay,
  formatIdNumber,
  formatLiveIdInput,
  hasMathOperator,
  roundToMaxDecimals,
} from '../lib/numberInput';
import {
  compactInputCls,
  inputCls,
  primaryBtnCls,
  secondaryBtnCls,
  useModalScrollLock,
} from './UI';

export interface NumericInputProps {
  value: number | string | undefined;
  onValueChange: (num: number, rawForStringState: string) => void;
  allowDecimal?: boolean;
  maxDecimals?: number;
  min?: number;
  max?: number;
  allowEmpty?: boolean;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  wrapperClassName?: string;
  calcTitle?: string;
  hideCalcButton?: boolean;
  compact?: boolean;
  ariaLabel?: string;
  id?: string;
}

const KEY_ROWS: string[][] = [
  ['C', '(', ')', '÷'],
  ['7', '8', '9', '×'],
  ['4', '5', '6', '-'],
  ['1', '2', '3', '+'],
  ['0', '000', ',', 'BACK'],
];

export const NumericInput: React.FC<NumericInputProps> = ({
  value,
  onValueChange,
  allowDecimal = false,
  maxDecimals = 3,
  min,
  max,
  allowEmpty = false,
  placeholder,
  disabled = false,
  required = false,
  className = '',
  wrapperClassName = '',
  calcTitle = 'Kalkulator Angka',
  hideCalcButton = false,
  compact = false,
  ariaLabel,
  id,
}) => {
  const effectiveMaxDec = allowDecimal ? maxDecimals : 0;
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState('');
  const [calcOpen, setCalcOpen] = useState(false);
  const [calcExpr, setCalcExpr] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  useModalScrollLock(calcOpen);

  const formattedExternal = useMemo(
    () => formatIdNumber(value, effectiveMaxDec),
    [value, effectiveMaxDec]
  );

  useEffect(() => {
    if (!focused) {
      setDraft(formattedExternal);
    }
  }, [formattedExternal, focused]);

  const activeText = focused ? draft : formattedExternal;
  const exprMode = hasMathOperator(activeText);
  const liveEval = useMemo(() => {
    if (!exprMode) return null;
    return evaluateNumericExpression(activeText);
  }, [activeText, exprMode]);

  const commitEvaluated = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      if (allowEmpty) {
        onValueChange(0, '');
        setDraft('');
      } else {
        const fallback = min !== undefined ? Math.max(0, min) : 0;
        onValueChange(fallback, String(fallback));
        setDraft(formatIdNumber(fallback, effectiveMaxDec));
      }
      return;
    }
    const evaluated = evaluateNumericExpression(trimmed);
    if (evaluated === null) {
      // Revert invalid expression to previous formatted value
      setDraft(formattedExternal);
      return;
    }
    const rounded = roundToMaxDecimals(clampNumber(evaluated, min, max), effectiveMaxDec);
    onValueChange(rounded, String(rounded));
    setDraft(formatIdNumber(rounded, effectiveMaxDec));
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (!raw.trim()) {
      setDraft('');
      if (allowEmpty) onValueChange(0, '');
      else onValueChange(min !== undefined ? Math.max(0, min) : 0, '0');
      return;
    }

    if (hasMathOperator(raw)) {
      // Keep raw expression editable while user types operators
      const filtered = raw.replace(/[^\d.,+\-*/×÷xX()\s]/g, '');
      setDraft(filtered);
      return;
    }

    // If user typed a single '.' right after integer while allowDecimal is true and they haven't typed a decimal comma yet,
    // allow Indonesian thousands live formatting smoothly; decimal uses ','.
    const live = formatLiveIdInput(raw, allowDecimal, effectiveMaxDec);
    setDraft(live);
    const parsed = evaluateNumericExpression(live);
    if (parsed !== null) {
      const clamped = roundToMaxDecimals(parsed, effectiveMaxDec);
      onValueChange(clamped, String(clamped));
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && exprMode) {
      e.preventDefault();
      commitEvaluated(draft);
      return;
    }
    if (e.key === 'Enter' && draft !== '') {
      commitEvaluated(draft);
    }
  };

  const openCalculator = () => {
    if (disabled) return;
    inputRef.current?.blur();
    const base = activeText.trim() || '';
    const normalized = base.replace(/\s+/g, '');
    setCalcExpr(normalized);
    setCalcOpen(true);
  };

  const calcPreview = useMemo(() => {
    if (!calcExpr.trim()) return null;
    return evaluateNumericExpression(calcExpr);
  }, [calcExpr]);

  const handleCalcKey = (key: string) => {
    if (key === 'C') {
      setCalcExpr('');
      return;
    }
    if (key === 'BACK') {
      setCalcExpr((prev) => prev.slice(0, -1));
      return;
    }
    if (key === ',') {
      if (!allowDecimal) return;
      // Avoid double comma in current number segment
      const parts = calcExpr.split(/[+\-×÷*/()]/);
      const last = parts[parts.length - 1] || '';
      if (last.includes(',')) return;
      setCalcExpr((prev) => (last === '' ? `${prev}0,` : `${prev},`));
      return;
    }
    setCalcExpr((prev) => `${prev}${key}`);
  };

  const applyCalcResult = () => {
    if (!calcExpr.trim()) {
      if (allowEmpty) onValueChange(0, '');
      else onValueChange(0, '0');
      setDraft('');
      setCalcOpen(false);
      return;
    }
    const evaluated = evaluateNumericExpression(calcExpr);
    if (evaluated === null) return;
    const rounded = roundToMaxDecimals(clampNumber(evaluated, min, max), effectiveMaxDec);
    onValueChange(rounded, String(rounded));
    setDraft(formatIdNumber(rounded, effectiveMaxDec));
    setCalcOpen(false);
  };

  const evalEqualsInCalc = () => {
    if (calcPreview === null) return;
    const rounded = roundToMaxDecimals(calcPreview, effectiveMaxDec);
    setCalcExpr(formatIdNumber(rounded, effectiveMaxDec));
  };

  const padRight = hideCalcButton ? '' : 'pr-11';

  return (
    <div className={`min-w-0 ${wrapperClassName}`}>
      <div className="relative flex items-center min-w-0">
        <input
          ref={inputRef}
          id={id}
          type="text"
          inputMode={allowDecimal ? 'decimal' : 'numeric'}
          autoComplete="off"
          disabled={disabled}
          required={required}
          aria-label={ariaLabel}
          placeholder={placeholder}
          value={activeText}
          onFocus={() => {
            setFocused(true);
            setDraft(formattedExternal);
          }}
          onBlur={() => {
            setFocused(false);
            commitEvaluated(draft);
          }}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          className={`${compact ? compactInputCls : inputCls} min-w-0 tabular-nums ${padRight} ${className}`}
        />
        {!hideCalcButton && (
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={openCalculator}
            aria-label="Buka mode kalkulator"
            title="Mode kalkulator"
            className="absolute right-0 top-0 bottom-0 w-11 flex items-center justify-center rounded-r-xl text-[#556b68] hover:text-[#0F766E] transition-colors disabled:opacity-40"
          >
            <Calculator className="w-4 h-4" strokeWidth={1.75} />
          </button>
        )}
      </div>

      {exprMode && (
        <div className="mt-1 text-xs tabular-nums flex items-center justify-between gap-2">
          <span className={liveEval !== null ? 'text-[#0F766E] font-medium' : 'text-rose-700'}>
            {liveEval !== null
              ? `= ${formatIdNumber(roundToMaxDecimals(liveEval, effectiveMaxDec), effectiveMaxDec)}`
              : 'Ekspresi belum lengkap'}
          </span>
          <span className="text-[#556b68]">Enter untuk hitung</span>
        </div>
      )}

      {calcOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-[#0b1b1a]/45 p-0 sm:p-4 no-print"
          onClick={() => setCalcOpen(false)}
        >
          <div
            className="w-full max-w-xs max-h-[90svh] bg-[#f7faf9] sm:rounded-3xl rounded-t-3xl border border-white/90 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#102120]/8 bg-white/90">
              <div className="flex items-center gap-2 min-w-0">
                <Calculator className="w-4 h-4 text-[#0F766E] shrink-0" strokeWidth={1.75} />
                <span className="text-sm font-semibold text-[#102120] truncate">{calcTitle}</span>
              </div>
              <button
                type="button"
                onClick={() => setCalcOpen(false)}
                aria-label="Tutup kalkulator"
                className="min-h-[44px] min-w-[44px] -my-2 -mr-2 rounded-xl flex items-center justify-center text-[#556b68] hover:bg-[#102120]/6 transition-colors"
              >
                <X className="w-5 h-5" strokeWidth={1.75} />
              </button>
            </div>

            <div className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3">
              <div className="inset-surface rounded-2xl p-4 text-right tabular-nums min-h-[84px] flex flex-col justify-between gap-1">
                <div className="text-xs text-[#556b68] break-all min-h-[16px]">
                  {calcExpr ? formatExpressionForDisplay(calcExpr) : 'Masukkan angka atau rumus'}
                </div>
                <div className="text-2xl font-bold text-[#102120] truncate">
                  {calcPreview !== null
                    ? formatIdNumber(roundToMaxDecimals(calcPreview, effectiveMaxDec), effectiveMaxDec)
                    : calcExpr
                    ? '...'
                    : '0'}
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {KEY_ROWS.flat().map((key) => {
                  const isOp = ['÷', '×', '-', '+', '(', ')'].includes(key);
                  const isClear = key === 'C';
                  const isCommaDisabled = key === ',' && !allowDecimal;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={isCommaDisabled}
                      onClick={() => handleCalcKey(key)}
                      aria-label={key === 'BACK' ? 'Hapus satu karakter' : key}
                      className={`min-h-[48px] rounded-xl text-base font-semibold tabular-nums flex items-center justify-center transition-colors disabled:opacity-30 ${
                        isClear
                          ? 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200/70'
                          : isOp
                          ? 'bg-[#e6f4f2] text-[#0F766E] hover:bg-[#d3ece8] border border-[#0F766E]/15'
                          : 'bg-white text-[#102120] hover:bg-[#f4f8f7] border border-[#102120]/10'
                      }`}
                    >
                      {key === 'BACK' ? <Delete className="w-5 h-5" strokeWidth={1.75} /> : key}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-4 gap-2 pt-1">
                <button
                  type="button"
                  onClick={evalEqualsInCalc}
                  disabled={calcPreview === null}
                  className={`${secondaryBtnCls} col-span-1 min-h-[48px] px-0 font-bold text-[#0F766E]`}
                  aria-label="Hitung"
                >
                  =
                </button>
                <button
                  type="button"
                  onClick={applyCalcResult}
                  disabled={calcExpr.trim() !== '' && calcPreview === null}
                  className={`${primaryBtnCls} col-span-3 min-h-[48px]`}
                >
                  Pakai Hasil
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
