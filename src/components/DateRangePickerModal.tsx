import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { toLocalDateInput } from '../lib/dateRange';

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const WEEKDAY_LABELS_ID = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function parseDateInput(str: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((str || '').trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatCompactId(str: string): string {
  const d = parseDateInput(str);
  if (!d) return '—';
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

function getCalendarCells(year: number, month: number): { dateStr: string; day: number; inMonth: boolean }[] {
  const firstOfMonth = new Date(year, month, 1, 12, 0, 0, 0);
  const leadDays = (firstOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalCells = Math.ceil((leadDays + daysInMonth) / 7) * 7;

  const cells: { dateStr: string; day: number; inMonth: boolean }[] = [];
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(year, month, 1 - leadDays + i, 12, 0, 0, 0);
    cells.push({
      dateStr: toLocalDateInput(d),
      day: d.getDate(),
      inMonth: d.getMonth() === month,
    });
  }
  return cells;
}

export const DateRangePickerModal: React.FC<{
  open: boolean;
  onClose: () => void;
  initialFrom: string;
  initialTo: string;
  onApply: (from: string, to: string) => void;
  onReset: () => void;
  anchorRef?: React.RefObject<HTMLElement | null>;
}> = ({ open, onClose, initialFrom, initialTo, onApply, onReset, anchorRef }) => {
  const todayStr = useMemo(() => toLocalDateInput(new Date()), []);
  const [draftFrom, setDraftFrom] = useState<string>(initialFrom);
  const [draftTo, setDraftTo] = useState<string>(initialTo);
  const [hoveredDate, setHoveredDate] = useState<string>('');
  const [viewYear, setViewYear] = useState<number>(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(() => new Date().getMonth());

  useEffect(() => {
    if (!open) return;
    setDraftFrom(initialFrom);
    setDraftTo(initialTo);
    setHoveredDate('');
    const anchor = parseDateInput(initialTo) || parseDateInput(initialFrom) || new Date();
    setViewYear(anchor.getFullYear());
    setViewMonth(anchor.getMonth());
  }, [open, initialFrom, initialTo]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (anchorRef?.current && anchorRef.current.contains(target)) return;
      onClose();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose, anchorRef]);

  const cells = useMemo(() => getCalendarCells(viewYear, viewMonth), [viewYear, viewMonth]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handlePickDay = (dateStr: string) => {
    if (!draftFrom || (draftFrom && draftTo)) {
      setDraftFrom(dateStr);
      setDraftTo('');
      return;
    }
    if (dateStr < draftFrom) {
      setDraftTo(draftFrom);
      setDraftFrom(dateStr);
    } else {
      setDraftTo(dateStr);
    }
  };

  const rangeStart = useMemo(() => {
    if (!draftFrom) return '';
    if (draftTo) return draftFrom <= draftTo ? draftFrom : draftTo;
    if (hoveredDate) return draftFrom <= hoveredDate ? draftFrom : hoveredDate;
    return draftFrom;
  }, [draftFrom, draftTo, hoveredDate]);

  const rangeEnd = useMemo(() => {
    if (!draftFrom) return '';
    if (draftTo) return draftFrom <= draftTo ? draftTo : draftFrom;
    if (hoveredDate) return draftFrom <= hoveredDate ? hoveredDate : draftFrom;
    return draftFrom;
  }, [draftFrom, draftTo, hoveredDate]);

  const selectingEnd = Boolean(draftFrom && !draftTo);
  const canApply = Boolean(draftFrom);

  const dayCount = useMemo(() => {
    const start = parseDateInput(draftFrom);
    const end = parseDateInput(draftTo || draftFrom);
    if (!start || !end) return 0;
    const diff = Math.abs(Math.round((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)));
    return diff + 1;
  }, [draftFrom, draftTo]);

  if (!open) return null;

  const handleApply = () => {
    if (!draftFrom) return;
    const finalTo = draftTo || draftFrom;
    onApply(draftFrom <= finalTo ? draftFrom : finalTo, draftFrom <= finalTo ? finalTo : draftFrom);
    onClose();
  };

  const handleReset = () => {
    setDraftFrom('');
    setDraftTo('');
    setHoveredDate('');
    onReset();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-label="Pilih rentang tanggal"
      className="absolute right-0 top-full mt-2 z-40 w-[280px] sm:w-[292px] max-w-[calc(100vw-32px)] rounded-2xl bg-white border border-[#102120]/12 shadow-xl p-3 space-y-2"
    >
      {/* Month navigation */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={goPrevMonth}
          aria-label="Bulan sebelumnya"
          className="h-[36px] w-[36px] rounded-xl bg-[#f2f6f5] border border-[#102120]/8 flex items-center justify-center text-[#102120] hover:bg-[#e5eeec] transition-colors shrink-0"
        >
          <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
        </button>
        <div className="text-xs font-semibold text-[#102120] tabular-nums">
          {MONTH_NAMES_ID[viewMonth]} {viewYear}
        </div>
        <button
          type="button"
          onClick={goNextMonth}
          aria-label="Bulan berikutnya"
          className="h-[36px] w-[36px] rounded-xl bg-[#f2f6f5] border border-[#102120]/8 flex items-center justify-center text-[#102120] hover:bg-[#e5eeec] transition-colors shrink-0"
        >
          <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>

      {/* Compact start → end indicator */}
      <div className="inset-surface rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11px] tabular-nums">
        <span
          className={`truncate font-medium ${
            !draftFrom || (draftFrom && draftTo) ? 'text-[#0F766E]' : 'text-[#102120]'
          }`}
        >
          {draftFrom ? formatCompactId(draftFrom) : 'Awal'}
        </span>
        <span className="text-[#7c908d] shrink-0">s/d</span>
        <span
          className={`truncate font-medium ${
            selectingEnd ? 'text-[#0F766E]' : draftTo ? 'text-[#102120]' : 'text-[#7c908d]'
          }`}
        >
          {draftTo ? formatCompactId(draftTo) : selectingEnd ? 'Pilih akhir' : 'Akhir'}
        </span>
      </div>

      {/* Weekday header + compact calendar grid */}
      <div className="space-y-1">
        <div className="grid grid-cols-7 text-center">
          {WEEKDAY_LABELS_ID.map((w) => (
            <div key={w} className="text-[10px] font-medium text-[#556b68] py-1">
              {w}
            </div>
          ))}
        </div>

        <div
          className="grid grid-cols-7 gap-y-1"
          onMouseLeave={() => setHoveredDate('')}
        >
          {cells.map((cell) => {
            const isStart = rangeStart !== '' && cell.dateStr === rangeStart;
            const isEnd = rangeEnd !== '' && cell.dateStr === rangeEnd;
            const isSingle = isStart && isEnd;
            const inRange =
              rangeStart !== '' &&
              rangeEnd !== '' &&
              cell.dateStr > rangeStart &&
              cell.dateStr < rangeEnd;
            const isToday = cell.dateStr === todayStr;
            const isPreviewEnd = selectingEnd && hoveredDate !== '' && (isStart || isEnd);

            let bandCls = '';
            if (inRange) {
              bandCls = 'bg-[#0F766E]/12';
            } else if (isStart && !isSingle) {
              bandCls = 'bg-[#0F766E]/12 rounded-l-lg';
            } else if (isEnd && !isSingle) {
              bandCls = 'bg-[#0F766E]/12 rounded-r-lg';
            }

            let btnCls = 'text-[#102120] hover:bg-[#f2f6f5] rounded-lg';
            if (!cell.inMonth) {
              btnCls = 'text-[#7c908d] hover:bg-[#f2f6f5]/80 rounded-lg';
            }
            if (isStart || isEnd) {
              btnCls =
                isPreviewEnd && cell.dateStr !== draftFrom
                  ? 'bg-[#0F766E]/80 text-white rounded-lg'
                  : 'bg-[#0F766E] text-white rounded-lg font-semibold shadow-xs';
            } else if (inRange) {
              btnCls = 'text-[#0F766E] font-medium rounded-lg hover:bg-[#0F766E]/15';
            } else if (isToday) {
              btnCls = 'text-[#0F766E] font-semibold ring-1 ring-[#0F766E]/40 rounded-lg hover:bg-[#f2f6f5]';
            }

            return (
              <div key={cell.dateStr} className={`flex items-center justify-center ${bandCls}`}>
                <button
                  type="button"
                  onClick={() => handlePickDay(cell.dateStr)}
                  onMouseEnter={() => {
                    if (selectingEnd) setHoveredDate(cell.dateStr);
                  }}
                  className={`w-full h-[36px] flex items-center justify-center text-xs tabular-nums transition-colors ${btnCls}`}
                  aria-label={formatCompactId(cell.dateStr)}
                  aria-pressed={isStart || isEnd}
                >
                  {cell.day}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Footer actions */}
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={handleReset}
          className="h-[36px] px-3 rounded-xl border border-[#102120]/12 bg-white text-[#102120] text-xs font-medium inline-flex items-center justify-center gap-1 hover:bg-[#f2f6f5] transition-colors shrink-0"
        >
          <RotateCcw className="w-3 h-3" strokeWidth={1.75} />
          <span>Reset</span>
        </button>
        <button
          type="button"
          onClick={handleApply}
          disabled={!canApply}
          className="h-[36px] flex-1 px-3 rounded-xl bg-[#0F766E] text-white text-xs font-semibold inline-flex items-center justify-center hover:bg-[#0d655e] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
        >
          {dayCount > 0 ? `Terapkan (${dayCount} hr)` : 'Terapkan'}
        </button>
      </div>
    </div>
  );
};
