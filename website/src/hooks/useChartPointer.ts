'use client';

import React, { useCallback } from 'react';

export interface ChartPointerOptions {
  /** Total number of data points along the X axis. */
  pointCount: number;
  /** Callback receiving the hovered/scrubbed point index, or null on leave. */
  onIndexChange: (index: number | null) => void;
}

/**
 * Unified mouse + touch scrubbing handler for SVG charts.
 * Preserves vertical page scrolling via `touchAction: 'pan-y'`.
 */
export function useChartPointer({ pointCount, onIndexChange }: ChartPointerOptions) {
  const computeIndexFromClientX = useCallback(
    (clientX: number, rect: DOMRect) => {
      if (pointCount <= 0 || rect.width <= 0) return null;
      if (pointCount === 1) return 0;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return Math.round(ratio * (pointCount - 1));
    },
    [pointCount],
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement | SVGSVGElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const idx = computeIndexFromClientX(e.clientX, rect);
      if (idx !== null) onIndexChange(idx);
    },
    [computeIndexFromClientX, onIndexChange],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement | SVGSVGElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const idx = computeIndexFromClientX(e.clientX, rect);
      if (idx !== null) onIndexChange(idx);
    },
    [computeIndexFromClientX, onIndexChange],
  );

  const onPointerLeave = useCallback(() => {
    onIndexChange(null);
  }, [onIndexChange]);

  const onTouchStart = useCallback(
    (e: React.TouchEvent<HTMLElement | SVGSVGElement>) => {
      const touch = e.touches[0];
      if (!touch) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const idx = computeIndexFromClientX(touch.clientX, rect);
      if (idx !== null) onIndexChange(idx);
    },
    [computeIndexFromClientX, onIndexChange],
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent<HTMLElement | SVGSVGElement>) => {
      const touch = e.touches[0];
      if (!touch) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const idx = computeIndexFromClientX(touch.clientX, rect);
      if (idx !== null) onIndexChange(idx);
    },
    [computeIndexFromClientX, onIndexChange],
  );

  return {
    pointerHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerLeave,
      onTouchStart,
      onTouchMove,
    },
    touchStyle: { touchAction: 'pan-y' } as React.CSSProperties,
  };
}
