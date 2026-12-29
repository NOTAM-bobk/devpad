import { useSyncExternalStore } from "react";
import { getStatus, subscribeStatus, type OfflineStatus } from "../lib/offline/store";
import { getPWASnapshot, subscribePWA, type PWAInstallSnapshot } from "../lib/pwa";

export function useOfflineStatus(): OfflineStatus {
  return useSyncExternalStore(subscribeStatus, getStatus, getStatus);
}

export function usePWAInstall(): PWAInstallSnapshot {
  return useSyncExternalStore(subscribePWA, getPWASnapshot, getPWASnapshot);
}
