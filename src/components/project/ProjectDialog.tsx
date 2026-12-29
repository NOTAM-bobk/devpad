import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  COLOR_KEYS,
  PROJECT_COLORS,
  PROJECT_STATUSES,
  STATUS_LABELS,
  type ColorKey,
  type Project,
  type ProjectStatus,
  type ProjectSummary,
} from "../../../shared/types";
import { useCreateProject, useUpdateProject } from "../../lib/mutations";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Field, Input, Textarea } from "../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { TagInput } from "../ui/tag-input";

interface ProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project?: Project | ProjectSummary | null;
  onSaved?: (project: ProjectSummary) => void;
}

export function ProjectDialog({ open, onOpenChange, project, onSaved }: ProjectDialogProps) {
  const editing = Boolean(project);
  const createProject = useCreateProject();
  const updateProject = useUpdateProject();
  const pending = createProject.isPending || updateProject.isPending;

  const [name, setName] = useState("");
  const [summary, setSummary] = useState("");
  const [status, setStatus] = useState<ProjectStatus>("building");
  const [color, setColor] = useState<ColorKey>("marigold");
  const [techStack, setTechStack] = useState<string[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (project) {
      setName(project.name);
      setSummary(project.summary);
      setStatus(project.status);
      setColor((COLOR_KEYS as readonly string[]).includes(project.color) ? (project.color as ColorKey) : "marigold");
      setTechStack(project.tech_stack);
      setTags(project.tags);
    } else {
      setName("");
      setSummary("");
      setStatus("building");
      setColor("marigold");
      setTechStack([]);
      setTags([]);
    }
  }, [open, project]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Give the project a name.");
      return;
    }
    setError(null);
    const payload = {
      name: trimmedName,
      summary: summary.trim(),
      status,
      color,
      tech_stack: techStack,
      tags,
    };
    try {
      if (project) {
        const data = await updateProject.mutateAsync({
          id: project.id,
          patch: payload,
          successMessage: "Project updated",
        });
        onOpenChange(false);
        onSaved?.(data.project);
      } else {
        const data = await createProject.mutateAsync(payload);
        toast.success("Project created");
        onOpenChange(false);
        onSaved?.(data.project);
      }
    } catch {
      // The mutation shows its own error toast; keep the dialog open.
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!pending ? onOpenChange(next) : undefined)}>
      <DialogContent size="lg" className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit project" : "New project"}</DialogTitle>
          <DialogDescription>
            {editing
              ? "Update the name, goal, status, and labels for this workspace."
              : "Give the idea a name and a home. You can change everything later."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-4">
          <Field label="Name" htmlFor="project-name">
            <Input
              id="project-name"
              autoFocus
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) setError(null);
              }}
              placeholder="Water Intake Tracker App"
              maxLength={120}
              aria-invalid={Boolean(error)}
            />
            {error ? (
              <p className="text-xs text-danger" role="alert">
                {error}
              </p>
            ) : null}
          </Field>

          <Field label="Summary" htmlFor="project-summary" hint="One or two lines about what this project does.">
            <Textarea
              id="project-summary"
              rows={2}
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
              placeholder="Simple mobile-first web app to log daily hydration."
              maxLength={2000}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Status" htmlFor="project-status">
              <Select value={status} onValueChange={(value) => setStatus(value as ProjectStatus)}>
                <SelectTrigger id="project-status">
                  <SelectValue placeholder="Pick a status" />
                </SelectTrigger>
                <SelectContent>
                  {PROJECT_STATUSES.map((option) => (
                    <SelectItem key={option} value={option}>
                      {STATUS_LABELS[option]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-text-2" id="project-color-label">
                Accent
              </span>
              <div className="flex h-9 items-center gap-2" role="group" aria-labelledby="project-color-label">
                {COLOR_KEYS.map((key) => {
                  const active = color === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-label={`${key} accent`}
                      aria-pressed={active}
                      onClick={() => setColor(key)}
                      className={cn(
                        "size-6 rounded-full transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                        active ? "ring-2 ring-text ring-offset-2 ring-offset-surface" : "",
                      )}
                      style={{ background: PROJECT_COLORS[key] }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          <Field label="Tech stack" htmlFor="project-stack" hint="Press Enter or comma after each item.">
            <TagInput
              id="project-stack"
              value={techStack}
              onChange={setTechStack}
              placeholder="React, Vite, Cloudflare Workers…"
            />
          </Field>

          <Field label="Tags" htmlFor="project-tags" hint="Use tags to group and filter projects.">
            <TagInput id="project-tags" value={tags} onChange={setTags} placeholder="side-project, mobile, health…" />
          </Field>

          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={pending}>
              {pending ? "Saving…" : editing ? "Save changes" : "Create project"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
