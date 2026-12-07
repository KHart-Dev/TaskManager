import { useEffect, useRef, type ReactNode } from 'react';

interface Props {
  width: number;
  collapsed: boolean;
  drawerOpen: boolean;
  onResize: (width: number) => void;
  onToggleCollapsed: () => void;
  onCloseDrawer: () => void;
  children: ReactNode;
}

const MIN = 160;
const MAX = 420;
export const clampSidebarWidth = (w: number) =>
  Math.max(MIN, Math.min(MAX, Math.round(w)));

/**
 * サイドバーの外枠。右端ドラッグ／矢印キーで幅調整（永続化は呼び出し側）、
 * 折りたたみボタン、モバイルではドロワー表示（自動で隠れる）に対応する。
 */
export default function SidebarFrame({
  width, collapsed, drawerOpen, onResize, onToggleCollapsed, onCloseDrawer, children,
}: Props) {
  const finishResize = useRef<(() => void) | null>(null);
  useEffect(() => () => finishResize.current?.(), []);

  const className = [
    'sidebar-frame',
    collapsed ? 'collapsed' : '',
    drawerOpen ? 'drawer-open' : '',
  ].filter(Boolean).join(' ');

  return (
    <>
      {drawerOpen && (
        <button className="sidebar-backdrop" aria-label="メニューを閉じる" onClick={onCloseDrawer} />
      )}
      <div className={className} style={{ width: collapsed ? undefined : width }}>
        {!collapsed && children}
        <button
          className="sidebar-toggle"
          onClick={onToggleCollapsed}
          title={collapsed ? 'サイドバーを開く' : 'サイドバーを隠す'}
          aria-label={collapsed ? 'サイドバーを開く' : 'サイドバーを隠す'}
          aria-expanded={!collapsed}
        >
          {collapsed ? '›' : '‹'}
        </button>
        {!collapsed && (
          <div
            className="sidebar-resizer"
            role="separator"
            tabIndex={0}
            aria-label="サイドバーの幅を調整"
            aria-orientation="vertical"
            aria-valuemin={MIN}
            aria-valuemax={MAX}
            aria-valuenow={width}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
              event.preventDefault();
              const { pointerId, clientX } = event;
              const handle = event.currentTarget;
              finishResize.current?.();
              const move = (next: PointerEvent) => {
                if (next.pointerId === pointerId) {
                  onResize(clampSidebarWidth(width + next.clientX - clientX));
                }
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
              const sizes: Record<string, number> = {
                ArrowRight: width + 16, ArrowLeft: width - 16, Home: MIN, End: MAX,
              };
              const next = sizes[event.key];
              if (typeof next !== 'number') return;
              event.preventDefault();
              onResize(clampSidebarWidth(next));
            }}
            onDoubleClick={() => onResize(220)}
          />
        )}
      </div>
    </>
  );
}
