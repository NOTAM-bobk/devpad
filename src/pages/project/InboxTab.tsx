import { Inbox, Lightbulb, ListChecks, MessageSquareCode, Pencil, SquareKanban, Trash2, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { HINT_LABELS, type InboxItem } from "../../../shared/types";
import { InboxComposer } from "../../components/InboxComposer";
import { InboxEditDialog } from "../../components/InboxEditDialog";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { EmptyState } from "../../components/ui/empty-state";
import { SimpleTooltip } from "../../components/ui/tooltip";
import { useConvertInboxItem, useDeleteInboxItem } from "../../lib/mutations";
import { formatRelative } from "../../lib/utils";
import { useProjectWorkspace } from "./useProjectWorkspace";

type ConvertType = "idea" | "prompt" | "card" | "checklist";

const CONVERT_ACTIONS: Array<{ type: ConvertType; label: string; icon: LucideIcon; toast: string; tab: string }> = [
  { type: "idea", label: "Idea", icon: Lightbulb, toast: "Saved as a feature idea", tab: "ideas" },
  { type: "prompt", label: "Prompt", icon: MessageSquareCode, toast: "Saved to prompts", tab: "prompts" },
  { type: "card", label: "Card", icon: SquareKanban, toast: "Saved as a board card in Backlog", tab: "roadmap" },
  { type: "checklist", label: "Task", icon: ListChecks, toast: "Saved as a checklist task", tab: "checklists" },
];

export function InboxTab() {
  const ws = useProjectWorkspace();
  const projectId = ws.project.id;
  const navigate = useNavigate();
  const convert = useConvertInboxItem();
  const deleteItem = useDeleteInboxItem(projectId);
  const [editing, setEditing] = useState<InboxItem | null>(null);
  const items = ws.inbox;

  const convertItem = (item: InboxItem, type: ConvertType) => {
    const action = CONVERT_ACTIONS.find((entry) => entry.type === type);
    convert.mutate(
      { inboxId: item.id, sourceProjectId: projectId, targetProjectId: projectId, type },
      {
        onSuccess: () => {
          if (!action) return;
          const message =
            type === "card" ? `Saved as a board card in ${ws.columns[0]?.name ?? "Backlog"}` : action.toast;
          toast.success(message, {
            action: {
              label: "View",
              onClick: () => navigate(`/projects/${projectId}/${action.tab}`),
            },
          });
        },
      },
    );
  };

  return (
    <div>
      <InboxComposer projectId={projectId} />

      {items.length === 0 ? (
        <div className="mt-5">
          <EmptyState
            compact
            icon={Inbox}
            title="Inbox zero"
            description="Raw thoughts land here first. When one is ready, convert it into an idea, prompt, card, or task in one click."
          />
        </div>
      ) : (
        <section className="mt-6" aria-label="Unsorted captures">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[13px] font-medium text-foreground/75">Unsorted</h2>
            <span className="font-mono text-xs text-muted-foreground">{items.length}</span>
          </div>
          <ul className="space-y-3">
            {items.map((item) => (
              <li key={item.id}>
                <Card className="gap-0 px-4 py-4 shadow-none transition-colors hover:border-input">
                <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-foreground">{item.content}</p>
                <div className="mt-3 flex flex-col gap-2.5 border-t border-border/70 pt-3 xl:flex-row xl:items-center xl:justify-between">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{HINT_LABELS[item.item_type_hint]}</Badge>
                    <span className="text-xs text-muted-foreground">{formatRelative(item.created_at)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-0.5 hidden text-[11px] text-muted-foreground sm:inline">Convert to</span>
                    {CONVERT_ACTIONS.map((action) => (
                      <SimpleTooltip key={action.type} label={`Convert to ${action.label.toLowerCase()}`} side="top">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => convertItem(item, action.type)}
                          className="h-7 px-2 text-xs"
                        >
                          <action.icon aria-hidden="true" />
                          {action.label}
                        </Button>
                      </SimpleTooltip>
                    ))}
                    <span className="mx-0.5 hidden h-4 w-px bg-border sm:block" aria-hidden="true" />
                    <SimpleTooltip label="Edit note" side="top">
                      <Button variant="ghost" size="iconSm" aria-label="Edit note" onClick={() => setEditing(item)}>
                        <Pencil aria-hidden="true" />
                      </Button>
                    </SimpleTooltip>
                    <SimpleTooltip label="Delete note" side="top">
                      <Button
                        variant="ghost"
                        size="iconSm"
                        aria-label="Delete note"
                        className="hover:text-destructive"
                        onClick={() => deleteItem.mutate(item.id)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </SimpleTooltip>
                  </div>
                </div>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      )}

      <InboxEditDialog
        open={Boolean(editing)}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        item={editing}
        projectId={projectId}
      />
    </div>
  );
}
