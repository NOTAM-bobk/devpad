import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  RefreshCw,
  Smartphone,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useOfflineStatus, usePWAInstall } from "../hooks/use-pwa";
import { clearSyncIssues } from "../lib/offline/sync";
import { promptInstall } from "../lib/pwa";
import { cn, formatRelative } from "../lib/utils";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";

function pluralChanges(count: number): string {
  return `${count} ${count === 1 ? "change" : "changes"}`;
}

async function runInstall(): Promise<void> {
  const outcome = await promptInstall();
  if (outcome === "accepted") toast.success("DevPad installed");
}

/** Slim banner shown when offline, syncing, waiting, or when an edit was rejected. */
export function OfflineBanner() {
  const status = useOfflineStatus();
  const issueCount = status.issues.length;
  if (status.online && !status.syncing && status.pending === 0 && issueCount === 0) return null;

  let message: string;
  if (!status.online) {
    message =
      status.pending > 0
        ? `Offline. ${pluralChanges(status.pending)} saved on this device will sync when you reconnect.`
        : "Offline. Keep reading and editing. Changes save on this device and sync when you reconnect.";
  } else if (status.syncing) {
    message = `Syncing ${pluralChanges(status.pending)}…`;
  } else if (status.pending > 0) {
    message = `${pluralChanges(status.pending)} waiting to sync.`;
  } else {
    message = `${issueCount === 1 ? "One change" : `${issueCount} changes`} could not be saved on the server. Open the sync panel for details.`;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "mb-4 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl border px-3 py-2 text-xs",
        !status.online
          ? "border-border-strong bg-surface-2/80 text-text-2"
          : issueCount > 0 && status.pending === 0
            ? "border-danger/40 bg-danger-soft text-danger"
            : "border-accent/40 bg-accent-soft text-accent-strong",
      )}
    >
      {!status.online ? (
        <CloudOff className="size-3.5 shrink-0" aria-hidden="true" />
      ) : status.syncing ? (
        <RefreshCw className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
      ) : issueCount > 0 && status.pending === 0 ? (
        <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <Cloud className="size-3.5 shrink-0" aria-hidden="true" />
      )}
      <span className="min-w-0 flex-1">{message}</span>
      {status.online && status.pending > 0 && !status.syncing ? (
        <button
          type="button"
          onClick={() => {
            window.dispatchEvent(new Event("devpad:sync-now"));
          }}
          className="rounded-md px-1.5 py-0.5 text-xs font-medium underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Sync now
        </button>
      ) : null}
    </div>
  );
}

