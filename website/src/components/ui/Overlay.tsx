'use client';

import React, { useEffect, useRef } from 'react';

export interface OverlayProps {
  open: boolean;
  onClose: () => void;
  titleId?: string;
  ariaLabel?: string;
  variant?: 'modal' | 'drawer-right' | 'drawer-left';
  maxWidthClass?: string;
  closeOnBackdrop?: boolean;
  panelClassName?: string;
  backdropClassName?: string;
  zIndexClass?: string;
  children: React.ReactNode;
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && el.offsetParent !== null,
  );
}

export function Overlay({
  open,
  onClose,
  titleId,
  ariaLabel,
  variant = 'modal',
  maxWidthClass = 'max-w-md',
  closeOnBackdrop = true,
  panelClassName = '',
  backdropClassName = '',
  zIndexClass = 'z-50',
  children,
}: OverlayProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;

    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Focus the panel or first focusable descendant on open
    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const active = document.activeElement as HTMLElement | null;
      if (active && panel.contains(active)) return;
      const focusables = getFocusableElements(panel);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        panel.focus();
      }
    }, 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key === 'Tab') {
        const panel = panelRef.current;
        if (!panel) return;
        const focusables = getFocusableElements(panel);
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!active || active === first || !panel.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (!active || active === last || !panel.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  const containerLayout =
    variant === 'drawer-right'
      ? 'justify-end items-stretch'
      : variant === 'drawer-left'
        ? 'justify-start items-stretch'
        : 'justify-center items-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))]';

  const panelBase =
    variant === 'modal'
      ? `relative w-full ${maxWidthClass} max-h-[90dvh] overflow-y-auto`
      : `relative h-full w-full ${maxWidthClass} pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]`;

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} flex ${containerLayout}`}
      role="presentation"
    >
      <div
        aria-hidden="true"
        onClick={closeOnBackdrop ? onClose : undefined}
        className={`fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity ${backdropClassName}`}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-label={ariaLabel}
        tabIndex={-1}
        className={`relative z-10 outline-none ${panelBase} ${panelClassName}`}
      >
        {children}
      </div>
    </div>
  );
}
