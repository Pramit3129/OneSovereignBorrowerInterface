"use client";

import { useRef, useState } from "react";

import { FILE_ACCEPT, FILE_HINT } from "@/lib/documents";

export function Dropzone({
  title,
  multiple = false,
  disabled = false,
  onFiles,
}: {
  title: string;
  multiple?: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  function take(list: FileList | null) {
    if (disabled || !list || list.length === 0) return;
    const files = Array.from(list);
    onFiles(multiple ? files : files.slice(0, 1));
  }

  function onDragOver(event: React.DragEvent) {
    // Without this the browser opens the dropped file instead.
    event.preventDefault();
    setOver(true);
  }

  function onDrop(event: React.DragEvent) {
    event.preventDefault();
    setOver(false);
    take(event.dataTransfer.files);
  }

  function onChange(event: React.ChangeEvent<HTMLInputElement>) {
    take(event.target.files);
    // So the same file can be picked again.
    event.target.value = "";
  }

  const look = over && !disabled ? "border-black bg-[var(--color-warm)]" : "border-[rgba(0,0,0,0.2)] bg-[var(--color-warm-2)]";

  return (
    <div onDragOver={onDragOver} onDragLeave={() => setOver(false)} onDrop={onDrop}>
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={disabled}
        className={
          "flex w-full cursor-pointer flex-col items-center gap-1.5 rounded-xl border border-dashed px-4 py-8 text-center transition-colors duration-150 hover:bg-[var(--color-warm)] disabled:cursor-not-allowed disabled:opacity-50 " +
          look
        }
      >
        <svg viewBox="0 0 16 16" width="22" height="22" fill="none" aria-hidden="true" className="text-[var(--color-muted)]">
          <path d="M8 10.5v-8M4.8 5.4 8 2.3l3.2 3.1M2.8 10.5v2a1 1 0 0 0 1 1h8.4a1 1 0 0 0 1-1v-2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="text-sm font-medium">{title}</span>
        <span className="text-[13px] text-[var(--color-muted)]">Drag and drop or click to choose. {FILE_HINT}.</span>
      </button>
      <input ref={input} type="file" accept={FILE_ACCEPT} multiple={multiple} onChange={onChange} className="hidden" />
    </div>
  );
}