/** Sidebar / mobile control that opens the offline & sync panel. */
export function OfflineStatusControl({ variant }: { variant: "sidebar" | "mobile" }) {
  const status = useOfflineStatus();
  const [open, setOpen] = useState(false);

  const Icon = !status.online ? CloudOff : status.syncing ? RefreshCw : status.pending > 0 ? Cloud : CheckCircle2;
  const label = !status.online
    ? status.pending > 0
      ? `Offline · ${status.pending} waiting`
      : "Offline · saved here"
    : status.syncing
      ? "Syncing changes…"
      : status.pending > 0
        ? `${status.pending} waiting to sync`
        : "Saved on this device";

  if (variant === "mobile") {
    return (
      <>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Offline and sync status: ${label}`}
          className="relative inline-flex size-9 items-center justify-center rounded-lg text-text-2 transition-colors hover:bg-surface-2 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Icon
            className={cn("size-[18px]", status.syncing && "animate-spin", !status.online && "text-accent-strong")}
            aria-hidden="true"
          />
          {status.pending > 0 ? (
            <span className="absolute right-0.5 top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 font-mono text-[9px] font-semibold leading-none text-on-accent">
              {status.pending > 9 ? "9+" : status.pending}
            </span>
          ) : null}
        </button>
        <OfflineDialog open={open} onOpenChange={setOpen} />
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11.5px] font-medium text-text-2 transition-colors hover:bg-surface-2 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Icon
          className={cn("size-3.5 shrink-0 text-text-3", status.syncing && "animate-spin", !status.online && "text-accent-strong")}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {status.pending > 0 ? (
          <span className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-accent-soft px-1 font-mono text-[9.5px] font-semibold text-accent-strong">
            {status.pending > 9 ? "9+" : status.pending}
          </span>
        ) : null}
      </button>
      <OfflineDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

/** Install button that appears when the browser offers an install prompt. */
export function InstallAppButton() {
  const { canInstall } = usePWAInstall();
  if (!canInstall) return null;
  return (
    <button
      type="button"
      onClick={() => void runInstall()}
      className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-accent/60 bg-accent-soft px-2 text-xs font-medium text-accent-strong transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <Download className="size-3.5" aria-hidden="true" />
      Install app
    </button>
  );
}

function OfflineDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const status = useOfflineStatus();
  const pwa = usePWAInstall();
  const [installing, setInstalling] = useState(false);

  const handleInstall = async () => {
    setInstalling(true);
    try {
      await runInstall();
    } finally {
      setInstalling(false);
    }
  };

  const summary = !status.online
    ? status.pending > 0
      ? `Offline. ${pluralChanges(status.pending)} waiting to sync.`
      : "Offline. Everything you change is saved on this device."
    : status.syncing
      ? `Syncing ${pluralChanges(status.pending)}…`
      : status.pending > 0
        ? `${pluralChanges(status.pending)} waiting to sync.`
        : "All changes are synced.";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Offline &amp; sync</DialogTitle>
          <DialogDescription>
            DevPad keeps your projects in this browser so you can work without a connection. Changes sync
            automatically when you are back online.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 space-y-3">
          <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-2 rounded-xl border border-border bg-surface-2/50 px-3.5 py-3 text-[13px]">
            <dt className="text-text-3">Connection</dt>
            <dd className="inline-flex items-center gap-1.5 font-medium text-text">
              <span
                className={cn("size-2 rounded-full", status.online ? "bg-success" : "bg-accent")}
                aria-hidden="true"
              />
              {status.online ? "Online" : "Offline"}
            </dd>
            <dt className="text-text-3">Changes</dt>
            <dd className="text-text-2">{summary}</dd>
            <dt className="text-text-3">Last synced</dt>
            <dd className="text-text-2">
              {status.lastSyncedAt ? formatRelative(status.lastSyncedAt) : "Not synced yet"}
            </dd>
            <dt className="text-text-3">Saved offline</dt>
            <dd className="text-text-2">
              {status.storedProjects === 0
                ? "No projects saved yet"
                : `${status.storedProjects} ${status.storedProjects === 1 ? "project" : "projects"} and cached files`}
            </dd>
          </dl>

          {status.issues.length > 0 ? (
            <div className="rounded-xl border border-danger/40 bg-danger-soft px-3.5 py-3 text-xs text-danger" role="alert">
              <p className="flex items-center gap-1.5 font-medium">
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                Some changes were not accepted by the server
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                {status.issues.map((issue, index) => (
                  <li key={`${issue}-${index}`} className="break-words">
                    {issue}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => void clearSyncIssues()}
                className="mt-2 rounded-md font-medium underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          {!pwa.installed && pwa.isIOS ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-border bg-surface-2/50 px-3.5 py-3 text-xs leading-relaxed text-text-2">
              <Smartphone className="mt-0.5 size-4 shrink-0 text-accent-strong" aria-hidden="true" />
              <p>
                To install on iPhone or iPad, open DevPad in Safari, tap <span className="font-medium text-text">Share</span>,
                then choose <span className="font-medium text-text">Add to Home Screen</span>.
              </p>
            </div>
          ) : null}

          {!status.hydrated ? (
            <p className="text-xs text-text-3">Preparing the offline copy of your workspace…</p>
          ) : null}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          {status.online && status.pending > 0 && !status.syncing ? (
            <Button
              variant="secondary"
              onClick={() => {
                window.dispatchEvent(new Event("devpad:sync-now"));
              }}
            >
              <RefreshCw aria-hidden="true" />
              Sync now
            </Button>
          ) : null}
          {pwa.canInstall ? (
            <Button variant="primary" onClick={() => void handleInstall()} disabled={installing}>
              <Download aria-hidden="true" />
              {installing ? "Installing…" : "Install app"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
