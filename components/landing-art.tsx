// Hand-drawn art for the landing page. Everything here is decorative (aria-hidden).
//
// Ink is warm black; colour appears only as offset "riso" blobs behind the line
// work, so the interface around the art can stay neutral. Strokes carry
// pathLength=1 and class "ink", so a parent `.reveal` draws them in (globals.css).

import Image, { type StaticImageData } from "next/image";

export const INK = "#1f1e1d";
const PAPER = "#ffffff";

export const ART = {
  blue: "#4C7FE0",
  yellow: "#F6C445",
  green: "#3BA676",
  coral: "#F0705A",
  purple: "#8B6CD9",
  orange: "#F2994A",
} as const;

export type DocKind = "applications" | "pnw" | "credit" | "income" | "appraisal" | "cps";

// The six uploads of a case, in the order case-view.tsx asks for them. The net worth statement is
// optional, and a refinance has no purchase contract.
export const DOC_KINDS: { kind: DocKind; label: string }[] = [
  { kind: "applications", label: "Applications" },
  { kind: "credit", label: "Credit bureau" },
  { kind: "income", label: "T1 / NOA" },
  { kind: "pnw", label: "Personal net worth" },
  { kind: "appraisal", label: "Appraisal" },
  { kind: "cps", label: "Purchase contract" },
];

// An uneven, hand-cut circle used behind the line work.
const BLOB =
  "M24.5 7.5c8.6.3 15.8 6.6 15.6 15.6-.2 9.4-7.1 17.7-16.6 17.4C14.4 40.2 7.6 33 7.9 24.2 8.2 14.6 15.4 7.2 24.5 7.5Z";

function Ink(props: React.SVGProps<SVGPathElement> & { d: string; order?: number }) {
  const { order = 0, style, ...rest } = props;
  return <path className="ink" pathLength={1} style={{ "--d": order, ...style } as React.CSSProperties} {...rest} />;
}

export function DocArt({ kind, size = 48, weight = 1.8 }: { kind: DocKind; size?: number; weight?: number }) {
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      fill="none"
      stroke={INK}
      strokeWidth={weight}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="art shrink-0 overflow-visible"
      aria-hidden="true"
    >
      {kind === "applications" && (
        <>
          <path className="blob" d={BLOB} fill={ART.blue} stroke="none" transform="translate(15 -3) scale(.7)" />
          <Ink fill={PAPER} d="M20.3 6.2 40 9.6a2.6 2.6 0 0 1 2.1 3l-4.2 24.2a2.6 2.6 0 0 1-3 2.1L15.2 35.6" />
          <Ink order={1} fill={PAPER} d="M11.6 12h17.8a2.6 2.6 0 0 1 2.6 2.6v22.8a2.6 2.6 0 0 1-2.6 2.6H11.6A2.6 2.6 0 0 1 9 37.4V14.6A2.6 2.6 0 0 1 11.6 12Z" />
          <Ink order={2} d="M20.5 18.2a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z" />
          <Ink order={3} d="M14 35c1.2-3.6 3.6-5.5 6.5-5.5S25.8 31.4 27 35" />
        </>
      )}
      {kind === "pnw" && (
        <>
          <path className="blob" d={BLOB} fill={ART.yellow} stroke="none" transform="translate(13 -2) scale(.62)" />
          <Ink d="M6 40.5h36" />
          <Ink order={1} fill={PAPER} d="M10 40.5V31a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 17 31v9.5" />
          <Ink order={2} fill={PAPER} d="M20.5 40.5V25.5A1.5 1.5 0 0 1 22 24h4a1.5 1.5 0 0 1 1.5 1.5v15" />
          <Ink order={3} fill={PAPER} d="M31 40.5V19.5a1.5 1.5 0 0 1 1.5-1.5h4a1.5 1.5 0 0 1 1.5 1.5v21" />
          <Ink order={4} d="M8 22.5 16 15l6.5 3.5L35 8" />
          <Ink order={5} d="M30 8h5v5" />
        </>
      )}
      {kind === "credit" && (
        <>
          <path className="blob" d={BLOB} fill={ART.green} stroke="none" opacity=".22" transform="translate(4 10) scale(.84)" />
          <Ink stroke={ART.green} strokeWidth={weight * 2.6} d="M8.3 27.5A17 17 0 0 1 32.5 19.3" />
          <Ink order={1} d="M7 34a17 17 0 0 1 34 0" />
          <Ink order={2} d="M24 17v3M12 22l2.1 2.1M36 22l-2.1 2.1M8.3 27.5l2.8 1.1M39.7 27.5l-2.8 1.1" />
          <Ink order={3} d="M24 34 33 23.5" />
          <circle cx="24" cy="34" r="2.6" fill={INK} stroke="none" />
          <Ink order={4} d="M17 41h14" />
        </>
      )}
      {kind === "income" && (
        <>
          <path className="blob" d={BLOB} fill={ART.coral} stroke="none" transform="translate(16 12) scale(.6)" />
          <Ink fill={PAPER} d="M11 6h22v35l-2.75-2-2.75 2-2.75-2-2.75 2-2.75-2-2.75 2-2.75-2L11 41Z" />
          <Ink order={1} d="M16 12.5h12M16 17.5h8" />
          <Ink order={2} d="M17.5 23.5h9a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 16 29v-4a1.5 1.5 0 0 1 1.5-1.5Z" />
          <Ink order={3} fill={PAPER} d="M35 27a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13Z" />
          <Ink order={4} d="m32.2 33.6 2 2 3.8-4.2" />
        </>
      )}
      {kind === "appraisal" && (
        <>
          <path className="blob" d={BLOB} fill={ART.purple} stroke="none" transform="translate(-1 -3) scale(.66)" />
          <Ink fill={PAPER} d="M10 21.5V40h24V21.5" />
          <Ink order={1} d="M6.5 24.5 22 11l15.5 13.5" />
          <Ink order={2} d="M18.5 40v-7.5h6.5V40" />
          <Ink order={3} fill={PAPER} d="M34 24.5a7 7 0 1 1 0 14 7 7 0 0 1 0-14Z" />
          <Ink order={4} d="m39 36.5 4.5 4.5" />
        </>
      )}
      {kind === "cps" && (
        <>
          <path className="blob" d={BLOB} fill={ART.orange} stroke="none" transform="translate(12 -3) scale(.66)" />
          <Ink fill={PAPER} d="M11 6h19a3 3 0 0 1 3 3v28a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3Z" />
          <Ink order={1} d="M13 13h15M13 18h10" />
          <Ink order={2} d="M13 30.5c1.4-3.6 2.8-3.8 3.4-.8.5 2.6 1.8-3.2 3.4-2 1.3 1 .8 3.2 3.4.6" />
          <Ink order={3} d="M13 34.5h13" />
          <Ink order={4} fill={ART.orange} d="m28.6 40.4 1.2-5.2 10.8-12.6 3.6 3.1L33.4 38.3Z" />
          <Ink order={5} d="m29.8 35.2 3.6 3.1" />
        </>
      )}
    </svg>
  );
}

