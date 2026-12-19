import { ART } from "./landing-art";

export type DocState = "done" | "busy" | "locked" | "todo";

export function StateIcon({ state, small = false }: { state: DocState; small?: boolean }) {
  const size = small ? 14 : 16;
  if (state === "done") {
    return (
      <span className="flex shrink-0 items-center justify-center rounded-full text-white" style={{ width: size, height: size, background: ART.green }}>
        <svg viewBox="0 0 16 16" width={size - 6} height={size - 6} fill="none" aria-hidden="true">
          <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  }
  if (state === "busy") {
    return (
      <span
        className="shrink-0 animate-spin rounded-full border-2 border-black/15 border-t-current"
        style={{ width: size, height: size }}
        aria-label="Reading"
      />
    );
  }
  if (state === "locked") {
    return (
      <span className="flex shrink-0 items-center justify-center opacity-50" style={{ width: size, height: size }}>
        <LockIcon size={size - 3} />
      </span>
    );
  }
  return <span className="shrink-0 rounded-full border-[1.5px] border-dashed border-current opacity-40" style={{ width: size, height: size }} />;
}

export function LockIcon({ size = 14 }: { size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="3" y="7" width="10" height="7" rx="2" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </svg>
  );
}
