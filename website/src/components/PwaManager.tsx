'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Download, Share, WifiOff, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'lunaria_pwa_install_dismissed';

export function PwaManager() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [dismissed, setDismissed] = useState(true);
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // 1. Register Service Worker globally for PWA installability & Web Push
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .catch((err) => console.warn('Service worker registration skipped:', err));
    }

    // 2. Detect standalone installed mode & prior dismissal
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as any).standalone);
    setIsStandalone(standalone);
    setDismissed(localStorage.getItem(DISMISS_KEY) === 'true');

    // 3. Detect iOS Safari (no beforeinstallprompt event)
    const ua = window.navigator.userAgent;
    const isIos = /iPad|iPhone|iPod/.test(ua) && !(window as any).MSStream;
    const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(ua);
    if (isIos && isSafari && !standalone) {
      setShowIosGuide(true);
    }

    // 4. Capture Chromium/Edge/Android install prompt
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };

    // 5. Track online/offline status
    setIsOffline(!navigator.onLine);
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handleInstallClick = useCallback(async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  }, [deferredPrompt]);

  const handleDismiss = useCallback(() => {
    setDismissed(true);
    if (typeof window !== 'undefined') {
      localStorage.setItem(DISMISS_KEY, 'true');
    }
  }, []);

  const showInstallBanner =
    !isStandalone && !dismissed && (Boolean(deferredPrompt) || showIosGuide);

  return (
    <>
      {isOffline && (
        <div
          role="status"
          className="fixed bottom-4 left-4 z-50 flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500/95 text-slate-950 text-xs font-semibold shadow-lg backdrop-blur-md"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Offline — waiting to reconnect to Lunaria server</span>
        </div>
      )}

      {showInstallBanner && (
        <div
          role="dialog"
          aria-label="Install Lunaria App"
          className="fixed bottom-4 right-4 z-50 max-w-xs w-[calc(100vw-2rem)] rounded-2xl bg-white/95 dark:bg-[#0e121b]/95 border border-slate-200 dark:border-slate-800 shadow-2xl backdrop-blur-xl p-4 space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <img
                src="/icons/icon-192.png"
                alt="Lunaria"
                className="w-9 h-9 rounded-xl border border-purple-500/20 bg-purple-500/10 p-1 shrink-0"
              />
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  Install Lunaria
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Launch full-screen with push alerts
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Dismiss install prompt"
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {deferredPrompt ? (
            <button
              type="button"
              onClick={handleInstallClick}
              className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Install App</span>
            </button>
          ) : (
            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed flex items-start gap-1.5 bg-slate-100 dark:bg-slate-900/80 rounded-xl p-2.5">
              <Share className="w-3.5 h-3.5 text-indigo-500 shrink-0 mt-0.5" />
              <span>
                Tap <strong>Share</strong> in Safari, then choose{' '}
                <strong>Add to Home Screen</strong>.
              </span>
            </p>
          )}
        </div>
      )}
    </>
  );
}
