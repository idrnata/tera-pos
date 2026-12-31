import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

/* Strict 4-point grid, concentric radii, 60:30:10 hierarchy */
export const inputCls =
  'w-full h-[44px] px-3 py-0 rounded-xl bg-white border border-[#102120]/12 font-sans font-normal tracking-normal text-left text-[#102120] leading-normal placeholder:text-[#7c908d] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E] transition-colors';

export const compactInputCls =
  'w-full h-[36px] px-2 py-0 rounded-lg bg-white border border-[#102120]/12 font-sans font-normal tracking-normal text-left text-[#102120] leading-normal placeholder:text-[#7c908d] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E] transition-colors';

export const textareaCls =
  'w-full min-h-[88px] px-3 py-3 rounded-xl bg-white border border-[#102120]/12 font-sans font-normal tracking-normal text-left text-[#102120] leading-relaxed placeholder:text-[#7c908d] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E] transition-colors';

export const selectCls =
  'w-full h-[44px] pl-3 pr-10 py-0 rounded-xl bg-white border border-[#102120]/12 font-sans font-normal tracking-normal text-left text-[#102120] leading-normal appearance-none select-control truncate cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E] transition-colors';

export const primaryBtnCls =
  'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-[#0F766E] text-white text-sm font-semibold hover:bg-[#0D625C] active:scale-[0.99] transition-all whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed';

export const secondaryBtnCls =
  'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-white border border-[#102120]/12 text-[#102120] text-sm font-medium hover:bg-[#f4f8f7] transition-all whitespace-nowrap shrink-0 disabled:opacity-50';

export const ghostBtnCls =
  'inline-flex items-center justify-center gap-2 min-h-[44px] px-3 py-2 rounded-xl text-[#455b58] text-sm font-medium hover:bg-[#102120]/5 hover:text-[#102120] transition-all whitespace-nowrap shrink-0';

export const dangerBtnCls =
  'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700 transition-all whitespace-nowrap shrink-0 disabled:opacity-50';

let openModalCount = 0;
let lockedScrollY = 0;

export function useModalScrollLock(open: boolean): number {
  const [keyboardInset, setKeyboardInset] = useState(0);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;

    if (openModalCount === 0) {
      lockedScrollY = window.scrollY;
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
      document.body.style.position = 'fixed';
      document.body.style.top = `-${lockedScrollY}px`;
      document.body.style.left = '0';
      document.body.style.right = '0';
      document.body.style.width = '100%';
    }
    openModalCount += 1;

    let timer: number | undefined;
    const vv = window.visualViewport;
    const syncViewport = () => {
      if (!vv) return;
      const rawInset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      const nextInset = rawInset > 100 ? rawInset : 0;
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setKeyboardInset(nextInset);
      }, 90);
    };
    vv?.addEventListener('resize', syncViewport);

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      vv?.removeEventListener('resize', syncViewport);
      setKeyboardInset(0);
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';
        document.body.style.position = '';
        document.body.style.top = '';
        document.body.style.left = '';
        document.body.style.right = '';
        document.body.style.width = '';
        window.scrollTo(0, lockedScrollY);
      }
    };
  }, [open]);

  return keyboardInset;
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="block space-y-1 min-w-0">
      <div className="block text-xs font-medium text-[#3c524f]">{label}</div>
      {children}
      {hint && <div className="block text-xs text-[#697f7c] pt-1">{hint}</div>}
    </div>
  );
}

export function SwitchRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="w-full min-h-[48px] flex items-center justify-between gap-4 py-2 text-left"
      role="switch"
      aria-checked={checked}
    >
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-[#102120]">{label}</div>
        {description && <div className="text-xs text-[#617774] mt-1">{description}</div>}
      </div>
      <span
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-[#0F766E]' : 'bg-[#102120]/15'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </span>
    </button>
  );
}

/* Layer 2 floating modal: outer rounded-3xl (24px) with body padding p-4 (16px) -> inner rounded-xl/lg */
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-xl',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  const keyboardInset = useModalScrollLock(open);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0b1b1a]/45 p-0 sm:p-4 no-print"
      style={keyboardInset > 0 ? { paddingBottom: `${keyboardInset}px` } : undefined}
      onClick={onClose}
    >
      <div
        className={`w-full ${maxWidth} max-h-[min(90svh,100%)] flex flex-col bg-[#f7faf9] sm:rounded-3xl rounded-t-3xl border border-white/90 shadow-2xl overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-[#102120]/8 bg-white shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-[#102120] truncate">{title}</h3>
            {subtitle && <p className="text-xs text-[#5d7471] mt-1 truncate">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="min-h-[44px] min-w-[44px] -my-2 -mr-2 rounded-xl flex items-center justify-center text-[#556b68] hover:bg-[#102120]/6 transition-colors"
          >
            <X className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 pt-4 sm:px-6 sm:pt-6 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-[max(1.5rem,env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="solid-card rounded-2xl p-8 text-center flex flex-col items-center justify-center">
      <div className="w-12 h-12 rounded-xl bg-[#f4f8f7] border border-[#102120]/6 text-[#0F766E] flex items-center justify-center mb-4">
        {icon}
      </div>
      <h4 className="text-sm font-semibold text-[#102120]">{title}</h4>
      <p className="mt-1 text-xs text-[#5f7673] max-w-sm leading-relaxed">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Toast({
  message,
  tone = 'success',
  onClose,
}: {
  message: string;
  tone?: 'success' | 'error' | 'info';
  onClose: () => void;
}) {
  const toneCls =
    tone === 'error'
      ? 'bg-rose-700 text-white'
      : tone === 'info'
      ? 'bg-[#102120] text-white'
      : 'bg-[#0F766E] text-white';
  return (
    <div className="fixed top-4 right-4 left-4 sm:left-auto z-[60] flex justify-center sm:justify-end pointer-events-none no-print pt-safe">
      <button
        type="button"
        onClick={onClose}
        className={`pointer-events-auto min-h-[44px] px-4 py-2 rounded-xl shadow-lg text-sm font-medium ${toneCls} max-w-sm text-left break-words [overflow-wrap:anywhere]`}
      >
        {message}
      </button>
    </div>
  );
}
