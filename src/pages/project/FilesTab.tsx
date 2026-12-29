import {
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  MoreHorizontal,
  Pencil,
  Trash2,
  Upload,
  UploadCloud,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from "react";
import { toast } from "sonner";
import { MAX_UPLOAD_BYTES, type Resource } from "../../../shared/types";
import { NameDialog } from "../../components/project/NameDialog";
import { ResourcePreviewDialog } from "../../components/project/ResourcePreviewDialog";
import { Spinner } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../../components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../components/ui/dropdown-menu";
import { EmptyState } from "../../components/ui/empty-state";
import { Field, Input } from "../../components/ui/input";
import { useResourceBlobUrl } from "../../hooks/use-resource-blob";
import { downloadResourceFile } from "../../lib/offline/files";
import { useAddLink, useDeleteResource, useUpdateResource, useUploadResource } from "../../lib/workspace-mutations";
import {
  cn,
  copyToClipboard,
  fileExtension,
  formatBytes,
  formatRelative,
  hostnameOf,
  isImageMime,
} from "../../lib/utils";
import { useProjectWorkspace } from "./useProjectWorkspace";

const MAX_MB = Math.round(MAX_UPLOAD_BYTES / (1024 * 1024));

interface KindMeta {
  label: string;
  icon: LucideIcon;
  tone: string;
}

function kindMeta(resource: Resource): KindMeta {
  if (resource.kind === "link") return { label: "Link", icon: Link2, tone: "bg-info-soft text-info" };
  if (isImageMime(resource.mime_type)) return { label: "Image", icon: ImageIcon, tone: "bg-violet-soft text-violet" };
  if (resource.mime_type === "application/pdf") return { label: "PDF", icon: FileText, tone: "bg-danger-soft text-danger" };
  const ext = fileExtension(resource.title);
  return { label: ext ? ext.toUpperCase() : "Text", icon: FileCode2, tone: "bg-accent-soft text-accent-strong" };
}

export function FilesTab() {
  const ws = useProjectWorkspace();
  const projectId = ws.project.id;
  const upload = useUploadResource(projectId);
  const updateResource = useUpdateResource(projectId);
  const deleteResource = useDeleteResource(projectId);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [preview, setPreview] = useState<Resource | null>(null);
  const [linkDialog, setLinkDialog] = useState<{ open: boolean; resource: Resource | null }>({
    open: false,
    resource: null,
  });
  const [renaming, setRenaming] = useState<Resource | null>(null);
  const [deleting, setDeleting] = useState<Resource | null>(null);

  const resources = useMemo(
    () => [...ws.resources].sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [ws.resources],
  );
  const fileCount = resources.filter((resource) => resource.kind === "file").length;
  const linkCount = resources.length - fileCount;

  const handleFiles = async (incoming: Iterable<File>) => {
    const files = Array.from(incoming);
    if (files.length === 0) return;
    for (const file of files) {
      if (file.size > MAX_UPLOAD_BYTES) {
        toast.error(`${file.name} is ${formatBytes(file.size)}. The limit is ${MAX_MB} MB per file.`);
        continue;
      }
      setUploading((current) => [...current, file.name]);
      try {
        await upload.mutateAsync(file);
        toast.success(`Uploaded ${file.name}`);
      } catch {
        // The hook shows the error toast.
      } finally {
        setUploading((current) => {
          const index = current.indexOf(file.name);
          if (index < 0) return current;
          const next = [...current];
          next.splice(index, 1);
          return next;
        });
      }
    }
  };

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer?.types?.includes("Files")) return;
    event.preventDefault();
    if (!dragOver) setDragOver(true);
  };

  const onDragLeave = (event: DragEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next && event.currentTarget.contains(next)) return;
    setDragOver(false);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer?.files?.length) return;
    event.preventDefault();
    setDragOver(false);
    void handleFiles(event.dataTransfer.files);
  };

  const copyLink = async (resource: Resource) => {
    const ok = await copyToClipboard(resource.url_or_path);
    if (ok) toast.success("Link copied");
    else toast.error("Could not copy the link.");
  };

  const downloadFile = async (resource: Resource) => {
    try {
      await downloadResourceFile(resource);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not download the file.");
    }
  };

  return (
    <div
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className="relative"
    >
      {dragOver ? (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-bg/70 p-6 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-2 rounded-3xl border-2 border-dashed border-accent bg-surface px-10 py-8 text-center shadow-2xl">
            <UploadCloud className="size-8 text-accent-strong" aria-hidden="true" />
            <p className="font-display text-lg font-semibold text-text">Drop files to upload</p>
            <p className="text-xs text-text-3">Images, PDFs, text, and code up to {MAX_MB} MB each</p>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-text-2">
          {resources.length === 0 ? (
            "Nothing saved yet"
          ) : (
            <>
              <span className="font-medium text-text">{fileCount}</span> {fileCount === 1 ? "file" : "files"} ·{" "}
              <span className="font-medium text-text">{linkCount}</span> {linkCount === 1 ? "link" : "links"}
            </>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => setLinkDialog({ open: true, resource: null })}>
            <Link2 aria-hidden="true" />
            Add link
          </Button>
          <Button variant="primary" onClick={() => fileInputRef.current?.click()}>
            <Upload aria-hidden="true" />
            Upload files
          </Button>
        </div>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        aria-label="Upload files"
        onChange={(event) => {
          const files = event.target.files ? Array.from(event.target.files) : [];
          event.target.value = "";
          void handleFiles(files);
        }}
      />

      {uploading.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-2" aria-live="polite">
          {uploading.map((name, index) => (
            <span
              key={`${name}-${index}`}
              className="inline-flex max-w-full items-center gap-2 rounded-full border border-border bg-surface px-2.5 py-1 text-xs text-text-2"
            >
              <Spinner className="size-3 shrink-0" />
              <span className="truncate">Uploading {name}…</span>
            </span>
          ))}
        </div>
      ) : null}

      {resources.length === 0 ? (
        <div className="mt-5">
          <EmptyState
            icon={FolderOpen}
            title="Keep files and links close"
            description={`Drop in wireframes, screenshots, PDFs, docs, or code files up to ${MAX_MB} MB. Save links to designs and references so they stay with the project.`}
            action={
              <Button variant="primary" onClick={() => fileInputRef.current?.click()}>
                <Upload aria-hidden="true" />
                Upload files
              </Button>
            }
            secondary={
              <Button variant="secondary" onClick={() => setLinkDialog({ open: true, resource: null })}>
                <Link2 aria-hidden="true" />
                Add link
              </Button>
            }
          />
        </div>
      ) : (
        <>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {resources.map((resource) => {
              const meta = kindMeta(resource);
              const Icon = meta.icon;
              const isImage = resource.kind === "file" && isImageMime(resource.mime_type);
              return (
                <article
                  key={resource.id}
                  className="group relative flex flex-col overflow-hidden rounded-2xl border border-border bg-surface transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-[0_12px_30px_-18px_rgba(0,0,0,0.3)] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent"
                >
                  {isImage ? (
                    <div className="h-36 overflow-hidden border-b border-border bg-surface-2/60">
                      <ResourceThumb resourceId={resource.id} title={resource.title} />
                    </div>
                  ) : null}

                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span
                          className={cn(
                            "inline-flex size-9 shrink-0 items-center justify-center rounded-xl",
                            meta.tone,
                          )}
                          aria-hidden="true"
                        >
                          <Icon className="size-4" />
                        </span>
                        <div className="min-w-0">
                          <h3 className="break-words text-sm font-medium leading-snug text-text">
                            {resource.kind === "link" ? (
                              <a
                                href={resource.url_or_path}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded-sm outline-none transition-colors hover:text-accent-strong after:absolute after:inset-0 after:rounded-2xl"
                              >
                                {resource.title}
                              </a>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setPreview(resource)}
                                className="rounded-sm text-left outline-none transition-colors hover:text-accent-strong"
                              >
                                {resource.title}
                              </button>
                            )}
                          </h3>
                          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-text-3">
                            <span>{meta.label}</span>
                            {resource.kind === "file" ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{formatBytes(resource.size_bytes)}</span>
                              </>
                            ) : null}
                            <span aria-hidden="true">·</span>
                            <span>{formatRelative(resource.created_at)}</span>
                          </p>
                          {resource.kind === "link" ? (
                            <p className="mt-1 truncate text-xs text-text-3">{hostnameOf(resource.url_or_path)}</p>
                          ) : null}
                        </div>
                      </div>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="iconSm"
                            className="relative z-10 -mr-1 -mt-1 size-7 shrink-0"
                            aria-label={`Actions for ${resource.title}`}
                          >
                            <MoreHorizontal aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {resource.kind === "file" ? (
                            <>
                              <DropdownMenuItem onSelect={() => setPreview(resource)}>
                                <Eye aria-hidden="true" />
                                Preview
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => void downloadFile(resource)}>
                                <Download aria-hidden="true" />
                                Download
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => setRenaming(resource)}>
                                <Pencil aria-hidden="true" />
                                Rename
                              </DropdownMenuItem>
                            </>
                          ) : (
                            <>
                              <DropdownMenuItem
                                onSelect={() => window.open(resource.url_or_path, "_blank", "noopener,noreferrer")}
                              >
                                <ExternalLink aria-hidden="true" />
                                Open link
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => void copyLink(resource)}>
                                <Copy aria-hidden="true" />
                                Copy link
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => setLinkDialog({ open: true, resource })}>
                                <Pencil aria-hidden="true" />
                                Edit link
                              </DropdownMenuItem>
                            </>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="danger" onSelect={() => setDeleting(resource)}>
                            <Trash2 aria-hidden="true" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          <p className="mt-4 text-center text-xs text-text-3">
            Drag files anywhere on this page to upload. Images, PDFs, text, and code up to {MAX_MB} MB each.
          </p>
        </>
      )}

      <ResourcePreviewDialog
        resource={preview}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
      />

      <LinkDialog
        open={linkDialog.open}
        onOpenChange={(open) => setLinkDialog((current) => ({ ...current, open }))}
        projectId={projectId}
        resource={linkDialog.resource}
      />

      <NameDialog
        open={Boolean(renaming)}
        onOpenChange={(open) => {
          if (!open) setRenaming(null);
        }}
        title="Rename file"
        label="File name"
        initialValue={renaming?.title ?? ""}
        submitLabel="Save name"
        maxLength={160}
        onSubmit={async (title) => {
          if (!renaming) return;
          await updateResource.mutateAsync({ id: renaming.id, patch: { title } });
          toast.success("File renamed");
        }}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={`Remove “${deleting?.title ?? "this item"}”?`}
        description={
          deleting?.kind === "file"
            ? "This deletes the file from the project and its storage. This cannot be undone."
            : "This removes the link from the project. This cannot be undone."
        }
        confirmLabel={deleting?.kind === "link" ? "Remove link" : "Delete file"}
        onConfirm={async () => {
          if (!deleting) return;
          await deleteResource.mutateAsync({ id: deleting.id });
          setDeleting(null);
        }}
      />
    </div>
  );
}

function ResourceThumb({ resourceId, title }: { resourceId: string; title: string }) {
  const { url, loading, error } = useResourceBlobUrl(resourceId, true);
  if (url) {
    return (
      <img
        src={url}
        alt={title}
        className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
    );
  }
  return (
    <div className="flex size-full items-center justify-center text-text-3">
      {loading ? <Spinner /> : <ImageIcon className="size-5" aria-hidden="true" />}
      <span className="sr-only">{error ? "Preview unavailable" : "Loading preview"}</span>
    </div>
  );
}

function LinkDialog({
  open,
  onOpenChange,
  projectId,
  resource,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  resource: Resource | null;
}) {
  const addLink = useAddLink(projectId);
  const updateResource = useUpdateResource(projectId);
  const resourceId = resource?.id ?? null;

  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setUrl(resource?.url_or_path ?? "");
    setTitle(resource?.title ?? "");
    setError(null);
    // Reset only when the dialog opens or switches to another link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, resourceId]);

  const pending = addLink.isPending || updateResource.isPending;
  const editing = Boolean(resource);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedUrl = url.trim();
    if (!/^https?:\/\//i.test(trimmedUrl)) {
      setError("Links must start with http:// or https://.");
      return;
    }
    try {
      if (resource) {
        await updateResource.mutateAsync({
          id: resource.id,
          patch: { url: trimmedUrl, ...(title.trim() ? { title: title.trim() } : {}) },
        });
        toast.success("Link updated");
      } else {
        await addLink.mutateAsync({ url: trimmedUrl, ...(title.trim() ? { title: title.trim() } : {}) });
        toast.success("Link saved");
      }
      onOpenChange(false);
    } catch {
      // The hook shows the error toast and the dialog stays open.
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!pending ? onOpenChange(next) : undefined)}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit link" : "Add a link"}</DialogTitle>
          <DialogDescription>
            Save a design file, doc, repo, or reference so it stays one click away from the project.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-4">
          <Field label="URL" htmlFor="link-url">
            <Input
              id="link-url"
              autoFocus
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                if (error) setError(null);
              }}
              placeholder="https://figma.com/file/…"
              inputMode="url"
              maxLength={2000}
            />
            {error ? (
              <p className="text-xs text-danger" role="alert">
                {error}
              </p>
            ) : null}
          </Field>
          <Field label="Title" htmlFor="link-title" hint="Leave empty to use the site name.">
            <Input
              id="link-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Figma design file"
              maxLength={160}
            />
          </Field>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={pending || !url.trim()}>
              {pending ? "Saving…" : editing ? "Save changes" : "Save link"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
