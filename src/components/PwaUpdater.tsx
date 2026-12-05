'use client';

import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const APP_BUILD_ID = process.env.NEXT_PUBLIC_APP_BUILD_ID || 'v2';

function getBrowserInstallHint(ua: string): string {
  if (/FBAN|FBAV|Instagram|WhatsApp|Line|Snapchat/i.test(ua)) {
    return 'Tap the menu (⋮ / •••) and choose "Open in Chrome" or "Open in Browser", then tap Install / Add to Home Screen.';
  }
  if (/iphone|ipad|ipod/i.test(ua)) {
    return 'Tap the Share button at the bottom/top of your browser, then tap "Add to Home Screen".';
  }
  if (/firefox|fxios/i.test(ua)) {
    return 'Tap the browser menu (⋮) and choose "Install" or "Add to Home screen".';
  }
  return 'Tap your browser menu (⋮ or ☰) and choose "Install app" or "Add to Home screen".';
}

export function PwaUpdater() {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [serverUpdateAvailable, setServerUpdateAvailable] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isMobileBrowser, setIsMobileBrowser] = useState(false);
  const [installHint, setInstallHint] = useState('');
  const [showManualGuide, setShowManualGuide] = useState(false);
  const [dismissedInstall, setDismissedInstall] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true;

    const ua = window.navigator.userAgent || '';
    const isMobile = /android|iphone|ipad|ipod|mobile|opera mini|iemobile/i.test(ua);
    if (isMobile && !isStandalone) {
      setIsMobileBrowser(true);
      setInstallHint(getBrowserInstallHint(ua));
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      if (!isStandalone) {
        setInstallPrompt(e as BeforeInstallPromptEvent);
        setShowManualGuide(false);
      }
    };
    const onAppInstalled = () => {
      setInstallPrompt(null);
      setIsMobileBrowser(false);
      setShowManualGuide(false);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);

    const checkServerBuild = async () => {
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        const liveSha = data?.commitSha;
        if (liveSha && liveSha !== 'local' && APP_BUILD_ID !== 'v2' && liveSha !== APP_BUILD_ID) {
          setServerUpdateAvailable(true);
        }
      } catch {}
    };

    if (!('serviceWorker' in navigator)) {
      checkServerBuild();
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
      checkServerBuild();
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

        checkForUpdate();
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

  const handleUpdate = async () => {
    if (updating) return;
    setUpdating(true);
    if (waitingWorker) {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      setTimeout(() => window.location.reload(), 1500);
      return;
    }
    if ('caches' in window) {
      const keys = await caches.keys().catch(() => []);
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    window.location.reload();
  };

  const handleInstall = async () => {
    if (installPrompt) {
      await installPrompt.prompt();
      await installPrompt.userChoice;
      setInstallPrompt(null);
      return;
    }
    setShowManualGuide((prev) => !prev);
  };

  if (waitingWorker || serverUpdateAvailable) {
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

  const canShowInstall = !dismissedInstall && (Boolean(installPrompt) || isMobileBrowser);
  if (!canShowInstall) return null;

  return (
    <div className="fixed bottom-4 right-4 left-4 sm:left-auto z-50 flex flex-col gap-2 sm:max-w-sm">
      <div className="rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-xl border border-slate-700">
        <div className="flex items-center justify-between gap-3">
          <span className="font-medium">Install MegaBachatMart App</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleInstall}
              className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-400 transition cursor-pointer"
            >
              {installPrompt ? 'Install' : showManualGuide ? 'Hide Steps' : 'Install'}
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
        {!installPrompt && showManualGuide && installHint && (
          <p className="mt-2 pt-2 border-t border-slate-700 text-xs text-slate-300 leading-relaxed">
            {installHint}
          </p>
        )}
      </div>
    </div>
  );
}
