import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleCheck,
  Flag,
  GripVertical,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useMemo, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { toast } from "sonner";
import type { BoardColumn, KanbanCard, Workspace } from "../../../shared/types";
import {
  useCreateCard,
  useMoveColumn,
  useReorderCards,
  useUpdateColumn,
  type CardPositionUpdate,
} from "../../lib/workspace-mutations";
import { cn, stripMarkdown } from "../../lib/utils";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";

interface BoardProps {
  workspace: Workspace;
  onOpenCard: (card: KanbanCard) => void;
  onRenameColumn: (column: BoardColumn) => void;
  onDeleteColumn: (column: BoardColumn) => void;
  onAddColumn: () => void;
}

export function Board({ workspace, onOpenCard, onRenameColumn, onDeleteColumn, onAddColumn }: BoardProps) {
  const projectId = workspace.project.id;
  const reorderCards = useReorderCards(projectId);
  const [activeId, setActiveId] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const columns = useMemo(
    () =>
      [...workspace.columns].sort(
        (a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at),
      ),
    [workspace.columns],
  );

  const cardsByColumn = useMemo(() => {
    const map = new Map<string, KanbanCard[]>();
    for (const column of columns) map.set(column.id, []);
    for (const card of workspace.cards) {
      const list = map.get(card.column_id);
      if (list) list.push(card);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at));
    }
    return map;
  }, [columns, workspace.cards]);

  const milestoneNames = useMemo(
    () => new Map(workspace.milestones.map((milestone) => [milestone.id, milestone.title])),
    [workspace.milestones],
  );

  const activeCard = activeId ? workspace.cards.find((card) => card.id === activeId) ?? null : null;

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);
    if (!over) return;

    const activeCardId = String(active.id);
    const overId = String(over.id);
    if (overId === activeCardId) return;

    const moving = workspace.cards.find((card) => card.id === activeCardId);
    if (!moving) return;

    // Start from the current order as lists of card ids per column.
    const lists = new Map<string, string[]>();
    for (const column of columns) {
      lists.set(
        column.id,
        (cardsByColumn.get(column.id) ?? []).map((card) => card.id),
      );
    }
    const sourceList = lists.get(moving.column_id);
    if (!sourceList) return;

    let targetColumnId: string;
    if (overId.startsWith("col:")) {
      targetColumnId = overId.slice(4);
    } else {
      const overCard = workspace.cards.find((card) => card.id === overId);
      if (!overCard) return;
      targetColumnId = overCard.column_id;
    }
    if (!lists.has(targetColumnId)) return;

    const oldIndex = sourceList.indexOf(activeCardId);
    if (oldIndex < 0) return;
    sourceList.splice(oldIndex, 1);

    const destList = lists.get(targetColumnId);
    if (!destList) return;

    let insertAt: number;
    if (overId.startsWith("col:")) {
      insertAt = destList.length;
    } else {
      const destIndex = destList.indexOf(overId);
      if (destIndex < 0) return;
      if (moving.column_id === targetColumnId) {
        const overOriginalIndex = (cardsByColumn.get(targetColumnId) ?? []).findIndex(
          (card) => card.id === overId,
        );
        insertAt = oldIndex < overOriginalIndex ? destIndex + 1 : destIndex;
      } else {
        insertAt = destIndex;
      }
    }
    destList.splice(insertAt, 0, activeCardId);

    let changed = false;
    for (const column of columns) {
      const before = (cardsByColumn.get(column.id) ?? []).map((card) => card.id);
      const after = lists.get(column.id) ?? [];
      if (before.length !== after.length || before.some((id, index) => id !== after[index])) {
        changed = true;
        break;
      }
    }
    if (!changed) return;

    const now = new Date().toISOString();
    const nextCards: KanbanCard[] = workspace.cards.map((card) => ({ ...card }));
    const byId = new Map(nextCards.map((card) => [card.id, card]));
    const updates: CardPositionUpdate[] = [];
    for (const column of columns) {
      (lists.get(column.id) ?? []).forEach((id, index) => {
        const card = byId.get(id);
        if (!card) return;
        if (card.column_id !== column.id) {
          card.column_id = column.id;
          card.updated_at = now;
        }
        card.position = index + 1;
        updates.push({ id, column_id: column.id, position: index + 1 });
      });
    }
    if (updates.length > 0) reorderCards.mutate({ updates, nextCards });
  };

  const describeItem = (id: string | number): string => {
    const raw = String(id);
    const columnId = raw.startsWith("col:") ? raw.slice(4) : raw;
    const column = workspace.columns.find((entry) => entry.id === columnId);
    if (column) return `${column.name} column`;
    const card = workspace.cards.find((entry) => entry.id === raw);
    return card ? `card "${card.title}"` : "item";
  };
  const targetColumnName = (id: string | number): string => {
    const raw = String(id);
    const columnId = raw.startsWith("col:")
      ? raw.slice(4)
      : (workspace.cards.find((card) => card.id === raw)?.column_id ?? raw);
    return workspace.columns.find((entry) => entry.id === columnId)?.name ?? "another";
  };

  const cardCount = workspace.cards.length;

  return (
    <div>
      <p className="mb-3 hidden text-xs text-muted-foreground sm:block">
        Drag the grip handle to reorder cards or move them between columns. Arrow keys work too.
      </p>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setActiveId(null)}
        accessibility={{
          announcements: {
            onDragStart: ({ active }) => `Picked up ${describeItem(active.id)}.`,
            onDragOver: ({ active, over }) =>
              over ? `${describeItem(active.id)} is over ${describeItem(over.id)}.` : undefined,
            onDragEnd: ({ active, over }) =>
              over
                ? `Dropped ${describeItem(active.id)} in the ${targetColumnName(over.id)} column.`
                : `Dropped ${describeItem(active.id)}.`,
            onDragCancel: ({ active }) => `Cancelled moving ${describeItem(active.id)}.`,
          },
          screenReaderInstructions: {
            draggable:
              "Press Space to pick up a card. Use the arrow keys to move it, then press Space to drop it. Press Escape to cancel.",
          },
        }}
      >
        <div className="-mx-1 flex items-stretch gap-3.5 overflow-x-auto px-1 pb-3 sm:gap-4">
          {columns.map((column, index) => (
            <BoardColumnView
              key={column.id}
              projectId={projectId}
              column={column}
              cards={cardsByColumn.get(column.id) ?? []}
              isFirst={index === 0}
              isLast={index === columns.length - 1}
              canDelete={columns.length > 1}
              milestoneNames={milestoneNames}
              onOpenCard={onOpenCard}
              onRename={onRenameColumn}
              onDelete={onDeleteColumn}
            />
          ))}
          <button
            type="button"
            onClick={onAddColumn}
            className="flex h-11 w-[260px] shrink-0 items-center justify-center gap-2 self-start rounded-xl border border-dashed border-input/80 text-[13px] font-medium text-foreground/75 transition-colors hover:border-ring hover:bg-brand-soft/40 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:w-[280px]"
          >
            <Plus className="size-4" aria-hidden="true" />
            Add column
          </button>
        </div>

        <DragOverlay>
          {activeCard ? (
            <CardBody
              card={activeCard}
              milestoneName={
                activeCard.milestone_id ? milestoneNames.get(activeCard.milestone_id) : undefined
              }
              overlay
            />
          ) : null}
        </DragOverlay>
      </DndContext>

      {cardCount === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">
          The board is empty. Use “Add a card” inside any column, or promote an idea from the Ideas tab.
        </p>
      ) : null}
    </div>
  );
}

