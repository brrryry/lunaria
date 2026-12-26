/**
 * Single owner for Service Worker registration, update handshake, and PWA platform detection.
 */

export interface PlatformInfo {
  isIos: boolean;
  isSafari: boolean;
  isIosSafari: boolean;
  isStandalone: boolean;
  isSecureContext: boolean;
}

export function detectPlatform(): PlatformInfo {
  if (typeof window === 'undefined') {
    return {
      isIos: false,
      isSafari: false,
      isIosSafari: false,
      isStandalone: false,
      isSecureContext: false,
    };
  }

  const ua = window.navigator.userAgent || '';
  const isIpadOs =
    window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1;
  const isIos =
    (/iPad|iPhone|iPod/.test(ua) || isIpadOs) && !(window as any).MSStream;
  const isSafari = /^((?!chrome|android|crios|fxios|edgios).)*safari/i.test(ua);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    Boolean((window.navigator as any).standalone);

  return {
    isIos,
    isSafari,
    isIosSafari: isIos && isSafari,
    isStandalone,
    isSecureContext: Boolean(window.isSecureContext),
  };
}

let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve(null);
  }
  if (!registrationPromise) {
    registrationPromise = navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .catch((err) => {
        console.warn('Service worker registration skipped:', err);
        return null;
      });
  }
  return registrationPromise;
}

export function onUpdateAvailable(
  callback: (registration: ServiceWorkerRegistration) => void,
): () => void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }

  let active = true;
  let trackedReg: ServiceWorkerRegistration | null = null;

  const notifyIfWaiting = (reg: ServiceWorkerRegistration) => {
    if (active && reg.waiting && navigator.serviceWorker.controller) {
      callback(reg);
    }
  };

  const handleUpdateFound = () => {
    if (!trackedReg) return;
    const installing = trackedReg.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && navigator.serviceWorker.controller && trackedReg) {
        notifyIfWaiting(trackedReg);
      }
    });
  };

  registerServiceWorker().then((reg) => {
    if (!reg || !active) return;
    trackedReg = reg;
    notifyIfWaiting(reg);
    reg.addEventListener('updatefound', handleUpdateFound);
  });

  return () => {
    active = false;
    if (trackedReg) {
      trackedReg.removeEventListener('updatefound', handleUpdateFound);
    }
  };
}

export function applyUpdate(registration?: ServiceWorkerRegistration | null): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  let reloaded = false;
  navigator.serviceWorker.addEventListener(
    'controllerchange',
    () => {
      if (!reloaded) {
        reloaded = true;
        window.location.reload();
      }
    },
    { once: true },
  );

  if (registration?.waiting) {
    registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  } else {
    navigator.serviceWorker.ready.then((reg) => {
      if (reg.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
    });
  }
}
