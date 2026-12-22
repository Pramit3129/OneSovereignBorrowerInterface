import { initials } from "@/lib/auth";
import { COMPANY, CONTACT } from "@/lib/sova/broker";

/*
 * The person a borrower can reach, with a way to email or call them. Used by the "Contact broker"
 * button and inside Sova's answers.
 */
export function ContactCard() {
  return (
    <div className="results">
      <div className="flex items-center gap-3 px-4 pt-3.5">
        <span className="avatar h-10 w-10 text-[13px]" aria-hidden="true">
          {initials(CONTACT.name)}
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium">{CONTACT.name}</p>
          <p className="text-xs text-[var(--color-muted)]">
            {CONTACT.role} · {COMPANY.name}
          </p>
        </div>
      </div>
      {/* Written out too: a tel: link does nothing on many desktops. */}
      <div className="px-4 py-3 text-[13px] text-[var(--color-ink-2)] select-text [overflow-wrap:anywhere]">
        <p className="tabular-nums">{CONTACT.phoneLabel}</p>
        <p>{CONTACT.email}</p>
      </div>
      <div className="flex gap-2 border-t border-[var(--color-frame)] px-4 py-3">
        <a href={"mailto:" + CONTACT.email} className="btn btn-secondary flex-1">
          <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
            <rect x="2" y="3.5" width="12" height="9" rx="1.6" stroke="currentColor" strokeWidth="1.35" />
            <path d="m2.8 4.8 5.2 4 5.2-4" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Email
        </a>
        <a href={"tel:" + CONTACT.phone} className="btn btn-primary flex-1">
          <PhoneIcon />
          Call
        </a>
      </div>
    </div>
  );
}

export function PhoneIcon() {
  return (
    <svg viewBox="0 0 16 16" width="15" height="15" fill="none" aria-hidden="true">
      <path
        d="M5.6 2.5 7 5.6 5.5 6.8a8 8 0 0 0 3.7 3.7L10.4 9l3.1 1.4v2a1.2 1.2 0 0 1-1.3 1.2A10.4 10.4 0 0 1 2.4 3.8a1.2 1.2 0 0 1 1.2-1.3Z"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
    </svg>
  );
}
