// Local device ownership. A device belongs to one signed-in account at a time;
// switching accounts removes the previous account's offline copy and files.

import { wipeLocalData } from "../offline/store";

const OWNER_KEY = "devpad:owner:v1";

export function readLocalOwner(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

export function writeLocalOwner(userId: string): void {
  try {
    localStorage.setItem(OWNER_KEY, userId);
  } catch {
    // ignore storage failures
  }
}

export function clearLocalOwner(): void {
  try {
    localStorage.removeItem(OWNER_KEY);
  } catch {
    // ignore
  }
}

/**
 * Prepare the on-device store before the app opens. Legacy device data (from
 * before accounts existed) is kept for the first signed-in user and merged
 * into the cloud by the sync engine. Another account's data is wiped.
 */
export async function prepareLocalForUser(userId: string): Promise<void> {
  const owner = readLocalOwner();
  if (owner && owner !== "anon" && owner !== userId) {
    await wipeLocalData();
  }
  writeLocalOwner(userId);
}

/** Forget this device's local copy: used on sign-out and expired sessions. */
export async function clearLocalDevice(): Promise<void> {
  clearLocalOwner();
  await wipeLocalData();
}
