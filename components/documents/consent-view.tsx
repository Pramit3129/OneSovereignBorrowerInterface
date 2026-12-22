"use client";

import Link from "next/link";

import { StateIcon } from "../state-icon";
import { CaseGate, type CaseView } from "./case-gate";
import { Dropzone } from "./dropzone";
import { UploadList } from "./upload-list";
import { useUploads } from "./use-uploads";

export function ConsentView({ caseId }: { caseId: string }) {
  return <CaseGate caseId={caseId}>{(view) => <ConsentForm caseId={caseId} view={view} />}</CaseGate>;
}

function ConsentForm({ caseId, view }: { caseId: string; view: CaseView }) {
  const { data, addDocument, reload } = view;
  const { uploads, uploading, announcement, addFiles, retry, remove } = useUploads(caseId, addDocument, reload);
  const documentsHref = "/cases/" + encodeURIComponent(caseId) + "/documents";

  // One consent file at a time: a new choice replaces an earlier failed one.
  function choose(files: File[]) {
    for (const upload of uploads) remove(upload.id);
    addFiles("CONSENT", files);
  }

  return (
    <div className="rise-in mx-auto flex max-w-xl flex-col gap-6">
      <div>
        <p className="text-[13px] font-medium text-[var(--color-muted)]">{data.caseName}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em]">Your consent</h1>
      </div>

      {data.consentUploaded && (
        <section className="card pop-in flex flex-col items-start gap-4 p-5">
          <div className="flex w-full items-center gap-3">
            <span aria-hidden="true" className="flex shrink-0">
              <StateIcon state="done" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold">Consent received</h2>
              {data.consent && <p className="truncate text-[13px] text-[var(--color-muted)]">{data.consent.filename}</p>}
            </div>
          </div>
          <Link href={documentsHref} className="btn btn-primary btn-lg">
            Continue to your documents
          </Link>
        </section>
      )}

      {/* Placeholder wording: the legal team must replace this text before real borrowers see it. */}
      <section className="rounded-xl bg-[var(--color-warm)] p-5 text-[15px] leading-6 text-[var(--color-ink-2)]">
        <h2 className="font-semibold text-[var(--color-ink)]">What you are agreeing to</h2>
        <p className="mt-2">
          You allow OneSovereign to collect, store and use the documents you provide, and a credit report about you, to assess this mortgage application.
        </p>
        <p className="mt-2">You can withdraw your consent at any time by contacting your broker.</p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">{data.consentUploaded ? "Upload a new one" : "Sign and upload"}</h2>
        <p className="text-[15px] leading-6 text-[var(--color-muted)]">
          Sign the consent form on paper or digitally, then upload the signed page or a photo of your signature.
        </p>
        <Dropzone title="Upload your signed consent" disabled={uploading} onFiles={choose} />
        <UploadList documents={[]} uploads={uploads} onRetry={retry} onRemove={remove} />
        <p aria-live="polite" className="sr-only">
          {announcement}
        </p>
      </section>
    </div>
  );
}
