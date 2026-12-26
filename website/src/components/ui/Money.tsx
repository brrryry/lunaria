'use client';

import React from 'react';
import { usePreferences } from '@/context/PreferencesContext';

export interface MoneyProps {
  amount: number;
  showSign?: boolean;
  className?: string;
  as?: 'span' | 'div' | 'p';
  maskable?: boolean;
}

export function Money({
  amount,
  showSign = false,
  className = '',
  as: Component = 'span',
  maskable = true,
}: MoneyProps) {
  const { formatMoney } = usePreferences();
  const privacyClass = maskable ? 'privacy-amount' : '';
  const combined = `${privacyClass} ${className}`.trim();

  return (
    <Component className={combined || undefined}>
      {formatMoney(amount, { showSign })}
    </Component>
  );
}
