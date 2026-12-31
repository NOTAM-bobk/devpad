import { LogOut, RefreshCw } from "lucide-react";
import { useState } from "react";
import { useAuth } from "../hooks/use-auth";
import { flushOutbox } from "../lib/offline/sync";
import { getStatus } from "../lib/offline/store";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";

function useSignOutFlow() {
  const { signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (getStatus().pending > 0 && navigator.onLine) await flushOutbox();
      const pending = getStatus().pending;
      if (pending > 0) {
        setError(
          navigator.onLine
            ? `${pending} ${pending === 1 ? "change is" : "changes are"} not saved to the cloud yet. Try Sync now, then sign out.`
            : "You are offline with changes that have not synced. Reconnect and sync before signing out so those changes are kept.",
        );
        setBusy(false);
        return;
      }
      await signOut();
    } catch {
      setError("Could not sign out. Try again.");
      setBusy(false);
    }
  };

  return { busy, error, run };
}

function SignOutDialog({
  open,
  onOpenChange,
  username,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  username: string;
}) {
  const { busy, error, run } = useSignOutFlow();
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Sign out of @{username}?</DialogTitle>
          <DialogDescription>
            DevPad syncs any waiting changes first, then removes this device&apos;s offline copy and cached files. Your
            workspace stays in your account.
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="mt-4 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] leading-relaxed text-danger">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="dangerSolid" onClick={() => void run()} disabled={busy}>
            {busy ? <RefreshCw className="animate-spin" aria-hidden="true" /> : <LogOut aria-hidden="true" />}
            {busy ? "Signing out…" : "Sign out"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Avatar({ username, className = "size-8 text-[12px]" }: { username: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-lg border border-border bg-surface-2 font-display font-semibold uppercase text-text-2 ${className}`}
    >
      {username.slice(0, 1) || "?"}
    </span>
  );
}

/** Sidebar account row with the sign-out control. */
export function SidebarAccount() {
  const { session } = useAuth();
  const [confirming, setConfirming] = useState(false);
  if (!session) return null;
  const { username } = session.user;
  return (
    <>
      <div className="flex items-center gap-2 px-1 pb-3">
        <Avatar username={username} className="size-7 text-[11px]" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12.5px] font-medium leading-tight text-text" title={`@${username}`}>
            {username}
          </p>
          <p className="mt-0.5 text-[10.5px] leading-tight text-text-3">Signed in</p>
        </div>
        <button
          type="button"
          onClick={() => setConfirming(true)}
          aria-label={`Sign out of @${username}`}
          title="Sign out"
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-text-3 transition-colors hover:bg-surface-2 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <LogOut className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      <SignOutDialog open={confirming} onOpenChange={setConfirming} username={username} />
    </>
  );
}

/** Account block shown in the sync & account dialog (also the mobile entry point). */
export function AccountRow() {
  const { session } = useAuth();
  const [confirming, setConfirming] = useState(false);
  if (!session) return null;
  const { username } = session.user;
  return (
    <>
      <div className="flex items-center gap-2.5 rounded-xl border border-border bg-surface-2/50 px-3.5 py-3">
        <Avatar username={username} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium leading-tight text-text">@{username}</p>
          <p className="mt-0.5 text-[11px] leading-tight text-text-3">Signed in on this device</p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
          <LogOut aria-hidden="true" />
          Sign out
        </Button>
      </div>
      <SignOutDialog open={confirming} onOpenChange={setConfirming} username={username} />
    </>
  );
}