function BoardColumnView({
  projectId,
  column,
  cards,
  isFirst,
  isLast,
  canDelete,
  milestoneNames,
  onOpenCard,
  onRename,
  onDelete,
}: {
  projectId: string;
  column: BoardColumn;
  cards: KanbanCard[];
  isFirst: boolean;
  isLast: boolean;
  canDelete: boolean;
  milestoneNames: Map<string, string>;
  onOpenCard: (card: KanbanCard) => void;
  onRename: (column: BoardColumn) => void;
  onDelete: (column: BoardColumn) => void;
}) {
  const moveColumn = useMoveColumn(projectId);
  const updateColumn = useUpdateColumn(projectId);
  const { setNodeRef, isOver } = useDroppable({
    id: `col:${column.id}`,
    data: { type: "column", columnId: column.id },
  });
  const [adding, setAdding] = useState(false);

  return (
    <section
      aria-label={`${column.name} column`}
      className="flex w-[264px] shrink-0 snap-start flex-col rounded-xl border border-border bg-muted/50 sm:w-[288px]"
    >
      <header className="flex items-center justify-between gap-1.5 px-3 pb-2 pt-3">
        <div className="flex min-w-0 items-center gap-1.5">
          {column.is_done ? (
            <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
              <Check className="size-2.5" strokeWidth={3} aria-hidden="true" />
            </span>
          ) : null}
          <h3 className="truncate text-[13px] font-semibold text-foreground">{column.name}</h3>
          <span className="shrink-0 rounded-full bg-card px-1.5 py-0.5 font-mono text-[10px] leading-4 text-muted-foreground">
            {cards.length}
          </span>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="iconSm" className="size-7 shrink-0" aria-label={`Actions for ${column.name}`}>
              <MoreHorizontal aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => onRename(column)}>
              <Pencil aria-hidden="true" />
              Rename column
            </DropdownMenuItem>
            <DropdownMenuItem disabled={isFirst} onSelect={() => moveColumn.mutate({ id: column.id, direction: "left" })}>
              <ArrowLeft aria-hidden="true" />
              Move left
            </DropdownMenuItem>
            <DropdownMenuItem disabled={isLast} onSelect={() => moveColumn.mutate({ id: column.id, direction: "right" })}>
              <ArrowRight aria-hidden="true" />
              Move right
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() =>
                updateColumn.mutate(
                  { id: column.id, is_done: !column.is_done },
                  {
                    onSuccess: () =>
                      toast.success(
                        column.is_done
                          ? `“${column.name}” no longer counts as done`
                          : `Cards in “${column.name}” now count as done`,
                      ),
                  },
                )
              }
            >
              <CircleCheck aria-hidden="true" />
              {column.is_done ? "Unmark done column" : "Mark as done column"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="danger" disabled={!canDelete} onSelect={() => onDelete(column)}>
              <Trash2 aria-hidden="true" />
              Delete column
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <div
        ref={setNodeRef}
        className={cn(
          "flex min-h-[96px] flex-1 flex-col gap-2 rounded-b-xl px-2.5 pb-2 transition-colors",
          isOver && "bg-brand-soft/50",
        )}
      >
        <SortableContext items={cards.map((card) => card.id)} strategy={verticalListSortingStrategy}>
          {cards.map((card) => (
            <SortableCard
              key={card.id}
              card={card}
              milestoneName={card.milestone_id ? milestoneNames.get(card.milestone_id) : undefined}
              onOpen={() => onOpenCard(card)}
            />
          ))}
        </SortableContext>
        {cards.length === 0 ? (
          <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-input/60 px-3 py-6 text-center text-xs text-muted-foreground">
            Drop cards here
          </div>
        ) : null}
      </div>

      <div className="px-2.5 pb-2.5">
        {adding ? (
          <AddCardForm projectId={projectId} columnId={column.id} onClose={() => setAdding(false)} />
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            Add a card
          </button>
        )}
      </div>
    </section>
  );
}

