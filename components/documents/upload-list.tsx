"use client";

import { type CaseDocument, formatSize } from "@/lib/documents";

import { StateIcon } from "../state-icon";
import type { Upload } from "./use-uploads";

// Files already added, then the ones still uploading or failed.
export function UploadList({
  documents,
  uploads,
  onRetry,
  onRemove,
}: {
  documents: CaseDocument[];
  uploads: Upload[];
  onRetry: (upload: Upload) => void;
  onRemove: (id: number) => void;
}) {
  if (documents.length === 0 && uploads.length === 0) return null;

  return (
    <ul className="flex flex-col gap-2">
      {documents.map((document) => (
        <li key={document.documentId} className="card flex items-center gap-3 px-3.5 py-3">
          <span aria-hidden="true" className="flex shrink-0">
            <StateIcon state="done" />
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{document.filename}</span>
          <span className="shrink-0 text-xs text-[var(--color-muted)]">{formatSize(document.sizeBytes)}</span>
        </li>
      ))}
      {uploads.map((upload) => (
        <li key={upload.id} className="card rise-in px-3.5 py-3">
          <div className="flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{upload.file.name}</span>
            {upload.error === null && <UploadPercent percent={upload.progress} />}
          </div>
          {upload.error === null ? (
            <div
              role="progressbar"
              aria-label={"Uploading " + upload.file.name}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={upload.progress}
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--color-sand)]"
            >
              <span className="block h-full rounded-full bg-black transition-transform duration-150" style={{ transform: `scaleX(${upload.progress / 100})`, transformOrigin: "left" }} />
            </div>
          ) : (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-2">
              <p className="min-w-0 flex-1 text-[13px] text-[#c4321e]">{upload.error}</p>
              {upload.canRetry && (
                <button type="button" onClick={() => onRetry(upload)} className="btn btn-secondary">
                  Try again
                </button>
              )}
              <button type="button" onClick={() => onRemove(upload.id)} className="btn btn-ghost">
                Dismiss
              </button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function UploadPercent({ percent }: { percent: number }) {
  // The bytes are sent; the backend is still confirming the file.
  if (percent === 100) return <span className="shrink-0 text-xs text-[var(--color-muted)]">Finishing…</span>;
  return <span className="shrink-0 text-xs text-[var(--color-muted)] tabular-nums">{percent}%</span>;
}
