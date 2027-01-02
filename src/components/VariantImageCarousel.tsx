import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Package } from 'lucide-react';

export interface VariantSlideItem {
  id: string;
  name: string;
  imageUrl?: string;
  available?: boolean;
}

export interface ResolvedVariantSlide {
  key: string;
  url: string;
  label?: string;
  variantId?: string;
}

export function buildVariantSlides(
  parentImageUrl: string | undefined,
  variants: VariantSlideItem[] | undefined
): ResolvedVariantSlide[] {
  const variantSlides: ResolvedVariantSlide[] = [];
  if (Array.isArray(variants) && variants.length > 0) {
    for (const v of variants) {
      const url = (v.imageUrl || '').trim();
      if (url) {
        variantSlides.push({
          key: `var-${v.id}`,
          url,
          label: v.name,
          variantId: v.id,
        });
      }
    }
  }
  if (variantSlides.length > 0) {
    return variantSlides;
  }
  const parentUrl = (parentImageUrl || '').trim();
  if (parentUrl) {
    return [{ key: 'parent', url: parentUrl }];
  }
  return [];
}

function hashSeed(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h * 31 + str.charCodeAt(i)) % 1000;
  }
  return h;
}

export const VariantImageCarousel: React.FC<{
  seedId: string;
  alt: string;
  parentImageUrl?: string;
  variants?: VariantSlideItem[];
  dimmed?: boolean;
  showOutOfStock?: boolean;
  className?: string;
  autoIntervalMs?: number;
  onActiveVariantChange?: (variantId: string | undefined) => void;
}> = ({
  seedId,
  alt,
  parentImageUrl,
  variants,
  dimmed = false,
  showOutOfStock = false,
  className = '',
  autoIntervalMs = 3600,
  onActiveVariantChange,
}) => {
  const slides = useMemo(
    () => buildVariantSlides(parentImageUrl, variants),
    [parentImageUrl, variants]
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const pauseUntilRef = useRef(0);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const swipedRef = useRef(false);

  useEffect(() => {
    if (activeIndex >= slides.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, slides.length]);

  const currentSlide = slides[activeIndex] ?? slides[0];

  useEffect(() => {
    onActiveVariantChange?.(currentSlide?.variantId);
  }, [currentSlide?.variantId, onActiveVariantChange]);

  useEffect(() => {
    if (slides.length <= 1 || hovered) return;
    const jitter = (hashSeed(seedId) % 5) * 350;
    let timerId: number | undefined;

    const scheduleNext = (delay: number) => {
      timerId = window.setTimeout(() => {
        const now = Date.now();
        if (now < pauseUntilRef.current) {
          scheduleNext(pauseUntilRef.current - now + 200);
          return;
        }
        setActiveIndex((prev) => (prev + 1) % slides.length);
        scheduleNext(autoIntervalMs);
      }, delay);
    };

    scheduleNext(autoIntervalMs + jitter);
    return () => {
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [slides.length, hovered, autoIntervalMs, seedId]);

  const pauseAutoSlide = () => {
    pauseUntilRef.current = Date.now() + 8000;
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (slides.length <= 1) return;
    const t = e.touches[0];
    if (!t) return;
    touchStartXRef.current = t.clientX;
    touchStartYRef.current = t.clientY;
    swipedRef.current = false;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (slides.length <= 1 || touchStartXRef.current === null || touchStartYRef.current === null) {
      return;
    }
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - touchStartXRef.current;
    const dy = t.clientY - touchStartYRef.current;
    touchStartXRef.current = null;
    touchStartYRef.current = null;

    if (Math.abs(dx) >= 32 && Math.abs(dx) > Math.abs(dy)) {
      swipedRef.current = true;
      pauseAutoSlide();
      setActiveIndex((prev) =>
        dx < 0 ? (prev + 1) % slides.length : (prev - 1 + slides.length) % slides.length
      );
    }
  };

  const handleClickCapture = (e: React.MouseEvent) => {
    if (swipedRef.current) {
      swipedRef.current = false;
      e.stopPropagation();
      e.preventDefault();
    }
  };

  return (
    <div
      className={`relative w-full aspect-square rounded-xl overflow-hidden bg-[#eef3f2] border border-[#102120]/8 flex items-center justify-center select-none ${className}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onClickCapture={handleClickCapture}
    >
      {currentSlide ? (
        <img
          key={currentSlide.key}
          src={currentSlide.url}
          alt={currentSlide.label ? `${alt} - ${currentSlide.label}` : alt}
          loading="lazy"
          draggable={false}
          className={`w-full h-full object-cover transition-opacity duration-300 ${
            dimmed ? 'opacity-60 grayscale' : ''
          }`}
        />
      ) : (
        <Package className="w-8 h-8 text-[#556b68]/60" strokeWidth={1.5} />
      )}

      {slides.length > 1 && (
        <>
          {currentSlide?.label && (
            <div
              className={`absolute left-2 ${
                showOutOfStock ? 'bottom-8' : 'bottom-2'
              } max-w-[65%] px-2 py-1 rounded-lg bg-[#102120]/70 text-white text-[11px] font-medium truncate pointer-events-none`}
            >
              {currentSlide.label}
            </div>
          )}
          <div
            className={`absolute right-2 ${
              showOutOfStock ? 'bottom-8' : 'bottom-2'
            } flex items-center gap-1 px-2 py-1 rounded-lg bg-[#102120]/45`}
          >
            {slides.map((slide, idx) => (
              <button
                key={slide.key}
                type="button"
                aria-label={`Lihat gambar ${slide.label || idx + 1}`}
                onClick={(e) => {
                  e.stopPropagation();
                  pauseAutoSlide();
                  setActiveIndex(idx);
                }}
                className={`h-2 rounded-full transition-all ${
                  idx === activeIndex ? 'w-4 bg-white' : 'w-2 bg-white/60 hover:bg-white/90'
                }`}
              />
            ))}
          </div>
        </>
      )}

      {showOutOfStock && (
        <div className="absolute inset-x-0 bottom-0 bg-[#102120]/80 text-white text-[11px] font-semibold text-center py-1">
          Habis
        </div>
      )}
    </div>
  );
};
