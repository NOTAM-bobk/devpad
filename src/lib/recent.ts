const KEY = "devpad-recent-projects";

export function getRecentProjectIds(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((value): value is string => typeof value === "string").slice(0, 8);
  } catch {
    return [];
  }
}

export function rememberProject(id: string): void {
  try {
    const current = getRecentProjectIds().filter((entry) => entry !== id);
    localStorage.setItem(KEY, JSON.stringify([id, ...current].slice(0, 8)));
  } catch {
    // storage unavailable; recency is optional
  }
}
