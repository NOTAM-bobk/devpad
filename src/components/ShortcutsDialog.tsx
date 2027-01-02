import { MOD_KEY } from "../lib/utils";
import { Kbd } from "./ui/kbd";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: [MOD_KEY, "K"], label: "Open quick capture or jump to a project" },
  { keys: ["/"], label: "Open search" },
  { keys: ["?"], label: "Show this shortcut list" },
  { keys: ["Enter"], label: "Add an item in inline forms" },
  { keys: ["Esc"], label: "Close a dialog or cancel an edit" },
  { keys: ["Tab"], label: "Move focus; use arrows and Space to move cards and tasks" },
];

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription className="sr-only">Keys that move you through DevPad faster.</DialogDescription>
        </DialogHeader>
        <ul className="mt-4 divide-y divide-border rounded-xl border border-border bg-muted/40">
          {SHORTCUTS.map((shortcut) => (
            <li key={shortcut.label} className="flex items-center justify-between gap-4 px-3.5 py-2.5 text-sm">
              <span className="text-muted-foreground">{shortcut.label}</span>
              <span className="flex shrink-0 items-center gap-1">
                {shortcut.keys.map((key) => (
                  <Kbd key={key}>{key}</Kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
