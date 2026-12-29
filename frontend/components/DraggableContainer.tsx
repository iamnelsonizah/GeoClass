'use client';

import { useState, useRef, useEffect } from 'react';

export interface DraggableContainerProps {
  children: React.ReactNode;
  /** `y` may be a CSS length, e.g. 'var(--map-top)', until the user drags the box. */
  defaultPosition?: { x: number; y: number | string; right?: boolean; bottom?: boolean };
  centerHorizontally?: boolean;
  className?: string;
  zIndex?: number;
}

export function DraggableContainer({
  children,
  defaultPosition = { x: 16, y: 16 },
  centerHorizontally = false,
  className = '',
  zIndex = 1000,
}: DraggableContainerProps) {
  const [position, setPosition] = useState({
    x: defaultPosition.x,
    y: typeof defaultPosition.y === 'number' ? defaultPosition.y : 0,
  });
  const [hasDragged, setHasDragged] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  // Keep a dragged box inside the map when panels open or the window shrinks.
  useEffect(() => {
    const box = containerRef.current;
    const parent = box?.parentElement;
    if (!hasDragged || !box || !parent) return;
    const ro = new ResizeObserver(() => {
      setPosition((pos) => {
        const x = Math.max(8, Math.min(pos.x, parent.clientWidth - box.offsetWidth - 8));
        const y = Math.max(8, Math.min(pos.y, parent.clientHeight - box.offsetHeight - 8));
        return x === pos.x && y === pos.y ? pos : { x, y };
      });
    });
    ro.observe(parent);
    return () => ro.disconnect();
  }, [hasDragged]);

  const dragStartRef = useRef<{ mouseX: number; mouseY: number; posX: number; posY: number } | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const target = e.target as HTMLElement;
    if (
      target.tagName === 'BUTTON' ||
      target.tagName === 'INPUT' ||
      target.tagName === 'SELECT' ||
      target.closest('button') ||
      target.closest('input') ||
      target.closest('select')
    ) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    const container = containerRef.current;
    const parent = container?.parentElement;
    if (!container || !parent) return;

    const parentRect = parent.getBoundingClientRect();
    const rect = container.getBoundingClientRect();

    let currentX = rect.left - parentRect.left;
    let currentY = rect.top - parentRect.top;

    setHasDragged(true);
    setPosition({ x: currentX, y: currentY });

    dragStartRef.current = {
      mouseX: e.clientX,
      mouseY: e.clientY,
      posX: currentX,
      posY: currentY,
    };

    target.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current || !containerRef.current) return;

    const deltaX = e.clientX - dragStartRef.current.mouseX;
    const deltaY = e.clientY - dragStartRef.current.mouseY;

    let newX = dragStartRef.current.posX + deltaX;
    let newY = dragStartRef.current.posY + deltaY;

    const parent = containerRef.current.parentElement;
    if (parent) {
      const parentRect = parent.getBoundingClientRect();
      const rect = containerRef.current.getBoundingClientRect();

      const maxX = Math.max(8, parentRect.width - rect.width - 8);
      const maxY = Math.max(8, parentRect.height - rect.height - 8);
      newX = Math.max(8, Math.min(maxX, newX));
      newY = Math.max(8, Math.min(maxY, newY));
    }

    setPosition({ x: newX, y: newY });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const target = e.target as HTMLElement;
    try {
      target.releasePointerCapture(e.pointerId);
    } catch (err) {}
    dragStartRef.current = null;
  };

  const style: React.CSSProperties = {
    position: 'absolute',
    zIndex,
    cursor: dragStartRef.current ? 'grabbing' : 'grab',
    touchAction: 'none',
  };

  if (!hasDragged) {
    if (defaultPosition.bottom) {
      style.bottom = defaultPosition.y;
    } else {
      style.top = defaultPosition.y;
    }

    if (defaultPosition.right) {
      style.right = `${defaultPosition.x}px`;
    } else if (centerHorizontally) {
      style.left = '50%';
      style.transform = 'translateX(-50%)';
    } else {
      style.left = `${defaultPosition.x}px`;
    }
  } else {
    style.left = `${position.x}px`;
    style.top = `${position.y}px`;
    style.transform = 'none';
  }

  return (
    <div
      ref={containerRef}
      style={style}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      className={`select-none ${className}`}
    >
      {children}
    </div>
  );
}
