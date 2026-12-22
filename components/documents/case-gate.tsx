"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { type Borrower, fullName, setSignedOut, signOut, useSession } from "@/lib/auth";
import { type CaseDocument, type CaseDocuments, DocumentError, loadCaseDocuments } from "@/lib/documents";

import { AccountMenu } from "../account-menu";
import { AuthModal } from "../auth/auth-modal";
import { ContactButton } from "../contact-button";

/*
 * Everything around the consent and documents pages: the top bar, and the states before there is
 * something to show (checking, signed out, not found, not approved, error). These pages are opened
 * from an email link, so signing in happens here instead of on /login, which would lose the link.
 */

export type CaseView = {
  data: CaseDocuments;
  addDocument: (document: CaseDocument) => void;
  reload: () => void;
};

export function CaseGate({ caseId, children }: { caseId: string; children: (view: CaseView) => React.ReactNode }) {
  const user = useSession();
  const [authOpen, setAuthOpen] = useState(false);

  return (
    <CaseShell onSignIn={() => setAuthOpen(true)} showAccount={user !== undefined}>
      {user === undefined && <CaseSkeleton />}
      {user === null && (
        <MessageCard title="Sign in to continue" text="Sign in to the account you used with OneSovereign to see this page.">
          <button type="button" onClick={() => setAuthOpen(true)} className="btn btn-primary">
            Sign in
          </button>
        </MessageCard>
      )}
      {user && (
        // Keyed so another account starts from scratch.
        <CaseLoader key={user.borrowerId} caseId={caseId} user={user}>
          {children}
        </CaseLoader>
      )}
      {/* Outside the states above, so it stays open while it shows that signing in worked. */}
      {authOpen && <AuthModal onClose={() => setAuthOpen(false)} onDone={() => setAuthOpen(false)} />}
    </CaseShell>
  );
}

function CaseShell({ children, onSignIn, showAccount }: { children: React.ReactNode; onSignIn: () => void; showAccount: boolean }) {
  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      <header className="relative flex h-16 shrink-0 items-center justify-between border-b border-[var(--color-frame)] px-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5 rounded-[10px] text-[15px] font-semibold tracking-[-0.01em]">
          <span className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-black text-[13px] font-semibold text-white">O</span>
          OneSovereign
        </Link>
        <div className="flex items-center gap-2">
          <ContactButton />
          {showAccount && <AccountMenu onSignIn={onSignIn} />}
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-8 sm:py-12">{children}</main>
    </div>
  );
}

export function CaseSkeleton() {
  return (
    <div className="auth-pending mx-auto flex max-w-xl flex-col gap-3" aria-busy="true" aria-label="Loading">
      <span className="h-8 w-2/3 rounded-lg bg-[var(--color-warm)]" />
      <span className="h-4 w-full rounded bg-[var(--color-warm)]" />
      <span className="h-40 w-full rounded-xl bg-[var(--color-warm)]" />
    </div>
  );
}

export function MessageCard({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="card rise-in mx-auto flex max-w-md flex-col items-center px-6 py-10 text-center">
      <h1 className="text-xl font-semibold tracking-[-0.01em]">{title}</h1>
      <p className="mt-2 text-[15px] leading-6 text-[var(--color-muted)]">{text}</p>
      {children && <div className="mt-6 flex flex-col items-center gap-2">{children}</div>}
    </div>
  );
}

function CaseLoader({ caseId, user, children }: { caseId: string; user: Borrower; children: (view: CaseView) => React.ReactNode }) {
  const [data, setData] = useState<CaseDocuments | null>(null);
  const [error, setError] = useState<DocumentError | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Also runs again when Next shows this page again, so what is on screen is refreshed quietly.
  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const next = await loadCaseDocuments(caseId);
        if (cancelled) return;
        setData(next);
        setError(null);
      } catch (failure) {
        if (!(failure instanceof DocumentError)) throw failure;
        if (cancelled) return;
        if (failure.status === 401) setSignedOut();
        else setError(failure);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [caseId, attempt]);

  const reload = useCallback(() => setAttempt((current) => current + 1), []);

  function tryAgain() {
    setError(null);
    reload();
  }

  function addDocument(document: CaseDocument) {
    setData((current) => {
      if (!current) return current;
      if (document.type === "CONSENT") return { ...current, consentUploaded: true, consent: document };
      // A refresh may already have brought this one in.
      const others = current.documents.filter((other) => other.documentId !== document.documentId);
      return { ...current, documents: [...others, document] };
    });
  }

  if (error?.code === "case_not_found" || error?.code === "invalid_id") {
    return (
      <MessageCard title="We can't find this case on your account" text={"You're signed in as " + fullName(user) + " (" + user.email + ")."}>
        <button type="button" onClick={() => void signOut()} className="btn btn-secondary">
          Sign out
        </button>
      </MessageCard>
    );
  }
  if (error?.code === "not_approved") {
    return <MessageCard title="Your broker hasn't approved this request yet" text="Once they do, this link will work. Please check back later." />;
  }
  // A failed refresh keeps what is on screen, so uploads in progress are not lost.
  if (error && !data) {
    return (
      <MessageCard title="We couldn't load this page" text={error.message}>
        <button type="button" onClick={tryAgain} className="btn btn-primary">
          Try again
        </button>
      </MessageCard>
    );
  }
  if (!data) return <CaseSkeleton />;
  return children({ data, addDocument, reload });
}
