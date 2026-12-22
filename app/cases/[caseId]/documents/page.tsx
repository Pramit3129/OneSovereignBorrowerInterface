import type { Metadata } from "next";
import { Suspense } from "react";

import { CaseSkeleton } from "@/components/documents/case-gate";
import { DocumentsView } from "@/components/documents/documents-view";

// Opened from an email link only, so search engines are told to leave it alone.
export const metadata: Metadata = { title: "Documents · OneSovereign", robots: { index: false, follow: false } };

export default function DocumentsPage({ params }: PageProps<"/cases/[caseId]/documents">) {
  return (
    <Suspense fallback={<CaseSkeleton />}>
      {params.then(({ caseId }) => (
        <DocumentsView caseId={caseId} />
      ))}
    </Suspense>
  );
}
