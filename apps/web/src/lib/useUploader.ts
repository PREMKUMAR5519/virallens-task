"use client";

import { useCallback, useState } from "react";
import { api, ApiError } from "./api";

export const ACCEPT_EXT = [".pdf", ".docx", ".txt", ".md", ".csv"];
export const ACCEPT = ACCEPT_EXT.join(",");

function isAccepted(file: File) {
  const name = file.name.toLowerCase();
  return ACCEPT_EXT.some((ext) => name.endsWith(ext));
}

/** Shared upload state so the sidebar card, the picker and window-level drag-and-drop behave the same. */
export function useUploader(onChanged: () => void) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = useCallback(
    async (files: FileList | File[] | null, replaceId?: string) => {
      const list = Array.from(files ?? []);
      if (list.length === 0) return;
      const rejected = list.filter((f) => !isAccepted(f));
      const accepted = list.filter(isAccepted);
      setError(rejected.length ? `Skipped ${rejected.map((f) => f.name).join(", ")}: only PDF, DOCX, TXT, MD or CSV.` : null);
      if (accepted.length === 0) return;
      setUploading(true);
      try {
        if (replaceId) await api.upload(accepted[0], replaceId);
        else for (const f of accepted) await api.upload(f);
        onChanged();
      } catch (e) {
        setError(e instanceof ApiError ? e.message : "Upload failed");
      } finally {
        setUploading(false);
      }
    },
    [onChanged],
  );

  return { upload, uploading, error, clearError: () => setError(null) };
}
