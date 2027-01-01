import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Plus, Search } from 'lucide-react';
import { selectCls } from './UI';

export interface SearchableSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  disabled?: boolean;
}

export interface SearchableSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SearchableSelectOption[];
  placeholder?: string;
  emptyOptionLabel?: string;
  quickAction?: {
    label: string;
    onSelect: () => void;
  };
  searchPlaceholder?: string;
  searchThreshold?: number;
  ariaLabel?: string;
  wrapperClassName?: string;
  triggerClassName?: string;
  disabled?: boolean;
  align?: 'left' | 'right';
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Pilih...',
  emptyOptionLabel,
  quickAction,
  searchPlaceholder = 'Cari pilihan...',
  searchThreshold = 5,
  ariaLabel,
  wrapperClassName = 'w-full',
  triggerClassName = '',
  disabled = false,
  align = 'left',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [menuStyle, setMenuStyle] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxListHeight: number;
  }>({ left: 12, width: 220, maxListHeight: 240 });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const displayLabel = selectedOption
    ? selectedOption.label
    : value === '' && emptyOptionLabel
    ? emptyOptionLabel
    : placeholder;

  const showSearch = options.length >= searchThreshold;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.sublabel || '').toLowerCase().includes(q)
    );
  }, [options, query]);

  const showEmptyOption = useMemo(() => {
    if (!emptyOptionLabel) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return emptyOptionLabel.toLowerCase().includes(q);
  }, [emptyOptionLabel, query]);

  const updatePosition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < 210 && spaceAbove > spaceBelow;
    const availSpace = Math.max(150, (openUp ? spaceAbove : spaceBelow) - 8);
    // Reserve space for search header (~53px) and quick action footer (~53px)
    const chromeHeight = (showSearch ? 56 : 0) + (quickAction ? 56 : 0) + 12;
    const maxListHeight = Math.max(120, Math.min(280, availSpace - chromeHeight));

    const maxMenuWidth = Math.max(200, vw - 24);
    const width = Math.min(maxMenuWidth, Math.max(rect.width, showSearch ? 220 : 180));
    const rawLeft = align === 'right' ? rect.right - width : rect.left;
    const left = Math.max(12, Math.min(rawLeft, vw - width - 12));

    if (openUp) {
      setMenuStyle({
        bottom: vh - rect.top + 4,
        left,
        width,
        maxListHeight,
      });
    } else {
      setMenuStyle({
        top: rect.bottom + 4,
        left,
        width,
        maxListHeight,
      });
    }
  };

  useEffect(() => {
    if (!open) return;
    setQuery('');
    updatePosition();

    // Auto-focus search input only on fine-pointer desktop devices to avoid mobile keyboard jump
    const isDesktopPointer =
      typeof window !== 'undefined' &&
      window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (showSearch && isDesktopPointer) {
      window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 10);
    }

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current && triggerRef.current.contains(target)) return;
      if (menuRef.current && menuRef.current.contains(target)) return;
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };

    const handleScrollOrResize = (e: Event) => {
      if (e.type === 'scroll' && menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      updatePosition();
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open, showSearch, align]);

  const handleSelect = (val: string) => {
    onChange(val);
    setOpen(false);
  };

  return (
    <div className={wrapperClassName}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`${selectCls} flex items-center text-base lg:text-sm ${
          !selectedOption && !emptyOptionLabel ? 'text-[#7c908d]' : 'text-[#102120]'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${triggerClassName}`}
      >
        <span className="truncate block w-full text-left">{displayLabel}</span>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel || placeholder}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: menuStyle.top,
              bottom: menuStyle.bottom,
              left: menuStyle.left,
              width: menuStyle.width,
            }}
            className="z-[70] rounded-2xl bg-white border border-[#102120]/12 shadow-2xl overflow-hidden"
          >
            {showSearch && (
              <div className="p-2 border-b border-[#102120]/8">
                <div className="relative">
                  <Search
                    className="w-4 h-4 text-[#697f7c] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    strokeWidth={1.75}
                  />
                  <input
                    ref={searchInputRef}
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="w-full h-[36px] pl-9 pr-3 rounded-lg bg-[#f4f8f7] border border-[#102120]/10 font-sans text-[#102120] placeholder:text-[#7c908d] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 focus:border-[#0F766E]"
                  />
                </div>
              </div>
            )}

            <div
              className="overflow-y-auto p-1 space-y-1 overscroll-contain"
              style={{ maxHeight: menuStyle.maxListHeight }}
            >
              {showEmptyOption && emptyOptionLabel && (
                <button
                  type="button"
                  role="option"
                  aria-selected={value === ''}
                  onClick={() => handleSelect('')}
                  className={`w-full min-h-[44px] px-3 py-2 rounded-xl text-left flex items-center justify-between gap-2 transition-colors ${
                    value === ''
                      ? 'bg-[#e6f4f2] text-[#0F766E] font-semibold'
                      : 'text-[#102120] hover:bg-[#f2f6f5]'
                  }`}
                >
                  <span className="text-sm truncate">{emptyOptionLabel}</span>
                  {value === '' && <Check className="w-4 h-4 shrink-0" strokeWidth={2} />}
                </button>
              )}

              {filteredOptions.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onClick={() => !opt.disabled && handleSelect(opt.value)}
                    className={`w-full min-h-[44px] px-3 py-2 rounded-xl text-left flex items-center justify-between gap-2 transition-colors ${
                      opt.disabled
                        ? 'opacity-40 cursor-not-allowed text-[#556b68]'
                        : isSelected
                        ? 'bg-[#e6f4f2] text-[#0F766E] font-semibold'
                        : 'text-[#102120] hover:bg-[#f2f6f5]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm truncate">{opt.label}</div>
                      {opt.sublabel && (
                        <div className="text-xs text-[#556b68] truncate">{opt.sublabel}</div>
                      )}
                    </div>
                    {isSelected && <Check className="w-4 h-4 shrink-0" strokeWidth={2} />}
                  </button>
                );
              })}

              {!showEmptyOption && filteredOptions.length === 0 && (
                <div className="px-3 py-4 text-xs text-center text-[#556b68]">
                  Tidak ada pilihan yang cocok.
                </div>
              )}
            </div>

            {quickAction && (
              <div className="p-1 border-t border-[#102120]/8">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    quickAction.onSelect();
                  }}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl text-left text-xs font-semibold text-[#0F766E] hover:bg-[#e6f4f2] flex items-center gap-2 transition-colors"
                >
                  <Plus className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                  <span className="truncate">{quickAction.label}</span>
                </button>
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
