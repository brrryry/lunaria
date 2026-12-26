'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Download, RefreshCw, Share, WifiOff, X } from 'lucide-react';
import {
  applyUpdate,
  detectPlatform,
  onUpdateAvailable,
  registerServiceWorker,
} from '@/lib/pwa';
import {
  DEVICE_STORAGE_KEYS,
  readRawStorage,
  removeStorage,
  writeRawStorage,
} from '@/lib/storage';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;

function isInstallDismissed(): boolean {
  // Migrate legacy permanent flag to a fresh cooldown
  if (readRawStorage(DEVICE_STORAGE_KEYS.legacyPwaInstallDismissed) === 'true') {
    removeStorage(DEVICE_STORAGE_KEYS.legacyPwaInstallDismissed);
    writeRawStorage(DEVICE_STORAGE_KEYS.pwaInstallDismissedAt, String(Date.now()));
    return true;
  }

  const raw = readRawStorage(DEVICE_STORAGE_KEYS.pwaInstallDismissedAt);
  if (!raw) return false;
  const ts = Number(raw);
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts < DISMISS_COOLDOWN_MS;
}

export function PwaManager() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [dismissed, setDismissed] = useState(true);
  const [isOffline, setIsOffline] = useState(false);
  const [waitingReg, setWaitingReg] = useState<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    void registerServiceWorker();
    const unsubUpdate = onUpdateAvailable((reg) => {
      setWaitingReg(reg);
    });

    const platform = detectPlatform();
    setIsStandalone(platform.isStandalone);
    setDismissed(isInstallDismissed());

    if (platform.isIosSafari && !platform.isStandalone) {
      setShowIosGuide(true);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };

    setIsOffline(!navigator.onLine);
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'LUNARIA_NAVIGATE' && typeof event.data.hash === 'string') {
        window.location.hash = event.data.hash;
      }
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    navigator.serviceWorker?.addEventListener('message', handleSwMessage);

    return () => {
      unsubUpdate();
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      navigator.serviceWorker?.removeEventListener('message', handleSwMessage);
    };
  }, []);

  const handleInstallClick = useCallback(async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    // BeforeInstallPromptEvent can only be invoked once regardless of outcome
    setDeferredPrompt(null);
  }, [deferredPrompt]);

  const handleDismiss = useCallback(() => {
    setDismissed(true);
    writeRawStorage(DEVICE_STORAGE_KEYS.pwaInstallDismissedAt, String(Date.now()));
  }, []);

  const showInstallBanner =
    !isStandalone && !dismissed && (Boolean(deferredPrompt) || showIosGuide);

  if (!isOffline && !waitingReg && !showInstallBanner) {
    return null;
  }

  return (
    <div
      className="fixed bottom-0 right-0 left-0 sm:left-auto z-50 flex flex-col items-stretch sm:items-end gap-2.5 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pointer-events-none"
    >
      {isOffline && (
        <div
          role="status"
          className="pointer-events-auto flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-amber-500/95 text-slate-950 text-xs font-semibold shadow-lg backdrop-blur-md sm:max-w-sm"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Offline — waiting to reconnect to Lunaria server</span>
        </div>
      )}

      {waitingReg && (
        <div
          role="status"
          className="pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-white/95 dark:bg-[#0e121b]/95 border border-indigo-500/30 shadow-2xl backdrop-blur-xl sm:max-w-xs w-full"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <RefreshCw className="w-4 h-4 text-indigo-500 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                Update Available
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Reload to get the latest version
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => applyUpdate(waitingReg)}
            className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 transition-colors cursor-pointer"
          >
            Reload
          </button>
        </div>
      )}

      {showInstallBanner && (
        <div
          role="dialog"
          aria-label="Install Lunaria App"
          className="pointer-events-auto sm:max-w-xs w-full rounded-2xl bg-white/95 dark:bg-[#0e121b]/95 border border-slate-200 dark:border-slate-800 shadow-2xl backdrop-blur-xl p-4 space-y-3"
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
              className="p-2 -m-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {deferredPrompt ? (
            <button
              type="button"
              onClick={handleInstallClick}
              className="w-full flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 transition-colors cursor-pointer"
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
    </div>
  );
}
