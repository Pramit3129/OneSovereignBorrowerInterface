"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import { type CaseDocument, type CaseDocuments, DOCUMENT_INFO, type DocumentStep } from "@/lib/documents";

import { StateIcon } from "../state-icon";
import { CaseGate, type CaseView, MessageCard } from "./case-gate";
import { Dropzone } from "./dropzone";
import { UploadList } from "./upload-list";
import { type Upload, useUploads } from "./use-uploads";

export function DocumentsView({ caseId }: { caseId: string }) {
  return (
    <CaseGate caseId={caseId}>
      {(view) => {
        if (!view.data.consentUploaded) return <ConsentFirst caseId={caseId} />;
        if (view.data.requests.length === 0 && view.data.customRequests.length === 0) {
          return <MessageCard title="Nothing to upload right now" text="Your broker hasn't asked for any documents." />;
        }
        return <Checklist caseId={caseId} view={view} />;
      }}
    </CaseGate>
  );
}

function ConsentFirst({ caseId }: { caseId: string }) {
  return (
    <MessageCard title="Sign the consent form first" text="We need your signed consent before you can upload documents.">
      <Link href={"/cases/" + encodeURIComponent(caseId) + "/consent"} className="btn btn-primary">
        Go to the consent page
      </Link>
    </MessageCard>
  );
}

const CUSTOM_DESCRIPTION = "Your broker asked for this document.";

// The default types and the broker's own fields as one list, required first.
function buildSteps(data: CaseDocuments) {
  const steps: DocumentStep[] = [];
  for (const request of data.requests) {
    const info = DOCUMENT_INFO[request.type];
    steps.push({ key: request.type, type: request.type, customRequestId: null, label: info.label, description: info.description, required: request.required });
  }
  for (const custom of data.customRequests) {
    steps.push({ key: custom.id, type: "OTHER", customRequestId: custom.id, label: custom.label, description: CUSTOM_DESCRIPTION, required: custom.required });
  }
  const required = steps.filter((step) => step.required);
  const optional = steps.filter((step) => !step.required);
  return [...required, ...optional];
}

// Both must match: a custom field's file is type OTHER but doesn't belong to "Other documents".
function filesFor(documents: CaseDocument[], step: DocumentStep) {
  return documents.filter((document) => document.type === step.type && document.customRequestId === step.customRequestId);
}

function hasFiles(documents: CaseDocument[], step: DocumentStep) {
  return filesFor(documents, step).length > 0;
}

function firstMissing(steps: DocumentStep[], documents: CaseDocument[]) {
  for (const step of steps) {
    if (!hasFiles(documents, step)) return step.key;
  }
  return steps[0].key;
}

// The next step still without files, looking past the current one and wrapping around.
function findNextMissing(steps: DocumentStep[], documents: CaseDocument[], index: number) {
  for (let offset = 1; offset < steps.length; offset++) {
    const step = steps[(index + offset) % steps.length];
    if (!hasFiles(documents, step)) return step.key;
  }
  return null;
}

function stepNote(step: DocumentStep, done: boolean, uploads: Upload[]) {
  const own = uploads.filter((upload) => upload.step.key === step.key);
  if (own.some((upload) => upload.error !== null)) return "Needs attention";
  if (own.length > 0) return "Uploading…";
  if (done) return "Done";
  if (step.required) return "Required";
  return "Optional";
}

function Checklist({ caseId, view }: { caseId: string; view: CaseView }) {
  const { data, addDocument, reload } = view;
  const { uploads, announcement, addFiles, retry, remove } = useUploads(caseId, addDocument, reload);
  const steps = buildSteps(data);
  // Chosen once, so the page doesn't jump away when a file finishes.
  const [selected, setSelected] = useState(() => firstMissing(steps, data.documents));
  const heading = useRef<HTMLHeadingElement>(null);

  let index = steps.findIndex((step) => step.key === selected);
  // The broker may have removed this request since it was chosen.
  if (index === -1) index = 0;
  const current = steps[index];
  const files = filesFor(data.documents, current);
  const stepUploads = uploads.filter((upload) => upload.step.key === current.key);
  const next = findNextMissing(steps, data.documents, index);

  const added = steps.filter((step) => hasFiles(data.documents, step)).length;
  const requiredDone = steps.every((step) => !step.required || hasFiles(data.documents, step));
  const finished = requiredDone && added > 0;

  function open(key: string) {
    setSelected(key);
    heading.current?.focus();
  }

  let nextLabel = "Next";
  if (!current.required && files.length === 0) nextLabel = "Skip for now";

  return (
    <div className="rise-in flex flex-col gap-6">
      <div>
        <p className="text-[13px] font-medium text-[var(--color-muted)]">{data.caseName}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em]">Your documents</h1>
        <p className="mt-1 text-[15px] text-[var(--color-muted)]" aria-live="polite">
          {added} of {steps.length} added
        </p>
      </div>

      <div role="status">
        {finished && (
          <div className="pop-in flex items-start gap-3 rounded-xl bg-[var(--color-warm)] p-5">
            <span aria-hidden="true" className="mt-1">
              <StateIcon state="done" />
            </span>
            <div>
              <h2 className="text-base font-semibold">All the required documents are in</h2>
              <p className="text-[15px] leading-6 text-[var(--color-muted)]">Your broker has been notified. You can still add more.</p>
            </div>
          </div>
        )}
      </div>

      <div className="grid items-start gap-5 md:grid-cols-[16rem_minmax(0,1fr)]">
        <nav aria-label="Requested documents">
          <ol className="flex flex-col gap-1">
            {steps.map((step) => {
              const done = hasFiles(data.documents, step);
              const active = step.key === current.key;
              return (
                <li key={step.key}>
                  <button
                    type="button"
                    onClick={() => open(step.key)}
                    aria-current={active ? "step" : undefined}
                    className={"flex w-full cursor-pointer items-center gap-3 rounded-[10px] px-3 py-2.5 text-left transition-colors duration-150 hover:bg-[var(--color-warm)] " + (active ? "bg-[var(--color-warm)]" : "")}
                  >
                    <span aria-hidden="true" className="flex shrink-0">
                      <StateIcon state={done ? "done" : "todo"} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{step.label}</span>
                      <span className="block text-xs text-[var(--color-muted)]">{stepNote(step, done, uploads)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <section className="card flex flex-col gap-4 p-5 sm:p-6">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 ref={heading} tabIndex={-1} className="min-w-0 break-words text-lg font-semibold tracking-[-0.01em]">
                {current.label}
              </h2>
              <span className="chip">{current.required ? "Required" : "Optional"}</span>
            </div>
            <p className="mt-1 text-[15px] leading-6 text-[var(--color-muted)]">{current.description}</p>
          </div>

          <Dropzone title={files.length > 0 ? "Add more files" : "Upload your files"} multiple onFiles={(chosen) => addFiles(current, chosen)} />
          <UploadList documents={files} uploads={stepUploads} onRetry={retry} onRemove={remove} />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] text-[var(--color-muted)]">Added the wrong file? Your broker can move or remove it.</p>
            {next && (
              <button type="button" onClick={() => open(next)} className="btn btn-primary ml-auto">
                {nextLabel}
              </button>
            )}
          </div>
        </section>
      </div>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
