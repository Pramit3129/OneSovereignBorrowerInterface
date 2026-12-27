"use client";

import { useEffect, useState } from "react";

import { setSignedOut } from "@/lib/auth";
import { type CaseDocument, checkFile, DocumentError, type DocumentStep, uploadDocument } from "@/lib/documents";

export type Upload = {
  id: number;
  step: DocumentStep;
  file: File;
  progress: number;
  error: string | null;
  canRetry: boolean;
};

// Errors that mean the page itself is out of date, not that this one file is bad.
const PAGE_CODES = ["consent_required", "not_approved", "case_not_found"];

let nextId = 1;

/*
 * The files being uploaded on a page. Each one runs and fails on its own; a finished one leaves the
 * list and is handed to onUploaded.
 */
export function useUploads(caseId: string, onUploaded: (document: CaseDocument) => void, onOutdated: () => void) {
  const [uploads, setUploads] = useState<Upload[]>([]);
  // Read out by screen readers: only when a file starts, is added or fails.
  const [announcement, setAnnouncement] = useState("");

  const uploading = uploads.some((upload) => upload.error === null);

  // Leaving the page would cancel the uploads, so the browser asks first.
  useEffect(() => {
    if (!uploading) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [uploading]);

  function change(id: number, changes: Partial<Upload>) {
    setUploads((current) => current.map((upload) => (upload.id === id ? { ...upload, ...changes } : upload)));
  }

  function remove(id: number) {
    setUploads((current) => current.filter((upload) => upload.id !== id));
  }

  async function run(id: number, step: DocumentStep, file: File) {
    setAnnouncement("Uploading " + file.name);
    try {
      const document = await uploadDocument(caseId, step.type, file, (progress) => change(id, { progress }), step.customRequestId);
      remove(id);
      onUploaded(document);
      setAnnouncement(file.name + " added");
    } catch (error) {
      if (!(error instanceof DocumentError)) throw error;
      change(id, { error: error.message });
      setAnnouncement(file.name + " failed. " + error.message);
      if (error.status === 401) setSignedOut();
      else if (PAGE_CODES.includes(error.code)) onOutdated();
    }
  }

  function addFiles(step: DocumentStep, files: File[]) {
    for (const file of files) {
      const id = nextId++;
      const problem = checkFile(file);
      const upload: Upload = { id, step, file, progress: 0, error: problem, canRetry: problem === null };
      setUploads((current) => [...current, upload]);
      if (problem) setAnnouncement(file.name + " failed. " + problem);
      else void run(id, step, file);
    }
  }

  // Starts again from the first step: the old upload URL may have expired.
  function retry(upload: Upload) {
    change(upload.id, { progress: 0, error: null });
    void run(upload.id, upload.step, upload.file);
  }

  return { uploads, uploading, announcement, addFiles, retry, remove };
}
