'use client';

import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const APP_BUILD_ID = process.env.NEXT_PUBLIC_APP_BUILD_ID || 'v2';

export function PwaUpdater() {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [updating, setUpdating] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosInstall, setShowIosInstall] = useState(false);
  const [dismissedInstall, setDismissedInstall] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true;

    const ua = window.navigator.userAgent || '';
    const isIos = /iphone|ipad|ipod/i.test(ua) && !(window as any).MSStream;
    if (isIos && !isStandalone) {
      setShowIosInstall(true);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      if (!isStandalone) {
        setInstallPrompt(e as BeforeInstallPromptEvent);
      }
    };
    const onAppInstalled = () => {
      setInstallPrompt(null);
      setShowIosInstall(false);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);

    if (!('serviceWorker' in navigator)) {
      return () => {
        window.removeEventListener('beforeinstallprompt', onBeforeInstall);
        window.removeEventListener('appinstalled', onAppInstalled);
      };
    }

    let refreshing = false;
    let intervalId: ReturnType<typeof setInterval> | undefined;
    let registration: ServiceWorkerRegistration | undefined;

    const onControllerChange = () => {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

    const watchWorker = (worker: ServiceWorker | null) => {
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          setWaitingWorker(worker);
        }
      });
    };

    const checkForUpdate = () => {
      registration?.update().catch(() => {});
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') checkForUpdate();
    };

    navigator.serviceWorker
      .register(`/sw.js?v=${encodeURIComponent(APP_BUILD_ID)}`, { updateViaCache: 'none' })
      .then((reg) => {
        registration = reg;
        if (reg.waiting) {
          setWaitingWorker(reg.waiting);
        }
        watchWorker(reg.installing);

        reg.addEventListener('updatefound', () => {
          watchWorker(reg.installing);
        });

        reg.update().catch(() => {});
        intervalId = setInterval(checkForUpdate, 15 * 60 * 1000);
      })
      .catch((err) => console.warn('Service worker registration failed:', err));

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', checkForUpdate);
    window.addEventListener('online', checkForUpdate);

    return () => {
      if (intervalId) clearInterval(intervalId);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', checkForUpdate);
      window.removeEventListener('online', checkForUpdate);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const handleUpdate = () => {
    if (!waitingWorker || updating) return;
    setUpdating(true);
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  };

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  if (waitingWorker) {
    return (
      <div className="fixed bottom-4 right-4 z-50">
        <button
          type="button"
          onClick={handleUpdate}
          disabled={updating}
          className="relative inline-flex items-center gap-2 rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white shadow-[0_0_24px_rgba(16,185,129,0.75)] ring-2 ring-emerald-300/80 hover:bg-emerald-500 disabled:opacity-60 transition cursor-pointer animate-pulse"
        >
          <span>{updating ? 'Updating...' : 'Download New Version'}</span>
        </button>
      </div>
    );
  }

  const canShowInstall = !dismissedInstall && (Boolean(installPrompt) || showIosInstall);
  if (!canShowInstall) return null;

  return (
    <div className="fixed bottom-4 right-4 left-4 sm:left-auto z-50 flex flex-col gap-2 sm:max-w-sm">
      {installPrompt && (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-xl border border-slate-700">
          <span>Install MegaBachatMart App</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleInstall}
              className="rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-white hover:bg-emerald-400 transition cursor-pointer"
            >
              Install
            </button>
            <button
              type="button"
              onClick={() => setDismissedInstall(true)}
              aria-label="Dismiss install prompt"
              className="rounded-lg px-2 py-1.5 text-slate-400 hover:text-white cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {!installPrompt && showIosInstall && (
        <div className="flex items-start justify-between gap-3 rounded-xl bg-slate-900 px-4 py-3 text-xs text-white shadow-xl border border-slate-700">
          <span>
            Install <strong>MegaBachatMart</strong>: tap <strong>Share</strong> then{' '}
            <strong>Add to Home Screen</strong>.
          </span>
          <button
            type="button"
            onClick={() => setDismissedInstall(true)}
            aria-label="Dismiss install prompt"
            className="rounded-lg px-1.5 py-0.5 text-slate-400 hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
