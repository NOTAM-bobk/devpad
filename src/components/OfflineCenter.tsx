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
import { AccountRow } from "./AccountControl";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";

function pluralChanges(count: number): string {
  return `${count} ${count === 1 ? "change" : "changes"}`;
}

async function runInstall(): Promise<void> {
  const outcome = await promptInstall();
  if (outcome === "accepted") toast.success("DevPad installed");
}

/** Install state and action shared by the sidebar menu and the sync dialog. */
export function useInstallApp() {
  const { canInstall } = usePWAInstall();
  const [installing, setInstalling] = useState(false);
  const install = async () => {
    if (!canInstall || installing) return;
    setInstalling(true);
    try {
      await runInstall();
    } finally {
      setInstalling(false);
    }
  };
  return { canInstall, installing, install };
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
        ? `Offline. ${pluralChanges(status.pending)} saved here will sync later.`
        : "Offline. Edits save here and sync later.";
  } else if (status.syncing) {
    message = `Syncing ${pluralChanges(status.pending)}…`;
  } else if (status.pending > 0) {
    message = `${pluralChanges(status.pending)} waiting to sync.`;
  } else {
    message = `${issueCount === 1 ? "One change" : `${issueCount} changes`} could not sync. Open the sync panel for details.`;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "mb-4 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-xl border px-3 py-2 text-xs",
        !status.online
          ? "border-input bg-muted/80 text-muted-foreground"
          : issueCount > 0 && status.pending === 0
            ? "border-destructive/40 bg-destructive/10 text-destructive"
            : "border-border bg-muted text-foreground",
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
          className="rounded-md px-1.5 py-0.5 text-xs font-medium underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
        : "Saved to cloud";

  if (variant === "mobile") {
    return (
      <>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Sync and account: ${label}`}
          className="relative inline-flex size-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon
            className={cn("size-[18px]", status.syncing && "animate-spin", !status.online && "text-brand-strong")}
            aria-hidden="true"
          />
          {status.pending > 0 ? (
            <span className="absolute right-0 top-0.5 min-w-3 bg-background px-0.5 text-center font-mono text-[9px] font-medium leading-4 tabular-nums text-brand-strong">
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
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon
          className={cn("size-3.5 shrink-0 text-muted-foreground", status.syncing && "animate-spin", !status.online && "text-brand-strong")}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {status.pending > 0 ? (
          <span className="shrink-0 font-mono text-[11px] font-medium tabular-nums text-brand-strong">
            {status.pending > 9 ? "9+" : status.pending}
          </span>
        ) : null}
      </button>
      <OfflineDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

/** Install button that appears when the browser offers an install prompt. */
export function InstallAppButton({ compact = false }: { compact?: boolean } = {}) {
  const { canInstall } = usePWAInstall();
  if (!canInstall) return null;
  if (compact) {
    return (
      <button
        type="button"
        onClick={() => void runInstall()}
        aria-label="Install app"
        title="Install app"
        className="inline-flex size-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Download className="size-[18px]" aria-hidden="true" />
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => void runInstall()}
      className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-muted px-2 text-xs font-medium text-foreground/75 transition-colors hover:border-input hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Download className="size-3.5" aria-hidden="true" />
      Install app
    </button>
  );
}

function OfflineDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const status = useOfflineStatus();
  const pwa = usePWAInstall();
  const { canInstall, installing, install } = useInstallApp();

  const summary = !status.online
    ? status.pending > 0
      ? `Offline. ${pluralChanges(status.pending)} waiting to sync.`
      : "Offline. Saved on this device."
    : status.syncing
      ? `Syncing ${pluralChanges(status.pending)}…`
      : status.pending > 0
        ? `${pluralChanges(status.pending)} waiting to sync.`
        : "Saved to the cloud.";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Sync &amp; account</DialogTitle>
          <DialogDescription>Projects sync to your account and stay available offline in this browser.</DialogDescription>
        </DialogHeader>

        <div className="mt-4 space-y-3">
          <AccountRow />
          <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-2 rounded-xl border border-border bg-muted/50 px-3.5 py-3 text-[13px]">
            <dt className="text-muted-foreground">Connection</dt>
            <dd className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <span
                className={cn("size-2 rounded-full", status.online ? "bg-success" : "bg-primary")}
                aria-hidden="true"
              />
              {status.online ? "Online" : "Offline"}
            </dd>
            <dt className="text-muted-foreground">Changes</dt>
            <dd className="text-muted-foreground">{summary}</dd>
            <dt className="text-muted-foreground">Last synced</dt>
            <dd className="text-muted-foreground">
              {status.lastSyncedAt ? formatRelative(status.lastSyncedAt) : "Not synced yet"}
            </dd>
            <dt className="text-muted-foreground">Saved offline</dt>
            <dd className="text-muted-foreground">
              {status.storedProjects === 0
                ? "No projects saved yet"
                : `${status.storedProjects} ${status.storedProjects === 1 ? "project" : "projects"} and cached files`}
            </dd>
          </dl>

          {status.issues.length > 0 ? (
            <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-3 text-xs text-destructive" role="alert">
              <p className="flex items-center gap-1.5 font-medium">
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                Some changes were not saved to the cloud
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
                className="mt-2 rounded-md font-medium underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          {!pwa.installed && pwa.isIOS ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-border bg-muted/50 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground">
              <Smartphone className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <p>
                To install on iPhone or iPad, open DevPad in Safari, tap <span className="font-medium text-foreground">Share</span>,
                then choose <span className="font-medium text-foreground">Add to Home Screen</span>.
              </p>
            </div>
          ) : null}

          {!status.hydrated ? (
            <p className="text-xs text-muted-foreground">Preparing the offline copy of your workspace…</p>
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
          {canInstall ? (
            <Button variant="primary" onClick={() => void install()} disabled={installing}>
              <Download aria-hidden="true" />
              {installing ? "Installing…" : "Install app"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