// One of the Open Doodles drawings in public/illustrations/doodles.
export function Doodle({
  src,
  className = "",
  flip = false,
  preload = false,
  sizes,
}: {
  src: StaticImageData;
  className?: string;
  flip?: boolean;
  preload?: boolean;
  sizes?: string;
}) {
  return (
    <Image
      src={src}
      alt=""
      aria-hidden="true"
      unoptimized
      preload={preload}
      draggable={false}
      sizes={sizes}
      className={"h-auto w-full select-none " + (flip ? "-scale-x-100 " : "") + className}
    />
  );
}

// A loose sheet of paper, for the hero stage.
export function Paper({ accent, lines = 3 }: { accent: string; lines?: number }) {
  return (
    <svg viewBox="0 0 64 80" width="64" height="80" fill="none" aria-hidden="true" className="overflow-visible">
      <path d="M7 4h38l15 15v55a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4Z" fill={PAPER} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <path d="M45 4v11a4 4 0 0 0 4 4h11" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <rect x="11" y="26" width="16" height="6" rx="3" fill={accent} />
      {Array.from({ length: lines }, (_, index) => (
        <path key={index} d={`M11 ${42 + index * 9}h${index % 2 ? 30 : 40}`} stroke="#d9d7d3" strokeWidth="3" strokeLinecap="round" />
      ))}
    </svg>
  );
}

// A four-point ink sparkle.
export function Sparkle({ size = 18, color = INK }: { size?: number; color?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" aria-hidden="true">
      <path d="M12 2v6M12 16v6M2 12h6M16 12h6" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

// Hand-drawn underline, stretched to the width of the words above it.
export function Squiggle({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 240 16"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
      className={"squiggle pointer-events-none absolute " + className}
    >
      <path
        d="M3 11.5C38 4.5 70 3.5 104 7.5s70 4.8 133-3"
        pathLength={1}
        stroke={ART.yellow}
        strokeWidth="5"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
