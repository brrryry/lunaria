'use client';

import { useState, useEffect, useCallback } from 'react';
import { ApiError, apiFetch } from '@/lib/apiClient';
import { detectPlatform } from '@/lib/pwa';

export type WebPushUnsupportedReason =
  | 'insecure-context'
  | 'ios-requires-install'
  | 'browser-unsupported'
  | null;

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, '+')
    .replace(/_/g, '/');

  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function useWebPush() {
  const [isSupported, setIsSupported] = useState(false);
  const [unsupportedReason, setUnsupportedReason] =
    useState<WebPushUnsupportedReason>(null);
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const platform = detectPlatform();
    if (!platform.isSecureContext) {
      setUnsupportedReason('insecure-context');
      return;
    }

    if (platform.isIos && !platform.isStandalone) {
      setUnsupportedReason('ios-requires-install');
      return;
    }

    if (
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      !('Notification' in window)
    ) {
      setUnsupportedReason('browser-unsupported');
      return;
    }

    setIsSupported(true);
    setUnsupportedReason(null);
    setPermission(Notification.permission);

    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => {
        if (sub) {
          setIsSubscribed(true);
        }
      })
      .catch((err) => {
        console.warn('Service Worker readiness note:', err);
      });
  }, []);

  const subscribeToPush = useCallback(async () => {
    if (!isSupported) {
      setErrorMessage('Push notifications are not supported in this browser.');
      return false;
    }

    setLoading(true);
    setErrorMessage(null);
    let createdSubscription: PushSubscription | null = null;

    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);

      if (perm !== 'granted') {
        setErrorMessage('Notification permission was not granted.');
        return false;
      }

      const keyData = await apiFetch<{ publicKey?: string }>(
        '/notifications/push/vapid-public-key',
      );
      const vapidPublicKey = keyData?.publicKey;

      if (!vapidPublicKey) {
        throw new Error('Server VAPID public key is not configured');
      }

      const registration = await navigator.serviceWorker.ready;
      const convertedVapidKey = urlBase64ToUint8Array(vapidPublicKey);

      createdSubscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: convertedVapidKey,
      });

      const subJson = createdSubscription.toJSON();

      await apiFetch('/notifications/push/subscribe', {
        method: 'POST',
        body: {
          platform: 'web',
          token: createdSubscription.endpoint,
          endpoint: createdSubscription.endpoint,
          keys: subJson.keys,
          userAgent: navigator.userAgent,
        },
      });

      setIsSubscribed(true);
      return true;
    } catch (err: unknown) {
      // Roll back orphaned browser subscription if backend registration failed
      if (createdSubscription) {
        await createdSubscription.unsubscribe().catch(() => {});
      }
      const message =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to subscribe to push notifications';
      console.error('Error subscribing to push:', err);
      setErrorMessage(message);
      return false;
    } finally {
      setLoading(false);
    }
  }, [isSupported]);

  const unsubscribeFromPush = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);

    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();

      if (subscription) {
        await apiFetch('/notifications/push/unsubscribe', {
          method: 'POST',
          body: { token: subscription.endpoint },
        });
        await subscription.unsubscribe();
      }

      setIsSubscribed(false);
      return true;
    } catch (err: unknown) {
      const message =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Failed to unsubscribe from push notifications';
      console.error('Error unsubscribing from push:', err);
      setErrorMessage(message);
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    isSupported,
    unsupportedReason,
    permission,
    isSubscribed,
    loading,
    errorMessage,
    subscribeToPush,
    unsubscribeFromPush,
  };
}
