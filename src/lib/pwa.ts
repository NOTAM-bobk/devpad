// PWA install prompt state + service worker registration.

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export interface PWAInstallSnapshot {
  canInstall: boolean;
  installed: boolean;
  isIOS: boolean;
}

function detectStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const standalone = window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone = Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return standalone || iosStandalone;
}

function detectIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let initialized = false;

let snapshot: PWAInstallSnapshot = {
  canInstall: false,
  installed: detectStandalone(),
  isIOS: detectIOS(),
};

const listeners = new Set<() => void>();

function refreshSnapshot(): void {
  const next: PWAInstallSnapshot = {
    canInstall: Boolean(deferredPrompt) && !snapshot.installed,
    installed: snapshot.installed || detectStandalone(),
    isIOS: detectIOS(),
  };
  if (
    next.canInstall === snapshot.canInstall &&
    next.installed === snapshot.installed &&
    next.isIOS === snapshot.isIOS
  ) {
    return;
  }
  snapshot = next;
  for (const listener of listeners) listener();
}

export function subscribePWA(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPWASnapshot(): PWAInstallSnapshot {
  return snapshot;
}

export function initPWA(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    refreshSnapshot();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    snapshot = { ...snapshot, installed: true, canInstall: false };
    for (const listener of listeners) listener();
  });
  try {
    window.matchMedia("(display-mode: standalone)").addEventListener("change", () => {
      snapshot = { ...snapshot, installed: detectStandalone() };
      refreshSnapshot();
    });
  } catch {
    // older browsers: install state is read once
  }

  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    const register = (): void => {
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch((error) => {
        console.warn("DevPad service worker registration failed.", error);
      });
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }

  try {
    void navigator.storage?.persist?.().catch(() => undefined);
  } catch {
    // persistent storage is optional
  }
}

export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  if (!deferredPrompt) return "unavailable";
  try {
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    deferredPrompt = null;
    refreshSnapshot();
    return choice.outcome;
  } catch {
    deferredPrompt = null;
    refreshSnapshot();
    return "unavailable";
  }
}

export function isServiceWorkerControlled(): boolean {
  return typeof navigator !== "undefined" && Boolean(navigator.serviceWorker?.controller);
}
