import { Download, ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Resource } from "../../../shared/types";
import { useResourceBlobUrl } from "../../hooks/use-resource-blob";
import { downloadResourceFile, getResourceBlob } from "../../lib/offline/files";
import { formatBytes, formatRelative } from "../../lib/utils";
import { Markdown } from "../Markdown";
import { Spinner } from "../ui/spinner";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";

const PREVIEW_LIMIT = 200_000;

interface ResourcePreviewDialogProps {
  resource: Resource | null;
  onOpenChange: (open: boolean) => void;
}

export function ResourcePreviewDialog({ resource, onOpenChange }: ResourcePreviewDialogProps) {
  const open = Boolean(resource);
  const resourceId = resource?.id ?? null;
  const isImage = resource?.kind === "file" && resource.mime_type.startsWith("image/");
  const isPdf = resource?.kind === "file" && resource.mime_type === "application/pdf";
  const isText =
    resource?.kind === "file" &&
    (resource.mime_type.startsWith("text/") || resource.mime_type === "application/json");
  const isMarkdown =
    resource?.kind === "file" &&
    (resource.mime_type === "text/markdown" ||
      resource.mime_type === "text/x-markdown" ||
      /\.(md|markdown)$/i.test(resource.title));

  const [text, setText] = useState<string | null>(null);
  const [textState, setTextState] = useState<"idle" | "loading" | "error">("idle");
  const [truncated, setTruncated] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [downloading, setDownloading] = useState(false);

  const media = useResourceBlobUrl(resourceId, open && (isImage || isPdf), attempt);

  useEffect(() => {
    if (!open || !resourceId || !isText) {
      setText(null);
      setTextState("idle");
      setTruncated(false);
      return;
    }
    let cancelled = false;
    setText(null);
    setTextState("loading");
    setTruncated(false);
    getResourceBlob(resourceId)
      .then(async (blob) => {
        const raw = await blob.text();
        if (cancelled) return;
        if (raw.length > PREVIEW_LIMIT) {
          setText(raw.slice(0, PREVIEW_LIMIT));
          setTruncated(true);
        } else {
          setText(raw);
        }
        setTextState("idle");
      })
      .catch(() => {
        if (!cancelled) setTextState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [open, resourceId, isText, attempt]);

  const retry = () => setAttempt((value) => value + 1);

  const handleDownload = async () => {
    if (!resource || downloading) return;
    setDownloading(true);
    try {
      await downloadResourceFile(resource);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not download the file.");
    } finally {
      setDownloading(false);
    }
  };

  const retryBlock = (
    <div className="flex h-48 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-input text-sm text-muted-foreground">
      <p>Could not load the preview.</p>
      <Button variant="secondary" size="sm" onClick={retry}>
        Try again
      </Button>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onOpenChange(false) : undefined)}>
      <DialogContent size="xl" className="sm:max-w-3xl">
        {resource ? (
          <>
            <DialogHeader className="pr-14">
              <DialogTitle className="break-words text-lg">{resource.title}</DialogTitle>
              <DialogDescription className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span>{isImage ? "Image" : isPdf ? "PDF document" : isMarkdown ? "Markdown file" : "Text file"}</span>
                <span aria-hidden="true">·</span>
                <span>{formatBytes(resource.size_bytes)}</span>
                <span aria-hidden="true">·</span>
                <span>Added {formatRelative(resource.created_at)}</span>
              </DialogDescription>
            </DialogHeader>

            <div className="mt-4">
              {isImage ? (
                media.loading ? (
                  <div className="flex h-48 items-center justify-center gap-2 rounded-xl border border-border bg-muted/40 text-sm text-muted-foreground">
                    <Spinner />
                    Loading preview…
                  </div>
                ) : media.error || !media.url ? (
                  retryBlock
                ) : (
                  <div className="flex max-h-[62dvh] items-center justify-center overflow-auto rounded-xl border border-border bg-muted/40 p-2">
                    <img
                      src={media.url}
                      alt={resource.title}
                      className="max-h-[60dvh] w-auto max-w-full rounded-lg object-contain"
                    />
                  </div>
                )
              ) : isPdf ? (
                media.loading ? (
                  <div className="flex h-48 items-center justify-center gap-2 rounded-xl border border-border bg-muted/40 text-sm text-muted-foreground">
                    <Spinner />
                    Loading preview…
                  </div>
                ) : media.error || !media.url ? (
                  retryBlock
                ) : (
                  <iframe
                    title={resource.title}
                    src={media.url}
                    className="h-[64dvh] w-full rounded-xl border border-border bg-muted/40"
                  />
                )
              ) : isText ? (
                textState === "loading" ? (
                  <div className="flex h-48 items-center justify-center gap-2 rounded-xl border border-border bg-muted/40 text-sm text-muted-foreground">
                    <Spinner />
                    Loading preview…
                  </div>
                ) : textState === "error" ? (
                  <div className="flex h-48 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-input text-sm text-muted-foreground">
                    <p>Could not load the preview.</p>
                    <Button variant="secondary" size="sm" onClick={retry}>
                      Try again
                    </Button>
                  </div>
                ) : (
                  <div>
                    {isMarkdown ? (
                      <div className="max-h-[58dvh] overflow-auto rounded-xl border border-border bg-muted/50 p-4">
                        <Markdown>{text ?? ""}</Markdown>
                      </div>
                    ) : (
                      <pre className="max-h-[58dvh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-border bg-muted/50 p-4 font-mono text-xs leading-relaxed text-foreground">
                        {text ?? ""}
                      </pre>
                    )}
                    {truncated ? (
                      <p className="mt-2 text-xs text-muted-foreground">
                        Preview cut off after {PREVIEW_LIMIT.toLocaleString("en-US")} characters. Download the file to
                        read all of it.
                      </p>
                    ) : null}
                  </div>
                )
              ) : (
                <div className="rounded-xl border border-dashed border-input p-6 text-center text-sm text-muted-foreground">
                  No preview for this file type. Download it to take a look.
                </div>
              )}
            </div>

            <DialogFooter>
              <Button variant="secondary" onClick={() => onOpenChange(false)}>
                Close
              </Button>
              {isImage || isPdf ? (
                <Button variant="secondary" asChild disabled={!media.url}>
                  <a
                    href={media.url ?? "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(event) => {
                      if (!media.url) event.preventDefault();
                    }}
                  >
                    <ExternalLink aria-hidden="true" />
                    Open in new tab
                  </a>
                </Button>
              ) : null}
              <Button variant="primary" onClick={() => void handleDownload()} disabled={downloading}>
                <Download aria-hidden="true" />
                {downloading ? "Preparing…" : "Download"}
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