function SortableCard({
  card,
  milestoneName,
  onOpen,
}: {
  card: KanbanCard;
  milestoneName?: string;
  onOpen: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: card.id,
    data: { type: "card", columnId: card.column_id },
  });
  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "group relative rounded-lg border border-border bg-card shadow-xs transition-colors hover:border-input",
        isDragging && "z-10 opacity-40",
      )}
    >
      <CardBody
        card={card}
        milestoneName={milestoneName}
        onOpen={onOpen}
        dragHandle={
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label={`Drag ${card.title}`}
            className="inline-flex size-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground opacity-100 transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
          >
            <GripVertical className="size-3.5" aria-hidden="true" />
          </button>
        }
      />
    </div>
  );
}

function CardBody({
  card,
  milestoneName,
  onOpen,
  dragHandle,
  overlay = false,
}: {
  card: KanbanCard;
  milestoneName?: string;
  onOpen?: () => void;
  dragHandle?: ReactNode;
  overlay?: boolean;
}) {
  const preview = stripMarkdown(card.description_md);
  return (
    <div
      className={cn(
        "flex items-start gap-1.5",
        overlay
          ? "w-[264px] rotate-2 cursor-grabbing rounded-xl border border-input bg-card p-2.5 shadow-xl shadow-black/25 sm:w-[272px]"
          : "p-2.5",
      )}
    >
      <div className="min-w-0 flex-1 pl-0.5">
        <button
          type="button"
          onClick={onOpen}
          disabled={overlay}
          className="block w-full rounded-sm text-left text-[13.5px] font-medium leading-snug text-foreground transition-colors hover:text-brand-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {card.title}
        </button>
        {preview ? (
          <p className="mt-1 line-clamp-2 break-words text-xs leading-relaxed text-foreground/75">{preview}</p>
        ) : null}
        {milestoneName || card.tags.length > 0 ? (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {milestoneName ? (
              <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-violet-soft px-1.5 py-0.5 text-[10.5px] font-medium leading-4 text-violet">
                <Flag className="size-2.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{milestoneName}</span>
              </span>
            ) : null}
            {card.tags.slice(0, 2).map((tag) => (
              <span
                key={tag}
                className="rounded-md bg-muted px-1.5 py-0.5 text-[10.5px] font-medium leading-4 text-foreground/75"
              >
                #{tag}
              </span>
            ))}
            {card.tags.length > 2 ? (
              <span className="text-[10px] text-muted-foreground">+{card.tags.length - 2}</span>
            ) : null}
          </div>
        ) : null}
      </div>
      {dragHandle ?? (overlay ? null : <span className="size-6 shrink-0" aria-hidden="true" />)}
    </div>
  );
}

