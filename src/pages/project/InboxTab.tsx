import {
  Inbox,
  Lightbulb,
  ListChecks,
  MessageSquareCode,
  MoreHorizontal,
  Pencil,
  SquareKanban,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { HINT_LABELS, type InboxItem } from "../../../shared/types";
import { InboxComposer } from "../../components/InboxComposer";
import { InboxEditDialog } from "../../components/InboxEditDialog";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";
import { EmptyState } from "../../components/ui/empty-state";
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
            description="Raw thoughts land here. Convert them into ideas, prompts, cards, or tasks."
          />
        </div>
      ) : (
        <section className="mt-6" aria-label="Unsorted captures">
          <ul className="dp-stagger space-y-3">
            {items.map((item) => (
              <li key={item.id}>
                <Card className="dp-card gap-0 px-4 py-4 shadow-none">
                <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-foreground">{item.content}</p>
                <div className="mt-3 flex flex-col gap-2.5 border-t border-border/70 pt-3 xl:flex-row xl:items-center xl:justify-between">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{HINT_LABELS[item.item_type_hint]}</Badge>
                    <span className="text-xs text-muted-foreground">{formatRelative(item.created_at)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-0.5 hidden text-[11px] text-muted-foreground sm:inline">Convert</span>
                    {CONVERT_ACTIONS.map((action) => (
                      <Button
                        key={action.type}
                        variant="secondary"
                        size="sm"
                        onClick={() => convertItem(item, action.type)}
                        className="h-7 rounded-full px-2.5 text-xs"
                      >
                        <action.icon aria-hidden="true" />
                        {action.label}
                      </Button>
                    ))}
                    <span className="mx-0.5 hidden h-4 w-px bg-border sm:block" aria-hidden="true" />
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="iconSm"
                          aria-label="Note actions"
                          className="size-7 text-muted-foreground"
                        >
                          <MoreHorizontal aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setEditing(item)}>
                          <Pencil aria-hidden="true" />
                          Edit note
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="danger" onSelect={() => deleteItem.mutate(item.id)}>
                          <Trash2 aria-hidden="true" />
                          Delete note
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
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
