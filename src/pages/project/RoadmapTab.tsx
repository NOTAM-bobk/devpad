import { CalendarRange, Columns3 } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import type { BoardColumn } from "../../../shared/types";
import { Board } from "../../components/project/Board";
import { CardDialog } from "../../components/project/CardDialog";
import { NameDialog } from "../../components/project/NameDialog";
import { Timeline } from "../../components/project/Timeline";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { Segmented } from "../../components/ui/segmented";
import { useCreateColumn, useDeleteColumn, useUpdateColumn } from "../../lib/workspace-mutations";
import { useProjectWorkspace } from "./useProjectWorkspace";

type RoadmapView = "board" | "timeline";

export function RoadmapTab() {
  const ws = useProjectWorkspace();
  const projectId = ws.project.id;
  const [searchParams, setSearchParams] = useSearchParams();

  const view: RoadmapView = searchParams.get("view") === "timeline" ? "timeline" : "board";
  const cardParam = searchParams.get("card");

  const createColumn = useCreateColumn(projectId);
  const renameColumn = useUpdateColumn(projectId);
  const deleteColumn = useDeleteColumn(projectId);

  const [addColumnOpen, setAddColumnOpen] = useState(false);
  const [renamingColumn, setRenamingColumn] = useState<BoardColumn | null>(null);
  const [deletingColumn, setDeletingColumn] = useState<BoardColumn | null>(null);

  const activeCard = cardParam ? ws.cards.find((card) => card.id === cardParam) ?? null : null;

  const updateParams = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    setSearchParams(next, { replace: true });
  };

  // Remove a deep-link parameter that points to a card that no longer exists.
  useEffect(() => {
    if (!cardParam) return;
    if (!ws.cards.some((card) => card.id === cardParam)) {
      const next = new URLSearchParams(searchParams);
      next.delete("card");
      setSearchParams(next, { replace: true });
    }
  }, [cardParam, ws.cards, searchParams, setSearchParams]);

  const setView = (next: RoadmapView) => updateParams({ view: next === "board" ? null : next });

  const openCard = (cardId: string) => updateParams({ card: cardId });
  const closeCard = () => updateParams({ card: null });

  const deletingColumnCardCount = deletingColumn
    ? ws.cards.filter((card) => card.column_id === deletingColumn.id).length
    : 0;
  const deletingColumnNeighbor = (() => {
    if (!deletingColumn) return null;
    const sorted = [...ws.columns].sort(
      (a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at),
    );
    const index = sorted.findIndex((column) => column.id === deletingColumn.id);
    if (index < 0) return null;
    return sorted[index - 1] ?? sorted[index + 1] ?? null;
  })();

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          ariaLabel="Roadmap view"
          value={view}
          onChange={setView}
          options={[
            { value: "board", label: "Board", icon: Columns3 },
            { value: "timeline", label: "Timeline", icon: CalendarRange },
          ]}
        />
        <span className="hidden text-xs text-muted-foreground sm:block">
          {ws.project.counts.cards === 1 ? "1 card" : `${ws.project.counts.cards} cards`} ·{" "}
          {ws.project.counts.milestones === 1 ? "1 milestone" : `${ws.project.counts.milestones} milestones`}
        </span>
      </div>

      {view === "board" ? (
        <Board
          workspace={ws}
          onOpenCard={(card) => openCard(card.id)}
          onRenameColumn={(column) => setRenamingColumn(column)}
          onDeleteColumn={(column) => setDeletingColumn(column)}
          onAddColumn={() => setAddColumnOpen(true)}
        />
      ) : (
        <Timeline workspace={ws} onOpenCard={(card) => openCard(card.id)} />
      )}

      <CardDialog
        open={Boolean(activeCard)}
        onOpenChange={(open) => {
          if (!open) closeCard();
        }}
        workspace={ws}
        card={activeCard}
      />

      <NameDialog
        open={addColumnOpen}
        onOpenChange={setAddColumnOpen}
        title="Add a column"
        description="Columns are the stages of your board. Move them left or right from the column menu."
        label="Column name"
        placeholder="Blocked"
        submitLabel="Add column"
        maxLength={40}
        onSubmit={async (name) => {
          await createColumn.mutateAsync({ name });
          toast.success("Column added");
        }}
      />

      <NameDialog
        open={Boolean(renamingColumn)}
        onOpenChange={(open) => {
          if (!open) setRenamingColumn(null);
        }}
        title="Rename column"
        label="Column name"
        initialValue={renamingColumn?.name ?? ""}
        submitLabel="Save name"
        maxLength={40}
        onSubmit={async (name) => {
          if (!renamingColumn) return;
          await renameColumn.mutateAsync({ id: renamingColumn.id, name });
          toast.success("Column renamed");
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingColumn)}
        onOpenChange={(open) => {
          if (!open) setDeletingColumn(null);
        }}
        title={`Delete “${deletingColumn?.name ?? "column"}”?`}
        description={
          deletingColumn
            ? deletingColumnCardCount > 0
              ? `${deletingColumnCardCount} ${deletingColumnCardCount === 1 ? "card moves" : "cards move"} to “${deletingColumnNeighbor?.name ?? "the next column"}”. The column itself is removed.`
              : "This column is empty. Removing it cannot be undone."
            : ""
        }
        confirmLabel="Delete column"
        onConfirm={async () => {
          if (!deletingColumn) return;
          await deleteColumn.mutateAsync({ column: deletingColumn });
          setDeletingColumn(null);
        }}
      />
    </div>
  );
}
