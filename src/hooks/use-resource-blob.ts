import { useEffect, useState } from "react";
import { getResourceBlob } from "../lib/offline/files";

interface BlobUrlState {
  url: string | null;
  loading: boolean;
  error: boolean;
}

/** Resolve a stored file to an object URL from the offline cache or the network. */
export function useResourceBlobUrl(resourceId: string | null | undefined, enabled = true, attempt = 0): BlobUrlState {
  const [state, setState] = useState<BlobUrlState>({
    url: null,
    loading: Boolean(enabled && resourceId),
    error: false,
  });

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    if (!enabled || !resourceId) {
      setState({ url: null, loading: false, error: false });
      return;
    }
    setState({ url: null, loading: true, error: false });
    getResourceBlob(resourceId)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setState({ url: objectUrl, loading: false, error: false });
      })
      .catch(() => {
        if (!cancelled) setState({ url: null, loading: false, error: true });
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [resourceId, enabled, attempt]);

  return state;
}
