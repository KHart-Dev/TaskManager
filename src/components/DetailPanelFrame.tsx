import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import type { Language } from '../types';

interface Props {
  lang: Language;
  preferredWidth: number;
  onResize: (width: number) => void;
  children: ReactNode;
}

export default function DetailPanelFrame({ lang, preferredWidth, onResize, children }: Props) {
  const [viewport, setViewport] = useState(() => window.innerWidth);
  const finishResize = useRef<(() => void) | null>(null);
  useEffect(() => {
    const resize = () => setViewport(window.innerWidth);
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('resize', resize);
      finishResize.current?.();
    };
  }, []);

  const max = Math.min(800, Math.floor(viewport * 0.65));
  const min = Math.min(280, max);
  const clamp = (width: number) => Math.max(min, Math.min(max, Math.round(width)));
  const width = clamp(preferredWidth);

  return (
    <div className="detail-frame" style={{ width }}>
      <div className="detail-resizer" role="separator" tabIndex={0}
        aria-label={t(lang, 'resizeTaskDetail')} aria-orientation="vertical"
        aria-valuemin={min} aria-valuemax={max} aria-valuenow={width}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          event.preventDefault();
          const { pointerId, clientX } = event;
          const handle = event.currentTarget;
          finishResize.current?.();
          const move = (next: PointerEvent) => {
            if (next.pointerId === pointerId) onResize(clamp(width + clientX - next.clientX));
          };
          const end = (next: PointerEvent) => {
            if (next.pointerId === pointerId) stop();
          };
          const stop = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', end);
            window.removeEventListener('pointercancel', end);
            window.removeEventListener('blur', stop);
            finishResize.current = null;
            if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
          };
          finishResize.current = stop;
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', end);
          window.addEventListener('pointercancel', end);
          window.addEventListener('blur', stop);
          handle.focus();
          handle.setPointerCapture(pointerId);
        }}
        onKeyDown={(event) => {
          const sizes: Record<string, number> = { ArrowLeft: width + 16, ArrowRight: width - 16, Home: min, End: max };
          const next = sizes[event.key];
          if (typeof next !== 'number') return;
          event.preventDefault();
          onResize(clamp(next));
        }}
      />
      {children}
    </div>
  );
}
