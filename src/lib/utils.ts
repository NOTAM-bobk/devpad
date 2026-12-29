import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

const DAY_MS = 86_400_000;

export function formatRelative(iso: string, now = Date.now()): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diffSeconds = Math.round((then - now) / 1000);
  const abs = Math.abs(diffSeconds);
  if (abs < 45) return "just now";
  if (abs < 3600) return `${Math.round(abs / 60)}m ago`;
  if (abs < 86_400) return `${Math.round(abs / 3600)}h ago`;
  if (abs < 2 * 86_400) return diffSeconds < 0 ? "yesterday" : "tomorrow";
  if (abs < 7 * 86_400) return `${Math.round(abs / 86_400)}d ago`;
  const date = new Date(then);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

/** Parse a YYYY-MM-DD string as a UTC timestamp (ms). */
export function dayToMs(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  if (!y || !m || !d) return NaN;
  return Date.UTC(y, m - 1, d);
}

export function msToDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function addDaysIso(day: string, days: number): string {
  const base = dayToMs(day);
  if (Number.isNaN(base)) return day;
  return msToDay(base + days * DAY_MS);
}

export function formatDay(day: string | null | undefined): string {
  if (!day) return "No date";
  const ms = dayToMs(day);
  if (Number.isNaN(ms)) return day;
  const date = new Date(ms);
  const sameYear = date.getUTCFullYear() === new Date().getUTCFullYear();
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

export function formatDateLong(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}

export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export const IS_MAC =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

export const MOD_KEY = IS_MAC ? "⌘" : "Ctrl";

/** Unique {{variables}} in a prompt body, in order of appearance. */
export function extractVariables(body: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const pattern = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(body)) !== null) {
    const name = match[1];
    if (!seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
  }
  return out;
}

/** Replace filled {{variables}} with values; empty values keep the placeholder. */
export function fillTemplate(body: string, values: Record<string, string>): string {
  return body.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (full, name: string) => {
    const value = values[name]?.trim();
    return value ? value : full;
  });
}

/** Remove Markdown syntax so a description can be previewed as one short block of text. */
export function stripMarkdown(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[^\n]*\n?/g, ""))
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(.*?)\1/g, "$2")
    .replace(/~~(.*?)~~/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Try to guess the capture type from raw text. */
export function detectHint(content: string): "note" | "idea" | "prompt" | "task" | "link" {
  const trimmed = content.trim();
  try {
    const url = new URL(trimmed);
    if (url.protocol === "http:" || url.protocol === "https:") return "link";
  } catch {
    // not a bare URL
  }
  if (trimmed.includes("```") || /^(system\s+)?prompt\b/i.test(trimmed)) return "prompt";
  if (/^(idea|feature)\b/i.test(trimmed)) return "idea";
  if (/^[-*]\s*\[[ xX]\]/i.test(trimmed)) return "task";
  return "note";
}

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function isImageMime(mime: string): boolean {
  return mime.startsWith("image/");
}

export function triggerDownload(url: string): void {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to legacy path
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

export interface PromptVersion {
  id: string;
  title: string;
  body: string;
  tags: string[];
  target_tool: string;
  version: number;
  parent_prompt_id: string | null;
  updated_at: string;
  created_at: string;
}

export interface PromptFamily<T extends PromptVersion = PromptVersion> {
  rootId: string;
  latest: T;
  versions: T[];
}

/** Group prompt rows into version families (root prompt + its newer versions). */
export function groupPromptFamilies<T extends PromptVersion>(prompts: T[]): PromptFamily<T>[] {
  const byId = new Map(prompts.map((prompt) => [prompt.id, prompt]));
  const families = new Map<string, T[]>();
  for (const prompt of prompts) {
    // Resolve the family root, tolerating a missing parent row.
    let rootId = prompt.parent_prompt_id ?? prompt.id;
    let guard = 0;
    while (!byId.has(rootId) && prompt.parent_prompt_id && guard < 5) {
      rootId = prompt.parent_prompt_id;
      guard += 1;
    }
    if (prompt.parent_prompt_id && !byId.has(prompt.parent_prompt_id)) rootId = prompt.id;
    const list = families.get(rootId) ?? [];
    list.push(prompt);
    families.set(rootId, list);
  }
  const result: PromptFamily<T>[] = [];
  for (const [rootId, versions] of families) {
    versions.sort((a, b) => b.version - a.version);
    const latest = versions[0];
    result.push({ rootId, latest, versions });
  }
  result.sort((a, b) => b.latest.updated_at.localeCompare(a.latest.updated_at));
  return result;
}
