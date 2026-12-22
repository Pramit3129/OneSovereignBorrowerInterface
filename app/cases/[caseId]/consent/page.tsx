import type { Metadata } from "next";
import { Suspense } from "react";

import { CaseSkeleton } from "@/components/documents/case-gate";
import { ConsentView } from "@/components/documents/consent-view";

// Opened from an email link only, so search engines are told to leave it alone.
export const metadata: Metadata = { title: "Consent · OneSovereign", robots: { index: false, follow: false } };

export default function ConsentPage({ params }: PageProps<"/cases/[caseId]/consent">) {
  return (
    <Suspense fallback={<CaseSkeleton />}>
      {params.then(({ caseId }) => (
        <ConsentView caseId={caseId} />
      ))}
    </Suspense>
  );
}