function AddCardForm({
  projectId,
  columnId,
  onClose,
}: {
  projectId: string;
  columnId: string;
  onClose: () => void;
}) {
  const createCard = useCreateCard(projectId);
  const [title, setTitle] = useState("");

  const submit = async () => {
    const text = title.trim();
    if (!text) {
      onClose();
      return;
    }
    try {
      await createCard.mutateAsync({ title: text, column_id: columnId });
      setTitle("");
    } catch {
      // The hook shows the error toast; keep the form open so the text is not lost.
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  return (
    <form onSubmit={onSubmit} className="rounded-xl border border-border bg-card p-2 shadow-sm">
      <textarea
        autoFocus
        rows={2}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Card title"
        aria-label="New card title"
        maxLength={160}
        className="w-full resize-none bg-transparent px-0.5 text-[13.5px] leading-snug text-foreground outline-none placeholder:text-muted-foreground"
      />
      <div className="mt-1.5 flex items-center justify-between gap-1.5">
        <span className="hidden pl-0.5 text-[10.5px] text-muted-foreground sm:block">Enter adds · Esc closes</span>
        <div className="ml-auto flex items-center gap-1.5">
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            className="h-7 px-2 text-xs"
            disabled={!title.trim() || createCard.isPending}
          >
            Add card
          </Button>
        </div>
      </div>
    </form>
  );
}
